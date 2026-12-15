#!/usr/bin/env python3
"""adopt_branch_reviews.py — the judgements of a merged work branch become main's.

    python3 adopt_branch_reviews.py --reference magi-v3 --main-state <dir> --branches <dir>

A work branch is reviewed in its own state (<branches>/<slug>/: producer, state), so that its
judgements and main's never overwrite each other while both are open. Once the branch's last
reviewed head is in main, the branch's verdicts are copied into main's store: the pipeline then
finds each merged piece judged, against files that have not changed since, and does not pay for
it a second time. A verdict whose files changed after the merge is reviewed again as usual.
The branch's state is then moved to <branches>/../merged/, and so is the state of a branch whose
reference copy is gone without being merged (deleted upstream). Prints one line per branch.
"""
import argparse
import json
import os
import subprocess
import sys
import time

REFERENCE_ROOT = "/var/lib/magi/reference"


def read_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(f"{path}.tmp", "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1)
    os.replace(f"{path}.tmp", path)


def is_ancestor(git_dir, commit, of):
    r = subprocess.run(["git", "-c", f"safe.directory={git_dir}", "--git-dir", git_dir,
                        "merge-base", "--is-ancestor", commit, of],
                       capture_output=True, timeout=60, check=False)
    return r.returncode == 0


def main(argv, reference_root=REFERENCE_ROOT, now=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--reference", required=True)
    ap.add_argument("--main-state", required=True)
    ap.add_argument("--branches", required=True)
    ap.add_argument("--reference-root", default=reference_root, help=argparse.SUPPRESS)
    a = ap.parse_args(argv)
    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(now))
    root = os.path.join(a.reference_root, a.reference)
    git_dir = os.path.join(root, "mirror.git")
    main_head = read_json(os.path.join(root, "status.json"), {}).get("commit")
    if not main_head or not os.path.isdir(a.branches):
        return 0
    merged_dir = os.path.join(os.path.dirname(os.path.abspath(a.branches)), "merged")
    store_path = os.path.join(a.main_state, "verdicts.json")
    store = read_json(store_path, {})
    adopted = 0
    for slug in sorted(os.listdir(a.branches)):
        bdir = os.path.join(a.branches, slug)
        head = read_json(os.path.join(bdir, "producer", "cursor.json"), {}).get("commit")
        if head and is_ancestor(git_dir, head, main_head):
            verdicts = read_json(os.path.join(bdir, "state", "verdicts.json"), {})
            store.update(verdicts)
            adopted += len(verdicts)
            outcome = f"merged at {head[:12]}: {len(verdicts)} judgements adopted"
        elif not os.path.isdir(os.path.join(a.reference_root, f"{a.reference}--{slug}")):
            outcome = "gone without being merged: its judgements are not adopted"
        else:
            continue
        os.makedirs(merged_dir, exist_ok=True)
        os.replace(bdir, os.path.join(merged_dir, f"{slug}-{stamp}"))
        print(f"work/{slug}: {outcome}")
    if adopted:
        write_json(store_path, store)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
