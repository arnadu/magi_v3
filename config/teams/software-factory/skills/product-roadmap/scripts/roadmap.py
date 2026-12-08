#!/usr/bin/env python3
"""roadmap.py — check and render MAGI's roadmap (skill product-roadmap).

    roadmap.py check <roadmap.json> [--root <repository>] [--open-issues <file>]
    roadmap.py render <roadmap.json>
    roadmap.py next <roadmap.json> [--count N]

`check` validates the file:
- missions and their journeys (numbered steps, each works, pain or missing);
- sprints, and deliverables in one order: the sprints' deliverables first, sprint by sprint;
- each deliverable's tags, rationale, check, and the journey steps it fixes (or what else asks
  for it); a bug fix states the harm so far; nothing is ordered before what it depends on;
- every painful or missing journey step has a deliverable that fixes it;
- every issue has one row, placed in a deliverable, left to the lead, or fixed and to close.

With --root, every document a deliverable cites must exist in that repository. With
--open-issues (one issue number per line), every open issue must have a row, and a row whose
issue is no longer open is reported. Exit 0 when the file is sound.

`render` prints MAGI_V3_ROADMAP.md, the view people read. `next` prints the first deliverables
not yet done, in order: what the development lead picks from.
"""
import argparse
import datetime as dt
import json
import os
import re
import sys

STATUSES = ("planned", "in-progress", "done", "parked", "dropped")
OPEN = ("planned", "in-progress")
NATURES = ("bug-fix", "journey-improvement", "improvement", "enabler", "tactical", "mission")
# When a deliverable is needed, as a time range from the day it was judged (`judged`): the
# sponsor grounds priority in time, not in a label (2026-12-07). Findings keep their severity.
NEEDED = {"1 month": 1, "3 months": 3, "6 months": 6, "12 months": 12, "after the MVP": None, "to assess": None}
STATES = ("works", "pain", "missing")
KINDS = ("flagship", "demo")
LEAD_KINDS = ("bug", "security", "quality")
SLUG = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
REQUIRED = ("id", "title", "nature", "difficulty", "status", "built", "why")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
IN_A_SPRINT = ("whyHere", "check")
ISSUES = "https://github.com/arnadu/magi_v3/issues"
ICON = {"planned": "⬜", "in-progress": "🔄", "done": "✅", "parked": "⏸", "dropped": "✖"}


def twice(values):
    return sorted({v for v in values if values.count(v) > 1}, key=str)


def mission_problems(doc):
    out = []
    ids = [m.get("id") for m in doc.get("missions", [])]
    out += [f"mission {i}: the id is used twice" for i in twice(ids)]
    for m in doc.get("missions", []):
        mid = m.get("id", "?")
        out += [f"mission {mid}: missing {f}" for f in ("title", "kind", "what", "journey") if not m.get(f)]
        if m.get("kind") not in KINDS:
            out.append(f"mission {mid}: kind {m.get('kind')!r} is not one of {', '.join(KINDS)}")
        steps = [s.get("n") for s in m.get("journey", [])]
        if steps != list(range(1, len(steps) + 1)):
            out.append(f"mission {mid}: journey steps are numbered 1, 2, 3… in order")
        for s in m.get("journey", []):
            if s.get("state") not in STATES:
                out.append(f"mission {mid} step {s.get('n')}: state {s.get('state')!r} is not one of {', '.join(STATES)}")
            if not s.get("step"):
                out.append(f"mission {mid} step {s.get('n')}: missing step")
    return out


