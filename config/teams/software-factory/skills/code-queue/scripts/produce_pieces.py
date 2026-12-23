#!/usr/bin/env python3
"""produce_pieces.py — the code reviewer's review items: every piece of code changed on `main`
since the last run, as JSON lines for the review pipeline (review-pipeline/scripts/review.py).

    python3 produce_pieces.py --reference magi-v3 --state <dir> --out items.jsonl
                              [--since <commit>] [--keep-days 14] [--units-cmd "node ..."]
    python3 produce_pieces.py --reference magi-v3--<slug> --main-branch main --state <dir> ...

A work branch is reviewed before it merges: its reference copy (`<name>--<slug>`, kept by the
platform beside the mirror) with --main-branch. Its first run, and the first after a rebase or a
merge of main into the branch, covers everything the branch changed since it left main
(`merge-base`); later runs, the commits since the last. Each of its pieces says it is on the branch, not yet merged.

Reads the reference copy's mirror (`mirror.git`) over `<cursor>..<head>`: the cursor is the head
of the last run (kept in <state>/cursor.json; the first run starts at the head, with no backlog,
unless --since names a commit). Every changed path is classified (pieces.py): the code
reviewer's are cut into pieces, the others are counted as routed to another reviewer or skipped,
with the reason. A piece stays in the queue for --keep-days after its last change, so a backlog
is worked through rather than lost; the pipeline skips the pieces it has already judged.

An item's `facts` identify the piece (path, symbol, the change, a hash of its text): a piece is
due again only when its text changes. Everything else the investigator needs (the code now, its
diff, the commits, its callers, the tests, the facts computed by code) is in its `briefing`.
Writes <state>/last-run.json: the range, the counts, every skipped or routed path and why.
"""
import argparse
import hashlib
import json
import os
import re
import shlex
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "..", "alert-triage", "scripts"))
import catalog  # noqa: E402
import pieces  # noqa: E402
from produce_items import boundary_files, fetch_alerts, on_boundary  # noqa: E402

REFERENCE_ROOT = "/var/lib/magi/reference"
UNITS_CMD = "node /opt/magi/review-units/review-units.mjs"
KEEP_DAYS = 14
MAX_FILE_BYTES = 400_000
MAX_PIECE_LINES = 300
MAX_CALLERS = 20
REFERENCE_WAIT_SECONDS = 300


class Git:
    def __init__(self, git_dir):
        self.git_dir = git_dir

    def run(self, *args, check=True):
        r = subprocess.run(["git", "-c", f"safe.directory={self.git_dir}", "--git-dir",
                            self.git_dir, *args], capture_output=True, timeout=120, check=False)
        if check and r.returncode != 0:
            raise RuntimeError(f"git {' '.join(args[:3])}: {r.stderr.decode(errors='replace')[:300]}")
        return r.stdout.decode("utf-8", errors="replace") if r.returncode == 0 else None

    def show(self, commit, path):
        size = self.run("cat-file", "-s", f"{commit}:{path}", check=False)
        if size is None or int(size) > MAX_FILE_BYTES:
            return None
        return self.run("show", f"{commit}:{path}", check=False)

    def changed_paths(self, base, head):
        """(status, old path, new path) of every path changed in the range, renames found."""
        out = self.run("diff", "--find-renames", "-z", "--name-status", base, head)
        fields, entries, i = out.split("\0"), [], 0
        while i < len(fields) and fields[i]:
            status = fields[i]
            if status[0] in "RC":
                entries.append((status, fields[i + 1], fields[i + 2]))
                i += 3
            else:
                entries.append((status, fields[i + 1], fields[i + 1]))
                i += 2
        return entries


