"""evidence.py — the reference copy an investigation reads, and the check, by code, that the
evidence an answer cites exists there: every file and line at the commit, every quote within a
few lines of its line, and a reproduction above low severity. Used by review.py."""
import hashlib
import json
import os
import subprocess
import time
from dataclasses import dataclass

REFERENCE_ROOT = "/var/lib/magi/reference"
SEVERITY_ORDER = ["info", "low", "medium", "high", "critical"]
QUOTE_WINDOW = 3


# ── Reference copy ───────────────────────────────────────────────────────────


@dataclass
class Reference:
    name: str
    commit: str
    root: str  # /var/lib/magi/reference/<name>

    @property
    def tree(self) -> str:
        return os.path.join(self.root, "snapshots", self.commit)

    @property
    def git_dir(self) -> str:
        return os.path.join(self.root, "mirror.git")


class ReferenceNotReady(Exception):
    """The reference copy has no status file yet: the platform is still building it."""


def load_reference(name: str, reference_root: str = REFERENCE_ROOT, wait_seconds: float = 0,
                   sleep=time.sleep) -> Reference:
    """The reference copy at its current commit. The copy lives on the machine's own disk, so
    after a restart it does not exist until the platform's first mirror pass writes its status
    file, which is written last; once written it is only ever replaced by a rename. Waits up to
    `wait_seconds` for it, then raises ReferenceNotReady."""
    root = os.path.join(reference_root, name)
    status = os.path.join(root, "status.json")
    deadline = time.monotonic() + wait_seconds
    while not os.path.isfile(status):
        if time.monotonic() >= deadline:
            raise ReferenceNotReady(f"the reference copy {name} has no status.json under "
                                    f"{reference_root} after {wait_seconds:.0f}s")
        sleep(min(15, max(0.0, deadline - time.monotonic())))
    with open(status, encoding="utf-8") as f:
        commit = json.load(f)["commit"]
    return Reference(name, commit, root)


def file_hash(ref: Reference, path: str) -> str:
    """The file's git blob hash at the reference commit, or "missing"."""
    r = subprocess.run(
        ["git", "-c", f"safe.directory={ref.git_dir}", "--git-dir", ref.git_dir,
         "rev-parse", "--verify", "--quiet", f"{ref.commit}:{path}"],
        capture_output=True, text=True, timeout=30, check=False,
    )
    return r.stdout.strip() if r.returncode == 0 else "missing"


def text_hash(value: object) -> str:
    data = value if isinstance(value, str) else json.dumps(value, sort_keys=True)
    return hashlib.sha256(data.encode("utf-8")).hexdigest()[:16]


# ── Acceptance ───────────────────────────────────────────────────────────────


def _norm(s: str) -> str:
    return " ".join(s.split())


def _occurrences(lines: list, quote: str) -> list:
    """The 1-based lines where `quote` starts (spanning as many lines as it has)."""
    q, span = _norm(quote), quote.count("\n") + 1
    hits = [i for i in range(len(lines)) if q in _norm(" ".join(lines[i:i + span]))]
    # A window that holds the quote also matches from the line before it: keep each run's last.
    return [i + 1 for n, i in enumerate(hits) if n + 1 == len(hits) or hits[n + 1] != i + 1]


def accept(ref: Reference, kind, answer: dict) -> list:
    """Why the answer is not acceptable; empty when it is. `kind` names the answer's evidence,
    severity and reproduction fields (review.Kind)."""
    problems = []
    evidence = answer.get(kind.evidence_field) or []
    if not evidence:
        problems.append("no evidence")
    for e in evidence:
        path, line, quote = e.get("file"), e.get("line"), e.get("quote")
        if not isinstance(path, str) or ".." in path.split("/") or path.startswith("/"):
            problems.append(f"bad path {path!r}")
            continue
        full = os.path.join(ref.tree, path)
        if not os.path.isfile(full):
            problems.append(f"{path} does not exist at {ref.commit[:10]}")
            continue
        with open(full, encoding="utf-8", errors="replace") as f:
            lines = f.read().splitlines()
        if not isinstance(line, int) or not 1 <= line <= len(lines):
            problems.append(f"{path}:{line} is not a line of the file ({len(lines)} lines)")
            continue
        if quote:
            lo, hi = max(0, line - 1 - QUOTE_WINDOW), min(len(lines), line + QUOTE_WINDOW)
            if _norm(quote) not in _norm(" ".join(lines[lo:hi])):
                found = _occurrences(lines, quote)
                if len(found) == 1:
                    # A real quote cited at a drifted line: correct the line, keep the evidence.
                    e["relocated_from"], e["line"] = line, found[0]
                elif found:
                    problems.append(f"quote not found near {path}:{line} (it occurs {len(found)} times elsewhere)")
                else:
                    problems.append(f"quote not found in {path}")
    if kind.severity_field and kind.reproduction_field:
        sev = answer.get(kind.severity_field, "low")
        if sev in SEVERITY_ORDER and SEVERITY_ORDER.index(sev) > SEVERITY_ORDER.index("low"):
            if not str(answer.get(kind.reproduction_field) or "").strip():
                problems.append(f"severity {sev} without a reproduction")
    return problems
