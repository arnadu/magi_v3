#!/usr/bin/env python3
"""The report gate: every new or changed report and register entry is checked by code before it
counts.

Agents skipped the checks they were asked to run on their own reports, and reports with
invented commits, tests and code were filed as verified. This job runs the citation checker over
each report in `reports/<area>/` and each entry of the findings register (`reports/register/`)
whose content changed since the gate last saw it, records the result in `reports/gate/ledger.md`,
and sends each failing one back to its author with the references that do not exist. It counts
only once it passes.

A rejection is not left to its author alone: one still rejected a day later, or rejected a
second time, is reported to the mission copilot (an author may be paused, or may not answer).
When a rejected document passes, the finding ids it no longer contains are recorded as
withdrawn, so a finding removed to get past the gate is seen, not lost.

Usage (the job passes both): report-gate.py <shared dir> <clone> [--since YYYY-MM-DD]
  --since   gate only reports dated on or after this day (default: the day of the first run,
            so the backlog of older reports is not re-litigated); register entries are undated
            and always gated
"""
import datetime
import hashlib
import importlib.util
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "findings-register", "scripts"))
import items  # noqa: E402
AREA_OWNER = {"security": "appsec", "code-review": "code-reviewer", "docs": "documenter", "qa": "qa-lead"}
# A register entry's id prefix names the reviewer that owns it.
REGISTER_OWNER = {"MD": "appsec", "CR": "code-reviewer", "DC": "documenter", "QA": "qa-lead"}
FINDING_ID = re.compile(r"\b(?:MD|CR|DC|QA)-\d{3}\b")
DATED = re.compile(r"^(\d{4}-\d{2}-\d{2})")
MAX_LISTED = 30
STALE_HOURS = 24
ESCALATE_TO = "mission-copilot"
STAMP = "%Y-%m-%dT%H:%MZ"