def deliverable_problems(d, position, by_id, sprints, steps, root):
    did = d.get("id", "?")
    out = [f"{did}: missing {f}" for f in REQUIRED if not d.get(f)]
    if not SLUG.match(str(did)):
        out.append(f"{did}: an id is lowercase words joined by hyphens")
    if d.get("status") in OPEN + ("parked",):
        if d.get("neededWithin") not in NEEDED:
            out.append(f"{did}: neededWithin {d.get('neededWithin')!r} is not one of {', '.join(NEEDED)}")
        elif NEEDED[d["neededWithin"]] and not DATE.match(str(d.get("judged", ""))):
            out.append(f"{did}: a time range needs the date it was judged (judged: YYYY-MM-DD)")
    for field, allowed in (("status", STATUSES), ("nature", NATURES)):
        if d.get(field) and d[field] not in allowed:
            out.append(f"{did}: {field} {d[field]!r} is not one of {', '.join(allowed)}")
    if d.get("sprint") is not None:
        if d["sprint"] not in sprints:
            out.append(f"{did}: unknown sprint {d['sprint']}")
        out += [f"{did}: a deliverable in a sprint needs {f}" for f in IN_A_SPRINT if not d.get(f)]
    if d.get("status") == "parked" and not d.get("parkedReason"):
        out.append(f"{did}: a parked deliverable needs parkedReason")
    if d.get("nature") == "bug-fix" and not d.get("harmSoFar"):
        out.append(f"{did}: a bug fix states harmSoFar")
    if d.get("nature") == "tactical" and not d.get("temporaryUntil"):
        out.append(f"{did}: a tactical deliverable states temporaryUntil")
    if not d.get("fixes") and not d.get("otherwiseFor"):
        out.append(f"{did}: names the journey steps it fixes, or otherwiseFor")
    for f in d.get("fixes", []):
        if (f.get("mission"), f.get("step")) not in steps:
            out.append(f"{did}: fixes unknown step {f.get('mission')} {f.get('step')}")
    for x in d.get("dependsOn", []):
        if x not in by_id:
            out.append(f"{did}: depends on unknown {x}")
        elif position[x] > position[did] and by_id[x].get("status") != "done":
            out.append(f"{did}: is ordered before {x}, which it depends on")
    if root:
        out += [f"{did}: cites {p}, which does not exist" for p in d.get("docs", [])
                if not os.path.exists(os.path.join(root, p.split("#")[0]))]
    return out


def order_problems(doc):
    """The sprints' deliverables come first, sprint by sprint; then those in no sprint."""
    rank = {s.get("id"): n for n, s in enumerate(doc.get("sprints", []))}
    seen = [rank.get(d.get("sprint"), len(rank)) for d in doc.get("deliverables", [])]
    return [] if seen == sorted(seen) else [
        "deliverables: list each sprint's deliverables together, in the sprints' order, then those in no sprint"]


def issue_problems(doc, by_id, open_issues):
    out = []
    rows = doc.get("issues", [])
    out += [f"#{n} has two rows" for n in twice([r.get("number") for r in rows])]
    for r in rows:
        where = r.get("placement")
        if not r.get("title"):
            out.append(f"#{r.get('number')}: missing title")
        if where == "lead":
            if r.get("kind") not in LEAD_KINDS:
                out.append(f"#{r.get('number')}: left to the lead as one of {', '.join(LEAD_KINDS)}")
        elif where != "close" and where not in by_id:
            out.append(f"#{r.get('number')}: placement {where!r} is not a deliverable, 'lead' or 'close'")
    if open_issues is not None:
        placed = {r.get("number") for r in rows}
        out += [f"#{n} is open but has no row" for n in sorted(open_issues - placed)]
        out += [f"#{n} has a row but is no longer open: drop it" for n in sorted(placed - open_issues)]
    return out


def problems(doc, root=None, open_issues=None):
    """Every problem found, as text; an empty list means the file is sound."""
    out = mission_problems(doc)
    items = doc.get("deliverables", [])
    ids = [d.get("id") for d in items]
    out += [f"{i}: the id is used twice" for i in twice(ids)]
    by_id = {d.get("id"): d for d in items}
    position = {d.get("id"): n for n, d in enumerate(items)}
    sprints = [s.get("id") for s in doc.get("sprints", [])]
    out += [f"sprint {s}: the id is used twice" for s in twice(sprints)]
    out += [f"sprint {s.get('id')}: missing aim or status" for s in doc.get("sprints", [])
            if not s.get("aim") or not s.get("status")]
    ends = [s.get("targetEnd") for s in doc.get("sprints", []) if s.get("targetEnd")]
    out += [f"sprint {s.get('id')}: targetEnd {s['targetEnd']!r} is not a date (YYYY-MM-DD)"
            for s in doc.get("sprints", []) if s.get("targetEnd") and not DATE.match(str(s["targetEnd"]))]
    if all(DATE.match(str(e)) for e in ends) and ends != sorted(ends):
        out.append("sprints: target end dates go forward in the sprints' order")
    steps = {(m.get("id"), s.get("n")): s for m in doc.get("missions", []) for s in m.get("journey", [])}
    for d in items:
        out += deliverable_problems(d, position, by_id, sprints, steps, root)
    out += order_problems(doc)
    fixed = {(f.get("mission"), f.get("step")) for d in items for f in d.get("fixes", [])}
    out += [f"mission {m} step {n}: is {s['state']} and no deliverable fixes it"
            for (m, n), s in steps.items() if s.get("state") != "works" and (m, n) not in fixed]
    out += [f"catalog gap {g.get('title')!r}: unknown deliverable {g.get('deliverable')}"
            for g in doc.get("catalogGaps", []) if g.get("deliverable") not in by_id]
    out += [f"question {q} is used twice" for q in twice([q.get("id") for q in doc.get("questions", [])])]
    return out + issue_problems(doc, by_id, open_issues)


