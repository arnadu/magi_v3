"""fix_claims.py: Fixes-finding trailers and closed alerts reach the entry's owner, once."""
import contextlib
import io
import json
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "config" / "teams" / "software-factory" / "skills" / "findings-register" / "scripts"))
import convert_register  # noqa: E402
import fix_claims  # noqa: E402
import items  # noqa: E402


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout


def commit(work, name, message):
    (work / name).write_text(name)
    git(work, "add", name)
    git(work, "commit", "-q", "-m", message)
    return git(work, "rev-parse", "HEAD").strip()


def entry(register, entry_id, owner, heading="LOW · new — a defect", extra=""):
    (register / f"{entry_id}.md").write_text(
        f"### {entry_id} · {heading}\n- **Owner:** {owner}\n- **Found:** 2026-12-04{extra}\n")


def world(tmp_path):
    work = tmp_path / "work"
    work.mkdir()
    git(work, "init", "-q", "-b", "main")
    git(work, "config", "user.email", "t@example.com")
    git(work, "config", "user.name", "t")
    base = commit(work, "a", "first")
    ref = tmp_path / "reference" / "magi-v3"
    ref.mkdir(parents=True)
    register = tmp_path / "register"
    register.mkdir()
    entry(register, "CR-009", "code-reviewer")
    entry(register, "MD-004", "appsec", extra=" (item: cs-12, run 20261201T000000Z)")
    entry(register, "MD-005", "appsec", heading="LOW · fixed, verified — done", extra=" (item: cs-13)")
    entry(register, "DC-001", "documenter")
    with contextlib.redirect_stdout(io.StringIO()):
        assert convert_register.main([str(register), "--write"]) == 0
    return work, ref, register, base


def mirror(work, ref):
    git(work, "clone", "-q", "--mirror", str(work), str(ref / "mirror.git"))
    head = git(work, "rev-parse", "HEAD").strip()
    (ref / "status.json").write_text(json.dumps({"commit": head}))
    return head


def test_trailers_name_entries_and_route_by_owner(tmp_path, capsys):
    work, ref, register, base = world(tmp_path)
    commit(work, "b", "fix: one\n\nBody text naming CR-001 in prose.\n\nFixes-finding: CR-009, DC-001")
    commit(work, "c", "chore: no trailer")
    commit(work, "d", "fix: two\n\nFixes-finding: XX-999")
    mirror(work, ref)
    state = tmp_path / "state"
    (state).mkdir()
    (state / "fix-claims-cursor.json").write_text(json.dumps({"commit": base}))
    code = fix_claims.main(["commits", "--state", str(state), "--register", str(register),
                            "--dry-run"], reference_root=str(tmp_path / "reference"))
    assert code == 0
    out = capsys.readouterr()
    sent = {m["to"]: m for m in map(json.loads, out.out.splitlines())}
    assert set(sent) == {"code-reviewer", "documenter"}
    assert sent["code-reviewer"]["subject"] == "Fix claimed: CR-009"
    assert '"fix: one" claims to fix it' in sent["code-reviewer"]["body"]
    assert "CR-001" not in out.out  # prose is not a claim
    assert "XX-999" in out.err  # no such entry: reported, not mailed
    # A dry run leaves the cursor where it was.
    assert json.loads((state / "fix-claims-cursor.json").read_text())["commit"] == base


def test_cursor_moves_after_sending_and_nothing_is_announced_twice(tmp_path, monkeypatch):
    work, ref, register, base = world(tmp_path)
    commit(work, "b", "fix: one\n\nFixes-finding: CR-009")
    head = mirror(work, ref)
    state = tmp_path / "state"
    state.mkdir()
    (state / "fix-claims-cursor.json").write_text(json.dumps({"commit": base}))
    calls = []
    monkeypatch.setattr(fix_claims, "send", lambda by_owner, subject, dry: calls.append(by_owner))
    args = ["commits", "--state", str(state), "--register", str(register)]
    monkeypatch.setattr(items, "actor", lambda: "code-reviewer")
    fix_claims.main(args, reference_root=str(tmp_path / "reference"))
    assert list(calls[0]) == ["code-reviewer"]
    # The claim is recorded: the item is fixed, naming the commit, until its owner verifies it.
    fixed = items.replay(str(register))[0]["CR-009"]
    assert fixed["state"] == "fixed" and fixed["history"][-1]["ref"].startswith("commit ")
    assert json.loads((state / "fix-claims-cursor.json").read_text())["commit"] == head
    fix_claims.main(args, reference_root=str(tmp_path / "reference"))
    assert len(calls) == 1  # same head: nothing to do


def test_first_run_looks_back_since_days(tmp_path):
    work, ref, _, _ = world(tmp_path)
    commit(work, "b", "fix: recent\n\nFixes-finding: CR-009")
    head = mirror(work, ref)
    claims = fix_claims.claimed_in_commits(str(ref / "mirror.git"), None, head, 2)
    assert [c[0] for c in claims] == ["CR-009"]


def test_a_closed_alert_is_a_claimed_fix_for_open_entries_only_once(tmp_path, capsys):
    _, _, register, _ = world(tmp_path)
    state = tmp_path / "state"
    alerts = tmp_path / "alerts.json"
    alerts.write_text(json.dumps([{"number": 7}]))  # cs-12 and cs-13 are closed
    args = ["alerts", "--state", str(state), "--register", str(register), "--alerts", str(alerts)]
    fix_claims.main(args + ["--dry-run"])
    sent = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert [(m["to"], m["subject"]) for m in sent] == [("appsec", "Fix claimed: MD-004")]
    assert "cs-12 is no longer open" in sent[0]["body"]  # MD-005 is already verified fixed


def test_alerts_are_announced_once_and_a_failed_fetch_announces_nothing(tmp_path, monkeypatch):
    _, _, register, _ = world(tmp_path)
    state = tmp_path / "state"
    alerts = tmp_path / "alerts.json"
    alerts.write_text(json.dumps([]))
    calls = []
    monkeypatch.setattr(fix_claims, "send", lambda by_owner, subject, dry: calls.append(by_owner))
    args = ["alerts", "--state", str(state), "--register", str(register), "--alerts", str(alerts)]
    monkeypatch.setattr(items, "actor", lambda: "appsec")
    fix_claims.main(args)
    fix_claims.main(args)
    assert [list(c) for c in calls] == [["appsec"], []]
    assert items.replay(str(register))[0]["MD-004"]["state"] == "fixed"
    alerts.write_text("not json")
    assert fix_claims.main(args) == 0
    assert len(calls) == 2


def test_a_fix_confirmed_on_its_work_branch_is_not_announced_again_when_it_merges(tmp_path, capsys):
    work, ref, register, base = world(tmp_path)
    commit(work, "b", "fix: on a branch, merged\n\nFixes-finding: MD-005, CR-009")
    mirror(work, ref)
    state = tmp_path / "state"
    state.mkdir()
    (state / "fix-claims-cursor.json").write_text(json.dumps({"commit": base}))
    assert fix_claims.main(["commits", "--state", str(state), "--register", str(register),
                            "--dry-run"], reference_root=str(tmp_path / "reference")) == 0
    sent = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert [m["to"] for m in sent] == ["code-reviewer"]  # MD-005 is done: nothing to verify
