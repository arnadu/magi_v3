"""items.py: the register of work as one append-only event log (ADR-0043)."""
import json
import multiprocessing
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "config" / "teams" / "software-factory" / "skills" / "findings-register" / "scripts"))
import items  # noqa: E402


def run(reg, who, monkeypatch, *args):
    monkeypatch.setattr(items, "actor", lambda: who)
    return items.main([str(reg), *args])


def opened(reg, monkeypatch, iid="CR-018", who="code-reviewer", **extra):
    args = ["open", iid, "--title", "a defect", "--area", "code", "--severity", "MEDIUM",
            "--where", "packages/x.ts:12", "--note", "read x.ts at abc123"]
    for k, v in extra.items():
        args += [f"--{k}", v]
    return run(reg, who, monkeypatch, *args)


def test_the_life_cycle_from_open_to_done(tmp_path, monkeypatch):
    assert opened(tmp_path, monkeypatch) == 0
    assert run(tmp_path, "dev-lead", monkeypatch, "place", "CR-018", "--top", "--note", "in model-call-gate",
               "--parent", "model-call-gate") == 0
    assert run(tmp_path, "dev-lead", monkeypatch, "start", "CR-018", "--note", "next") == 0
    assert run(tmp_path, "code-reviewer", monkeypatch, "fix", "CR-018", "--ref", "abc1234") == 0
    assert run(tmp_path, "code-reviewer", monkeypatch, "confirm", "CR-018", "--note", "read the fix") == 0
    got, problems = items.replay(str(tmp_path))
    assert problems == []
    item = got["CR-018"]
    assert item["state"] == "done"
    assert item["owner"] == "code-reviewer" and item["parent"] == "model-call-gate"
    assert [h["move"] for h in item["history"]] == ["open", "place", "start", "fix", "confirm"]
    assert item["foundOn"] == item["history"][0]["at"][:10]


def test_moves_the_policy_refuses(tmp_path, monkeypatch, capsys):
    """register-item.moves-by-policy: a move the policy does not allow is refused and changes nothing."""
    assert opened(tmp_path, monkeypatch, who="appsec") == 1, "only its owner opens a CR- item"
    assert opened(tmp_path, monkeypatch, owner="appsec") == 1, "a CR- item is owned by the code reviewer"
    assert opened(tmp_path, monkeypatch) == 0
    assert opened(tmp_path, monkeypatch) == 1, "an id is opened once"
    assert run(tmp_path, "appsec", monkeypatch, "place", "CR-018", "--top", "--note", "x") == 1, "the lead places"
    assert run(tmp_path, "code-reviewer", monkeypatch, "confirm", "CR-018", "--note", "x") == 1, "not fixed"
    assert run(tmp_path, "code-reviewer", monkeypatch, "close", "CR-018", "--note", "x") == 1, "needs a reason"
    assert run(tmp_path, "code-reviewer", monkeypatch, "close", "CR-018", "--reason", "accepted risk",
               "--note", "the sponsor accepts") == 1, "an accepted risk names the decision"
    assert run(tmp_path, "code-reviewer", monkeypatch, "update", "CR-018", "--severity", "high") == 1
    err = capsys.readouterr().err
    assert "may not" in err and "needs --reason" in err and "needs --ref" in err
    assert items.replay(str(tmp_path))[0]["CR-018"]["state"] == "verified"
    assert run(tmp_path, "code-reviewer", monkeypatch, "close", "CR-018", "--reason", "mistake",
               "--note", "x.ts:12 already checks it") == 0
    assert run(tmp_path, "code-reviewer", monkeypatch, "update", "CR-018", "--title", "y") == 1, "closed"


def test_an_item_is_closed_only_for_an_allowed_reason(tmp_path, monkeypatch, capsys):
    """register-item.none-ignored: "not worth fixing" closes nothing; an accepted risk names its decision."""
    assert opened(tmp_path, monkeypatch) == 0
    close = ("close", "CR-018", "--note", "x", "--reason")
    assert run(tmp_path, "code-reviewer", monkeypatch, *close, "not worth fixing") == 1
    assert "is not one of" in capsys.readouterr().err
    assert run(tmp_path, "code-reviewer", monkeypatch, *close, "accepted risk") == 1
    assert items.replay(str(tmp_path))[0]["CR-018"]["state"] == "verified"
    assert run(tmp_path, "code-reviewer", monkeypatch, *close, "accepted risk", "--ref", "mail 12") == 0


