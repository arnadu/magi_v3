"""The report gate: register entries are gated like reports, a rejection that is not corrected
reaches the mission copilot, and a finding removed to pass is recorded as withdrawn. Offline:
the citation checker is replaced by a stub that rejects a reference marked BAD."""
import datetime as dt
import importlib.util
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
SCRIPT = REPO / "config" / "teams" / "software-factory" / "skills" / "working-agreements" / "scripts" / "report-gate.py"
spec = importlib.util.spec_from_file_location("report_gate", SCRIPT)
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
sys.path.insert(0, str(REPO / "config" / "teams" / "software-factory" / "skills" / "findings-register" / "scripts"))
import items  # noqa: E402

OWNERS = {"CR": ("code-reviewer", "code"), "MD": ("appsec", "security"), "DC": ("documenter", "documentation")}


def record(shared, iid, path, move="open"):
    """An item of the register of work whose text carries the checker's markers."""
    owner, area = OWNERS[iid[:2]]
    ev = {"at": "2026-11-28T10:00:00Z", "by": owner, "id": iid, "move": move, "path": path}
    if move == "open":
        ev.update(kind="finding", title="x", owner=owner, area=area, severity="HIGH")
    assert items.append(str(shared / "reports" / "register"), ev) == []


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
    record(shared, "CR-001", "BAD OK")
    (shared / "reports" / "register" / "README.md").write_text("BAD")  # not an item: not gated
    state = {"since": "2026-11-01", "reports": {}}
    sent = run(shared, state, 0)
    assert list(state["reports"]) == ["register/CR-001"]
    assert state["reports"]["register/CR-001"]["status"] == "rejected"
    assert sent == [("code-reviewer", "Not accepted: register/CR-001")]


def test_a_rejection_not_corrected_in_a_day_reaches_the_mission_copilot_once(shared):
    """report.rejection-followed-up"""
    p = shared / "reports" / "code-review" / "2026-11-28-change-review.md"
    p.write_text("**Findings:** CR-002 (issue) x\nBAD\n")
    state = {"since": "2026-11-01", "reports": {}}
    run(shared, state, 0)
    assert run(shared, state, 23) == []
    assert run(shared, state, 24) == [("mission-copilot", "Report gate: 1 rejection(s) not corrected")]
    assert run(shared, state, 30) == []


def test_a_second_rejection_is_reported_at_once(shared):
    record(shared, "MD-007", "BAD")
    state = {"since": "2026-11-01", "reports": {}}
    run(shared, state, 0)
    record(shared, "MD-007", "BAD still", move="update")
    sent = run(shared, state, 1)
    assert ("mission-copilot", "Report gate: 1 rejection(s) not corrected") in sent
    assert state["reports"]["register/MD-007"]["rejections"] == 2


def test_a_finding_removed_to_pass_is_recorded_as_withdrawn(shared, tmp_path):
    """report.rejection-followed-up"""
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
    record(shared, "DC-001", "OK")
    state = {"since": "2026-11-01", "reports": {}}
    run(shared, state, 0)
    first = dict(state["reports"]["register/DC-001"])
    run(shared, state, 5)
    assert state["reports"]["register/DC-001"] == first


def test_only_what_the_owner_can_correct_is_gated_not_the_notes(shared):
    record(shared, "MD-010", "OK")
    assert items.append(str(shared / "reports" / "register"), {
        "at": "2026-11-28T11:00:00Z", "by": "dev-lead", "id": "MD-010", "move": "place",
        "rank": 1, "note": "BAD", "deliverables": [{"id": "some-deliverable", "how": "BAD too"}]}) == []
    state = {"since": "2026-11-01", "reports": {}}
    assert run(shared, state, 0) == []
    assert state["reports"]["register/MD-010"]["status"] == "accepted"
