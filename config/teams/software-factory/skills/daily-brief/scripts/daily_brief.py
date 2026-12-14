#!/usr/bin/env python3
"""daily_brief.py — Software Factory's daily brief to the user, built from the mission's records.

    daily_brief.py <shared-dir> <workdir> [--tz America/New_York] [--at 18:00] [--to user]
                   [--reference-status <status.json>] [--force] [--dry-run]

Sends once per local day, on the first run at or after --at in --tz; any other run is silent.
Scheduled in UTC at the two hours that can be 18:00 in New York (`0 22,23 * * *`), it arrives at
18:00 New York time in summer and in winter.

Every line comes from a record, by code; no model writes any of it:
- next for the developer: copied from the header of the development lead's decision
  (`reports/next/next.md`), the one part a model wrote;
- the lead's order: the top of the development lead's line of open items, each with the reason
  it gave when placing it, and the verified items it has not placed yet (actions.py);
- recommended actions: every open register entry in one group, act now, later, discard? or
  register to correct (actions.py);
- major issues: new items of the register of work (`reports/register/events.jsonl`, replayed by
  `items.py`: `MD-` security, `CR-` code, `DC-` documentation, `QA-` journeys), and the blocking
  code-review findings and wrong documentation statements in each new report's `**Findings:**`
  line that the register does not hold yet;
- resolved: register items that reached `done` since the last brief;
- backlog: open register entries by area and severity with the oldest's age; the pipeline's leads waiting
  for appsec's verification and the alerts not yet triaged, by band, with the oldest's age
  (`status/alert-triage.json`); each reviewer's cursor against the reference copy; the citation
  gate's verdict on each new report, the rejections not corrected, and the findings withdrawn to
  pass it (`reports/gate/state.json`).

"Since the last brief" is a comparison with what the last brief saw (`$WORKDIR/daily-brief/
state.json`), not a date filter. The first brief, with no state, takes the last 24 hours.
"""
import argparse
import datetime as dt
import json
import os
import re
import sys
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..",
                                "findings-register", "scripts"))
import actions  # noqa: E402
import items  # noqa: E402

AREAS = ("security", "code-review", "docs")
SEVERITIES = ("CRITICAL", "HIGH", "MEDIUM", "LOW")
BANDS = ("critical", "high", "medium", "low")
MAJOR_TAGS = {"blocking", "wrong"}
STALE_HOURS = 3
REFERENCE_STATUS = "/var/lib/magi/reference/magi-v3/status.json"

FINDINGS_LINE = re.compile(r"^\*\*Findings:\*\*\s*(.*)$", re.IGNORECASE | re.MULTILINE)
FINDING = re.compile(r"^([A-Z]{2,4}-\d{2,4})\s*\(([^)]*)\)\s*(.*)$")


# ── reading the records ────────────────────────────────────────────────────


def read_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def read_text(path):
    try:
        with open(path, encoding="utf-8") as f:
            return f.read()
    except OSError:
        return ""


def is_resolved(status):
    return status == "done"


AREA_OF = {"MD": "Security", "CR": "Code", "DC": "Docs", "QA": "Journeys"}
REGISTER_DIR = os.path.join("reports", "register")


def area_of(entry_id):
    return AREA_OF.get(entry_id[:2], "Other")


def status_of(item):
    return f"closed ({item.get('reason', '?')})" if item["state"] == "closed" else item["state"]


def read_register(shared, problems=None):
    """Every finding of the register of work (items.py replays its event log) as the brief's
    entries: id, severity, status, title, found (the day it was verified), route. Log lines
    items.py refuses are appended to `problems` when a list is given."""
    found, refused = items.replay(os.path.join(shared, REGISTER_DIR))
    if problems is not None:
        problems += refused
    return [{"id": i["id"], "severity": i.get("severity", "?"), "status": status_of(i),
             "title": i.get("title", ""), "found": i.get("foundOn"), "route": i.get("route")}
            for i in sorted(found.values(), key=lambda i: i["id"]) if i.get("kind") == "finding"]


def read_line(shared):
    """The development lead's line of open items, in order (items.py), with the reason of each
    item's last placement as `why`."""
    found, _ = items.replay(os.path.join(shared, REGISTER_DIR))
    return [{**i, "why": items.place_reason(i)} for i in items.in_line(found)]


def is_closed_otherwise(status):
    return status.startswith("closed")


