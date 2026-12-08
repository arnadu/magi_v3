#!/usr/bin/env python3
"""backlog.py — the facts the development lead decides from, gathered by code in one place.

    backlog.py <shared dir> [--reference magi-v3] [--days 14]

Prints, as Markdown:
1. the current recommendation (the header of reports/next/next.md), or that there is none;
2. the developer's commits on main over the last --days, newest first, with their trailers
   (`Fixes-finding:` names register entries, `Closes-item:` the item a commit finishes);
3. the roadmap's next deliverables, in its order: the product manager's working copy
   (product/roadmap.json in the shared folder), else the published one in the reference copy
   (docs/roadmap.json); skill product-roadmap;
4. every open entry of the findings register, by the groups of the daily brief's recommended
   actions, with severity, status, age, route and file.

It judges nothing: which item comes next is the development lead's decision (skill next-item).
Open GitHub issues are not listed here; the skill says how to read them.
"""
import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
# The register is read the way the daily brief reads it, so both show the same entries.
sys.path.insert(0, os.path.join(HERE, "..", "..", "daily-brief", "scripts"))
import actions  # noqa: E402
import daily_brief  # noqa: E402

sys.path.insert(0, os.path.join(HERE, "..", "..", "product-roadmap", "scripts"))
import roadmap  # noqa: E402

REFERENCE_ROOT = "/var/lib/magi/reference"
NEXT_FILE = os.path.join("reports", "next", "next.md")
WORKING_ROADMAP = os.path.join("product", "roadmap.json")
PUBLISHED_ROADMAP = os.path.join("current", "docs", "roadmap.json")
HEADER_FIELD = re.compile(r"^\*\*(?P<name>[A-Za-z ]+):\*\*\s*(?P<value>.*)$")
TRAILER = re.compile(r"^(?P<name>Fixes-finding|Closes-item):\s*(?P<value>.+)$", re.MULTILINE)
def read_text(path):
    try:
        with open(path, encoding="utf-8") as f:
            return f.read()
    except OSError:
        return None


def next_header(text):
    """{field: value} for the bold header fields of next.md (Item, Source, Recommended, ...)."""
    fields = {}
    for line in (text or "").splitlines():
        m = HEADER_FIELD.match(line.strip())
        if m:
            fields.setdefault(m["name"].strip(), m["value"].strip())
        elif line.startswith("## "):
            break
    return fields


def commits(git_dir, days):
    """[{sha, date, subject, trailers}] on main over the last `days`, newest first."""
    r = subprocess.run(["git", "-c", f"safe.directory={git_dir}", "--git-dir", git_dir, "log",
                        f"--since={days}.days", "--format=%H%x00%cs%x00%B%x1e", "main"],
                       capture_output=True, timeout=120, check=False)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode(errors="replace")[:300])
    out = []
    for record in r.stdout.decode("utf-8", errors="replace").split("\x1e"):
        if record.count("\x00") < 2:
            continue
        sha, date, body = record.strip("\n").split("\x00", 2)
        lines = body.strip().splitlines()
        out.append({"sha": sha[:12], "date": date, "subject": lines[0] if lines else "",
                    "trailers": [f"{m['name']}: {m['value'].strip()}" for m in TRAILER.finditer(body)]})
    return out


def priorities(text, count=8):
    """The roadmap's first deliverables not yet done, in its order, each with its id, sprint,
    tags and what it waits for; the lead reads the roadmap for the rest (skill product-roadmap)."""
    try:
        doc = json.loads(text or "")
    except ValueError:
        return []
    items = doc.get("deliverables", [])
    by_id = {d.get("id"): d for d in items}
    out = []
    for d in items:
        if d.get("status") not in ("planned", "in-progress"):
            continue
        waits = [x for x in d.get("dependsOn", []) if by_id.get(x, {}).get("status") != "done"]
        after = f" · after {', '.join(waits)}" if waits else ""
        sprint = f"sprint {d['sprint']}" if d.get("sprint") else "no sprint"
        out.append(f"{len(out) + 1}. {d.get('id')}: {d.get('title', '(no title)')} ({d.get('status')} · {sprint} · "
                   f"{d.get('nature', '?')} · {roadmap.needed_text(d)} · {d.get('difficulty', '?')}{after})")
        if len(out) >= count:
            break
    return out


def render(shared, git_dir, days, now_utc, published=None):
    out = ["# Backlog for the development lead", f"Built {now_utc:%Y-%m-%d %H:%M} UTC by backlog.py.", ""]

    out.append("## 1. The current recommendation")
    header = next_header(read_text(os.path.join(shared, NEXT_FILE)))
    out += ([f"- {k}: {v}" for k, v in header.items()] if header
            else ["- None yet (no reports/next/next.md)."])

    out += ["", f"## 2. The developer's commits on main, last {days} days (newest first)"]
    try:
        found = commits(git_dir, days)
        out += [f"- {c['sha']} {c['date']} {c['subject']}"
                + (f" [{'; '.join(c['trailers'])}]" if c["trailers"] else "") for c in found] or ["- None."]
    except (OSError, RuntimeError, subprocess.TimeoutExpired) as e:
        out.append(f"- Unknown: the history could not be read from {git_dir} ({e}).")

    working = os.path.join(shared, WORKING_ROADMAP)
    source = working if os.path.exists(working) else published
    out += ["", f"## 3. The roadmap's next deliverables, in its order (not yours to change; from {source})"]
    out += priorities(read_text(source) if source else None) or [
        "- None found (no roadmap, or no open deliverable in it): ask the product manager."]

    out += ["", "## 4. Open findings in the register"]
    groups = actions.group(daily_brief.read_register(shared), now_utc)
    for name, items in groups.items():
        out.append(f"**{name}** ({len(items)})")
        for e in items:
            route = e.get("route") or "—"
            out.append(f"{actions.line(e, now_utc)} · route {route}")
    if not any(groups.values()):
        out.append("- Nothing open.")
    return "\n".join(out) + "\n"


def main(argv, now_utc=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("shared")
    ap.add_argument("--reference", default="magi-v3")
    ap.add_argument("--reference-root", default=REFERENCE_ROOT)
    ap.add_argument("--days", type=int, default=14)
    a = ap.parse_args(argv)
    git_dir = os.path.join(a.reference_root, a.reference, "mirror.git")
    published = os.path.join(a.reference_root, a.reference, PUBLISHED_ROADMAP)
    sys.stdout.write(render(a.shared, git_dir, a.days, now_utc or dt.datetime.now(dt.timezone.utc),
                            published))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
