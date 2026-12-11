"""magi-admin (ADR-0044): the shared folder's access by the team's group, and request files
that only their author can change (F-088).

The script runs as root on a mission machine; here it runs as the current user on a temporary
tree the user owns, with the user's own group standing in for magi-shared. What is checked is
the access lists it leaves, byte for byte against what `setfacl` writes where `setfacl` exists.
"""

import errno
import importlib.machinery
import importlib.util
import json
import os
import shutil
import stat as stat_mod
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "packages/agent-runtime-worker/scripts/magi-admin"
_loader = importlib.machinery.SourceFileLoader("magi_admin", str(SCRIPT))
_spec = importlib.util.spec_from_loader("magi_admin", _loader)
ma = importlib.util.module_from_spec(_spec)
_loader.exec_module(ma)

GID = os.getgid()
ME = os.getuid()
SETFACL = shutil.which("setfacl")


def acl(path, name=ma.ACCESS):
    """The list as the kernel applies it: a minimal access list is kept as mode bits only."""
    try:
        return ma.decode(os.getxattr(path, name, follow_symlinks=False))
    except OSError as e:
        if e.errno != errno.ENODATA:
            raise
        return ma.from_mode(os.lstat(path).st_mode) if name == ma.ACCESS else None


def group_perm(path, name=ma.ACCESS):
    entries = acl(path, name)
    return None if entries is None else ma.effective_group(entries, GID)


def run(root, change=True):
    walk = ma.Walk(GID, change=change)
    fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
    try:
        walk.run(fd)
    finally:
        os.close(fd)
    return walk


@pytest.fixture
def shared(tmp_path):
    if ME < ma.FIRST_AGENT_UID:
        pytest.skip("the tests' files must be owned by an agent-range uid")
    root = tmp_path / "shared"
    root.mkdir()
    try:
        os.setxattr(root, ma.ACCESS, ma.encode(ma.from_mode(0o755)))
    except OSError as e:
        pytest.skip(f"no POSIX ACL support here: {e.strerror}")
    return root


def test_a_folder_made_before_the_agent_joined_becomes_the_groups(shared):
    (shared / "reports/register").mkdir(parents=True)
    (shared / "reports/register/events.jsonl").write_text("{}\n")
    os.chmod(shared / "reports/register/events.jsonl", 0o600)

    run(shared)

    assert group_perm(shared / "reports") == 7
    assert group_perm(shared / "reports", ma.DEFAULT) == 7
    assert group_perm(shared / "reports/register") == 7
    assert group_perm(shared / "reports/register/events.jsonl") == 6


def test_whats_made_later_inherits_the_groups_access(shared):
    (shared / "notes").mkdir()
    run(shared)
    (shared / "notes/later").mkdir()
    (shared / "notes/later/file.md").write_text("x")
    assert group_perm(shared / "notes/later") == 7
    assert group_perm(shared / "notes/later/file.md") & 6 == 6


def test_an_executable_keeps_its_execute_bit_for_the_group(shared):
    script = shared / "run.sh"
    script.write_text("#!/bin/sh\n")
    os.chmod(script, 0o700)
    run(shared)
    assert group_perm(script) == 7


def test_existing_entries_are_kept(shared):
    (shared / "data").mkdir()
    other_uid = 60001
    entries = ma.with_mask(ma.from_mode(0o750) + [(ma.USER, 5, other_uid)])
    os.setxattr(shared / "data", ma.ACCESS, ma.encode(entries))
    run(shared)
    after = acl(shared / "data")
    assert (ma.USER, 5, other_uid) in after
    assert ma.effective_group(after, GID) == 7


@pytest.mark.skipif(SETFACL is None, reason="setfacl not installed")
def test_the_lists_written_match_setfacl(shared):
    mine, theirs = shared / "mine", shared / "theirs"
    for d in (mine, theirs):
        d.mkdir()
        os.chmod(d, 0o750)
    run(shared)
    subprocess.run([SETFACL, "-m", f"g:{GID}:rwx,d:g:{GID}:rwx", str(theirs)], check=True)
    assert os.getxattr(mine, ma.ACCESS) == os.getxattr(theirs, ma.ACCESS)
    assert os.getxattr(mine, ma.DEFAULT) == os.getxattr(theirs, ma.DEFAULT)


def test_convert_twice_changes_nothing_the_second_time(shared):
    (shared / "a/b").mkdir(parents=True)
    (shared / "a/b/c.txt").write_text("x")
    first = run(shared)
    second = run(shared)
    assert first.counts["granted"] == 3
    assert second.counts["granted"] == 0
    assert second.problems == []


def test_report_changes_nothing_and_names_what_the_group_cannot_reach(shared):
    (shared / "private").mkdir()
    (shared / "private/x.md").write_text("x")
    before = acl(shared / "private")

    walk = run(shared, change=False)

    assert acl(shared / "private") == before
    assert acl(shared / "private", ma.DEFAULT) is None
    assert {p["path"] for p in walk.problems} == {"private", "private/x.md"}


def test_a_symbolic_link_is_not_followed(shared, tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "secret").write_text("x")
    before = acl(outside)
    (shared / "link").symlink_to(outside)
    (shared / "file-link").symlink_to(outside / "secret")

    walk = run(shared)

    assert acl(outside) == before
    assert acl(outside, ma.DEFAULT) is None
    assert group_perm(outside / "secret") == 0
    assert {p["path"] for p in walk.problems} == {"link", "file-link"}


def test_a_hard_link_is_left_as_it_is(shared, tmp_path):
    target = tmp_path / "elsewhere"
    target.write_text("x")
    os.link(target, shared / "linked")
    walk = run(shared)
    assert group_perm(target) == 0
    assert [p["path"] for p in walk.problems] == ["linked"]