def parse_findings(text):
    """The report's `**Findings:**` line: `none`, or `ID (label[, blocking]) title; ...`.
    None when the report has no such line."""
    m = FINDINGS_LINE.search(text)
    if not m:
        return None
    body = m[1].strip()
    if body.lower().rstrip(".") in ("", "none"):
        return []
    out = []
    for part in (p.strip() for p in body.split(";")):
        if not part:
            continue
        f = FINDING.match(part)
        if f:
            tags = {t.strip().lower() for t in f[2].split(",") if t.strip()}
            out.append({"id": f[1], "tags": tags, "title": f[3].strip()})
        else:
            out.append({"id": None, "tags": set(), "title": part})
    return out


def list_reports(shared):
    out = []
    for area in AREAS:
        folder = os.path.join(shared, "reports", area)
        names = sorted(os.listdir(folder)) if os.path.isdir(folder) else []
        for name in names:
            path = os.path.join(folder, name)
            if not name.endswith(".md") or name == "register.md" or not os.path.isfile(path):
                continue
            text = read_text(path)
            title = next((ln[2:].strip() for ln in text.splitlines() if ln.startswith("# ")), name)
            out.append({"rel": f"{area}/{name}", "area": area, "title": title,
                        "mtime": os.path.getmtime(path), "findings": parse_findings(text)})
    return out


# ── what changed since the last brief ──────────────────────────────────────


def changes(register, reports, prev, now_utc):
    """New and resolved register entries and new reports, against the last brief's state;
    without one, the last 24 hours."""
    since = now_utc - dt.timedelta(days=1)
    if prev:
        seen = prev.get("register", {})
        new = [e for e in register if e["id"] not in seen]
        resolved = [e for e in register if is_resolved(e["status"])
                    and e["id"] in seen and not is_resolved(seen[e["id"]])]
        closed = [e for e in register if is_closed_otherwise(e["status"]) and e["id"] in seen
                  and not is_closed_otherwise(seen[e["id"]]) and not is_resolved(seen[e["id"]])]
        known = set(prev.get("reports", []))
        fresh = [r for r in reports if r["rel"] not in known]
    else:
        new = [e for e in register if e["found"] and e["found"] >= since.date().isoformat()]
        resolved, closed = [], []
        fresh = [r for r in reports if r["mtime"] >= since.timestamp()]
    return new, resolved, closed, fresh


def next_state(register, reports, local_date, now_utc):
    return {"lastSentDate": local_date, "lastSentAt": iso(now_utc),
            "register": {e["id"]: e["status"] for e in register},
            "reports": sorted(r["rel"] for r in reports)}


# ── rendering ──────────────────────────────────────────────────────────────


def iso(t):
    return t.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso(s):
    if not s:
        return None
    try:
        return dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None


def age(since, now_utc):
    """`5 h`, `36 h`, `4 days`; since is an ISO time or a YYYY-MM-DD date."""
    t = parse_iso(since) if since and "T" in since else (
        dt.datetime.fromisoformat(f"{since}T00:00:00+00:00") if since else None)
    if t is None:
        return "age unknown"
    hours = max(0.0, (now_utc - t).total_seconds() / 3600)
    return f"{hours:.0f} h" if hours < 48 else f"{hours / 24:.0f} days"


def ordered(keys, order):
    return sorted(keys, key=lambda k: (order.index(k) if k in order else len(order), k))


REJECTED_NOTE = " — *rejected by the citation gate*"


def major_section(new, fresh, gate, known_ids=frozenset()):
    lines, minor = [], {}
    rank = {s: i for i, s in enumerate(SEVERITIES)}
    for e in sorted(new, key=lambda e: rank.get(e["severity"], len(rank))):
        rel = f"register/{e['id']}"
        note = REJECTED_NOTE if gate.get(rel, {}).get("status") == "rejected" else ""
        lines.append(f"- **{area_of(e['id'])}** {e['id']} · {e['severity']} · {e['status']} — "
                     f"{e['title']} (`items.py show {e['id']}`){note}")
    for r in fresh:
        if r["area"] == "security":
            continue
        status = gate.get(r["rel"], {}).get("status")
        note = REJECTED_NOTE if status == "rejected" else ""
        for f in r["findings"] or []:
            if f["id"] in known_ids:  # the register's entry speaks for it
                continue
            if f["tags"] & MAJOR_TAGS:
                label = ", ".join(sorted(f["tags"]))
                lines.append(f"- **{'Code review' if r['area'] == 'code-review' else 'Docs'}** "
                             f"{f['id'] or ''} ({label}) {f['title']} (`reports/{r['rel']}`){note}")
            else:
                key = r["area"]
                minor[key] = minor.get(key, 0) + 1
    if not lines:
        lines.append("- None.")
    if minor:
        lines.append("- Other new findings: " + ", ".join(
            f"{n} in {area} reports" for area, n in sorted(minor.items())) + " (not blocking).")
    return lines