def needed_by(d):
    """The date a deliverable is needed by, or None (no range, or not judged)."""
    months = NEEDED.get(d.get("neededWithin"))
    if not months or not DATE.match(str(d.get("judged", ""))):
        return None
    j = dt.date.fromisoformat(d["judged"])
    m = j.month - 1 + months
    y, m = j.year + m // 12, m % 12 + 1
    for day in (j.day, 30, 29, 28):
        try:
            return dt.date(y, m, day)
        except ValueError:
            continue
    return None


def date_conflicts(doc):
    """Open deliverables needed before their sprint's target end: the order or the need is
    wrong, and the sponsor decides which. Reported, not refused."""
    ends = {s.get("id"): s.get("targetEnd") for s in doc.get("sprints", [])}
    out = []
    for d in doc.get("deliverables", []):
        by, end = needed_by(d), ends.get(d.get("sprint"))
        if d.get("status") not in OPEN or not by or not end or not DATE.match(str(end)):
            continue
        late = (dt.date.fromisoformat(end) - by).days
        if late > 0:
            out.append(f"{d['id']}: needed by {by} ({d['neededWithin']} from {d['judged']}), "
                       f"but sprint {d['sprint']} ends {end}: {late} days late")
    return out


def needed_text(d):
    by = needed_by(d)
    return f"needed within {d['neededWithin']} (by {by})" if by else f"needed: {d.get('neededWithin', '?')}"


# ── the view ──────────────────────────────────────────────────────────────────

def issue_links(rows):
    return ", ".join(f"[#{r['number']}]({ISSUES}/{r['number']}) {r['title']}" for r in rows)


def numbers(doc):
    """{deliverable id: its number in the order}, done ones left out."""
    todo = [d["id"] for d in doc["deliverables"] if d["status"] != "done"]
    return {i: n for n, i in enumerate(todo, 1)}


def fixes_text(d, missions):
    return " · ".join(f"{missions[f['mission']]['title']} {f['step']}" for f in d.get("fixes", []))


def journey_lines(m, doc, num):
    out = [f"### {m['title']}", "",
           f"*{m['what']}* {'Demo' if m['kind'] == 'demo' else 'Flagship'}, since {m.get('since', '?')}.", ""]
    out += [f"- **{label}:** {m[key]}" for key, label in
            (("user", "The user"), ("team", "The team"), ("typicalWeek", "A typical week"), ("note", "Note")) if m.get(key)]
    out += ["", "| # | The journey | State | What it needs |", "|---|---|---|---|"]
    for s in m["journey"]:
        needs = [f"{d['title']} [{num[d['id']]}]" if d["id"] in num else f"{d['title']} (done)"
                 for d in doc["deliverables"] if {"mission": m["id"], "step": s["n"]} in d.get("fixes", [])]
        state = s["state"] + (f" since {s['since']}" if s.get("since") else "")
        step = s["step"] + (" *(to confirm)*" if s.get("toConfirm") else "")
        out.append(f"| {s['n']} | {step} | {state} | {'; '.join(needs)} |")
    for s in m["journey"]:
        detail = [(label, s[key]) for key, label in (("whatHappens", "What happens"), ("whatGoesWrong", "What goes wrong"),
                                                      ("whatGoodLooksLike", "What good looks like")) if s.get(key)]
        if detail:
            out += ["", f"**Step {s['n']}.** " + " ".join(f"*{label}.* {text}" for label, text in detail)]
    return out + [""]


