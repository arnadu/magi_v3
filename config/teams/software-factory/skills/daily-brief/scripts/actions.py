"""actions.py — the register read as one list of recommended actions for the sponsor, by code.

Every open item of the register of work (the findings-register skill's items.py replays its
event log) lands in exactly one group:
- **Past its deadline**: open longer than its severity allows (ADR-0043: CRITICAL 7 days, HIGH 30,
  MEDIUM 90, LOW 180, from the day it was verified); only the sponsor moves a deadline;
- **Act now**: CRITICAL or HIGH, or a security finding (an `MD-` item, or one routed to appsec)
  of MEDIUM or above;
- **Later**: the other open items.

An item is open until it is done (its fix verified) or closed with a reason (a mistake, no longer
a finding, a duplicate, an accepted risk, withdrawn): no finding is set aside as not worth fixing
(the sponsor, 2026-12-07). The sponsor decides by telling the developer (Claude Code), who acts
and answers the item's owner by mail; nothing here changes the register.
"""
import datetime as dt

SEVERITIES = ("CRITICAL", "HIGH", "MEDIUM", "LOW")
DEADLINE_DAYS = {"CRITICAL": 7, "HIGH": 30, "MEDIUM": 90, "LOW": 180}
OPEN_STATES = ("verified", "placed", "in progress", "fixed")
SHOWN_PER_GROUP = 10


def is_open(entry):
    return entry["status"] in OPEN_STATES


def is_security(entry):
    return entry["id"].startswith("MD-") or (entry.get("route") or "").lower().startswith("appsec")


def _days(found, now_utc):
    if not found:
        return None
    return (now_utc - dt.datetime.fromisoformat(f"{found}T00:00:00+00:00")).days


def due(entry):
    """The day an open item must be fixed by, from its severity and the day it was verified."""
    days = DEADLINE_DAYS.get(entry["severity"])
    if not entry.get("found") or days is None:
        return None
    return (dt.date.fromisoformat(entry["found"]) + dt.timedelta(days=days)).isoformat()


def group(entries, now_utc):
    """{group name: [entries]} for the open entries, each in one group."""
    groups = {"Past its deadline": [], "Act now": [], "Later": []}
    today = now_utc.date().isoformat()
    for e in entries:
        if not is_open(e):
            continue
        sev = e["severity"]
        if (due(e) or "9999") < today:
            groups["Past its deadline"].append(e)
        elif sev in ("CRITICAL", "HIGH") or (is_security(e) and sev == "MEDIUM"):
            groups["Act now"].append(e)
        else:
            groups["Later"].append(e)
    rank = {s: i for i, s in enumerate(SEVERITIES)}
    for items in groups.values():
        items.sort(key=lambda e: (rank.get(e["severity"], len(rank)), e.get("found") or "", e["id"]))
    return groups


def line(e, now_utc):
    days = _days(e.get("found"), now_utc)
    age = "age unknown" if days is None else f"{days} d"
    deadline = f" · due {due(e)}" if due(e) else ""
    return f"- {e['id']} · {e['severity']} · {e['status']} · {age}{deadline} — {e['title']} (`items.py show {e['id']}`)"


def section(entries, now_utc, problems=()):
    """The brief's "Recommended actions" lines; `problems` are log lines items.py refused."""
    groups = group(entries, now_utc)
    out = []
    if problems:
        out.append(f"**The register's log has {len(problems)} line(s) items.py refuses** (written "
                   f"around it): `items.py <register> check` lists them; the first: {problems[0]}")
    if not any(groups.values()):
        return out + ["- Nothing open in the register."]
    out.append("Tell the developer (Claude Code) what to do with each: fix now, later, or keep; "
               "nothing is closed without a verified fix, a shown mistake, or your word.")
    for name, items in groups.items():
        if not items:
            continue
        out.append(f"**{name}** ({len(items)})")
        out += [line(e, now_utc) for e in items[:SHOWN_PER_GROUP]]
        if len(items) > SHOWN_PER_GROUP:
            out.append(f"- and {len(items) - SHOWN_PER_GROUP} more.")
    return out


SHOWN_IN_LINE = 10


def order_lines(line, now_utc):
    """The brief's "The lead's order" lines: the top of the development lead's line of open items
    (items.py `in_line`: in progress, then placed by rank, then not placed yet), each with the
    reason the lead gave when it placed it, then the items still waiting to be placed."""
    placed = [i for i in line if i["state"] in ("placed", "in progress")]
    waiting = [i for i in line if i["state"] == "verified"]
    if not placed and not waiting:
        return ["- Nothing open in the register."]
    out = []
    if not placed:
        out.append("- The lead has placed nothing yet.")
    for n, i in enumerate(placed[:SHOWN_IN_LINE], 1):
        why = f" — why here: {i['why']}" if i.get("why") else ""
        out.append(f"{n}. {i['id']} · {i.get('severity', '?')} · {i['state']} — {i.get('title', '')}{why}")
    if len(placed) > SHOWN_IN_LINE:
        out.append(f"- and {len(placed) - SHOWN_IN_LINE} more placed (`items.py <register> list --open`).")
    if waiting:
        late = [i for i in waiting if (_days(i.get("foundOn"), now_utc) or 0) >= 1]
        out.append(f"**Waiting to be placed** ({len(waiting)}, {len(late)} for more than a day; "
                   "the lead places each verified item within a day)")
        out += [f"- {i['id']} · {i.get('severity', '?')} · verified {i.get('foundOn') or '?'} — "
                f"{i.get('title', '')}" for i in waiting[:SHOWN_IN_LINE]]
        if len(waiting) > SHOWN_IN_LINE:
            out.append(f"- and {len(waiting) - SHOWN_IN_LINE} more.")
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