def test_a_fix_ends_an_item_only_when_its_owner_confirms_it(tmp_path, monkeypatch):
    """register-item.owner-confirms: whoever made the fix, and the lead, cannot end the item."""
    assert opened(tmp_path, monkeypatch) == 0
    assert run(tmp_path, "documenter", monkeypatch, "fix", "CR-018", "--ref", "abc1234") == 0
    assert items.replay(str(tmp_path))[0]["CR-018"]["state"] == "fixed"
    for who in ("documenter", "dev-lead"):
        assert run(tmp_path, who, monkeypatch, "confirm", "CR-018", "--note", "x") == 1
    assert run(tmp_path, "code-reviewer", monkeypatch, "confirm", "CR-018", "--note", "read it") == 0


def test_a_line_written_by_hand_is_reported_and_left_out(tmp_path, monkeypatch, capsys):
    """register-item.history-kept: a line that breaks the schema or the policy does not count."""
    assert opened(tmp_path, monkeypatch) == 0
    with open(tmp_path / "events.jsonl", "a", encoding="utf-8") as f:
        f.write("not json\n")
        f.write(json.dumps({"at": "2026-12-08T10:00:00Z", "by": "appsec", "id": "CR-018",
                            "move": "confirm", "note": "x"}) + "\n")
        f.write(json.dumps({"at": "2026-12-08T10:00:00Z", "by": "appsec", "id": "CR-018",
                            "move": "note", "note": "x", "colour": "red"}) + "\n")
    got, problems = items.replay(str(tmp_path))
    assert got["CR-018"]["state"] == "verified"
    assert len(problems) == 4, "the confirm line breaks two rules"
    assert run(tmp_path, "appsec", monkeypatch, "check") == 1
    out = capsys.readouterr().out
    assert "line 2: not JSON" in out and "not from state verified" in out and "unknown field colour" in out


def _notes(reg, who, n):
    items.actor = lambda: who
    for i in range(n):
        assert items.main([reg, "note", "CR-018", "--note", f"{who} {i}"]) == 0


def test_concurrent_writers_never_interleave(tmp_path, monkeypatch):
    assert opened(tmp_path, monkeypatch) == 0
    procs = [multiprocessing.Process(target=_notes, args=(str(tmp_path), who, 25))
             for who in ("appsec", "documenter", "code-reviewer", "mission-copilot")]
    for p in procs:
        p.start()
    for p in procs:
        p.join()
    lines = (tmp_path / "events.jsonl").read_text().splitlines()
    assert len(lines) == 1 + 4 * 25
    assert all(json.loads(line) for line in lines)
    got, problems = items.replay(str(tmp_path))
    assert problems == [] and len(got["CR-018"]["history"]) == 101


def test_the_policy_covers_every_move_and_only_known_states():
    assert sorted(items.SCHEMA["properties"]["move"]["enum"]) == sorted(items.POLICY["moves"])
    states = {"verified", "placed", "in progress", "fixed", "done", "closed"}
    for rule in items.POLICY["moves"].values():
        assert rule["to"] in states | {None}
        assert rule["from"] == "*" or set(rule["from"]) <= states
    assert set(items.OPEN_STATES) == states - {"done", "closed"}