def deliverable_lines(d, n, doc, missions):
    tags = [d["nature"].replace("-", " ")] + ([needed_text(d)] if d["status"] != "done" else []) + [d["difficulty"]]
    head = f"**{n}. {d['title']}**" if n else f"**{ICON[d['status']]} {d['title']}**"
    out = [f"{head} · `{d['id']}` · {' · '.join(tags)}"
           + ("" if d["status"] in ("planned", "done") else f" · {ICON[d['status']]} {d['status']}")]
    rows = [("What is built", d["built"]), ("Why", d["why"]), ("Why here", d.get("whyHere")),
            ("Temporary until", d.get("temporaryUntil")),
            ("Invariants", ", ".join(f"`{i}`" for i in d.get("invariants", []))),
            ("Harm so far", d.get("harmSoFar")), ("Refactoring expected", d.get("refactoring")),
            ("Check", d.get("check")), ("Fixes", fixes_text(d, missions)), ("Otherwise for", d.get("otherwiseFor")),
            ("Depends on", ", ".join(next(x["title"] for x in doc["deliverables"] if x["id"] == i)
                                     for i in d.get("dependsOn", []))),
            ("Issues", issue_links([r for r in doc["issues"] if r["placement"] == d["id"]])),
            ("Findings", "; ".join(f"{f['id']} ({f['title']})" for f in d.get("findings", []))),
            ("Docs", ", ".join(f"[{p.split('/')[-1]}]({p})" for p in d.get("docs", []))),
            ("Notes", " ".join(x for x in (d.get("neededNote"), d.get("difficultyNote"), d.get("notes")) if x)),
            ("Why parked", d.get("parkedReason"))]
    return out + [f"- **{label}.** {text}" for label, text in rows if text] + [""]


def render(doc):
    missions = {m["id"]: m for m in doc["missions"]}
    num = numbers(doc)
    out = ["# MAGI V3 Roadmap", "",
           "<!-- Generated from docs/roadmap.json by config/teams/software-factory/skills/product-roadmap/"
           "scripts/roadmap.py; edit the JSON, not this file. -->", "",
           f"Updated {doc['updated']} by {doc['maintainer']}. Status: {doc['status']}.", "",
           "## Vision", "", doc["vision"], "", "## Strategy", "", doc["strategy"], "",
           "The sponsor's concerns, in order, weigh every choice: "
           + "; ".join(f"({c['rank']}) {c['title'].lower()}" for c in doc["concerns"]) + ".", "",
           "## How to read this", "",
           "Each flagship mission has a **journey**: what its user does, step by step, and whether each "
           "step works, works with pain, or is missing. The **roadmap** is one ordered list of "
           "**deliverables**, cut into **sprints**; the order is the priority. Each deliverable says what "
           "is built, why, why it sits where it does, how to check it, and the journey steps it fixes "
           "(mission and step number). Its tags are its nature, when it is needed (a time range from "
           "the day it was judged, and the date that gives) and its difficulty "
           "(S: a day or less; M: 2 to 5 days; L: 1 to 3 weeks). Each sprint has a target end date; "
           "a deliverable needed before its sprint ends is listed under \"Dates that don't hold\". Every open issue is placed once: in a "
           "deliverable, left to the development lead, or fixed and to close. What each past sprint "
           "built: [docs/implementation-history.md](docs/implementation-history.md).", "",
           "## Sprints", "", "| Sprint | Aim | Deliverables | Target end | Status |", "|---|---|---|---|---|"]
    for s in doc["sprints"]:
        mine = [num[d["id"]] for d in doc["deliverables"] if d.get("sprint") == s["id"] and d["id"] in num]
        span = f"{mine[0]} to {mine[-1]}" if mine else "all done"
        out.append(f"| **{s['id']}** | {s['aim']} | {span} | {s.get('targetEnd', '—')} | {s['status']} |")
    conflicts = date_conflicts(doc)
    if conflicts:
        out += ["", "### Dates that don't hold", "",
                "Deliverables needed before their sprint's target end: either the order or the need is "
                "wrong, and the sponsor decides which.", ""] + [f"- {c}" for c in conflicts]
    out += ["", "## The journeys", ""]
    for m in doc["missions"]:
        out += journey_lines(m, doc, num)
    out += ["## The roadmap", ""]
    for s in doc["sprints"] + [{"id": None, "aim": "Not in a sprint yet (not prioritised)"}]:
        title = f"Sprint {s['id']}: {s['aim']}" if s["id"] else s["aim"]
        out += [f"### {title}", ""]
        for d in (d for d in doc["deliverables"] if d.get("sprint") == s["id"]):
            out += deliverable_lines(d, num.get(d["id"]), doc, missions)
    out += ["## The issue inventory", "", "| # | Title | Labels | Goes to |", "|---|---|---|---|"]
    titles = {d["id"]: d["title"] for d in doc["deliverables"]}
    for r in sorted(doc["issues"], key=lambda r: r["number"]):
        where = {"lead": f"the lead ({r.get('kind')})", "close": "fixed, to close"}.get(
            r["placement"], f"{num.get(r['placement'], '✅')} {titles.get(r['placement'])}")
        out.append(f"| [#{r['number']}]({ISSUES}/{r['number']}) | {r['title'].replace('|', '/')} | {', '.join(r.get('labels', []))} | {where} |")
    notes = doc.get("issueNotes", {})
    out += ["", f"**Left to the lead.** {notes.get('lead', '')}", "", f"**Fixed, to close.** {notes.get('close', '')}"]
    out += ["", "## Backlog: catalog gaps", "",
            "Where the code does not yet do what the approved catalog says "
            "([operations.md](docs/product/operations.md)). The trace reports each one until it is "
            "fixed, unless the catalog marks it `planned`.", "",
            "| Gap | Catalog | Deliverable | What is missing |", "|---|---|---|---|"]
    out += [f"| {g['title']} | `{g['catalog']}` | {titles[g['deliverable']]} | {g['missing']} |"
            for g in doc.get("catalogGaps", [])]
    if doc.get("questions"):
        out += ["", "## Questions for the sponsor", ""]
        out += [f"- **{q['id']}** ({q['raised']}): {q['question']}" for q in doc["questions"]]
    out += ["", "## History", "", "| Sprint | What it built |", "|---|---|"]
    out += [f"| {h['sprint']} | {h['title']} |" for h in doc.get("history", [])]
    out += ["", "The original pre-implementation sprint plans, including rejected designs, are in "
            "[docs/discarded/sprint-plans.md](docs/discarded/sprint-plans.md)."]
    return "\n".join(out).rstrip("\n") + "\n"


