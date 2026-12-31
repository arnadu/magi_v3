"""run_locked.py: a run holds the lock for its whole life; a second one stops without running."""
import fcntl
import subprocess
import sys
from pathlib import Path

RUN_LOCKED = (Path(__file__).resolve().parents[2] / "packages" / "skills" / "review-pipeline"
              / "scripts" / "run_locked.py")


def run(lock, *command):
    return subprocess.run([sys.executable, str(RUN_LOCKED), str(lock), *command],
                          capture_output=True, text=True)


def test_a_free_lock_runs_the_command_and_returns_its_exit_code(tmp_path):
    marker = tmp_path / "ran"
    done = run(tmp_path / ".run.lock", "sh", "-c", f"touch {marker}; exit 3")
    assert done.returncode == 3
    assert marker.exists()


def test_a_held_lock_stops_at_once_and_runs_nothing(tmp_path):
    lock = tmp_path / ".run.lock"
    marker = tmp_path / "ran"
    with open(lock, "a") as held:
        fcntl.flock(held, fcntl.LOCK_EX | fcntl.LOCK_NB)
        done = run(lock, "touch", str(marker))
    assert done.returncode == 0
    assert "another run holds" in done.stderr
    assert not marker.exists()


def test_a_run_may_wait_for_the_one_before_it_to_end(tmp_path):
    lock, marker = tmp_path / ".run.lock", tmp_path / "ran"
    before = subprocess.Popen([sys.executable, str(RUN_LOCKED), str(lock), "sleep", "1"])
    while before.poll() is None and not lock.exists():
        pass
    done = run("--wait", "20", str(lock), "touch", str(marker))
    before.wait()
    assert done.returncode == 0 and marker.exists()


def test_the_lock_is_free_again_once_a_run_ends(tmp_path):
    lock = tmp_path / ".run.lock"
    assert run(lock, "false").returncode == 1
    assert run(lock, "true").returncode == 0
    with open(lock, "a") as again:
        fcntl.flock(again, fcntl.LOCK_EX | fcntl.LOCK_NB)