def wait_for_reference(root, wait_seconds, sleep=time.sleep):
    """The reference copy has its status file and its mirror. Right after a machine restart the
    platform task is still rebuilding it: wait up to `wait_seconds`."""
    deadline = time.monotonic() + wait_seconds
    ready = lambda: (os.path.isfile(os.path.join(root, "status.json"))  # noqa: E731
                     and os.path.isdir(os.path.join(root, "mirror.git")))
    while not ready():
        if time.monotonic() >= deadline:
            return False
        sleep(min(15, max(0.0, deadline - time.monotonic())))
    return True


# ── Units ───────────────────────────────────────────────────────────────────


def ts_units(texts, units_cmd):
    """{key: units} for TypeScript texts, through the extractor; a text it cannot read has none."""
    if not texts:
        return {}, []
    errors = []
    with tempfile.TemporaryDirectory() as tmp:
        files = {}
        for n, (key, (name, text)) in enumerate(texts.items()):
            f = os.path.join(tmp, f"{n}-{os.path.basename(name)}")
            with open(f, "w", encoding="utf-8") as fh:
                fh.write(text)
            files[f] = key
        try:
            r = subprocess.run([*shlex.split(units_cmd), *files], capture_output=True, text=True,
                               timeout=300, check=True)
            data = json.loads(r.stdout)
        except (subprocess.SubprocessError, OSError, ValueError) as e:
            return {k: [] for k in texts}, [f"TypeScript extractor failed: {e}"[:300]]
    out = {}
    for f, key in files.items():
        got = data.get(f, [])
        if isinstance(got, dict):
            errors.append(f"{texts[key][0]}: {got.get('error', '?')}"[:300])
            got = []
        out[key] = got
    return out, errors


# ── Facts and briefing ──────────────────────────────────────────────────────


def usual_test(path, tree_paths):
    """The test file named after a source file, if the tree has one."""
    stem = os.path.splitext(os.path.basename(path))[0]
    if path.endswith(".py"):
        names = (f"test_{stem}.py",)
    else:
        names = tuple(f"{stem}.{s}.test.ts" for s in ("unit", "integration")) + (f"{stem}.test.ts",)
    hits = [p for p in tree_paths if os.path.basename(p) in names]
    if path.startswith("packages/"):
        pkg = "/".join(path.split("/")[:2]) + "/"
        hits = [p for p in hits if p.startswith(pkg)] or hits
    return sorted(hits)[0] if hits else None


DEFINITION = re.compile(r"\b(def|function|class|async function)\s+\w+\s*\(|^\s*\w+\s*\([^)]*\)\s*(:|\{)")


def callers(git, head, symbol, path, span=(0, 0)):
    """The lines that call the piece's function (`name(`, a text search), in files of its own
    language, its own file included but not the piece's own lines (`span`), definitions of the same
    name left out. None when there are more than MAX_CALLERS: the name is too common for a text
    search to say who calls it, and a list of strangers sends the reader looking."""
    name = symbol.split(".")[-1]
    if len(name) < 4 or name.startswith("("):
        return []
    globs = ("*.py",) if path.endswith(".py") else ("*.ts", "*.tsx", "*.mts", "*.cts", "*.mjs",
                                                    "*.cjs", "*.js", "*.jsx")
    out = git.run("grep", "-n", "-I", "-E", "-e", rf"\b{re.escape(name)}\s*\(", head, "--",
                  *globs, check=False) or ""
    found = []
    for ln in out.splitlines():
        parts = ln.split(":", 3)  # <head>:<path>:<line>:<text>
        if len(parts) < 4 or DEFINITION.search(parts[3]):
            continue
        if parts[1] == path and span[0] <= int(parts[2]) <= span[1]:
            continue
        found.append(f"{parts[1]}:{parts[2]}:{parts[3]}")
    return found if len(found) <= MAX_CALLERS else None


def numbered(text, start, end):
    """Lines start..end with their numbers; past MAX_PIECE_LINES, cut with a note."""
    lines = text.splitlines()
    last = min(end, len(lines), start + MAX_PIECE_LINES - 1)
    body = "\n".join(f"{n:>5}  {lines[n - 1]}" for n in range(start, last + 1))
    if last < min(end, len(lines)):
        body += f"\n  ... {min(end, len(lines)) - last} more lines: open the file to read them"
    return body


