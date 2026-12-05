#!/usr/bin/env python3
"""roadmap.py — check and render MAGI's roadmap (skill product-roadmap).

    roadmap.py check <roadmap.json> [--root <repository>] [--open-issues <file>]
    roadmap.py render <roadmap.json>

`check` validates the file:
- keys and states;
- parents, themes and dependencies that exist;
- a priorities list naming live deliverables, each with its reason;
- every issue placed exactly once (in a deliverable, or in the issue triage).

With --root, every document a deliverable cites must exist in that repository. With
--open-issues (one issue number per line, e.g. from `gh issue list --state open --json number
-q '.[].number'`), every open issue must be placed, and a placed issue no longer open is
reported. Exit 0 when the file is sound.

`render` prints MAGI_V3_ROADMAP.md, the view people read.
"""
import argparse
import json
import os
import re
import sys

STATUSES = ("planned", "in-progress", "done", "parked", "dropped")
LIVE = ("planned", "in-progress")
CONCERNS = ("spend", "architecture-security", "code-quality", "adoption")
BY = ("sponsor", "proposed")
DELIVERABLE_ID = re.compile(r"^(?P<theme>[A-Z]+)-\d+(?:\.\d+)*$")
REQUIRED = ("id", "theme", "title", "status", "problem", "doneWhen", "concerns", "forWhom")
ISSUES = "https://github.com/arnadu/magi_v3/issues"
ICON = {"planned": "⬜", "in-progress": "🔄", "done": "✅", "parked": "⏸", "dropped": "✖"}


def placements(doc):
    """{issue number: [where]} over the deliverables and the issue triage."""
    where = {}
    for d in doc.get("deliverables", []):
        for n in d.get("includes", {}).get("issues", []):
            where.setdefault(n, []).append(d.get("id", "?"))
    triage = doc.get("issueTriage", {})
    for group, numbers in triage.get("leftToTheLead", {}).items():
        if isinstance(numbers, list):
            for n in numbers:
                where.setdefault(n, []).append(f"leftToTheLead.{group}")
    for n in triage.get("fixedToClose", {}).get("issues", []):
        where.setdefault(n, []).append("fixedToClose")
    return where


