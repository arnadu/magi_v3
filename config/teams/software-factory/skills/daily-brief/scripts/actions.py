"""actions.py — the register read as one list of recommended actions for the sponsor, by code.

Every open entry of the findings register lands in exactly one group:
- **Act now**: CRITICAL or HIGH, or a security finding (an `MD-` entry, or one routed to appsec)
  of MEDIUM or above;
- **Later**: the other open entries, newest last;
- **Discard?**: LOW entries open DISCARD_AFTER_DAYS or more, which the sponsor may close as not
  worth fixing (or keep, by saying so);
- **Register to correct**: entries whose title line does not read as
  `### <ID> · <SEVERITY> · <status> — <title>`, or whose status is not one of the life-cycle's,
  so their severity or status cannot be trusted.

An entry is open unless its status is an end state (fixed, verified; false positive; accepted
risk; duplicate; withdrawn). The sponsor decides by telling the developer (Claude Code), who
acts and answers the entry's owner by mail; nothing here changes the register.
"""
import datetime as dt
import re

SEVERITIES = ("CRITICAL", "HIGH", "MEDIUM", "LOW")
END_STATES = ("fixed, verified", "fixed verified", "false positive", "accepted risk",
              "duplicate", "withdrawn")
# The life-cycle's open statuses (skill findings-register); `imported` and `open` are the
# official tracker's, carried over by appsec.
OPEN_STATES = ("new", "reported", "accepted", "fix proposed", "imported", "open")
DISCARD_AFTER_DAYS = 30
SHOWN_PER_GROUP = 10

ENTRY_HEADING = re.compile(r"^###\s+((?:MD|CR|DC|QA)-\d{3})\s*·\s*(.+?)\s+—\s+(.+?)\s*$")


def parse_heading(line):
    """{id, severity, status, title, malformed} for a title line, or None if it is not one.
    The well-formed line is `### <ID> · <SEVERITY> · <status> — <title>`; any other shape is
    kept, with the severity found anywhere in it, and marked malformed."""
    m = ENTRY_HEADING.match(line)
    if not m:
        return None
    parts = [p.strip() for p in m[2].split("·")]
    well_formed = (len(parts) == 2 and parts[0].upper() in SEVERITIES
                   and parts[1].lower().startswith(OPEN_STATES + END_STATES))
    severity = next((p.upper() for p in parts if p.upper() in SEVERITIES), "?")
    status = parts[1] if well_formed else " · ".join(p for p in parts if p.upper() != severity)
    return {"id": m[1], "severity": severity, "status": status, "title": m[3],
            "malformed": not well_formed}


def is_open(entry):
    s = entry["status"].lower()
    return not any(s.startswith(end) for end in END_STATES)


def is_security(entry):
    return entry["id"].startswith("MD-") or (entry.get("route") or "").lower().startswith("appsec")


def _days(found, now_utc):
    if not found:
        return None
    return (now_utc - dt.datetime.fromisoformat(f"{found}T00:00:00+00:00")).days


def group(entries, now_utc):
    """{group name: [entries]} for the open entries, each in one group."""
    groups = {"Act now": [], "Later": [], "Discard?": [], "Register to correct": []}
    for e in entries:
        if e.get("malformed"):
            groups["Register to correct"].append(e)
            continue
        if not is_open(e):
            continue
        sev = e["severity"]
        days = _days(e.get("found"), now_utc)
        if sev in ("CRITICAL", "HIGH") or (is_security(e) and sev == "MEDIUM"):
            groups["Act now"].append(e)
        elif sev == "LOW" and days is not None and days >= DISCARD_AFTER_DAYS:
            groups["Discard?"].append(e)
        else:
            groups["Later"].append(e)
    rank = {s: i for i, s in enumerate(SEVERITIES)}
    for name, items in groups.items():
        items.sort(key=lambda e: (rank.get(e["severity"], len(rank)), e.get("found") or "", e["id"]))
    return groups


def line(e, now_utc):
    days = _days(e.get("found"), now_utc)
    age = "age unknown" if days is None else f"{days} d"
    what = (f"title line unreadable ({e['status']})" if e.get("malformed") else e["status"])
    return f"- {e['id']} · {e['severity']} · {what} · {age} — {e['title']} (`reports/register/{e['id']}.md`)"


def section(entries, now_utc):
    """The brief's "Recommended actions" lines."""
    groups = group(entries, now_utc)
    if not any(groups.values()):
        return ["- Nothing open in the register."]
    out = ["Tell the developer (Claude Code) what to do with each: fix now, later, discard, or "
           "keep; nothing is closed without your word or a verified fix."]
    for name, items in groups.items():
        if not items:
            continue
        out.append(f"**{name}** ({len(items)})")
        out += [line(e, now_utc) for e in items[:SHOWN_PER_GROUP]]
        if len(items) > SHOWN_PER_GROUP:
            out.append(f"- and {len(items) - SHOWN_PER_GROUP} more.")
    return out


NEXT_FIELDS = ("Item", "Id", "Why now", "Done when", "Recommended")


def next_lines(text):
    """The brief's "Next for the developer" lines, from the header of the development lead's
    reports/next/next.md (skill next-item); the decision itself is the lead's, not code's."""
    fields = {}
    for raw in (text or "").splitlines():
        ln = raw.strip()
        if ln.startswith("## "):
            break
        for name in NEXT_FIELDS:
            if ln.startswith(f"**{name}:**"):
                fields.setdefault(name, ln.split(":**", 1)[1].strip())
    if "Item" not in fields:
        return ["- No recommendation from the development lead yet (`reports/next/next.md`)."]
    return [f"- **{name}:** {fields[name]}" for name in NEXT_FIELDS if name in fields] + [
        "- The reasoning and what was weighed against it: `reports/next/next.md`."]
