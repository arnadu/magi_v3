"""Software Factory's alert-triage producer against its real kind descriptors: offline."""
import json
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
SKILL = REPO / "config" / "teams" / "software-factory" / "skills" / "alert-triage"
sys.path.insert(0, str(SKILL / "scripts"))
sys.path.insert(0, str(REPO / "packages" / "skills" / "review-pipeline" / "scripts"))
import produce_items  # noqa: E402
import review  # noqa: E402

ALERTS = [
    {"source": "code-scanning", "number": 7, "tool": "CodeQL", "rule": "js/path-injection", "severity": "high",
     "path": "packages/x/src/files.ts", "line": 12, "message": "path from a request"},
    {"source": "code-scanning", "number": 2, "tool": "CodeQL", "rule": "js/request-forgery", "severity": "critical",
     "path": "packages/x/src/proxy.ts", "line": 122, "message": "url from a request"},
    {"source": "dependabot", "number": 3, "package": "vite", "ecosystem": "npm", "manifest": "package-lock.json",
     "severity": "medium", "advisory": "GHSA-aaaa", "cve": None, "summary": "s", "vulnerableRange": "< 6.4.6",
     "patched": "6.4.6"},
]


@pytest.fixture
def tree(tmp_path):
    (tmp_path / "docs" / "security").mkdir(parents=True)
    (tmp_path / "scripts" / "security").mkdir(parents=True)
    (tmp_path / "docs" / "security" / "entry-points.json").write_text(json.dumps([
        {"kind": "route", "file": "packages/x/src/files.ts", "line": 10, "name": "GET /files", "tag": "file.read"}]))
    (tmp_path / "scripts" / "security" / "watched-guards.json").write_text(json.dumps({"guards": [
        {"path": "packages/x/src/proxy.ts", "invariant": "sec.safe-egress", "boundary": "TB-1",
         "why": "the only way out", "tests": ["packages/x/tests/proxy.unit.test.ts"]}]}))
    (tmp_path / "packages" / "x" / "src").mkdir(parents=True)
    for name in ("files.ts", "proxy.ts"):
        (tmp_path / "packages" / "x" / "src" / name).write_text("export {};\n")
    return tmp_path


def test_one_item_per_alert_and_per_guard(tree):
    items = produce_items.produce(ALERTS, str(tree))
    # A Dependabot alert is not a review item: the dependency report covers it, by code.
    assert [i["id"] for i in items] == ["guard-packages-x-src-proxy.ts", "cs-7", "cs-2"]
    cs7 = next(i for i in items if i["id"] == "cs-7")
    assert "serves operation `file.read`" in cs7["briefing"]
    cs2 = next(i for i in items if i["id"] == "cs-2")
    assert "watched guard" in cs2["briefing"] and "packages/x/tests/proxy.unit.test.ts" in cs2["deps"]["files"]


def test_every_item_fills_its_kind_question(tree):
    kinds = review.load_kinds(str(SKILL / "kinds"))
    for item in produce_items.produce(ALERTS, str(tree)):
        kind = kinds[item["kind"]]
        assert "{" not in kind.question.format(**item["facts"])


def test_the_kinds_name_skills_that_exist():
    for kind in review.load_kinds(str(SKILL / "kinds")).values():
        assert Path(kind.skill).is_file(), kind.skill
        assert Path(kind.recheck_skill).is_file(), kind.recheck_skill
        assert kind.positive_field in kind.schema["properties"]
        assert kind.severity_field in kind.schema["properties"]


def test_main_writes_the_items_from_a_saved_alert_list(tree, tmp_path, capsys):
    alerts = tmp_path / "alerts.json"
    alerts.write_text(json.dumps({"alerts": ALERTS}))
    ref_root = tmp_path / "ref"
    (ref_root / "magi-v3").mkdir(parents=True)
    (ref_root / "magi-v3" / "current").symlink_to(tree)
    (ref_root / "magi-v3" / "status.json").write_text(json.dumps({"commit": "a" * 40}))
    out = tmp_path / "review" / "items.jsonl"
    (tree / "package-lock.json").write_text(json.dumps({"packages": {
        "": {"name": "magi-v3", "dependencies": {"vite": "^6"}},
        "node_modules/vite": {"version": "6.4.5"}}}))
    deps = tmp_path / "review" / "dependencies.json"
    assert produce_items.main(["--reference", "magi-v3", "--out", str(out), "--alerts", str(alerts),
                               "--dependencies", str(deps)], reference_root=str(ref_root)) == 0
    assert len(out.read_text().splitlines()) == 3
    assert json.loads(capsys.readouterr().out)["byKind"] == {"guard": 1, "code-scanning": 2}
    rep = json.loads(deps.read_text())
    assert rep["counts"]["production"] == 1 and rep["alerts"][0]["number"] == 3
    assert "a" * 12 in (tmp_path / "review" / "dependencies.md").read_text()


