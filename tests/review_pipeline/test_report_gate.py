"""The report gate: register entries are gated like reports, a rejection that is not corrected
reaches the mission copilot, and a finding removed to pass is recorded as withdrawn. Offline:
the citation checker is replaced by a stub that rejects a reference marked BAD."""
import datetime as dt
import importlib.util
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
SCRIPT = REPO / "config" / "teams" / "software-factory" / "skills" / "working-agreements" / "scripts" / "report-gate.py"
spec = importlib.util.spec_from_file_location("report_gate", SCRIPT)
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)


class Checker:
    WARN_KINDS = {"snippet"}

    @staticmethod
    def check(text, clone):
        return [("file", w, w != "BAD", "not in the repository") for w in text.split() if w in ("BAD", "OK")]


def at(hours):
    return dt.datetime(2026, 11, 28, 12, tzinfo=dt.timezone.utc) + dt.timedelta(hours=hours)


@pytest.fixture
def shared(tmp_path):
    for d in ("register", "code-review"):
        (tmp_path / "reports" / d).mkdir(parents=True)
    return tmp_path


def run(shared, state, hours):
    sent = []
    gate.run(str(shared), "clone", state, Checker, at(hours), lambda to, s, b: sent.append((to, s)))
    return sent


def test_a_register_entry_is_gated_and_mailed_to_its_owner(shared):
    (shared / "reports" / "register" / "CR-001.md").write_text("### CR-001 · HIGH · new — x\nBAD OK\n")
    (shared / "reports" / "register" / "README.md").write_text("BAD")  # not an entry: not gated
    state = {"since": "2026-11-01", "reports": {}}
    sent = run(shared, state, 0)
    assert list(state["reports"]) == ["register/CR-001.md"]
    assert state["reports"]["register/CR-001.md"]["status"] == "rejected"
    assert sent == [("code-reviewer", "Not accepted: register/CR-001.md")]


def test_a_rejection_not_corrected_in_a_day_reaches_the_mission_copilot_once(shared):
    p = shared / "reports" / "code-review" / "2026-11-28-change-review.md"
    p.write_text("**Findings:** CR-002 (issue) x\nBAD\n")
    state = {"since": "2026-11-01", "reports": {}}
    run(shared, state, 0)
    assert run(shared, state, 23) == []
    assert run(shared, state, 24) == [("mission-copilot", "Report gate: 1 rejection(s) not corrected")]
    assert run(shared, state, 30) == []


def test_a_second_rejection_is_reported_at_once(shared):
    p = shared / "reports" / "register" / "MD-007.md"
    p.write_text("BAD\n")
    state = {"since": "2026-11-01", "reports": {}}
    run(shared, state, 0)
    p.write_text("BAD still\n")
    sent = run(shared, state, 1)
    assert ("mission-copilot", "Report gate: 1 rejection(s) not corrected") in sent
    assert state["reports"]["register/MD-007.md"]["rejections"] == 2


def test_a_finding_removed_to_pass_is_recorded_as_withdrawn(shared, tmp_path):
    p = shared / "reports" / "code-review" / "2026-11-28-change-review.md"
    p.write_text("CR-002 BAD\nCR-003 OK\n")
    state = {"since": "2026-11-01", "reports": {}}
    run(shared, state, 0)
    p.write_text("CR-003 OK\n")
    run(shared, state, 2)
    r = state["reports"]["code-review/2026-11-28-change-review.md"]
    assert r["status"] == "accepted" and r["withdrawn"] == ["CR-002"]
    gate.write_ledger(str(tmp_path), state)
    assert "CR-002" in (tmp_path / "ledger.md").read_text()


def test_an_unchanged_document_is_not_gated_again(shared):
    (shared / "reports" / "register" / "DC-001.md").write_text("OK\n")
    state = {"since": "2026-11-01", "reports": {}}
    run(shared, state, 0)
    first = dict(state["reports"]["register/DC-001.md"])
    run(shared, state, 5)
    assert state["reports"]["register/DC-001.md"] == first
