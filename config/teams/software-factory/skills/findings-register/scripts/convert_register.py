#!/usr/bin/env python3
"""convert_register.py — today's Markdown register entries as events of the register of work.

    convert_register.py <register-dir> [--write]

Reads every `<ID>.md` entry (`### ID · SEVERITY · status — title`, then `- **Field:** value`
lines and any prose), and prints the events that recreate it: an `open` event carrying its
fields, then the moves its status implies (`fixed, verified`: fix and confirm; `false positive`,
`accepted risk`, `duplicate`, `withdrawn`: close with that reason; any other status stays
verified, with a note naming the old status). Each converted item is compared with its entry:
same owner, severity, open or ended. With --write (the log must not exist yet), appends them
through items.py's checks and moves the Markdown files to `archive-md/`, where nothing reads
them. The dismissed lists (`dismissed-<agent>.md`) record leads, not findings, and stay.
"""
import argparse
import os
import re
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import items  # noqa: E402

ENTRY_FILE = re.compile(r"^(?P<id>[A-Z]{2}-\d{3,})\.md$")
HEADING = re.compile(r"^###\s+(?P<id>[A-Z]{2}-\d{3,})\s*·\s*(?P<sev>[A-Z]+)\s*·\s*(?P<status>.+?)\s+—\s+(?P<title>.+?)\s*$")
FIELD = re.compile(r"^-\s+\*\*(?P<name>[^*]+?):\*\*\s*(?P<value>.*)$")
DATE = re.compile(r"\b(20\d\d-\d\d-\d\d)\b")
KNOWN = {"Owner", "Area", "Route", "Where", "Found", "Path", "Verified", "Fix proposed", "Official",
         "History"}
LIMIT = {"title": 300, "found": 1000, "path": 8000, "verified": 4000, "fixProposed": 4000,
         "note": 4000}
AREA_BY_PREFIX = {"MD": "security", "CR": "code", "DC": "documentation", "QA": "journeys"}
ENDS = {"fixed, verified": None, "false positive": "mistake", "accepted risk": "accepted risk",
        "duplicate": "duplicate", "withdrawn": "withdrawn"}


def clip(text, field, source):
    limit = LIMIT[field]
    if len(text) <= limit:
        return text
    tail = f" … (cut; the whole entry is in archive-md/{source})"
    return text[: limit - len(tail)] + tail


def parse(text):
    """The entry's heading, its named fields, and the rest of its prose."""
    lines = text.splitlines()
    head = next((HEADING.match(line) for line in lines if HEADING.match(line)), None)
    if not head:
        return None
    fields, extra, prose = {}, [], []
    for line in lines:
        if HEADING.match(line):
            continue
        m = FIELD.match(line)
        if m and m["name"] in KNOWN and m["name"] not in fields:
            fields[m["name"]] = m["value"].strip()
        elif m:
            extra.append(f"{m['name']}: {m['value'].strip()}")
        elif line.strip():
            prose.append(line.rstrip())
    return {"id": head["id"], "severity": head["sev"], "status": head["status"].strip(),
            "title": head["title"].strip(), "fields": fields, "extra": extra, "prose": prose}


def day(text, fallback):
    d = DATE.search(text or "")
    return d[1] if d else fallback


