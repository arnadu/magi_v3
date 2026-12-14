"""Software Factory's daily brief and the triage status it reads: offline, against files in a temporary
folder."""
import datetime as dt
import json
import os
import sys
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

REPO = Path(__file__).resolve().parents[2]
TEAM = REPO / "config" / "teams" / "software-factory" / "skills"
sys.path.insert(0, str(TEAM / "daily-brief" / "scripts"))
sys.path.insert(0, str(TEAM / "alert-triage" / "scripts"))
import daily_brief  # noqa: E402
import publish_status  # noqa: E402
import register_fixture  # noqa: E402

NY = ZoneInfo("America/New_York")
REGISTER = """### MD-001 · LOW · imported — AnalyzeMemories query has no length cap
- **Where:** a.ts:29
- **History:** Sprint 28 · imported 2026-11-10 · 2026-11-27 reviewed

### MD-002 · MEDIUM · reported — Copilot tools lack a gate
- **Found:** 2026-11-20, change review
- **History:** 2026-11-20 new

### MD-003 · HIGH · fix proposed — Token kept after exit
- **Found:** 2026-11-28, alert triage cs-41 run 20261128T010000Z
"""


def write_register(shared, text):
    """The register of work, from entries in the reviewers' old Markdown (register_fixture)."""
    register_fixture.write_register(shared / "reports" / "register", text)


def utc(*a):
    return dt.datetime(*a, tzinfo=dt.timezone.utc)


@pytest.fixture
def mission(tmp_path):
    shared = tmp_path / "shared"
    for area in ("security", "code-review", "docs", "gate", "register"):
        (shared / "reports" / area).mkdir(parents=True)
    write_register(shared, REGISTER)
    (shared / "reports" / "code-review" / "2026-11-28-change-review.md").write_text(
        "# Change review\n**Findings:** CR-031 (issue, blocking) lock never released; "
        "CR-032 (suggestion) name the helper\n")
    (shared / "reports" / "docs" / "2026-11-28-commits.md").write_text(
        "# Documentation check\n**Findings:** DC-012 (wrong) USER_GUIDE says the port is 4002\n")
    (shared / "reports" / "gate" / "state.json").write_text(json.dumps({"reports": {
        "code-review/2026-11-28-change-review.md": {"status": "accepted", "not_found": 0},
        "docs/2026-11-28-commits.md": {"status": "rejected", "not_found": 2}}}))
    (shared / "reports" / "review-cursor.json").write_text(json.dumps({
        "appsec": {"commit": "803571f", "at": "2026-11-23T12:51:51+00:00"},
        "documenter": {"commit": "24ed0d1", "at": "2026-11-28T00:37:27+00:00"}}))
    ref = tmp_path / "ref.json"
    ref.write_text(json.dumps({"commit": "24ed0d1363b56261f9aa7097ba5a38e2e1ae54ee"}))
    return shared, tmp_path / "work", ref


def run(mission, now, *extra):
    shared, work, ref = mission
    sent = []
    rc = daily_brief.main([str(shared), str(work), "--reference-status", str(ref), *extra],
                          now_utc=now, post=lambda to, s, b: sent.append((to, s, b)))
    assert rc == 0
    return sent


def test_the_brief_waits_for_six_pm_in_new_york_and_sends_once_a_day(mission):
    # 22:00 UTC is 17:00 in New York in winter: too early. 23:00 is 18:00: sent.
    assert run(mission, utc(2026, 11, 28, 22)) == []
    assert len(run(mission, utc(2026, 11, 28, 23))) == 1
    assert run(mission, utc(2026, 11, 28, 23, 30)) == []
    # In summer 22:00 UTC is 18:00 in New York; the 23:00 run then finds it sent.
    assert len(run(mission, utc(2027, 6, 1, 22))) == 1
    assert run(mission, utc(2027, 6, 1, 23)) == []


def test_the_brief_lists_the_major_issues_and_the_backlog_by_priority(mission):
    (to, subject, body), = run(mission, utc(2026, 11, 28, 23))
    assert to == "user"
    assert "MD-003 · HIGH · verified — Token kept after exit" in body  # found in the last day
    assert "MD-002" not in body.split("## Major issues discovered")[1].split("## Verified resolved")[0]  # older: not new
    assert "CR-031 (blocking, issue) lock never released" in body
    assert "CR-032" not in body and "1 in code-review reports" in body
    assert "DC-012 (wrong)" in body and "rejected by the citation gate" in body
    assert "security: HIGH 1 (oldest 23 h), MEDIUM 1 (oldest 9 days), LOW 1 (oldest 19 days)" in body
    assert "appsec at 803571f, last moved 5 days ago; documenter up to date" in body
    assert subject.endswith("3 major issue(s), 0 verified resolved")


