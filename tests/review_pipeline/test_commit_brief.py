"""The documenter's commit brief and the check of an answer's citations (skill doc-consistency)."""
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
SCRIPT = REPO / "config" / "teams" / "software-factory" / "skills" / "doc-consistency" / "scripts" / "commit-brief.py"
PLATFORM = REPO / "packages" / "skills" / "review-pipeline" / "scripts"


def git(cwd, *args):
    return subprocess.run(["git", "-C", str(cwd), *args], capture_output=True, text=True, check=True).stdout.strip()


def run(*args):
    env = {**os.environ, "PYTHONPATH": str(PLATFORM)}
    return subprocess.run([sys.executable, str(SCRIPT), *map(str, args)], capture_output=True, text=True, env=env)


@pytest.fixture
def clone(tmp_path):
    c = tmp_path / "clone"
    c.mkdir()
    git(c, "init", "-q")
    git(c, "config", "user.email", "t@example.com")
    git(c, "config", "user.name", "t")
    (c / "docs").mkdir()
    (c / "docs" / "env.md").write_text("# Env\n\n- `MAX_RUN_SECONDS`: a run stops after this many seconds (default 60).\n")
    (c / "docs" / "words.md").write_text("Every run has a limit.\n")
    (c / "src").mkdir()
    (c / "src" / "limits.ts").write_text("export const limit = 60;\n")
    git(c, "add", "-A")
    git(c, "commit", "-q", "-m", "first")
    (c / "src" / "limits.ts").write_text(
        "export function runLimit() {\n  return Number(process.env.MAX_RUN_SECONDS ?? 120);\n}\n"
    )
    git(c, "commit", "-q", "-am", "the run limit defaults to 120")
    return c


def test_the_brief_holds_the_commit_its_diff_and_the_document_lines_that_name_what_it_changed(clone, tmp_path):
    sha = git(clone, "rev-parse", "HEAD")
    out = tmp_path / "brief.md"
    r = run("brief", clone, sha, "--out", out)
    assert r.returncode == 0, r.stderr
    text = out.read_text()
    assert sha in text and "the run limit defaults to 120" in text
    assert "`src/limits.ts`" in text  # in the list of code changed
    assert "`docs/env.md:3` (MAX_RUN_SECONDS)" in text  # the variable the diff names
    assert "`docs/env.md:3` (runLimit)" not in text  # a defined name is searched, and env.md does not name it
    assert "words.md" not in text  # "limit" is an ordinary word: not searched
    assert "```diff" in text and "?? 120" in text


def reference(tmp_path, clone):
    """A reference copy as the platform lays it out: snapshots/<commit>/ holds the tree."""
    commit = git(clone, "rev-parse", "HEAD")
    snap = tmp_path / "ref" / "magi-v3" / "snapshots" / commit
    snap.mkdir(parents=True)
    for rel in ("docs/env.md", "src/limits.ts"):
        (snap / rel).parent.mkdir(parents=True, exist_ok=True)
        (snap / rel).write_text((clone / rel).read_text())
    return tmp_path / "ref", commit


def answer(path, evidence):
    path.write_text(json.dumps({"answer": {
        "verdict": "inconsistent", "summary": "", "claims": {"checked": 1, "confirmed": 0, "wrong": 1, "unverifiable": 0},
        "checked": [], "inconsistencies": [{
            "kind": "values", "document": "docs/env.md", "line": 3, "says": "default 60", "code_does": "120",
            "edit": "60 -> 120", "evidence": evidence}]}}))
    return path


def test_citations_that_exist_pass_the_pipeline_check(clone, tmp_path):
    root, commit = reference(tmp_path, clone)
    a = answer(tmp_path / "a.json", [
        {"file": "docs/env.md", "line": 3, "quote": "(default 60)"},
        {"file": "src/limits.ts", "line": 2, "quote": "MAX_RUN_SECONDS ?? 120"},
    ])
    r = run("check", a, "--at", commit, "--reference-root", root)
    assert r.returncode == 0, r.stdout + r.stderr
    assert "every citation matches" in r.stdout


def test_a_quote_the_file_does_not_hold_is_refused(clone, tmp_path):
    root, commit = reference(tmp_path, clone)
    a = answer(tmp_path / "a.json", [{"file": "src/limits.ts", "line": 2, "quote": "?? 90"}])
    r = run("check", a, "--at", commit, "--reference-root", root)
    assert r.returncode == 1
    assert "#1: quote not found in src/limits.ts" in r.stdout


def test_a_file_that_does_not_exist_is_refused(clone, tmp_path):
    root, commit = reference(tmp_path, clone)
    a = answer(tmp_path / "a.json", [{"file": "src/none.ts", "line": 1, "quote": "x"}])
    r = run("check", a, "--at", commit, "--reference-root", root)
    assert r.returncode == 1 and "src/none.ts does not exist" in r.stdout


def test_a_real_quote_at_a_drifted_line_is_corrected_in_the_answer(clone, tmp_path):
    root, commit = reference(tmp_path, clone)
    a = answer(tmp_path / "a.json", [{"file": "docs/env.md", "line": 1, "quote": "(default 60)"}])
    # Line 1 is within the quote window of line 3; cite one far off instead.
    (root / "magi-v3" / "snapshots" / commit / "docs" / "env.md").write_text(
        "# Env\n" + "\n" * 10 + "- `MAX_RUN_SECONDS`: a run stops after this many seconds (default 60).\n")
    r = run("check", a, "--at", commit, "--reference-root", root)
    assert r.returncode == 0, r.stdout
    fixed = json.loads(a.read_text())["answer"]["inconsistencies"][0]["evidence"][0]
    assert fixed["line"] == 12 and fixed["relocated_from"] == 1


def test_a_consistent_answer_has_nothing_to_check(clone, tmp_path):
    root, commit = reference(tmp_path, clone)
    a = tmp_path / "a.json"
    a.write_text(json.dumps({"verdict": "consistent", "inconsistencies": []}))
    r = run("check", a, "--at", commit, "--reference-root", root)
    assert r.returncode == 0 and "every citation matches" in r.stdout


def test_a_commit_the_reference_copy_no_longer_holds_is_asked_again(clone, tmp_path):
    root, _ = reference(tmp_path, clone)
    a = answer(tmp_path / "a.json", [{"file": "docs/env.md", "line": 3, "quote": "(default 60)"}])
    r = run("check", a, "--at", "0" * 40, "--reference-root", root)
    assert r.returncode == 1 and "no longer holds" in r.stdout