def test_the_lead_keeps_a_line_and_places_by_neighbour(tmp_path, monkeypatch, capsys):
    """The lead's line: a place is given relative to the top, the bottom or a placed neighbour;
    a first placement must say where; unplaced items wait at the end."""
    for iid in ("CR-001", "CR-002", "CR-003", "CR-004"):
        assert opened(tmp_path, monkeypatch, iid) == 0
    lead = lambda *a: run(tmp_path, "dev-lead", monkeypatch, *a)  # noqa: E731
    assert lead("place", "CR-001", "--top", "--note", "first") == 0
    assert lead("place", "CR-002", "--bottom", "--note", "last") == 0
    assert lead("place", "CR-003", "--before", "CR-002", "--note", "between") == 0
    assert lead("place", "CR-002", "--top", "--note", "moved up") == 0
    assert lead("place", "CR-004", "--after", "CR-099", "--note", "x") == 1, "the neighbour must be placed"
    assert lead("place", "CR-004", "--note", "no position") == 1, "a first placement says where"
    assert lead("place", "CR-001", "--note", "a new reason, same place") == 0

    found, _ = items.replay(tmp_path)
    line = items.in_line(found)
    assert [i["id"] for i in line] == ["CR-002", "CR-001", "CR-003", "CR-004"]
    assert line[-1]["state"] == "verified", "an unplaced item waits at the end"
    assert items.place_reason(found["CR-001"]) == "a new reason, same place"

    capsys.readouterr()
    assert run(tmp_path, "dev-lead", monkeypatch, "list", "--open") == 0
    out = capsys.readouterr().out.splitlines()
    assert out[0].startswith("  1. CR-002") and out[2].startswith("  3. CR-003")
    assert out[3].startswith("  to place: CR-004")


def test_the_item_in_progress_heads_the_line(tmp_path, monkeypatch):
    for iid in ("CR-001", "CR-002"):
        assert opened(tmp_path, monkeypatch, iid) == 0
    lead = lambda *a: run(tmp_path, "dev-lead", monkeypatch, *a)  # noqa: E731
    assert lead("place", "CR-001", "--top", "--note", "a") == 0
    assert lead("place", "CR-002", "--bottom", "--note", "b") == 0
    assert lead("start", "CR-002", "--note", "on it") == 0
    found, _ = items.replay(tmp_path)
    assert [i["id"] for i in items.in_line(found)] == ["CR-002", "CR-001"]


def test_an_item_is_addressed_by_several_deliverables_each_saying_how(tmp_path, monkeypatch, capsys):
    """register-item.addressed-by: links add up (many to many), a link says how, and one can be removed."""
    assert opened(tmp_path, monkeypatch) == 0
    lead = lambda *a: run(tmp_path, "dev-lead", monkeypatch, *a)  # noqa: E731
    assert lead("place", "CR-018", "--top", "--note", "a", "--deliverable", "review-before-merge",
                "--how", "the queue reviews the branch") == 0
    assert lead("place", "CR-018", "--note", "b", "--deliverable", "truncation-fix",
                "--how", "raises the cap") == 0
    assert lead("place", "CR-018", "--note", "c", "--deliverable", "truncation-fix",
                "--how", "pages the result instead") == 0
    found, problems = items.replay(tmp_path)
    assert problems == []
    assert found["CR-018"]["deliverables"] == [
        {"id": "review-before-merge", "how": "the queue reviews the branch"},
        {"id": "truncation-fix", "how": "pages the result instead"},
    ], "a second deliverable is added, not swapped in; linking one again changes its how"

    assert run(tmp_path, "code-reviewer", monkeypatch, "update", "CR-018",
               "--unlink", "review-before-merge", "--note", "not this one") == 0, "its owner may unlink"
    assert [d["id"] for d in items.replay(tmp_path)[0]["CR-018"]["deliverables"]] == ["truncation-fix"]

    capsys.readouterr()
    assert run(tmp_path, "code-reviewer", monkeypatch, "show", "CR-018") == 0
    out = capsys.readouterr().out
    assert "addressed by truncation-fix: pages the result instead" in out
    assert "history:" in out, "show keeps the history"