def briefing(p, ctx):
    lines = [f"Piece: `{p['symbol']}` in `{p['path']}` ({p['category']}), {p['kind']} between "
             f"`{ctx['base'][:12]}` and `{ctx['head'][:12]}`."]
    if p["kind"] == "removed":
        lines.append("It no longer exists at the head. As it was at the base:\n\n```\n"
                     + numbered(p["base_text"], p["start"], p["end"]) + "\n```")
    else:
        lines.append("The piece at the head (line numbers are the file's):\n\n```\n"
                     + numbered(p["text"], p["start"], p["end"]) + "\n```")
    if p["hunks"]:
        lines.append("Its diff over the range:\n\n```diff\n" + "\n".join(p["hunks"])[:12000] + "\n```")
    if ctx["commits"]:
        lines.append("Commits in the range that touched this file:\n" + "\n".join(
            f"- {c}" for c in ctx["commits"]))
    if "callers" in p and p["callers"] is None:
        lines.append(f"`{p['symbol'].split('.')[-1]}` is too common a name for a text search to find "
                     "its callers: search for them if you need them.")
    elif p.get("callers") is not None:
        lines.append(("The lines that call it (a text search for its name and a parenthesis, not a "
                      "call graph):\n```\n"
                      + "\n".join(p["callers"]) + "\n```") if p["callers"]
                     else "Nothing else calls it (a text search).")
    if p.get("expects"):
        lines.append(p["expects"])
    if p.get("alerts"):
        lines.append("## Scanner alerts on this piece's lines\n\nFrom the latest analysis of `main`; "
                     "judge each (real, false positive, or real but not worth fixing):\n" + "\n".join(
                         f"- alert {a.get('number')} ({a.get('tool')} `{a.get('rule')}`, "
                         f"{a.get('severity')}) at line {a.get('line')}: "
                         f"{str(a.get('message', '')).splitlines()[0][:300] if a.get('message') else ''}"
                         for a in p["alerts"]))
    lines.append("## Facts (computed by code)\n" + "\n".join(f"- {k}: {v}" for k, v in p["facts_code"].items()))
    if grew(p):
        lines.append(growth_section(p))
    return "\n\n".join(lines)


# Growth that makes the growth section worth adding: a third longer and 15 lines more, or three
# more branches, than at the start of the range.
GROWTH_RATIO, GROWTH_LINES, GROWTH_BRANCHES = 1.3, 15, 3
def growth_section(p):
    unit, base = p["unit"], p["base"]
    return ("## This piece grew\n\n"
            f"In this range it went from {base['end'] - base['start'] + 1} to "
            f"{unit['end'] - unit['start'] + 1} lines and from {base['branches']} to "
            f"{unit['branches']} decision points (each `if`, loop, `except`, case and `and`/`or`). "
            "Code that grows by additions tends to become a patchwork: each change adds a case "
            "beside the existing logic instead of reshaping it, and the next person has to "
            "understand every case to change any of them. Judge whether this change fits the "
            "function's design or works around it. If it works around it, and reshaping the "
            "function would make it clearly simpler, report that (urgency `later`) and describe the "
            "reshaping.")


def grew(p):
    unit, base = p.get("unit"), p.get("base")
    if not unit or not base:
        return False
    now, before = unit["end"] - unit["start"] + 1, base["end"] - base["start"] + 1
    return ((now >= before * GROWTH_RATIO and now - before >= GROWTH_LINES)
            or unit["branches"] - base["branches"] >= GROWTH_BRANCHES)