def resolved_section(resolved, closed, first):
    if first:
        return ["- First brief: resolutions are counted from tomorrow, against today's register."]
    lines = [f"- {e['id']} · {e['severity']} — {e['title']} ({e['status']})" for e in resolved]
    if not lines:
        lines.append("- None.")
    if closed:
        lines.append("- Also closed: " + ", ".join(
            f"{e['id']} ({e['status'].removeprefix('closed (').removesuffix(')')})" for e in closed))
    return lines


def open_findings_line(register, now_utc):
    open_ = [e for e in register if not is_resolved(e["status"]) and not is_closed_otherwise(e["status"])]
    if not open_:
        return "**Open findings** (register): none."
    areas = []
    for area in ordered({area_of(e["id"]) for e in open_}, list(AREA_OF.values())):
        in_area = [e for e in open_ if area_of(e["id"]) == area]
        parts = []
        for sev in ordered({e["severity"] for e in in_area}, SEVERITIES):
            group = [e for e in in_area if e["severity"] == sev]
            oldest = min((e["found"] for e in group if e["found"]), default=None)
            parts.append(f"{sev} {len(group)} (oldest {age(oldest, now_utc)})")
        areas.append(f"{area.lower()}: " + ", ".join(parts))
    return f"**Open findings** (register, {len(open_)}): " + "; ".join(areas) + "."


def gate_lines(gate, prev_withdrawn):
    """Rejections left uncorrected (a day old, or rejected twice), and findings newly recorded as
    withdrawn: a finding removed to pass the gate is named, not lost."""
    lines = []
    stuck = sorted(k for k, r in gate.items() if r.get("status") == "rejected"
                   and (r.get("escalated") or r.get("rejections", 1) >= 2))
    if stuck:
        lines.append(f"**Rejected and not corrected:** {len(stuck)}: " + ", ".join(
            f"`{k}` ({gate[k].get('author', '?')}, since "
            f"{gate[k].get('first_rejected_at') or gate[k].get('gated_at', '?')})"
            for k in stuck[:5]) + (f", and {len(stuck) - 5} more" if len(stuck) > 5 else "") + ".")
    fresh = sorted({i for r in gate.values() for i in r.get("withdrawn", [])} - set(prev_withdrawn))
    if fresh:
        lines.append("**Withdrawn to pass the gate** (read them in the rejected version): "
                     + ", ".join(fresh) + ".")
    return lines


def all_withdrawn(gate):
    return sorted({i for r in gate.values() for i in r.get("withdrawn", [])})


def band_parts(by_band, oldest_of, now_utc):
    return ", ".join(
        f"{b} {n}" + (f" (oldest {age(oldest_of(b), now_utc)})" if oldest_of(b) else "")
        for b, n in ((b, by_band[b]) for b in ordered(by_band, BANDS)))


# What each review queue's status is called in the brief: (the job, its reviewer, its items, what
# is done to them).
ALERT_TRIAGE = ("Alert triage", "appsec", "Alerts and guards", "triaged")
CODE_QUEUE = ("Code review", "the code reviewer", "Changed pieces of code", "reviewed")


