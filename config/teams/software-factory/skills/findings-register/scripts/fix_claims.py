#!/usr/bin/env python3
"""fix_claims.py — tell each register entry's owner when a fix is claimed for it, so the owner
verifies the fix (skill findings-register, "A claimed fix") instead of finding out a month later.

    fix_claims.py commits --reference magi-v3 --state <dir> --register <dir> [--since-days 2]
    fix_claims.py alerts --state <dir> --register <dir> [--alerts <file>]

`commits`: every commit on main since the last run (the first run looks back --since-days) whose
message has a trailer `Fixes-finding: CR-009` (several ids may share a line, comma-separated)
claims a fix for those entries. The developer writes the trailer; ids only, never a description
of the defect, because the repository is public.

`alerts`: an entry that names a code-scanning alert's item id (`cs-<number>`) has a claimed fix
when that alert is no longer open on GitHub (fixed, or dismissed there). Each alert is announced
once. A failed alert fetch announces nothing.

Each claim is also recorded in the register of work as a `fix` event (items.py) naming the commit
or the alert, by the job's own identity; an item already fixed, done or closed is left as it is,
and one done or closed is not announced (its fix was verified on its work branch, before the merge).
One mail per owner (the item's owner), holding item ids, commits and alert ids only. The state
stays in the job's private workdir. --dry-run prints the mails and records nothing.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import items  # noqa: E402

REFERENCE_ROOT = "/var/lib/magi/reference"
ENTRY_ID = re.compile(r"\b[A-Z]{2}-\d{3,}\b")
TRAILER = re.compile(r"^Fixes-finding:\s*(?P<ids>.+)$", re.MULTILINE)
ALERT_ITEM = re.compile(r"\bcs-(?P<number>\d+)\b")
POINTER = "Follow skill findings-register, 'A claimed fix'."


def read_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_json(path, data):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(f"{path}.tmp", "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1)
    os.replace(f"{path}.tmp", path)


def register_entries(register_dir):
    """{item id: {"owner", "text", "ended", "settled"}} for every item of the register of work:
    `ended`, no `fix` to record (fixed already, or done or closed); `settled`, nothing for its
    owner to verify (done or closed, as a defect fixed and confirmed on its work branch is)."""
    found, _ = items.replay(register_dir)
    return {iid: {"owner": i.get("owner"), "text": items.show(i),
                  "ended": i["state"] not in items.OPEN_STATES or i["state"] == "fixed",
                  "settled": i["state"] not in items.OPEN_STATES}
            for iid, i in found.items()}


def record_fixes(register_dir, claims, dry_run):
    """A `fix` event for each (item id, reference) whose item can still be fixed."""
    if dry_run:
        return
    for iid, ref in claims:
        refused = items.append(register_dir, {
            "at": items.now(), "by": items.actor(), "id": iid, "move": "fix", "ref": ref,
            "note": f"Claimed by {ref}; the owner verifies the fix."})
        if refused:
            print(f"fix_claims: {iid} not recorded as fixed ({'; '.join(refused)})", file=sys.stderr)


def git(git_dir, *args):
    r = subprocess.run(["git", "-c", f"safe.directory={git_dir}", "--git-dir", git_dir, *args],
                       capture_output=True, timeout=120, check=False)
    if r.returncode != 0:
        raise RuntimeError(f"git {' '.join(args[:2])}: {r.stderr.decode(errors='replace')[:300]}")
    return r.stdout.decode("utf-8", errors="replace")


def claimed_in_commits(git_dir, base, head, since_days):
    """[(entry id, short commit, subject)] from the Fixes-finding trailers in the range."""
    rng = [f"{base}..{head}"] if base else [f"--since={since_days}.days", head]
    out = git(git_dir, "log", "--reverse", "--format=%H%x00%B%x1e", *rng)
    claims = []
    for record in out.split("\x1e"):
        if "\x00" not in record:
            continue
        sha, body = record.strip("\n").split("\x00", 1)
        subject = body.strip().splitlines()[0] if body.strip() else ""
        for t in TRAILER.finditer(body):
            for entry in ENTRY_ID.findall(t["ids"]):
                claims.append((entry, sha[:12], subject))
    return claims


def closed_alert_claims(entries, open_numbers, announced):
    """[(entry id, alert item id)] for entries naming an alert that is no longer open."""
    claims = []
    for entry, e in entries.items():
        if e["ended"]:
            continue
        for m in ALERT_ITEM.finditer(e["text"]):
            number = int(m["number"])
            item = f"cs-{number}"
            if number not in open_numbers and item not in announced and (entry, item) not in claims:
                claims.append((entry, item))
    return claims


def mails(lines_by_entry, entries):
    """{owner: [line, ...]}; entries the register does not hold go to `unknown`."""
    out = {}
    for entry, line in lines_by_entry:
        owner = (entries.get(entry) or {}).get("owner") or "unknown"
        out.setdefault(owner, []).append(line)
    return out


def send(by_owner, subject, dry_run):
    sent = []
    for owner, lines in sorted(by_owner.items()):
        if owner == "unknown":
            print("fix_claims: no register entry (or no owner) for: " + "; ".join(lines),
                  file=sys.stderr)
            continue
        ids = sorted({ENTRY_ID.search(line)[0] for line in lines})
        subj = f"{subject}: {', '.join(ids)}"
        body = "\n".join(lines + ["", POINTER])
        if dry_run:
            print(json.dumps({"to": owner, "subject": subj, "body": body}))
        else:
            here = os.path.dirname(os.path.abspath(__file__))
            sys.path.insert(0, os.path.join(here, "..", "..", "..", "_platform", "run-background",
                                            "scripts"))
            import magi_tool  # noqa: E402 — only when run as a real job

            magi_tool.post_message(owner, subj, body)
        sent.append(owner)
    return sent


def run_commits(a, reference_root):
    root = os.path.join(reference_root, a.reference)
    status = read_json(os.path.join(root, "status.json"), {})
    head = status.get("commit")
    if not head:
        print(f"fix_claims: the reference copy {root} is not ready; the next run tries again",
              file=sys.stderr)
        return 3
    cursor_path = os.path.join(a.state, "fix-claims-cursor.json")
    base = read_json(cursor_path, {}).get("commit")
    if base == head:
        return 0
    claims = claimed_in_commits(os.path.join(root, "mirror.git"), base, head, a.since_days)
    entries = register_entries(a.register)
    lines = [(e, f"- {e}: commit {sha} \"{subject}\" claims to fix it.") for e, sha, subject in claims
             if not entries.get(e, {}).get("settled")]
    send(mails(lines, entries), "Fix claimed", a.dry_run)
    record_fixes(a.register, [(e, f"commit {sha}") for e, sha, _ in claims
                              if e in entries and not entries[e]["ended"]], a.dry_run)
    if not a.dry_run:
        # Moves only after the mails went: a failed run is redone over the same range.
        write_json(cursor_path, {"commit": head, "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
    return 0


def fetch_open_alerts(path):
    if path:
        return read_json(path, None)
    here = os.path.dirname(os.path.abspath(__file__))
    sys.path.insert(0, os.path.join(here, "..", "..", "alert-triage", "scripts"))
    from produce_items import fetch_alerts  # noqa: E402

    return fetch_alerts()


def run_alerts(a):
    try:
        alerts = fetch_open_alerts(a.alerts)
    except Exception as e:  # noqa: BLE001 — any failure means: announce nothing this run
        print(f"fix_claims: could not read the open alerts ({e}); nothing announced", file=sys.stderr)
        return 0
    if not isinstance(alerts, list):
        print("fix_claims: the open alerts are not a list; nothing announced", file=sys.stderr)
        return 0
    open_numbers = {int(x["number"]) for x in alerts if isinstance(x, dict) and "number" in x}
    state_path = os.path.join(a.state, "closed-alerts.json")
    announced = set(read_json(state_path, []))
    entries = register_entries(a.register)
    claims = closed_alert_claims(entries, open_numbers, announced)
    lines = [(e, f"- {e}: alert {item} is no longer open on GitHub (fixed, or dismissed there).")
             for e, item in claims]
    send(mails(lines, entries), "Fix claimed", a.dry_run)
    record_fixes(a.register, [(e, f"alert {item} closed on GitHub") for e, item in claims], a.dry_run)
    if not a.dry_run:
        write_json(state_path, sorted(announced | {item for _, item in claims}))
    return 0


def main(argv, reference_root=REFERENCE_ROOT):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("mode", choices=("commits", "alerts"))
    ap.add_argument("--state", required=True)
    ap.add_argument("--register", required=True)
    ap.add_argument("--reference", default="magi-v3")
    ap.add_argument("--since-days", type=float, default=2)
    ap.add_argument("--alerts", help="a file holding the open alerts (otherwise the tool is called)")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args(argv)
    return run_commits(a, reference_root) if a.mode == "commits" else run_alerts(a)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