def test_an_entry_swapped_for_a_link_between_listing_and_opening_is_not_followed(
        shared, tmp_path, monkeypatch):
    outside = tmp_path / "outside"
    outside.mkdir()
    (shared / "victim").mkdir()
    real_stat = os.stat

    def swapping_stat(name, *args, **kwargs):
        st = real_stat(name, *args, **kwargs)
        if name == "victim":
            os.rmdir(shared / "victim")
            (shared / "victim").symlink_to(outside)
        return st

    monkeypatch.setattr(ma.os, "stat", swapping_stat)
    walk = run(shared)
    assert group_perm(outside) == 0
    assert [p["path"] for p in walk.problems] == ["victim"]


def test_the_skill_tiers_are_not_entered(shared):
    for tier in ("skills/_platform/a", "skills/_team/b"):
        (shared / tier).mkdir(parents=True)
    run(shared)
    assert acl(shared / "skills/_platform", ma.DEFAULT) is None
    assert acl(shared / "skills/_team/b", ma.DEFAULT) is None
    assert group_perm(shared / "skills") == 7


def test_what_the_daemon_or_root_owns_is_left_alone(shared, monkeypatch):
    (shared / "daemon-owned").mkdir()
    monkeypatch.setattr(ma, "FIRST_AGENT_UID", ME + 1)
    run(shared)
    assert acl(shared / "daemon-owned", ma.DEFAULT) is None


def test_a_request_file_loses_every_other_agents_access(shared):
    for drop in sorted(ma.DROP_DIRS):
        d = shared / drop
        d.mkdir(parents=True)
        f = d / "req.json"
        f.write_text("{}")
        entries = ma.with_mask(ma.from_mode(0o644) + [(ma.USER, 7, 60002), (ma.GROUP_ENTRY, 7, GID)])
        os.setxattr(f, ma.ACCESS, ma.encode(entries))

    walk = run(shared)

    for drop in ma.DROP_DIRS:
        after = acl(shared / drop / "req.json")
        assert not any(e[0] in ma.NAMED for e in after), drop
        assert (ma.USER_OBJ, 6, ma.NO_ID) in after
    assert walk.counts["requestsClosed"] == len(ma.DROP_DIRS)


def test_a_request_file_is_never_given_to_the_group(shared):
    (shared / "schedules").mkdir()
    (shared / "schedules/mine.json").write_text("{}")
    run(shared)
    assert group_perm(shared / "schedules/mine.json") == 0


def test_report_names_a_request_others_can_change(shared):
    (shared / "jobs/pending").mkdir(parents=True)
    f = shared / "jobs/pending/x.json"
    f.write_text("{}")
    os.setxattr(f, ma.ACCESS, ma.encode(ma.with_mask(ma.from_mode(0o600) + [(ma.USER, 6, 60002)])))
    walk = run(shared, change=False)
    assert {"path": "jobs/pending/x.json", "problem": "a request other agents can change"} in walk.problems
    assert acl(f) != ma.strip_named(acl(f))


def test_the_mission_id_is_checked_before_anything_is_opened():
    for bad in ("../etc", "a/b", "", "A", "-x", "x" * 64):
        with pytest.raises(ma.Usage):
            ma.open_shared(bad)


def test_the_command_line_takes_only_its_two_verbs():
    for argv in ([], ["convert"], ["restore", "m"], ["convert", "m", "extra"]):
        with pytest.raises(ma.Usage):
            ma.main(argv)


def test_the_script_prints_one_json_object(shared, monkeypatch, capsys, tmp_path):
    missions = tmp_path / "missions"
    (missions / "m1").mkdir(parents=True)
    shared.rename(missions / "m1/shared")
    monkeypatch.setattr(ma, "MISSIONS_ROOT", str(missions))
    monkeypatch.setattr(ma.grp, "getgrnam", lambda name: type("G", (), {"gr_gid": GID}))
    assert ma.main(["report", "m1"]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["verb"] == "report" and out["missionId"] == "m1" and out["problems"] == []


def test_a_link_on_the_way_to_the_shared_folder_is_refused(monkeypatch, tmp_path):
    real = tmp_path / "real"
    (real / "m1/shared").mkdir(parents=True)
    (tmp_path / "missions").symlink_to(real)
    monkeypatch.setattr(ma, "MISSIONS_ROOT", str(tmp_path / "missions"))
    with pytest.raises(OSError):
        ma.open_shared("m1")


def test_a_drop_folder_renamed_by_an_agent_is_still_a_drop_folder(shared, monkeypatch):
    # The daemon owns drop folders; here the test's user stands in for the daemon (below the
    # agent range) and for the author of the request (an agent uid), as on a machine.
    renamed = shared / "zz"
    renamed.mkdir()
    os.chmod(renamed, 0o1777)
    f = renamed / "teammate.json"
    f.write_text("{}")
    os.setxattr(f, ma.ACCESS, ma.encode(ma.with_mask(ma.from_mode(0o644) + [(ma.USER, 6, 60002)])))
    real_fstat, real_stat = os.fstat, os.stat

    def as_daemon(st, path_is_dir):
        if path_is_dir and stat_mod.S_IMODE(st.st_mode) == 0o1777:
            return os.stat_result((st.st_mode, st.st_ino, st.st_dev, st.st_nlink, 0, st.st_gid,
                                   st.st_size, st.st_atime, st.st_mtime, st.st_ctime))
        return st

    monkeypatch.setattr(ma.os, "fstat", lambda fd: as_daemon(real_fstat(fd), stat_mod.S_ISDIR(real_fstat(fd).st_mode)))

    walk = run(shared)

    assert not any(e[0] in ma.NAMED for e in acl(f))
    assert group_perm(f) == 0
    assert walk.counts["requestsClosed"] == 1