def load_checker():
    spec = importlib.util.spec_from_file_location("check_citations", os.path.join(HERE, "check-citations.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def post(shared, to, subject, body):
    """Mail through the Tool API; printed instead when run by hand."""
    if not os.environ.get("MAGI_TOOL_TOKEN"):
        print(f"[report-gate] (not sent, no tool token) to {to}: {subject}")
        return
    sys.path.insert(0, os.path.join(shared, "skills", "_platform", "run-background", "scripts"))
    try:
        import magi_tool  # noqa: E402

        magi_tool.post_message(to, subject, body)
    except Exception as e:  # the ledger still records the result
        print(f"[report-gate] could not message {to} about {subject!r}: {e}", file=sys.stderr)


def documents(shared, since):
    """(key, author, text) of every dated report since `since` and every item of the register
    of work (its fields as items.py shows them; the owner is its author). Not its history nor the
    lead's "addressed by" lines: a note is append-only, so a wrong reference in one could never be
    corrected, and either may be another agent's words."""
    root = os.path.join(shared, "reports")
    for area in sorted(AREA_OWNER):
        d = os.path.join(root, area)
        if not os.path.isdir(d):
            continue
        for name in sorted(os.listdir(d)):
            m = DATED.match(name)
            if name.endswith(".md") and m and m.group(1) >= since:
                with open(os.path.join(d, name), encoding="utf-8") as f:
                    yield f"{area}/{name}", AREA_OWNER[area], f.read()
    found, _ = items.replay(os.path.join(root, "register"))
    for iid, item in sorted(found.items()):
        owner = item.get("owner") or REGISTER_OWNER.get(iid[:2])
        if owner:
            yield f"register/{iid}", owner, items.show(item, notes=False)


def gate_one(checker, clone, author, text, prior, now):
    """The new record for one document, and its references not found."""
    results = checker.check(text, clone)
    bad = [r for r in results if not r[2] and r[0] not in checker.WARN_KINDS]
    warn = [r for r in results if not r[2] and r[0] in checker.WARN_KINDS]
    ids = sorted(set(FINDING_ID.findall(text)))
    record = {
        "sha": hashlib.sha256(text.encode()).hexdigest(),
        "author": author,
        "gated_at": now.strftime(STAMP),
        "checked": len(results),
        "not_found": len(bad),
        "warnings": len(warn),
        "status": "accepted" if not bad else "rejected",
        "ids": ids,
        "withdrawn": list(prior.get("withdrawn", [])),
    }
    if bad:
        was_rejected = prior.get("status") == "rejected"
        record["rejections"] = prior.get("rejections", 0) + 1
        record["first_rejected_at"] = prior["first_rejected_at"] if was_rejected and prior.get(
            "first_rejected_at") else record["gated_at"]
        record["rejected_ids"] = ids
        record["escalated"] = bool(was_rejected and prior.get("escalated"))
    elif prior.get("status") == "rejected":
        gone = sorted(set(prior.get("rejected_ids", prior.get("ids", []))) - set(ids))
        record["withdrawn"] = sorted(set(record["withdrawn"]) | set(gone))
    return record, bad


def stale(state, now):
    """Rejected documents to report to the mission copilot: rejected a day ago or more, or
    rejected twice, and not reported yet."""
    out = []
    for key, r in sorted(state["reports"].items()):
        if r.get("status") != "rejected" or r.get("escalated"):
            continue
        since = datetime.datetime.strptime(r.get("first_rejected_at", r["gated_at"]), STAMP).replace(
            tzinfo=datetime.timezone.utc)
        if r.get("rejections", 1) >= 2 or now - since >= datetime.timedelta(hours=STALE_HOURS):
            out.append(key)
    return out


def write_ledger(gate_dir, state):
    rows = sorted(state["reports"].items(), key=lambda kv: kv[1]["gated_at"], reverse=True)
    out = [
        "# Report gate ledger",
        "",
        "Every report and register entry since the gate began, as last checked by `report-gate.py`",
        "(code, not an agent). It counts only when its status is `accepted`. Written by the gate",
        "job; do not edit.",
        "",
        "| Document | Author | Checked at | References | Not found | Warnings | Status | Rejections |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for path, r in rows:
        out.append(
            f"| {path} | {r['author']} | {r['gated_at']} | {r['checked']} | {r['not_found']} | "
            f"{r['warnings']} | {r['status']} | {r.get('rejections', 0)} |"
        )
    withdrawn = [(path, r) for path, r in rows if r.get("withdrawn")]
    if withdrawn:
        out += ["", "## Withdrawn findings", "",
                "Finding ids a rejected version contained and the accepted version does not: each "
                "is read in the rejected version before it is set aside.", ""]
        out += [f"- {path} ({r['author']}): {', '.join(r['withdrawn'])}" for path, r in withdrawn]
    tmp = os.path.join(gate_dir, ".ledger.md.tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")
    os.replace(tmp, os.path.join(gate_dir, "ledger.md"))


def rejection_mail(key, bad, total):
    listed = "\n".join(f"- {kind}: {cite} — {note}" for kind, cite, _, note in bad[:MAX_LISTED])
    more = f"\n- … and {len(bad) - MAX_LISTED} more" if len(bad) > MAX_LISTED else ""
    return (
        f"Not accepted: {key}",
        f"The report gate checked `reports/{key}` against the repository and could not find "
        f"{len(bad)} of its {total} references:\n\n{listed}{more}\n\n"
        "Each one is a commit, test, name, file, id or quoted code that the repository does not have. "
        "Look each up, then correct it or remove the claim that rests on it; do not re-word around it. "
        "A finding you remove is recorded as withdrawn. The gate checks it again on its next run, "
        f"and it counts only once it passes (`reports/gate/ledger.md`). Still rejected in "
        f"{STALE_HOURS} hours, it is reported to the {ESCALATE_TO}.",
    )


def escalation_mail(keys, state):
    lines = [f"- `reports/{k}` ({state['reports'][k]['author']}): rejected "
             f"{state['reports'][k].get('rejections', 1)} time(s), first at "
             f"{state['reports'][k].get('first_rejected_at', state['reports'][k]['gated_at'])}"
             for k in keys]
    return (
        f"Report gate: {len(keys)} rejection(s) not corrected",
        "These documents were rejected by the report gate and are still rejected a day later, or "
        "were rejected again:\n\n" + "\n".join(lines) + "\n\nTheir authors were sent the "
        "references not found. See that each author corrects them; an author that is paused "
        "cannot, so tell the user.",
    )


def run(shared, clone, state, checker, now, send):
    gated = 0
    for key, author, text in documents(shared, state["since"]):
        prior = state["reports"].get(key, {})
        if prior.get("sha") == hashlib.sha256(text.encode()).hexdigest():
            continue
        record, bad = gate_one(checker, clone, author, text, prior, now)
        state["reports"][key] = record
        gated += 1
        print(f"[report-gate] {key}: {record['status']} ({record['checked']} references, "
              f"{record['not_found']} not found, {record['warnings']} warnings)")
        if bad:
            send(author, *rejection_mail(key, bad, record["checked"]))
    overdue = stale(state, now)
    if overdue:
        send(ESCALATE_TO, *escalation_mail(overdue, state))
        for key in overdue:
            state["reports"][key]["escalated"] = True
    return gated, overdue


def main(argv):
    if len(argv) < 3:
        sys.exit(__doc__)
    shared, clone = argv[1], argv[2]
    gate_dir = os.path.join(shared, "reports", "gate")
    os.makedirs(gate_dir, exist_ok=True)
    state_path = os.path.join(gate_dir, "state.json")
    try:
        state = json.load(open(state_path, encoding="utf-8"))
    except (OSError, ValueError):
        state = {"since": datetime.date.today().isoformat(), "reports": {}}
    if "--since" in argv:
        state["since"] = argv[argv.index("--since") + 1]
    now = datetime.datetime.now(datetime.timezone.utc)
    gated, overdue = run(shared, clone, state, load_checker(), now,
                         lambda to, subject, body: post(shared, to, subject, body))
    tmp = state_path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=1)
    os.replace(tmp, state_path)
    write_ledger(gate_dir, state)
    print(f"[report-gate] {gated} document(s) checked since the last run, {len(overdue)} "
          f"escalated; ledger: {gate_dir}/ledger.md")


if __name__ == "__main__":
    main(sys.argv)
