"""finish_branch_run.py: a branch's review goes on until every piece is reviewed, and says so
truthfully when it is not (factory.review-states-coverage)."""
import json
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
SCRIPTS = REPO / "config" / "teams" / "software-factory" / "skills" / "code-queue" / "scripts"
sys.path.insert(0, str(SCRIPTS))
import finish_branch_run  # noqa: E402

ARGS = ["/shared", "/work", "--branch", "work/x", "--notify", "code-reviewer"]


def summary(stopped="", left=(), findings=0, calls=17):
    return {"commit": "c" * 40, "counts": {"negative": 13}, "findings": findings, "calls": calls,
            "stoppedBy": stopped, "notReviewed": [{"item": i, "status": s} for i, s in left],
            "backlog": {"left": len(left), "spentTodayUsd": 1.21, "dayBudgetUsd": 5.0}}


@pytest.fixture
def end(tmp_path):
    """Ends a run with this summary; returns (mails sent, runs submitted)."""
    def go(s, submit=None):
        run = tmp_path / "runs" / "20261231T202318Z"
        run.mkdir(parents=True, exist_ok=True)
        (run / "summary.json").write_text(json.dumps(s))
        mails, runs = [], []
        finish_branch_run.finish(str(tmp_path), "work/x", "code-reviewer", "/shared", ARGS,
                                 lambda *m: mails.append(m),
                                 submit or (lambda *r: runs.append(r)))
        return mails, runs
    return go


DEFERRED = [("piece:a.ts#f", "deferred"), ("piece:b.ts#g", "deferred")]


@pytest.mark.parametrize("limit", ["time", "calls"])
def test_a_run_out_of_minutes_or_calls_submits_the_next_and_wakes_nobody(end, limit):
    mails, runs = end(summary(limit, DEFERRED))
    assert runs == [("/shared", "code-reviewer", ARGS)] and mails == []


def test_leads_found_on_the_way_are_mailed_without_inviting_an_answer(end):
    mails, runs = end(summary("time", DEFERRED, findings=2))
    [(agent, subject, body)] = mails
    assert len(runs) == 1 and agent == "code-reviewer"
    assert "2 lead(s) to verify, review still running" in subject
    assert "only after the mail that ends the review" in body


def test_a_piece_cut_short_once_is_asked_again(end):
    _, runs = end(summary(left=[("piece:a.ts#f", "incomplete")]))
    assert len(runs) == 1


def test_factory_review_states_coverage_a_complete_review_allows_none_open(end):
    [(_, subject, body)], runs = end(summary())
    assert runs == [] and "every piece reviewed" in subject
    assert '"none open at cccccccccccc" if no defect is open' in body


@pytest.mark.parametrize("stopped,left", [
    ("daily budget", DEFERRED),
    ("spend cap", DEFERRED),
    ("3 investigations failed in a row, the last: 402", DEFERRED),
    ("", [("piece:a.ts#f", "set-aside"), ("piece:b.ts#g", "rejected")]),
])
def test_factory_review_states_coverage_a_gap_is_named_and_none_open_refused(end, stopped, left):
    [(_, subject, body)], runs = end(summary(stopped, left))
    assert runs == [] and "NOT COMPLETE, 2 piece(s) not reviewed" in subject
    assert '"None open" is not a possible answer' in body and stopped in body
    assert "- piece:a.ts#f (" in body and "- piece:b.ts#g (" in body


def test_a_run_that_investigated_nothing_ends_the_series(end):
    mails, runs = end(summary("time", DEFERRED, calls=0))
    assert runs == [] and "NOT COMPLETE" in mails[0][1]


def test_a_next_run_that_cannot_be_submitted_is_said(end):
    def refuse(*_):
        raise subprocess.CalledProcessError(1, "submit-job.sh")
    [(_, subject, body)], _ = end(summary("time", DEFERRED), submit=refuse)
    assert "NOT COMPLETE" in subject and "could not be submitted" in body


def test_the_next_run_is_a_job_of_the_same_agent_with_the_same_arguments(tmp_path):
    scripts = tmp_path / "skills" / "_platform" / "run-background" / "scripts"
    scripts.mkdir(parents=True)
    real = REPO / "packages" / "skills" / "run-background" / "scripts" / "submit-job.sh"
    (scripts / "submit-job.sh").write_text(real.read_text())
    finish_branch_run.submit(str(tmp_path), "code-reviewer", ARGS)
    [spec] = (tmp_path / "jobs" / "pending").glob("*.json")
    job = json.loads(spec.read_text())
    assert job["agentId"] == "code-reviewer" and job["args"] == ARGS
    assert job["scriptPath"] == str(SCRIPTS / "run_code_review.sh")


@pytest.mark.parametrize("given", ["code-review", "code-review/"])
def test_the_code_review_folder_is_refused_as_the_workdir(tmp_path, given):
    (tmp_path / "code-review").mkdir()
    r = subprocess.run(["bash", str(SCRIPTS / "run_code_review.sh"), str(tmp_path / "shared"),
                        f"{tmp_path}/{given}", "--branch", "work/x", "--notify", "code-reviewer"],
                       capture_output=True, text=True, timeout=30, check=False)
    assert r.returncode == 2 and f"use {tmp_path}" in r.stderr
    assert not list((tmp_path / "code-review").iterdir())
