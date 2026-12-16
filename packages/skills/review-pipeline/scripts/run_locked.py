#!/usr/bin/env python3
"""run_locked.py — run a command while holding a lock file; stop at once if it is held.

    python3 run_locked.py <lock-file> <command> [args...]

For a queue's run script: everything one run does over its state (produce the items, adopt,
review, publish) must not overlap another run over the same state. When the lock is free, the
command runs with the lock held and this exits with its exit code; when another run holds it,
nothing runs and this exits 0, saying so on stderr. The lock is released when the process ends,
however it ends, so a run killed at its time limit never leaves it held.
"""
import fcntl
import subprocess
import sys


def main(argv):
    if len(argv) < 2:
        print("usage: run_locked.py <lock-file> <command> [args...]", file=sys.stderr)
        return 2
    lock_path, command = argv[0], argv[1:]
    with open(lock_path, "a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print(f"run_locked: another run holds {lock_path}; this one stops (nothing done)",
                  file=sys.stderr)
            return 0
        return subprocess.call(command)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