def next_lines(doc, count=8):
    """The first deliverables not yet done, in order, each on one line."""
    num = numbers(doc)
    by_id = {d.get("id"): d for d in doc.get("deliverables", [])}
    out = []
    for d in doc.get("deliverables", []):
        if d.get("status") not in OPEN or len(out) >= count:
            continue
        waits = [x for x in d.get("dependsOn", []) if by_id.get(x, {}).get("status") != "done"]
        after = f" · after {', '.join(waits)}" if waits else ""
        sprint = f"sprint {d['sprint']}" if d.get("sprint") else "no sprint"
        out.append(f"{num[d['id']]}. {d['id']}: {d.get('title')} ({d.get('status')} · {sprint} · "
                   f"{d.get('nature')} · {needed_text(d)} · {d.get('difficulty')}{after})")
    return out


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("check")
    c.add_argument("file")
    c.add_argument("--root")
    c.add_argument("--open-issues")
    sub.add_parser("render").add_argument("file")
    n = sub.add_parser("next")
    n.add_argument("file")
    n.add_argument("--count", type=int, default=8)
    a = ap.parse_args(argv)
    with open(a.file, encoding="utf-8") as f:
        doc = json.load(f)
    if a.cmd == "render":
        sys.stdout.write(render(doc))
        return 0
    if a.cmd == "next":
        print("\n".join(next_lines(doc, a.count)))
        return 0
    open_issues = None
    if a.open_issues:
        with open(a.open_issues, encoding="utf-8") as f:
            open_issues = {int(x) for x in f.read().split()}
    found = problems(doc, a.root, open_issues)
    for p in found:
        print(p)
    if not found:
        print(f"sound: {len(doc['missions'])} missions, {len(doc['deliverables'])} deliverables, "
              f"{len(doc['issues'])} issues placed")
        for c in date_conflicts(doc):
            print(f"date that does not hold: {c}")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