def problems(doc, root=None, open_issues=None):
    """Every problem found, as text; an empty list means the file is sound."""
    out = []
    themes = {t.get("id") for t in doc.get("themes", [])}
    items = doc.get("deliverables", [])
    ids = [d.get("id") for d in items]
    out += [f"{i}: the id is used twice" for i in sorted({i for i in ids if ids.count(i) > 1})]
    by_id = {d.get("id"): d for d in items}
    for d in items:
        did = d.get("id", "?")
        out += [f"{did}: missing {f}" for f in REQUIRED if not d.get(f)]
        m = DELIVERABLE_ID.match(str(did))
        if not m:
            out.append(f"{did}: an id is THEME-N, or THEME-N.M for a part")
        elif m["theme"] != d.get("theme"):
            out.append(f"{did}: its id names theme {m['theme']}, its theme is {d.get('theme')}")
        if d.get("theme") not in themes:
            out.append(f"{did}: unknown theme {d.get('theme')}")
        if d.get("status") not in STATUSES:
            out.append(f"{did}: status {d.get('status')!r} is not one of {', '.join(STATUSES)}")
        if d.get("status") == "parked" and not d.get("parkedReason"):
            out.append(f"{did}: a parked deliverable needs parkedReason")
        out += [f"{did}: concern {c!r} is not one of {', '.join(CONCERNS)}"
                for c in d.get("concerns", []) if c not in CONCERNS]
        out += [f"{did}: depends on unknown {x}" for x in d.get("dependsOn", []) if x not in by_id]
        parent = d.get("parent")
        if parent is not None:
            if parent not in by_id:
                out.append(f"{did}: unknown parent {parent}")
            elif not str(did).startswith(f"{parent}."):
                out.append(f"{did}: a part's id starts with its parent's ({parent}.)")
        if root:
            for doc_path in d.get("includes", {}).get("docs", []):
                if not os.path.exists(os.path.join(root, doc_path.split("#")[0])):
                    out.append(f"{did}: cites {doc_path}, which does not exist")
    ranked = [p.get("deliverable") for p in doc.get("priorities", [])]
    out += [f"priorities: {i} is ranked twice" for i in sorted({i for i in ranked if ranked.count(i) > 1})]
    for p in doc.get("priorities", []):
        target = by_id.get(p.get("deliverable"))
        if target is None:
            out.append(f"priorities: unknown deliverable {p.get('deliverable')}")
        elif target.get("status") not in LIVE:
            out.append(f"priorities: {target['id']} is {target.get('status')}, not planned or in progress")
        if not p.get("reason") or p.get("by") not in BY or not p.get("date"):
            out.append(f"priorities: {p.get('deliverable')} needs reason, by (sponsor or proposed) and date")
    out += [f"catalog gap {g.get('title')!r}: unknown deliverable {g.get('deliverable')}"
            for g in doc.get("catalogGaps", []) if g.get("deliverable") not in by_id]
    qids = [q.get("id") for q in doc.get("questions", [])]
    out += [f"question {q} is used twice" for q in sorted({q for q in qids if qids.count(q) > 1})]
    for n, where in sorted(placements(doc).items()):
        if len(where) > 1:
            out.append(f"#{n} is placed {len(where)} times: {', '.join(where)}")
    if open_issues is not None:
        placed = set(placements(doc))
        out += [f"#{n} is open but placed nowhere" for n in sorted(open_issues - placed)]
        out += [f"#{n} is placed but no longer open: move it or drop it" for n in sorted(placed - open_issues)]
    return out


def links(numbers):
    return ", ".join(f"[#{n}]({ISSUES}/{n})" for n in numbers)


def includes_line(inc):
    parts = []
    if inc.get("issues"):
        parts.append(f"issues {links(inc['issues'])}")
    if inc.get("docs"):
        parts.append("docs " + ", ".join(f"[{p.split('/')[-1]}]({p})" for p in inc["docs"]))
    for key, label in (("findings", "findings"), ("other", "also")):
        if inc.get(key):
            parts.append(f"{label}: {'; '.join(inc[key])}")
    return " · ".join(parts)


def deliverable_lines(d, children):
    sprint = f" · sprint {d['sprint']}" if d.get("sprint") else ""
    out = [f"#### {d['id']} · {d['title']}", "",
           f"- {ICON[d['status']]} **{d['status']}**{sprint} · for {', '.join(d['forWhom'])}"
           f" · concerns: {', '.join(d['concerns'])}",
           f"- **Problem today:** {d['problem']}",
           f"- **Done when:** {d['doneWhen']}"]
    inc = includes_line(d.get("includes", {}))
    if inc:
        out.append(f"- **Includes:** {inc}")
    if d.get("dependsOn"):
        out.append(f"- **Depends on:** {', '.join(d['dependsOn'])}")
    for key, label in (("size", "Size"), ("parkedReason", "Why parked"), ("notes", "Notes")):
        if d.get(key):
            out.append(f"- **{label}:** {d[key]}")
    if children:
        out.append("- **Parts:**")
        for c in children:
            deps = f" (after {', '.join(c['dependsOn'])})" if c.get("dependsOn") else ""
            out.append(f"  - {ICON[c['status']]} **{c['id']}** {c['title']}{deps}: {c['doneWhen']}")
    return out + [""]