def events_for(entry, source, agents):
    f, iid = entry["fields"], entry["id"]
    owner = f.get("Owner") or items.POLICY["owners"][iid[:2]]
    found_day = day(f.get("Found"), day(f.get("History"), "2026-11-01"))
    history_days = DATE.findall(f.get("History", ""))
    last_day = max(history_days) if history_days else found_day
    open_ev = {"at": f"{found_day}T00:00:00Z", "by": owner, "id": iid, "move": "open",
               "kind": "finding", "title": clip(entry["title"], "title", source), "owner": owner,
               "area": f.get("Area", "").lower() or AREA_BY_PREFIX.get(iid[:2]),
               "severity": entry["severity"],
               "foundOn": found_day}
    route = (f.get("Route") or "").strip()
    route_id = route.split()[0] if route and route != "—" else ""
    if route_id in agents:
        open_ev["route"] = route_id
    if f.get("Where"):
        open_ev["where"] = [clip(f["Where"], "found", source)[:400]]
    if f.get("Found"):
        open_ev["found"] = clip(f["Found"], "found", source)
    path = "\n\n".join(x for x in [f.get("Path", ""), "\n".join(entry["prose"])] if x)
    if path:
        open_ev["path"] = clip(path, "path", source)
    verified = "\n".join(x for x in [f.get("Verified", "")] + entry["extra"] if x)
    if route and route_id not in agents and route != "—":
        verified = f"{verified}\nRoute: {route}".strip()
    if verified:
        open_ev["verified"] = clip(verified, "verified", source)
    if f.get("Fix proposed") and f["Fix proposed"] != "—":
        open_ev["fixProposed"] = clip(f["Fix proposed"], "fixProposed", source)
    aliases = sorted(set(re.findall(r"\bF-\d{3,}\b", f.get("Official", ""))
                         + re.findall(r"\bcs-\d+\b", f.get("Found", "") + " " + "\n".join(entry["prose"]))))
    if aliases:
        open_ev["aliases"] = aliases[:10]
    open_ev["note"] = clip(f"Converted from reports/register/{source}; its status was "
                           f"'{entry['status']}'. History: {f.get('History', '—')}", "note", source)
    open_ev = {k: v for k, v in open_ev.items() if v}
    out = [open_ev]
    status = entry["status"].lower()
    end = next((k for k in ENDS if status.startswith(k)), None)
    at = f"{last_day}T00:00:01Z"
    if end == "fixed, verified":
        out.append({"at": at, "by": owner, "id": iid, "move": "fix",
                    "ref": "converted: see the history", "note": "Fixed before the register's conversion."})
        out.append({"at": at, "by": owner, "id": iid, "move": "confirm",
                    "note": "Verified before the register's conversion; see the history."})
    elif end:
        ev = {"at": at, "by": owner, "id": iid, "move": "close", "reason": ENDS[end],
              "note": clip(f"{entry['status']} before the register's conversion; see the history.", "note", source)}
        if ENDS[end] in items.POLICY["closeNeedsRef"]:
            ev["ref"] = (re.findall(r"\b(?:[A-Z]{2}-\d{3,}|F-\d{3,})\b", entry["status"]) or ["converted: see the history"])[0]
        out.append(ev)
    return out


def convert(register_dir, agents):
    """(events, [(id, problem)]) for every entry file of the register."""
    events, problems = [], []
    for name in sorted(os.listdir(register_dir)):
        m = ENTRY_FILE.match(name)
        if not m:
            continue
        with open(os.path.join(register_dir, name), encoding="utf-8") as fh:
            entry = parse(fh.read())
        if not entry:
            problems.append((m["id"], "no `### ID · SEVERITY · status — title` heading"))
            continue
        events += events_for(entry, name, agents)
    return events, problems


def compare(register_dir, replayed):
    """Every entry's owner, severity and whether it is open, against its converted item."""
    out = []
    for name in sorted(os.listdir(register_dir)):
        m = ENTRY_FILE.match(name)
        if not m:
            continue
        with open(os.path.join(register_dir, name), encoding="utf-8") as fh:
            entry = parse(fh.read())
        item = replayed.get(m["id"])
        if not entry or not item:
            out.append(f"{m['id']}: not converted")
            continue
        ended = any(entry["status"].lower().startswith(k) for k in ENDS)
        if item.get("owner") != entry["fields"].get("Owner", item.get("owner")):
            out.append(f"{m['id']}: owner differs")
        if item.get("severity") != entry["severity"]:
            out.append(f"{m['id']}: severity differs")
        if (item["state"] in ("done", "closed")) != ended:
            out.append(f"{m['id']}: open/ended differs ({entry['status']} → {item['state']})")
    return out


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("register")
    ap.add_argument("--agents", default="appsec,code-reviewer,documenter,qa-lead,dev-lead,product-manager,mission-copilot")
    ap.add_argument("--write", action="store_true")
    a = ap.parse_args(argv)
    agents = set(a.agents.split(","))
    events, problems = convert(a.register, agents)
    for iid, p in problems:
        print(f"{iid}: {p}", file=sys.stderr)
    if not a.write:
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            for ev in events:
                problems += [(ev["id"], p) for p in items.append(tmp, ev)]
            replayed, _ = items.replay(tmp)
        diffs = compare(a.register, replayed)
        states = {}
        for i in replayed.values():
            states[i["state"]] = states.get(i["state"], 0) + 1
        print(f"dry run: {len(events)} events for {len(replayed)} items; states {states}; "
              f"{len(problems)} refused; {len(diffs)} differences")
        for p in problems:
            print(f"  refused {p[0]}: {p[1]}")
        for d in diffs:
            print(f"  {d}")
        return 1 if problems or diffs else 0
    if os.path.exists(os.path.join(a.register, items.LOG)):
        print("the event log already exists: refusing to convert twice", file=sys.stderr)
        return 1
    for ev in events:
        refused = items.append(a.register, ev)
        if refused:
            print(f"{ev['id']}: {'; '.join(refused)}", file=sys.stderr)
            return 1
    archive = os.path.join(a.register, "archive-md")
    os.makedirs(archive, exist_ok=True)
    for name in os.listdir(a.register):
        if ENTRY_FILE.match(name):
            shutil.move(os.path.join(a.register, name), os.path.join(archive, name))
    print(f"converted: {len(events)} events; Markdown entries moved to {archive}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
