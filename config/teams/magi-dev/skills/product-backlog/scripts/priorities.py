#!/usr/bin/env python3
"""priorities.py — check and render the product priorities (skill product-backlog).

    priorities.py check <priorities.json> [--open-issues <file>]
    priorities.py render <priorities.json>

`check` validates the file: keys and states, a contiguous ranking, known dependencies, and
every issue placed exactly once (in an item, left to the development lead, or fixed and to
close). With --open-issues (one issue number per line, e.g. from
`gh issue list --state open --json number -q '.[].number'`), every open issue must be placed,
and a placed issue that is no longer open is reported. Exit 0 when the file is sound.

`render` prints the Markdown view the sponsor reads (team/product-priorities.md).
"""
import argparse
import json
import re
import sys

STATES = ("ranked", "unranked", "not-now", "done")
PROGRESS = ("not-started", "in-progress", "done")
CONCERNS = ("spend", "architecture-security", "code-quality", "adoption")
RANKED_BY = ("sponsor", "proposed")
ITEM_ID = re.compile(r"^P-\d{2,}$")
REQUIRED = ("id", "title", "state", "problem", "doneWhen", "includes", "concerns")
REPO = "https://github.com/arnadu/magi_v3/issues"


def placements(doc):
    """{issue number: [where]} over items, leftToTheLead and fixedToClose."""
    where = {}
    for item in doc.get("items", []):
        for n in item.get("includes", {}).get("issues", []):
            where.setdefault(n, []).append(item.get("id", "?"))
    for group, numbers in doc.get("leftToTheLead", {}).items():
        if isinstance(numbers, list):
            for n in numbers:
                where.setdefault(n, []).append(f"leftToTheLead.{group}")
    for n in doc.get("fixedToClose", {}).get("issues", []):
        where.setdefault(n, []).append("fixedToClose")
    return where


def problems(doc, open_issues=None):
    """Every problem found, as text; an empty list means the file is sound."""
    out = []
    items = doc.get("items", [])
    ids = [i.get("id") for i in items]
    for dup in sorted({i for i in ids if ids.count(i) > 1}):
        out.append(f"{dup}: the id is used twice")
    known = set(ids)
    for item in items:
        iid = item.get("id", "?")
        out += [f"{iid}: missing {f}" for f in REQUIRED if not item.get(f)]
        if not ITEM_ID.match(str(iid)):
            out.append(f"{iid}: an id is P- and two or more digits")
        state = item.get("state")
        if state not in STATES:
            out.append(f"{iid}: state {state!r} is not one of {', '.join(STATES)}")
        if item.get("progress", "not-started") not in PROGRESS:
            out.append(f"{iid}: progress {item.get('progress')!r} is not one of {', '.join(PROGRESS)}")
        out += [f"{iid}: concern {c!r} is not one of {', '.join(CONCERNS)}"
                for c in item.get("concerns", []) if c not in CONCERNS]
        out += [f"{iid}: depends on unknown {d}" for d in item.get("dependsOn", []) if d not in known]
        if state == "ranked":
            reason = item.get("rankReason") or {}
            if not reason.get("text") or reason.get("by") not in RANKED_BY or not reason.get("date"):
                out.append(f"{iid}: a ranked item needs rankReason with text, by (sponsor or proposed) and date")
        elif "rank" in item:
            out.append(f"{iid}: only a ranked item has a rank")
        if state == "not-now" and not item.get("notNowReason"):
            out.append(f"{iid}: a not-now item needs notNowReason")
    ranks = sorted(i.get("rank") for i in items if i.get("state") == "ranked")
    if ranks != list(range(1, len(ranks) + 1)):
        out.append(f"ranks must run 1..{len(ranks)} without gaps or repeats: {ranks}")
    for n, where in sorted(placements(doc).items()):
        if len(where) > 1:
            out.append(f"#{n} is placed {len(where)} times: {', '.join(where)}")
    if open_issues is not None:
        placed = set(placements(doc))
        out += [f"#{n} is open but placed nowhere" for n in sorted(open_issues - placed)]
        out += [f"#{n} is placed but no longer open: move it or drop it"
                for n in sorted(placed - open_issues)]
    return out