def priority(p):
    """Higher first: trust-boundary files, the size of the change, a source file changed without
    its usual test, past fixes; tests and configuration last."""
    if p["category"] in ("test", "config", "unclassified"):
        return 5, "low"
    score = 20 + min(20, len(p["lines"]) // 5)
    if p["boundary"]:
        score += 30
    if p["facts_code"].get("usual test changed in the range") == "no":
        score += 10
    score += min(15, 5 * p["facts_code"].get("fix commits to this file in 90 days", 0))
    return score, "high" if p["boundary"] or score >= 50 else "medium"


def item_of(p):
    text = p["base_text"] if p["kind"] == "removed" else p["text"]
    piece_text = "\n".join(text.splitlines()[p["start"] - 1:p["end"]])
    facts = {"path": p["path"], "symbol": p["symbol"], "change": p["kind"],
             "hash": hashlib.sha256(piece_text.encode()).hexdigest()[:16]}
    prio, band = priority(p)
    return {"id": f"piece:{p['path']}#{p['symbol']}", "kind": "changed-piece", "priority": prio,
            "band": band, "facts": facts, "briefing": briefing(p, p["ctx"]), "deps": {"files": []},
            "commit": p["ctx"]["head"]}


# ── One range ───────────────────────────────────────────────────────────────


def whole_file(p):
    return p["kind"] == "removed" or p["symbol"] == "(changes)"


def overlaps(hunk, p):
    start, end = pieces.hunk_span(hunk)
    return start <= p["end"] and end >= p["start"]


def file_context(git, base, head, path):
    log = git.run("log", "--format=%h %s", f"{base}..{head}", "--", path, check=False) or ""
    fixes = git.run("log", "--since=90.days", "--format=%s", head, "--", path, check=False) or ""
    return {"base": base, "head": head, "commits": log.splitlines()[:10],
            "fixes": sum(1 for s in fixes.splitlines() if s.lower().startswith("fix"))}


def alerts_in(alerts, p):
    """The code-scanning alerts whose line lies inside a piece that exists at the head."""
    if p["kind"] == "removed":
        return []
    return [a for a in alerts if a.get("path") == p["path"]
            and p["start"] <= (a.get("line") or 0) <= p["end"]]


def produce_range(git, base, head, tree_paths, boundary, units_cmd, expect_of=lambda path: None,
                  alerts=()):
    """(pieces, report) for base..head."""
    report = {"base": base, "head": head, "skipped": [], "routed": [], "unclassified": [],
              "errors": [], "files": 0}
    entries = git.changed_paths(base, head)
    report["files"] = len(entries)
    changed_set = {new for _, _, new in entries}
    work = []
    for status, old_path, path in entries:
        deleted = status.startswith("D")
        text = None if deleted else git.show(head, path)
        cat, detail = pieces.classify(path, text)
        if status.startswith("R100"):
            report["skipped"].append({"path": path, "why": f"pure rename of {old_path}"})
            continue
        if cat == "skip":
            report["skipped"].append({"path": path, "why": detail})
            continue
        if cat == "routed":
            report["routed"].append({"path": path, "to": detail})
            continue
        if not deleted and text is None:
            report["skipped"].append({"path": path, "why": f"over {MAX_FILE_BYTES} bytes or unreadable"})
            continue
        if cat == "unclassified":
            report["unclassified"].append(path)
        old_text = None if status.startswith("A") else git.show(base, old_path)
        diff0 = git.run("diff", "-U0", "--find-renames", base, head, "--", old_path, path) or ""
        diff3 = git.run("diff", "-U3", "--find-renames", base, head, "--", old_path, path) or ""
        work.append((cat, path, old_path, deleted, text or "", old_text or "", diff0, diff3))
    ts_texts = {}
    for cat, path, old_path, deleted, text, old_text, _, _ in work:
        if cat == "ts":
            if not deleted:
                ts_texts[(path, "new")] = (path, text)
            if old_text:
                ts_texts[(path, "old")] = (old_path, old_text)
    ts_found, errs = ts_units(ts_texts, units_cmd)
    report["errors"] += errs
    out = []
    for cat, path, old_path, deleted, text, old_text, diff0, diff3 in work:
        old_changed, new_changed = pieces.changed_lines(diff0)
        if cat in ("ts", "python"):
            if cat == "ts":
                new_u, old_u = ts_found.get((path, "new"), []), ts_found.get((path, "old"), [])
            else:
                new_u = [] if deleted else pieces.python_units(text)
                old_u = pieces.python_units(old_text) if old_text else []
            found = pieces.code_pieces(path, old_u, new_u, old_changed, new_changed, deleted)
            for p in [p for p in found if p["symbol"] == "(top level)"
                      and pieces.only_wiring(text, p["lines"])]:
                found.remove(p)
                report["skipped"].append({"path": path, "why": "top level: imports only"})
        else:
            found = [pieces.file_piece(path, new_changed, deleted)]
        ctx = file_context(git, base, head, path)
        test = usual_test(path, tree_paths) if cat in ("ts", "python") else None
        all_hunks = pieces.hunks(diff3)
        expects = expect_of(path)
        for p in found:
            p.update(path=path, category=cat, text=text, base_text=old_text, ctx=ctx,
                     boundary=on_boundary(path, boundary), expects=expects)
            p["alerts"] = alerts_in(alerts, p)
            p["hunks"] = [h for h in all_hunks if whole_file(p) or overlaps(h, p)]
            unit, b = p.get("unit"), p.get("base")
            facts = {"length now": (unit["end"] - unit["start"] + 1) if unit else None,
                     "length at the base": (b["end"] - b["start"] + 1) if b else None,
                     "lines changed": len(p["lines"]),
                     "fix commits to this file in 90 days": ctx["fixes"]}
            if cat in ("ts", "python"):
                facts["usual test"] = test or "none found by name"
                facts["usual test changed in the range"] = (
                    "yes" if test and test in changed_set else "no")
                p["callers"] = callers(git, head, p["symbol"], path, (p["start"], p["end"]))
            p["facts_code"] = {k: v for k, v in facts.items() if v is not None}
            out.append(p)
    return out, report


# ── State and the command line ──────────────────────────────────────────────


def read_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_json(path, data):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = f"{path}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1)
        f.write("\n")
    os.replace(tmp, path)


def merge(queue, new_items, now, keep_days):
    """The queue after this run: each new or changed item replaces its old self; an item not
    changed for `keep_days` leaves. Returns (queue, ids that left)."""
    for item in new_items:
        queue[item["id"]] = {"item": item, "changedAt": now}
    gone = [i for i, q in queue.items() if now - q["changedAt"] > keep_days * 86400]
    for i in gone:
        del queue[i]
    return queue, gone


def code_scanning_alerts(path):
    """(code-scanning alerts, a note when they could not be read). From `path` when given, else
    from the security-alerts tool, which only a background job can call."""
    try:
        if path:
            alerts = read_json(path, {}).get("alerts", [])
        elif os.environ.get("MAGI_TOOL_URL"):
            alerts = fetch_alerts()
        else:
            return [], None
    except Exception as e:  # the review goes on without alerts; the run's report says why
        return [], f"security alerts not read: {e}"[:300]
    return [a for a in alerts if a.get("source") == "code-scanning"], None


def main(argv, reference_root=REFERENCE_ROOT, now=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--reference", required=True)
    ap.add_argument("--state", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--since", help="start the first run at this commit instead of the head")
    ap.add_argument("--main-branch", help="review a work branch's copy: from where it left this "
                                          "branch, then the commits since the last run")
    ap.add_argument("--keep-days", type=float, default=KEEP_DAYS)
    ap.add_argument("--units-cmd", default=UNITS_CMD)
    ap.add_argument("--alerts", help="a file holding the security-alerts tool's output (otherwise "
                                     "the tool is called when this runs as a job)")
    ap.add_argument("--reference-root", default=reference_root, help=argparse.SUPPRESS)
    ap.add_argument("--wait-seconds", type=float, default=REFERENCE_WAIT_SECONDS, help=argparse.SUPPRESS)
    a = ap.parse_args(argv)
    now = now if now is not None else time.time()
    root = os.path.join(a.reference_root, a.reference)
    if not wait_for_reference(root, a.wait_seconds):
        print(f"produce_pieces: the reference copy {root} is not ready after {a.wait_seconds:.0f}s; "
              "nothing produced, the next run tries again", file=sys.stderr)
        return 3
    status = read_json(os.path.join(root, "status.json"), {})
    head = status["commit"]
    git = Git(os.path.join(root, "mirror.git"))
    cursor = read_json(os.path.join(a.state, "cursor.json"), {}).get("commit")
    branch = None
    if a.main_branch:
        branch = status.get("branch", a.reference)
        fork = (git.run("merge-base", f"refs/heads/{a.main_branch}", head, check=False) or "").strip()
        # A rebase leaves the cursor off the branch; a merge of main into the branch moves the fork
        # past it. Either way cursor..head would hold main's own commits: diff from the fork instead.
        if (not cursor or git.run("merge-base", "--is-ancestor", cursor, head, check=False) is None
                or (fork and git.run("merge-base", "--is-ancestor", fork, cursor, check=False) is None)):
            cursor = fork
            if not cursor:
                print(f"produce_pieces: {branch} shares no history with {a.main_branch}",
                      file=sys.stderr)
                return 2
    if not cursor and a.since:
        cursor = (git.run("rev-parse", "--verify", f"{a.since}^{{commit}}", check=False) or "").strip()
        if not cursor:
            print(f"produce_pieces: --since {a.since} is not a commit of the mirror", file=sys.stderr)
            return 2
    cursor = cursor or head
    queue = read_json(os.path.join(a.state, "queue.json"), {})
    report = {"base": cursor, "head": head, "files": 0, "skipped": [], "routed": [],
              "unclassified": [], "errors": []}
    found = []
    if cursor != head:
        tree = os.path.join(root, "current")
        tree_paths = (git.run("ls-tree", "-r", "--name-only", head) or "").splitlines()
        cat_, entries = catalog.load(tree)
        alerts, note = code_scanning_alerts(a.alerts)
        found, report = produce_range(git, cursor, head, tree_paths, boundary_files(tree),
                                      a.units_cmd, lambda p: catalog.expectations(cat_, entries, p),
                                      alerts)
        if note:
            report["errors"].append(note)
    new_items = [item_of(p) for p in found]
    if branch:
        for item in new_items:
            item["branch"] = branch
            item["briefing"] = (f"This piece is on the work branch `{branch}`, not yet merged into "
                                f"`{a.main_branch}`: the change is reviewed before it merges.\n\n"
                                + item["briefing"])
        report["branch"] = branch
    queue, gone = merge(queue, new_items, now, a.keep_days)
    items = sorted((q["item"] for q in queue.values()), key=lambda i: i["id"])
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(f"{a.out}.tmp", "w", encoding="utf-8") as f:
        for item in items:
            f.write(json.dumps(item) + "\n")
    os.replace(f"{a.out}.tmp", a.out)
    write_json(os.path.join(a.state, "queue.json"), queue)
    report.update(pieces=len(new_items), queued=len(items), leftQueue=gone,
                  at=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now)))
    write_json(os.path.join(a.state, "last-run.json"), report)
    # The cursor moves last: a run that failed before here is redone over the same range.
    write_json(os.path.join(a.state, "cursor.json"), {"commit": head, "at": report["at"]})
    print(json.dumps({k: report[k] for k in ("base", "head", "files", "pieces", "queued")}
                     | {"skipped": len(report["skipped"]), "routed": len(report["routed"]),
                        "unclassified": len(report["unclassified"]), "errors": report["errors"]}))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