def test_main_refuses_a_reference_copy_not_yet_rebuilt(tree, tmp_path, capsys):
    alerts = tmp_path / "alerts.json"
    alerts.write_text(json.dumps({"alerts": ALERTS}))
    ref_root = tmp_path / "ref"
    (ref_root / "magi-v3").mkdir(parents=True)
    (ref_root / "magi-v3" / "current").symlink_to(tree)  # no status.json yet
    out = tmp_path / "review" / "items.jsonl"
    assert produce_items.main(["--reference", "magi-v3", "--out", str(out), "--alerts", str(alerts),
                               "--wait-seconds", "0"], reference_root=str(ref_root)) == 3
    assert not out.exists()
    assert "not ready" in capsys.readouterr().err


def test_the_wait_ends_when_the_copy_appears(tree, tmp_path):
    ref_root = tmp_path / "ref"
    (ref_root / "magi-v3").mkdir(parents=True)
    (ref_root / "magi-v3" / "current").symlink_to(tree)
    sleeps = []

    def sleep(s):
        sleeps.append(s)
        (ref_root / "magi-v3" / "status.json").write_text("{}")

    assert produce_items.wait_for_reference(str(ref_root), "magi-v3", None, 60, sleep=sleep)
    assert len(sleeps) == 1


def test_priority_is_severity_plus_a_boundary_bonus_and_guards_first(tree):
    (tree / "docs" / "security" / "threat-model.md").write_text(
        "# TM\n\n## Implementing Files by Boundary\n\n### TB-1\n- `packages/x/src/files.ts` — reads files\n"
        "- `packages/y/` — all of it\n\n## Next section\n- `packages/x/src/proxy.ts` — not a boundary list\n")
    items = {i["id"]: i for i in produce_items.produce(ALERTS, str(tree))}
    assert items["guard-packages-x-src-proxy.ts"]["priority"] == produce_items.GUARD
    assert (items["cs-7"]["priority"], items["cs-7"]["band"]) == (30 + produce_items.BOUNDARY_BONUS, "high")
    assert (items["cs-2"]["priority"], items["cs-2"]["band"]) == (40, "critical")


def test_without_a_threat_model_every_alert_is_ranked_by_severity_alone(tree):
    items = {i["id"]: i for i in produce_items.produce(ALERTS, str(tree))}
    assert items["cs-7"]["priority"] == 30


def summary(counts, findings=0):
    return {"commit": "a" * 40, "counts": counts, "findings": findings,
            "backlog": {"left": 3, "byBand": {"high": 1, "low": 2}, "oldestWaitingSince": "2026-11-27T04:00:00Z",
                        "spentTodayUsd": 0.4, "dayBudgetUsd": 2}}


def test_the_agent_is_mailed_for_a_finding_or_trouble_and_once_a_day_otherwise():
    import notify_triage
    s, b, daily = notify_triage.decide("20261127T0500Z", summary({"finding": 1}, findings=1), "2026-11-27", "2026-11-27")
    assert s == "Alert triage: 1 lead(s) to verify" and not daily
    assert "3 left (1 high, 2 low)" in b and "$0.4 spent today of $2" in b
    s, _, _ = notify_triage.decide("x", summary({"negative": 2, "incomplete": 1}), "2026-11-27", "2026-11-27")
    assert s == "Alert triage: 1 incomplete"
    quiet = summary({"negative": 2, "deferred": 3})
    assert notify_triage.decide("x", quiet, "2026-11-27", "2026-11-27") is None
    s, _, daily = notify_triage.decide("x", quiet, "2026-11-28", "2026-11-27")
    assert s == "Alert triage: daily backlog" and daily



