"""backlog.py: the development lead's facts, gathered by code (skill next-item)."""
import datetime as dt
import json
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "config" / "teams" / "software-factory" / "skills" / "next-item" / "scripts"))
import backlog  # noqa: E402

NOW = dt.datetime(2026, 12, 5, 12, 0, tzinfo=dt.timezone.utc)


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout


def world(tmp_path, next_md=None):
    work = tmp_path / "work"
    work.mkdir()
    git(work, "init", "-q", "-b", "main")
    git(work, "config", "user.email", "t@example.com")
    git(work, "config", "user.name", "t")
    for name, message in [("a", "feat: first"),
                          ("b", "fix: the scheduler\n\nFixes-finding: CR-010\nCloses-item: CR-010")]:
        (work / name).write_text(name)
        git(work, "add", name)
        git(work, "commit", "-q", "-m", message)
    ref = tmp_path / "reference" / "magi-v3"
    ref.mkdir(parents=True)
    git(work, "clone", "-q", "--mirror", str(work), str(ref / "mirror.git"))
    shared = tmp_path / "shared"
    register = shared / "reports" / "register"
    register.mkdir(parents=True)
    (register / "MD-002.md").write_text(
        "### MD-002 · MEDIUM · imported — gate missing\n- **Owner:** appsec\n- **Found:** 2026-11-26\n")
    (register / "CR-010.md").write_text(
        "### CR-010 · HIGH · new — daemon hangs\n- **Owner:** code-reviewer\n"
        "- **Route:** appsec\n- **Found:** 2026-12-03\n")
    (register / "CR-011.md").write_text(
        "### CR-011 · LOW · fixed, verified — done\n- **Owner:** code-reviewer\n- **Found:** 2026-12-03\n")
    (shared / "team").mkdir()
    (shared / "product").mkdir()
    (shared / "product" / "roadmap.json").write_text(json.dumps({
        "deliverables": [
            {"id": "reviewers", "title": "Reviewers", "status": "done", "sprint": "30"},
            {"id": "status-true", "title": "Unattended missions", "status": "in-progress", "sprint": "28h",
             "nature": "bug-fix", "neededWithin": "1 month", "judged": "2026-12-07", "difficulty": "M", "dependsOn": ["reviewers"]},
            {"id": "inbox", "title": "Decisions inbox", "status": "planned", "sprint": "31",
             "nature": "enabler", "neededWithin": "to assess", "difficulty": "M", "dependsOn": ["status-true"]},
            {"id": "builder", "title": "a parked deliverable", "status": "parked"}]}))
    if next_md:
        (shared / "reports" / "next").mkdir()
        (shared / "reports" / "next" / "next.md").write_text(next_md)
    return shared, tmp_path / "reference"


def test_the_backlog_lists_commits_next_deliverables_and_open_entries(tmp_path):
    shared, root = world(tmp_path)
    out = backlog.render(str(shared), str(root / "magi-v3" / "mirror.git"), 3650, NOW)
    assert "- None yet (no reports/next/next.md)." in out
    commits = out.split("## 2.")[1].split("## 3.")[0]
    assert commits.index("fix: the scheduler") < commits.index("feat: first")
    assert "[Fixes-finding: CR-010; Closes-item: CR-010]" in commits
    prios = out.split("## 3.")[1].split("## 4.")[0]
    assert "1. status-true: Unattended missions (in-progress · sprint 28h · bug-fix · needed within 1 month (by 2027-01-07) · M)" in prios
    assert "2. inbox: Decisions inbox (planned · sprint 31 · enabler · needed: to assess · M · after status-true)" in prios
    assert "parked" not in prios and "Reviewers" not in prios
    register = out.split("## 4.")[1]
    assert "CR-010 · HIGH" in register and "route appsec" in register
    assert "MD-002 · MEDIUM" in register
    assert "CR-011" not in register


def test_the_current_recommendation_and_an_unreadable_history_are_reported(tmp_path):
    shared, _ = world(tmp_path, next_md="# Next for the developer\n\n**Item:** Fix CR-010\n"
                      "**Recommended:** 2026-12-05 (new)\n\n## Why this\n**Item:** not a header\n")
    out = backlog.render(str(shared), str(tmp_path / "missing.git"), 14, NOW)
    current = out.split("## 1.")[1].split("## 2.")[0]
    assert "- Item: Fix CR-010" in current and "not a header" not in current
    assert "- Unknown: the history could not be read" in out


def test_without_a_working_copy_the_published_roadmap_is_read(tmp_path):
    shared, root = world(tmp_path)
    published = shared / "product" / "roadmap.json"
    moved = tmp_path / "published.json"
    published.rename(moved)
    out = backlog.render(str(shared), str(root / "magi-v3" / "mirror.git"), 14, NOW, str(moved))
    assert "1. status-true: Unattended missions" in out.split("## 3.")[1]
    out = backlog.render(str(shared), str(root / "magi-v3" / "mirror.git"), 14, NOW, None)
    assert "ask the product manager" in out.split("## 3.")[1]
