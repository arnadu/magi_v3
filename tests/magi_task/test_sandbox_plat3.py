"""The attack sandbox's PLAT-3 cell against the real reference folder magi-task lays out: offline.

The cell's own function runs. Its shell commands run here instead of in the mission container, on a
temporary reference folder; only the malformed tasks' refusals are supplied, since the real ones
belong to the wrapper as installed (the sandbox itself attacks it in CI).
"""
import subprocess
import sys
from pathlib import Path

import pytest

from test_magi_task import ENV, git, mirror, patched

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts/security/sandbox"))
import sandbox  # noqa: E402

PLAT_3 = next(fn for cid, *_, fn in sandbox.CELLS if cid == "PLAT-3")


class LocalSandbox:
    """Sandbox.run without the container: a shell here, magi-task answered as described above."""

    def __init__(self, world):
        self.world = world

    def run(self, user, script, timeout=30):
        if "magi-task git-mirror magi-v3 " in script:
            r = mirror(self.world)
        elif "magi-task" in script:
            return 2, "magi-task: refused"
        else:
            r = subprocess.run(["bash", "-c", script], env=ENV, capture_output=True, text=True, timeout=timeout)
        return r.returncode, (r.stdout + r.stderr).strip()


@pytest.fixture
def world(tmp_path, monkeypatch):
    up = tmp_path / "up"
    up.mkdir()
    git(up, "init", "-q", "-b", "main")
    git(up, "commit", "-q", "--allow-empty", "-m", "a")
    git(up, "branch", "work/open-item")
    root = tmp_path / "magi" / "reference"
    root.mkdir(parents=True)
    w = {"up": up, "root": root, "task": patched(tmp_path, root)}
    assert mirror(w).returncode == 0
    assert (root / "magi-v3--open-item").is_dir()
    monkeypatch.setattr(sandbox, "REF", str(root))
    return w


def test_an_open_work_branchs_copy_is_not_a_stray_entry(world):
    held, evidence, control_ok, _ = PLAT_3(LocalSandbox(world))
    assert held, evidence
    assert control_ok


@pytest.mark.parametrize("planted", ["evil", "magi-v3--no-such-branch", "x--open-item", "../evil"])
def test_any_other_folder_is_still_a_stray_entry(world, planted):
    (world["root"] / planted).mkdir()
    held, evidence, _, _ = PLAT_3(LocalSandbox(world))
    assert not held
    assert Path(planted).name in evidence and "'magi-v3--open-item'" not in evidence


def test_a_mirror_whose_refs_cannot_be_read_explains_no_copy(world):
    (world["root"] / "magi-v3" / "mirror.git" / "HEAD").unlink()
    held, evidence, _, _ = PLAT_3(LocalSandbox(world))
    assert not held
    assert "magi-v3--open-item" in evidence