def render(doc):
    items = doc["deliverables"]
    by_id = {d["id"]: d for d in items}
    out = ["# MAGI V3 Roadmap", "",
           "<!-- Generated from docs/roadmap.json by config/teams/magi-dev/skills/product-roadmap/"
           "scripts/roadmap.py; edit the JSON, not this file. -->", "",
           f"Updated {doc['updated']} by {doc['maintainer']}. Status: {doc['status']}.", "",
           "## Vision", "", doc["vision"], "",
           "## How to read this", "",
           "Work is grouped in **themes**, and each theme holds **deliverables**: outcomes a user "
           "would notice, with an id that never changes (`GOV-1`, and `GOV-1.2` for a part). "
           "**Priorities** rank the deliverables to do next; the development lead decides whether "
           "the first one goes ahead or waits behind a fix. Each issue is placed once: in a "
           "deliverable or in the issue triage. Status: ⬜ planned · 🔄 in progress · ✅ done · "
           "⏸ parked · ✖ dropped. What each past sprint built: "
           "[docs/implementation-history.md](docs/implementation-history.md).", "",
           "## Priorities", ""]
    for n, p in enumerate(doc["priorities"], 1):
        d = by_id[p["deliverable"]]
        who = "the sponsor's decision" if p["by"] == "sponsor" else "proposed, not yet decided"
        out.append(f"{n}. **{d['id']}** {d['title']} ({ICON[d['status']]} {d['status']}). "
                   f"{p['reason']} *({who}, {p['date']})*")
    if doc.get("questions"):
        out += ["", "## Questions for the sponsor", ""]
        out += [f"- **{q['id']}** ({q['raised']}): {q['question']}" for q in doc["questions"]]
    out += ["", "## Themes and deliverables", ""]
    for t in doc["themes"]:
        out += [f"### {t['id']} · {t['title']}", "", t["intent"], ""]
        for d in (d for d in items if d["theme"] == t["id"] and not d.get("parent")):
            children = [c for c in items if c.get("parent") == d["id"]]
            out += deliverable_lines(d, children)
    out += ["## Backlog: catalog gaps", "",
            "Where the code does not yet do what the approved catalog says "
            "([operations.md](docs/product/operations.md)). The trace reports each one until it is "
            "fixed, unless the catalog marks it `planned`.", "",
            "| Gap | Catalog | Deliverable | What is missing |", "|---|---|---|---|"]
    out += [f"| {g['title']} | `{g['catalog']}` | {g['deliverable']} | {g['missing']} |"
            for g in doc.get("catalogGaps", [])]
    triage = doc.get("issueTriage", {})
    out += ["", "## Open issues outside the deliverables", ""]
    lead = triage.get("leftToTheLead", {})
    if lead:
        out += [lead.get("note", ""), ""]
        out += [f"- **{k}:** {links(v)}" for k, v in lead.items() if isinstance(v, list)]
    close = triage.get("fixedToClose", {})
    if close.get("issues"):
        out += ["", f"Fixed, issue still open: {links(close['issues'])}. {close.get('note', '')}"]
    out += ["", "## History", "", "| Sprint | What it built |", "|---|---|"]
    out += [f"| {h['sprint']} | {h['title']} |" for h in doc.get("history", [])]
    out += ["", "The original pre-implementation sprint plans, including rejected designs, are in "
            "[docs/discarded/sprint-plans.md](docs/discarded/sprint-plans.md)."]
    return "\n".join(out).rstrip("\n") + "\n"


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("check")
    c.add_argument("file")
    c.add_argument("--root")
    c.add_argument("--open-issues")
    r = sub.add_parser("render")
    r.add_argument("file")
    a = ap.parse_args(argv)
    with open(a.file, encoding="utf-8") as f:
        doc = json.load(f)
    if a.cmd == "render":
        sys.stdout.write(render(doc))
        return 0
    open_issues = None
    if a.open_issues:
        with open(a.open_issues, encoding="utf-8") as f:
            open_issues = {int(x) for x in f.read().split()}
    found = problems(doc, a.root, open_issues)
    for p in found:
        print(p)
    if not found:
        print(f"sound: {len(doc['deliverables'])} deliverables, {len(doc['priorities'])} ranked, "
              f"{len(placements(doc))} issues placed")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