def test_the_next_brief_reports_what_changed_since_the_last_one(mission):
    shared, _, _ = mission
    run(mission, utc(2026, 11, 28, 23))
    write_register(shared, REGISTER.replace("MD-003 · HIGH · fix proposed", "MD-003 · HIGH · fixed, verified")
                   .replace("MD-001 · LOW · imported", "MD-001 · LOW · accepted risk")
                   + "\n### MD-004 · CRITICAL · new — Path escapes the workdir\n- **Found:** 2026-11-10\n")
    (_, subject, body), = run(mission, utc(2026, 11, 29, 23))
    major, rest = body.split("## Verified resolved")
    assert "MD-004 · CRITICAL" in major  # new to the register, whatever its date
    assert "CR-031" not in major  # that report was in the last brief
    assert "- MD-003 · HIGH — Token kept after exit (done)" in rest
    assert "Also closed: MD-001 (accepted risk)" in rest
    assert "CRITICAL 1" in rest and "HIGH" not in rest.split("**Open findings**")[1].split("\n")[0]
    assert subject.endswith("1 major issue(s), 1 verified resolved")


def test_the_brief_shows_the_triage_backlog_and_flags_a_stale_status(mission):
    shared, _, _ = mission
    (shared / "status").mkdir()
    (shared / "status" / "alert-triage.json").write_text(json.dumps({
        "writtenAt": "2026-11-28T22:00:00Z",
        "backlog": {"left": 3, "byBand": {"low": 2, "high": 1},
                    "oldestByBand": {"high": "2026-11-28T20:00:00Z", "low": "2026-11-25T23:00:00Z"},
                    "spentTodayUsd": 0.68, "dayBudgetUsd": 2.0, "overBudget": 0, "setAside": 1},
        "awaitingVerification": {"count": 1, "byBand": {"high": {"count": 1, "oldestSince": "2026-11-27T23:00:00Z"}}}}))
    (_, _, body), = run(mission, utc(2026, 11, 28, 23))
    assert "**Leads awaiting appsec's verification:** 1: high 1 (oldest 24 h)." in body
    assert "not yet triaged:** 3: high 1 (oldest 3 h), low 2 (oldest 3 days). Set aside 1" in body
    assert "$0.68 of $2.00" in body and "no alert triage run has published since" not in body
    (_, _, body), = run(mission, utc(2026, 11, 30, 23))
    assert "no alert triage run has published since" in body


def test_the_brief_counts_the_dependency_alerts_and_says_what_is_not_assessed(mission, tmp_path):
    shared, _, _ = mission
    (shared / "status").mkdir()
    deps = tmp_path / "dependencies.json"
    deps.write_text(json.dumps({"limitation": "x", "counts": {
        "open": 19, "production": 12, "productionBySeverity": {"medium": 8, "low": 4},
        "productionWithoutFix": 0, "developmentOnly": 5, "staleEntry": 2, "noVulnerableCopy": 0}}))
    assert publish_status.dependency_counts(str(deps))["counts"]["open"] == 19
    assert publish_status.dependency_counts(str(tmp_path / "missing.json")) is None
    (shared / "status" / "alert-triage.json").write_text(json.dumps({
        "writtenAt": "2026-11-28T22:00:00Z", "backlog": {"left": 0},
        "awaitingVerification": {"count": 0},
        "dependencies": {**publish_status.dependency_counts(str(deps)), "image": {"open": 1, "withFix": 1}}}))
    (_, _, body), = run(mission, utc(2026, 11, 28, 23))
    assert ("**Dependency alerts:** 19 open: 12 in production (medium 8, low 4); 5 development only; "
            "2 only in a stale lockfile entry.") in body
    assert "not assessed" in body and "with no vulnerable copy" not in body
    assert "**Image packages:** 1 alert(s) on files the image adds" in body


def test_the_brief_shows_the_code_queue_beside_the_alert_triage(mission):
    shared, _, _ = mission
    (shared / "status").mkdir()
    (shared / "status" / "code-queue.json").write_text(json.dumps({
        "writtenAt": "2026-11-28T22:00:00Z",
        "backlog": {"left": 12, "byBand": {"high": 2, "medium": 10},
                    "oldestByBand": {"high": "2026-11-28T20:00:00Z", "medium": "2026-11-28T10:00:00Z"},
                    "spentTodayUsd": 1.2, "dayBudgetUsd": 4.0, "overBudget": 0, "setAside": 0},
        "awaitingVerification": {"count": 1, "byBand": {"high": {"count": 1, "oldestSince": "2026-11-28T21:00:00Z"}}}}))
    (_, _, body), = run(mission, utc(2026, 11, 28, 23))
    assert "**Leads awaiting the code reviewer's verification:** 1: high 1" in body
    assert "**Changed pieces of code not yet reviewed:** 12: high 2" in body
    assert "Code review spend today $1.20 of $4.00" in body
    assert "**Alert triage:** no status published yet" in body