def issue_links(numbers):
    return ", ".join(f"[#{n}]({REPO}/{n})" for n in numbers)


def render_item(item, by_id):
    head = f"### {item['rank']}. " if item.get("state") == "ranked" else "### "
    lines = [f"{head}{item['title']} ({item['id']})", ""]
    meta = [f"**Progress:** {item.get('progress', 'not-started')}",
            f"**Concerns:** {', '.join(item['concerns'])}"]
    if item.get("forWhom"):
        meta.append(f"**For:** {', '.join(item['forWhom'])}")
    lines += ["- " + " · ".join(meta),
              f"- **Problem today:** {item['problem']}",
              f"- **Done when:** {item['doneWhen']}"]
    inc = item["includes"]
    parts = []
    if inc.get("issues"):
        parts.append(f"issues {issue_links(inc['issues'])}")
    for key, label in (("roadmap", "roadmap"), ("catalogGaps", "catalog gaps"),
                       ("findings", "findings"), ("other", "also")):
        if inc.get(key):
            parts.append(f"{label}: {'; '.join(inc[key])}")
    lines.append(f"- **Includes:** {' · '.join(parts) if parts else '(nothing linked yet)'}")
    if item.get("dependsOn"):
        lines.append("- **Depends on:** " + ", ".join(
            f"{d} ({by_id[d]['title']})" for d in item["dependsOn"] if d in by_id))
    if item.get("size"):
        lines.append(f"- **Size:** {item['size']}")
    if item.get("rankReason"):
        r = item["rankReason"]
        who = "the sponsor's decision" if r["by"] == "sponsor" else "proposed, not yet decided"
        lines.append(f"- **Why this rank:** {r['text']} ({who}, {r['date']})")
    if item.get("notNowReason"):
        lines.append(f"- **Why not now:** {item['notNowReason']}")
    return lines + [""]


def render(doc):
    items = doc["items"]
    by_id = {i["id"]: i for i in items}
    out = ["# Product priorities", "",
           "<!-- Generated from product-priorities.json by product-backlog/scripts/priorities.py; "
           "edit the JSON, not this file. -->", "",
           f"Updated {doc['updated']} by {doc['maintainer']}. Status: {doc['status']}.", "",
           "What MAGI should become next, as outcomes for the people who use it. Each item has a "
           "key (`P-NN`) that does not change when the order does. The development lead does not "
           "reorder the ranked items: it decides whether the first unfinished one goes ahead now, "
           "or waits behind a defect, a vulnerability or another need of the team.", ""]
    sections = (("ranked", "Ranked"), ("unranked", "Not yet ranked: the sponsor to decide"),
                ("not-now", "Not now, and why"), ("done", "Done"))
    for state, title in sections:
        chosen = [i for i in items if i["state"] == state]
        if state == "ranked":
            chosen.sort(key=lambda i: i["rank"])
        if chosen:
            out += [f"## {title}", ""]
            for item in chosen:
                out += render_item(item, by_id)
    lead = doc.get("leftToTheLead", {})
    if lead:
        out += ["## Left to the development lead", "", lead.get("note", ""), ""]
        out += [f"- **{k}:** {issue_links(v)}" for k, v in lead.items() if isinstance(v, list)]
        out.append("")
    close = doc.get("fixedToClose", {})
    if close.get("issues"):
        out += ["## Fixed, issue still open", "", f"{issue_links(close['issues'])}: {close.get('note', '')}", ""]
    return "\n".join(out).rstrip("\n") + "\n"


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("check")
    c.add_argument("file")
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
    found = problems(doc, open_issues)
    for p in found:
        print(p)
    if not found:
        print(f"sound: {len(doc['items'])} items, {len(placements(doc))} issues placed")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