def test_a_link_the_register_cannot_record_is_refused(tmp_path, monkeypatch, capsys):
    """register-item.addressed-by: a link needs its how, goes with open, update or place, and names a deliverable."""
    assert opened(tmp_path, monkeypatch) == 0
    lead = lambda *a: run(tmp_path, "dev-lead", monkeypatch, *a)  # noqa: E731
    assert lead("place", "CR-018", "--top", "--note", "a", "--deliverable", "truncation-fix") == 1
    assert lead("place", "CR-018", "--top", "--note", "a", "--how", "raises the cap") == 1
    assert lead("place", "CR-018", "--top", "--note", "a", "--unlink", "truncation-fix") == 1
    assert lead("place", "CR-018", "--top", "--note", "a", "--deliverable", "Not A Slug",
                "--how", "x") == 1, "the schema refuses an id that is not a deliverable's"
    assert lead("start", "CR-018", "--note", "a", "--deliverable", "truncation-fix", "--how", "x") == 1
    err = capsys.readouterr().err
    assert "needs --how" in err and "goes with --deliverable" in err and "not linked" in err
    assert "deliverables are linked with open, update, place" in err
    assert "deliverables" not in items.replay(tmp_path)[0]["CR-018"]


def test_check_reports_a_link_to_a_deliverable_the_roadmap_lacks(tmp_path, monkeypatch, capsys):
    """register-item.addressed-by: a link names a deliverable of the roadmap."""
    reg, roadmap = tmp_path / "register", tmp_path / "roadmap.json"
    roadmap.write_text(json.dumps({"deliverables": [{"id": "truncation-fix"}]}))
    assert opened(reg, monkeypatch) == 0
    assert run(reg, "dev-lead", monkeypatch, "place", "CR-018", "--top", "--note", "a",
               "--deliverable", "truncation-fix", "--how", "raises the cap") == 0
    assert run(reg, "dev-lead", monkeypatch, "check", "--roadmap", str(roadmap)) == 0
    assert run(reg, "code-reviewer", monkeypatch, "update", "CR-018", "--deliverable", "documentation-upkeep",
               "--how", "keeps the docs true") == 0
    capsys.readouterr()
    assert run(reg, "dev-lead", monkeypatch, "check") == 0, "without --roadmap, links are not checked"
    assert run(reg, "dev-lead", monkeypatch, "check", "--roadmap", str(roadmap)) == 1
    assert "CR-018: linked to documentation-upkeep, which is not a deliverable" in capsys.readouterr().out


def test_a_link_event_as_the_mission_first_wrote_it_still_replays(tmp_path):
    """register-item.history-kept: the links written in the Software Factory before items.py had
    --deliverable (2026-12-19) are valid events, so no line of the log is rewritten."""
    (tmp_path / "events.jsonl").write_text("\n".join(json.dumps(e) for e in [
        {"at": "2026-12-15T23:47:25Z", "by": "code-reviewer", "id": "CR-049", "move": "open",
         "kind": "finding", "title": "a defect", "owner": "code-reviewer", "area": "code",
         "severity": "LOW", "foundOn": "2026-12-15"},
        {"at": "2026-12-19T12:41:02Z", "by": "dev-lead", "id": "CR-049", "move": "place",
         "note": "n-to-n model", "rank": 1.0, "deliverables": [
             {"id": "review-before-merge", "how": "fixes spend-report.mjs String.replace"}]},
    ]) + "\n")
    found, problems = items.replay(str(tmp_path))
    assert problems == []
    assert found["CR-049"]["deliverables"][0]["id"] == "review-before-merge"


def test_the_defects_open_on_a_work_branch(tmp_path, monkeypatch, capsys):
    """Whether a work branch may merge is a question to the register: its open defects, by --parent."""
    assert opened(tmp_path, monkeypatch, "CR-001", parent="model-call-gate") == 0
    assert opened(tmp_path, monkeypatch, "CR-002", parent="model-call-gate") == 0
    assert opened(tmp_path, monkeypatch, "CR-003") == 0
    assert run(tmp_path, "code-reviewer", monkeypatch, "close", "CR-002", "--reason", "mistake",
               "--note", "the branch already checks it") == 0
    capsys.readouterr()
    assert run(tmp_path, "dev-lead", monkeypatch, "list", "--open", "--parent", "model-call-gate") == 0
    out = capsys.readouterr().out
    assert "CR-001" in out and "CR-002" not in out and "CR-003" not in out
    assert run(tmp_path, "dev-lead", monkeypatch, "list", "--open", "--parent", "other-branch") == 0
    assert capsys.readouterr().out == ""
