"""magi-task's git-mirror against a local repository: offline.

The script runs as written except for three lines, each replaced with the test's equivalent: its
fixed root (a temporary folder), its caller check (it must run as magi-platform) and its
GitHub-only URL rule with the HTTPS-only protocol rule (the origin is a local folder). Everything
else, the fetch, the snapshots, the work-branch copies and their removal, is the shipped code.
"""
import json
import os
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "packages/agent-runtime-worker/scripts/magi-task"
ENV = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t",
       "GIT_COMMITTER_EMAIL": "t@t"}


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, env=ENV, check=True, capture_output=True,
                          text=True).stdout.strip()


def patched(tmp, root):
    text = SCRIPT.read_text()
    swaps = [
        ("ROOT=/var/lib/magi/reference", f"ROOT={root}"),
        ('[ "$(id -un)" = magi-platform ] || fail "must run as magi-platform"', ":"),
        ("check_url() {", "check_url() { return 0;"),
        ("-c protocol.allow=never -c protocol.https.allow=always", "-c protocol.allow=always"),
    ]
    for old, new in swaps:
        assert text.count(old) == 1, f"the script no longer holds: {old}"
        text = text.replace(old, new)
    path = tmp / "magi-task"
    path.write_text(text)
    path.chmod(0o755)
    return path


@pytest.fixture
def world(tmp_path):
    up = tmp_path / "up"
    up.mkdir()
    git(up, "init", "-q", "-b", "main")
    (up / "a.txt").write_text("main\n")
    git(up, "add", ".")
    git(up, "commit", "-q", "-m", "a")
    root = tmp_path / "reference"
    root.mkdir()
    return {"up": up, "root": root, "task": patched(tmp_path, root)}


def mirror(w, name="magi-v3"):
    r = subprocess.run([str(w["task"]), "git-mirror", name, str(w["up"]), "main"], env=ENV,
                       capture_output=True, text=True)
    return r


def status(w, name):
    return json.loads((w["root"] / name / "status.json").read_text())


def test_a_work_branch_is_a_reference_copy_of_its_own(world):
    up = world["up"]
    git(up, "checkout", "-q", "-b", "work/item-one")
    (up / "a.txt").write_text("branch\n")
    git(up, "commit", "-q", "-am", "b")
    head = git(up, "rev-parse", "HEAD")
    git(up, "checkout", "-q", "main")

    r = mirror(world)
    assert r.returncode == 0, r.stderr
    main = status(world, "magi-v3")
    assert r.stdout.strip() == main["commit"] == git(up, "rev-parse", "main")

    copy = world["root"] / "magi-v3--item-one"
    st = status(world, "magi-v3--item-one")
    assert st["commit"] == head and st["branch"] == "work/item-one"
    assert (copy / "current" / "a.txt").read_text() == "branch\n"
    assert os.readlink(copy / "mirror.git") == "../magi-v3/mirror.git"
    assert (world["root"] / "magi-v3" / "current" / "a.txt").read_text() == "main\n"


def test_a_rewritten_branch_is_replaced_and_a_deleted_one_removed(world):
    up = world["up"]
    git(up, "branch", "work/gone")
    git(up, "checkout", "-q", "-b", "work/kept")
    git(up, "commit", "-q", "--allow-empty", "-m", "first")
    git(up, "checkout", "-q", "main")
    assert mirror(world).returncode == 0
    assert (world["root"] / "magi-v3--gone").is_dir()

    git(up, "branch", "-D", "-q", "work/gone")
    git(up, "checkout", "-q", "work/kept")
    git(up, "commit", "-q", "--amend", "--allow-empty", "-m", "rewritten")
    rewritten = git(up, "rev-parse", "HEAD")
    git(up, "checkout", "-q", "main")
    assert mirror(world).returncode == 0
    assert not (world["root"] / "magi-v3--gone").exists()
    assert status(world, "magi-v3--kept")["commit"] == rewritten


def test_only_work_branches_with_a_slug_get_a_copy(world):
    up = world["up"]
    for b in ("other", "work/a/b", "work/Upper"):
        git(up, "branch", b)
    r = mirror(world)
    assert r.returncode == 0, r.stderr
    copies = sorted(p.name for p in world["root"].iterdir() if p.name != "magi-v3")
    assert copies == []
    assert "work/a/b skipped" in r.stderr and "work/Upper skipped" in r.stderr


def test_a_name_holding_a_double_hyphen_is_refused(world):
    r = mirror(world, name="magi--v3")
    assert r.returncode == 2 and "--" in r.stderr
    assert not any(world["root"].iterdir())