def test_waiting_leads_are_in_every_mail_and_a_long_wait_sends_a_reminder_every_4_hours():
    import calendar
    import time

    import notify_triage
    now = calendar.timegm(time.strptime("2026-12-04T12:00:00", "%Y-%m-%dT%H:%M:%S"))
    awaiting = {"count": 8, "byBand": {"high": {"count": 6, "oldestSince": "2026-12-04T03:20:36Z"},
                                       "medium": {"count": 2, "oldestSince": "2026-12-04T01:20:34Z"}}}
    quiet = summary({"negative": 2, "deferred": 3})
    s, b, daily = notify_triage.decide("x", quiet, "2026-12-04", "2026-12-04", "Code review",
                                       "code-queue", awaiting=awaiting, now=now)
    assert s == "Code review: 8 lead(s) waiting for you" and not daily
    assert "8 lead(s), the oldest since 2026-12-04T01:20:34Z (11 h)" in b
    # Reminded 3 hours ago: silent; 4 hours ago: again.
    assert notify_triage.decide("x", quiet, "2026-12-04", "2026-12-04", awaiting=awaiting, now=now,
                                last_reminder=now - 3 * 3600) is None
    assert notify_triage.decide("x", quiet, "2026-12-04", "2026-12-04", awaiting=awaiting, now=now,
                                last_reminder=now - 4 * 3600) is not None
    # A lead waiting under 2 hours: no reminder, but a lead mail still carries the line.
    fresh = {"count": 1, "byBand": {"low": {"count": 1, "oldestSince": "2026-12-04T11:00:00Z"}}}
    assert notify_triage.decide("x", quiet, "2026-12-04", "2026-12-04", awaiting=fresh, now=now) is None
    _, b, _ = notify_triage.decide("x", summary({"finding": 1}, findings=1), "2026-12-04", "2026-12-04",
                                   awaiting=fresh, now=now)
    assert "1 lead(s), the oldest since 2026-12-04T11:00:00Z (1 h)" in b
    # Nothing waiting: as before.
    assert notify_triage.decide("x", quiet, "2026-12-04", "2026-12-04", awaiting={"count": 0},
                                now=now) is None

IMAGE_ALERT = {"source": "code-scanning", "number": 88, "tool": "Trivy", "rule": "CVE-2026-140252",
               "severity": "high", "path": "usr/local/lib/node_modules/npm/node_modules/tar/package.json",
               "line": 1, "message": "Package: tar\nInstalled Version: 7.5.22\nVulnerability CVE-2026-140252\n"
                                     "Severity: HIGH\nFixed Version: 8.0.0"}


def test_an_alert_on_a_file_the_repository_does_not_hold_is_reported_not_investigated(tree, tmp_path):
    items = produce_items.produce(ALERTS + [IMAGE_ALERT], str(tree))
    assert "cs-88" not in [i["id"] for i in items]
    (tree / "package-lock.json").write_text(json.dumps({"packages": {"": {"name": "magi-v3"}}}))
    ref = tmp_path / "refdir"
    ref.mkdir()
    out = tmp_path / "deps.json"
    produce_items.write_dependencies(ALERTS + [IMAGE_ALERT], str(tree), str(ref), str(out))
    rep = json.loads(out.read_text())
    assert rep["image"]["counts"] == {"open": 1, "withFix": 1}
    row = rep["image"]["alerts"][0]
    assert (row["package"], row["installed"], row["fixed"]) == ("tar", "7.5.22", "8.0.0")
    assert row["origin"].startswith("npm, bundled with Node")
    md = (tmp_path / "deps.md").read_text()
    assert "# Image packages" in md and "`tar` 7.5.22" in md


def test_the_task_check_covers_the_code_queue_too(tmp_path):
    import subprocess

    script = SKILL / "scripts" / "check_triage.sh"
    shared, work = tmp_path / "shared", tmp_path / "work"
    (shared / "schedules").mkdir(parents=True)
    env = {"PATH": "/usr/bin:/bin", "WORKDIR": str(work), "SHARED_DIR": str(shared), "AGENT_ID": "code-reviewer"}

    def check(*args):
        r = subprocess.run(["bash", str(script), *args], env=env, capture_output=True, text=True)
        return r.returncode, r.stdout

    assert check("scheduled", "code-queue")[0] == 1
    (shared / "schedules" / "code-queue.json").write_text(json.dumps({"cron": "20 * * * *", "jobSpec": {
        "scriptPath": "/x/skills/_team/code-queue/scripts/run_code_review.sh",
        "args": ["/s", "/w", "--notify", "code-reviewer"]}}))
    rc, out = check("scheduled", "code-queue")
    assert rc == 1 and "no run has finished" in out
    run = work / "code-review" / "state" / "runs" / "20261202T012000Z"
    run.mkdir(parents=True)
    (run / "summary.json").write_text(json.dumps({"counts": {"negative": 3}}))
    rc, out = check("scheduled", "code-queue")
    assert rc == 0 and "notifies code-reviewer" in out
    assert check("scheduled")[0] == 1  # alert-triage, the default, is not scheduled here
    assert "unknown queue" in check("scheduled", "nope")[1]