def test_a_report_without_a_findings_line_says_so():
    assert daily_brief.parse_findings("# r\nno line here") is None
    assert daily_brief.parse_findings("**Findings:** none.") == []
    (f,) = daily_brief.parse_findings("**Findings:** something odd")
    assert f["id"] is None and f["tags"] == set()


def test_the_triage_status_counts_findings_the_register_does_not_name(tmp_path):
    state = tmp_path / "state"
    for stamp, found in (("20261126T010000Z", ["cs-4", "cs-41"]), ("20261127T010000Z", ["cs-4", "dep-2"])):
        os.makedirs(state / "runs" / stamp)
        (state / "runs" / stamp / "findings.json").write_text(json.dumps([{"item_id": i} for i in found]))
        (state / "runs" / stamp / "summary.json").write_text(json.dumps({"commit": "abc", "backlog": {"left": 0}}))
    (state / "runs" / "notes").mkdir()
    items = tmp_path / "items.jsonl"
    items.write_text("".join(json.dumps({"id": i, "band": b}) + "\n" for i, b in (("cs-4", "high"), ("dep-2", "low"))))
    s = publish_status.status(str(state), str(items), "MD-003 from cs-41, run 20261126", 0)
    w = s["awaitingVerification"]
    assert [x["id"] for x in w["items"]] == ["cs-4", "dep-2"]  # cs-41 is in the register; cs-4 is not
    assert w["byBand"] == {"high": {"count": 1, "oldestSince": "2026-11-26T01:00:00Z"},
                           "low": {"count": 1, "oldestSince": "2026-11-27T01:00:00Z"}}
    assert s["run"] == "20261127T010000Z" and s["commit"] == "abc"
    out = tmp_path / "shared" / "status" / "alert-triage.json"
    publish_status.write_atomic(str(out), s)
    assert json.loads(out.read_text())["awaitingVerification"]["count"] == 2


def test_register_entries_of_every_area_and_the_gate_s_escalations_are_reported(mission):
    shared, _, _ = mission
    write_register(shared, REGISTER + "\n### CR-031 · HIGH · new — lock never released\n- **Found:** 2026-11-28\n")
    (shared / "reports" / "gate" / "state.json").write_text(json.dumps({"reports": {
        "register/CR-031": {"status": "rejected", "author": "code-reviewer", "rejections": 2,
                               "first_rejected_at": "2026-11-28T10:00Z"},
        "docs/2026-11-27-commits.md": {"status": "accepted", "withdrawn": ["DC-009"]},
        # Gated before the gate recorded first_rejected_at: its check time stands in.
        "code-review/2026-11-23-x.md": {"status": "rejected", "author": "code-reviewer",
                                         "escalated": True, "gated_at": "2026-11-23T21:15Z"}}}))
    (_, _, body), = run(mission, utc(2026, 11, 28, 23))
    major = body.split("## Major issues discovered")[1].split("## Verified resolved")[0]
    assert "**Code** CR-031 · HIGH · verified — lock never released" in major
    assert "rejected by the citation gate" in major
    assert major.count("lock never released") == 1  # the report's Findings line does not repeat it
    assert "code: HIGH 1" in body
    assert "**Rejected and not corrected:** 2:" in body
    assert "`register/CR-031` (code-reviewer, since 2026-11-28T10:00Z)" in body
    assert "`code-review/2026-11-23-x.md` (code-reviewer, since 2026-11-23T21:15Z)" in body
    assert "**Withdrawn to pass the gate** (read them in the rejected version): DC-009." in body


def test_the_brief_shows_the_lead_s_order_and_what_waits_to_be_placed(mission, monkeypatch):
    """register-item.placed-within-a-day: the brief shows the top of the line with its reasons,
    and every item waiting to be placed."""
    shared = mission[0]
    reg = str(shared / "reports" / "register")
    monkeypatch.setattr(daily_brief.items, "actor", lambda: "dev-lead")
    assert daily_brief.items.main([reg, "place", "MD-002", "--top", "--note", "gate before the copilots act"]) == 0
    assert daily_brief.items.main([reg, "place", "MD-003", "--top", "--note", "a leaked token first"]) == 0
    (to, subject, body), = run(mission, utc(2026, 11, 28, 23))
    order = body.split("## The lead's order")[1].split("## Recommended actions")[0]
    assert "1. MD-003 · HIGH · placed — Token kept after exit — why here: a leaked token first" in order
    assert "2. MD-002 · MEDIUM · placed" in order
    assert "**Waiting to be placed** (1, 1 for more than a day" in order
    assert "- MD-001 · LOW · verified" in order