def triage_lines(status, now_utc, names=ALERT_TRIAGE):
    job, who, what, done = names
    if not status:
        return [f"**{job}:** no status published yet (it appears after the next {job.lower()} run)."]
    lines = []
    waiting = status.get("awaitingVerification", {})
    wb = {b: v["count"] for b, v in waiting.get("byBand", {}).items()}
    lines.append(f"**Leads awaiting {who}'s verification:** " + (
        f"{waiting.get('count', 0)}: " + band_parts(
            wb, lambda b: waiting["byBand"][b].get("oldestSince"), now_utc) + "."
        if waiting.get("count") else "none."))
    b = status.get("backlog", {})
    oldest = b.get("oldestByBand", {})
    left = b.get("left", 0)
    text = f"**{what} not yet {done}:** {left}"
    if left:
        text += ": " + band_parts(b.get("byBand", {}), lambda band: oldest.get(band), now_utc)
        if not oldest and b.get("oldestWaitingSince"):
            text += f"; oldest {age(b['oldestWaitingSince'], now_utc)}"
    text += (f". Set aside {b.get('setAside', 0)}, over budget {b.get('overBudget', 0)}."
             f" {job} spend today ${b.get('spentTodayUsd', 0):.2f}"
             + (f" of ${b['dayBudgetUsd']:.2f}" if b.get("dayBudgetUsd") else "") + ".")
    lines.append(text)
    deps = (status.get("dependencies") or {}).get("counts")
    if deps:
        sev = deps.get("productionBySeverity", {})
        lines.append(
            f"**Dependency alerts:** {deps.get('open', 0)} open: {deps.get('production', 0)} in production"
            + (" (" + ", ".join(f"{s} {n}" for s, n in sev.items()) + ")" if sev else "")
            + (f", {deps['productionWithoutFix']} with no fix released" if deps.get("productionWithoutFix") else "")
            + f"; {deps.get('developmentOnly', 0)} development only"
            + (f"; {deps['staleEntry']} only in a stale lockfile entry" if deps.get("staleEntry") else "")
            + (f"; {deps['noVulnerableCopy']} with no vulnerable copy installed" if deps.get("noVulnerableCopy") else "")
            + ". Checked against the lockfile by code; whether MAGI reaches the vulnerable code is not "
              "assessed, so a production alert counts as applicable until upgraded.")
    image = (status.get("dependencies") or {}).get("image")
    if image and image.get("open"):
        lines.append(
            f"**Image packages:** {image['open']} alert(s) on files the image adds, not in the "
            f"repository; {image.get('withFix', 0)} with a fixed version. Listed by code with "
            "where each comes from and what fixes it; not investigated.")
    written = parse_iso(status.get("writtenAt"))
    if written is None or (now_utc - written).total_seconds() > STALE_HOURS * 3600:
        lines.append(f"*{job} status last published {status.get('writtenAt') or 'never'}: "
                     f"no {job.lower()} run has published since.*")
    return lines


def reviewers_line(cursors, reference, now_utc):
    head = (reference or {}).get("commit") or ""
    parts = []
    for agent in sorted(cursors):
        c = cursors[agent] or {}
        commit = (c.get("commit") or "")[:7]
        if commit and head.startswith(commit):
            parts.append(f"{agent} up to date")
        else:
            parts.append(f"{agent} at {commit or '?'}, last moved {age(c.get('at'), now_utc)} ago")
    if not parts:
        return "**Reviews:** no review cursor recorded."
    return f"**Reviews against main** ({head[:7] or 'reference copy unknown'}): " + "; ".join(parts) + "."


def reports_lines(fresh, gate):
    if not fresh:
        return ["**New reports:** none."]
    verdict = {"accepted": 0, "rejected": 0, "not yet checked": 0}
    rows = []
    for r in sorted(fresh, key=lambda r: r["rel"]):
        g = gate.get(r["rel"], {})
        status = g.get("status") or "not yet checked"
        verdict[status] = verdict.get(status, 0) + 1
        extra = f", {g.get('not_found')} references not found" if status == "rejected" else ""
        count = ("findings in the register" if r["area"] == "security"
                 else "no Findings line" if r["findings"] is None
                 else f"{len(r['findings'])} finding(s)")
        rows.append(f"  - `{r['rel']}` — {r['title']} ({status}{extra}; {count})")
    head = (f"**New reports:** {len(fresh)}; citation gate: " +
            ", ".join(f"{n} {k}" for k, n in verdict.items() if n) + ".")
    return [head, *rows]


