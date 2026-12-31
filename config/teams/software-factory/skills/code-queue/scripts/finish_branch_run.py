#!/usr/bin/env python3
"""finish_branch_run.py — after a run over a work branch: start the next one, or say how it ended.

    finish_branch_run.py <state-dir> <branch> <agent-id> <shared-dir> -- <run_code_review.sh args>

One run reviews what fits in its minutes; nothing is scheduled for a branch, so the pieces it
leaves would never be reviewed before the merge. While a run ended on its minutes or its number of
investigations, or left a piece to ask once more, this submits the same run again as a new job of
the same agent. The day's budget bounds the whole series.

Mails <agent-id>:
- during the series, only when a run has leads to verify;
- when it ends, always: whether every piece was reviewed, and if not, which were not and what
  stopped it. Whether "none open" is a possible answer is said here, from the counts
  (factory.review-states-coverage), not left to the reader.
"""
import json
import os
import subprocess
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "alert-triage",
                                "scripts"))
from notify_triage import backlog_line, newest_run  # noqa: E402

# Limits of one run: the next run goes on. Anything else (the money, a provider that is down) does not.
RUN_LIMITS = ("time", "calls")
# Asked once more by the next run, then set aside (review.py).
ASKED_AGAIN = ("incomplete", "unresolved")
MAX_LISTED = 60


def goes_on(summary):
    """Whether another run would review more. A run that investigated nothing ends the series."""
    if not summary["calls"]:
        return False
    if summary["stoppedBy"]:
        return summary["stoppedBy"] in RUN_LIMITS
    return any(p["status"] in ASKED_AGAIN for p in summary["notReviewed"])


def mail(stamp, summary, branch, going_on, problem=""):
    """(subject, body), or None when there is nothing to do yet."""
    leads, left = summary["findings"], summary["notReviewed"]
    if going_on and not leads:
        return None
    label = f"Code review of {branch}"
    commit = summary["commit"][:12]
    to_verify = f"{leads} lead(s) to verify" if leads else "no lead in this run"
    lines = [f"Run {stamp} at commit {commit}: {json.dumps(summary['counts'])}; {to_verify}.",
             backlog_line(summary)]
    if going_on:
        subject = f"{label}: {to_verify}, review still running"
        lines.append(f"{len(left)} piece(s) are not reviewed yet; the next run has them. Verify these "
                     "leads, and answer the developer only after the mail that ends the review.")
    elif left:
        subject = f"{label}: NOT COMPLETE, {len(left)} piece(s) not reviewed"
        why = problem or summary["stoppedBy"] or "these pieces could not be judged"
        lines += [f"The review stopped: {why}.",
                  f'"None open" is not a possible answer. Answer "{len(left)} piece(s) not reviewed", '
                  "with the reason and this list, and the defects that are open:",
                  *(f"- {p['item']} ({p['status']})" for p in left[:MAX_LISTED])]
        if len(left) > MAX_LISTED:
            lines.append(f"- and {len(left) - MAX_LISTED} more, in the run's summary.json")
    else:
        subject = f"{label}: every piece reviewed, {to_verify}"
        lines.append(f'Every piece was reviewed. Once the leads of every run are verified: "none open at '
                     f'{commit}" if no defect is open on the branch, else the ids of those that are.')
    lines.append("Follow skill code-queue, 'A work branch, before it merges'.")
    return subject, "\n".join(lines)


def submit(shared, agent, run_args):
    """The same run again, as a new job of this agent."""
    here = os.path.dirname(os.path.abspath(__file__))
    subprocess.run(
        ["bash", os.path.join(shared, "skills", "_platform", "run-background", "scripts", "submit-job.sh"),
         "--script", os.path.join(here, "run_code_review.sh"), "--agent", agent, "--args", " ".join(run_args)],
        check=True, env={**os.environ, "SHARED_DIR": shared})


def finish(state_dir, branch, agent, shared, run_args, post, submit_next=submit):
    stamp, summary = newest_run(state_dir)
    if summary is None:
        raise SystemExit(f"finish_branch_run: no run recorded under {state_dir}; {branch} is not reviewed")
    going_on, problem = goes_on(summary), ""
    if going_on:
        try:
            submit_next(shared, agent, run_args)
        except (OSError, subprocess.CalledProcessError) as e:
            going_on, problem = False, f"the next run could not be submitted ({e})"
    message = mail(stamp, summary, branch, going_on, problem)
    if message:
        post(agent, *message)
    print(json.dumps({"branch": branch, "goesOn": going_on, "notReviewed": len(summary["notReviewed"]),
                      "stoppedBy": summary["stoppedBy"], "notified": message[0] if message else None}))


def main(argv):
    state_dir, branch, agent, shared = argv[:4]
    sys.path.insert(0, os.path.join(shared, "skills", "_platform", "run-background", "scripts"))
    import magi_tool  # noqa: E402 — only when run as a real job

    finish(state_dir, branch, agent, shared, argv[argv.index("--") + 1:], magi_tool.post_message)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