def build(inputs, prev, now_utc, tz):
    register, reports = inputs["register"], inputs["reports"]
    new, resolved, closed, fresh = changes(register, reports, prev, now_utc)
    gate = inputs["gate"]
    major = major_section(new, fresh, gate, frozenset(e["id"] for e in register))
    local = now_utc.astimezone(tz)
    since = parse_iso((prev or {}).get("lastSentAt"))
    since_text = (f"since the last brief ({since.astimezone(tz):%a %d %b %H:%M})" if since
                  else "the last 24 hours (first brief)")
    n_major = sum(1 for ln in major if ln.startswith("- **"))
    body = [f"**Software Factory — {local:%A %d %B %Y, %H:%M} {tz.key}** · {since_text}", "",
            "## Next for the developer", *actions.next_lines(inputs.get("next")), "",
            "## The lead's order", *actions.order_lines(inputs.get("line", []), now_utc), "",
            "## Recommended actions", *actions.section(register, now_utc, inputs.get("registerProblems", [])), "",
            "## Major issues discovered", *major, "",
            "## Verified resolved", *resolved_section(resolved, closed, prev is None), "",
            "## Backlog", open_findings_line(register, now_utc), "",
            *[x for ln in triage_lines(inputs["triage"], now_utc) for x in (ln, "")],
            *[x for ln in triage_lines(inputs.get("codeQueue"), now_utc, CODE_QUEUE)
              for x in (ln, "")],
            reviewers_line(inputs["cursors"], inputs["reference"], now_utc), "",
            *reports_lines(fresh, gate), "",
            *[x for ln in gate_lines(gate, (prev or {}).get("withdrawn", [])) for x in (ln, "")],
            "*Built by code from the register, the reports, the triage status, the review cursors "
            "and the citation gate (skill daily-brief); no model wrote it, except the development "
            "lead's words copied under Next.*"]
    subject = (f"Software Factory daily brief, {local:%d %b}: {n_major} major issue(s), "
               f"{len(resolved)} verified resolved")
    state = next_state(register, reports, local.date().isoformat(), now_utc)
    state["withdrawn"] = all_withdrawn(gate)
    return subject, "\n".join(body), state


def gather(shared, reference_status):
    problems = []
    return {
        "register": read_register(shared, problems),
        "registerProblems": problems,
        "line": read_line(shared),
        "next": read_text(os.path.join(shared, "reports", "next", "next.md")),
        "reports": list_reports(shared),
        "gate": read_json(os.path.join(shared, "reports", "gate", "state.json"), {}).get("reports", {}),
        "triage": read_json(os.path.join(shared, "status", "alert-triage.json"), None),
        "codeQueue": read_json(os.path.join(shared, "status", "code-queue.json"), None),
        "cursors": read_json(os.path.join(shared, "reports", "review-cursor.json"), {}),
        "reference": read_json(reference_status, None),
    }


# ── running it ─────────────────────────────────────────────────────────────


def due(now_utc, tz, at, prev):
    """(send?, why not)."""
    local = now_utc.astimezone(tz)
    hh, mm = (int(x) for x in at.split(":"))
    if (local.hour, local.minute) < (hh, mm):
        return False, f"before {at} {tz.key} ({local:%H:%M})"
    if (prev or {}).get("lastSentDate") == local.date().isoformat():
        return False, f"already sent on {local.date()}"
    return True, ""


def save_state(path, state):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = f"{path}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=1)
        f.write("\n")
    os.replace(tmp, path)


def main(argv, now_utc=None, post=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("shared")
    ap.add_argument("workdir")
    ap.add_argument("--tz", default="America/New_York")
    ap.add_argument("--at", default="18:00")
    ap.add_argument("--to", default="user")
    ap.add_argument("--reference-status", default=REFERENCE_STATUS)
    ap.add_argument("--force", action="store_true", help="send now, whatever the time")
    ap.add_argument("--dry-run", action="store_true", help="print the brief; send and save nothing")
    a = ap.parse_args(argv)
    if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", a.at):
        ap.error("--at must be HH:MM")
    tz = ZoneInfo(a.tz)
    now_utc = now_utc or dt.datetime.now(dt.timezone.utc)
    state_path = os.path.join(a.workdir, "daily-brief", "state.json")
    prev = read_json(state_path, None)
    ok, why = due(now_utc, tz, a.at, prev)
    if not (ok or a.force or a.dry_run):
        print(json.dumps({"sent": False, "why": why}))
        return 0
    subject, body, state = build(gather(a.shared, a.reference_status), prev, now_utc, tz)
    if a.dry_run:
        print(subject, body, sep="\n\n")
        return 0
    if post is None:
        here = os.path.dirname(os.path.abspath(__file__))
        sys.path.insert(0, os.path.join(here, "..", "..", "..", "_platform", "run-background", "scripts"))
        import magi_tool  # noqa: E402 — only when run as a real job

        post = magi_tool.post_message
    post(a.to, subject, body)
    save_state(state_path, state)
    print(json.dumps({"sent": True, "to": a.to, "subject": subject}))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
