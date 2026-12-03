#!/usr/bin/env bash
# Task checks for alert triage (ADR-0038): run by the platform when a task is completed, as the
# agent completing it, with WORKDIR, SHARED_DIR and AGENT_ID set. Reads only; exit 0 = done.
#
#   check_triage.sh scheduled [queue]    the job is scheduled to notify this agent, and a run has finished
#   check_triage.sh first-pass [queue]   the newest run left nothing deferred, incomplete or over budget,
#                                        and every finding of every run is in the findings register
#                                        (by its item id)
# [queue] is alert-triage (the default) or code-queue: the same checks hold for both review queues.
set -euo pipefail
MODE="${1:-}"
QUEUE="${2:-alert-triage}"
python3 -I - "$MODE" "$WORKDIR" "$SHARED_DIR" "${AGENT_ID:-}" "$QUEUE" <<'EOF'
import json, os, re, sys

mode, workdir, shared, agent, queue = sys.argv[1:6]
# (schedule file, the job's script, the queue's private folder in the workdir)
QUEUES = {"alert-triage": ("alert-triage.json", "/alert-triage/scripts/run_triage.sh", "review"),
          "code-queue": ("code-queue.json", "/code-queue/scripts/run_code_review.sh", "code-review")}
if queue not in QUEUES:
    print(f"unknown queue {queue}: one of {', '.join(QUEUES)}")
    sys.exit(1)
schedule_file, script_suffix, folder = QUEUES[queue]
runs_dir = os.path.join(workdir, folder, "state", "runs")
runs = sorted(d for d in os.listdir(runs_dir)) if os.path.isdir(runs_dir) else []

def fail(msg):
    print(msg)
    sys.exit(1)

def summary(stamp):
    with open(os.path.join(runs_dir, stamp, "summary.json"), encoding="utf-8") as f:
        return json.load(f)

if mode == "scheduled":
    spec_path = os.path.join(shared, "schedules", schedule_file)
    if not os.path.isfile(spec_path):
        fail(f"no schedule at {spec_path}")
    with open(spec_path, encoding="utf-8") as f:
        spec = json.load(f)
    job = spec.get("jobSpec", {})
    if not str(job.get("scriptPath", "")).endswith(script_suffix):
        fail(f"{spec_path} does not run {script_suffix.lstrip('/')}")
    args = [str(x) for x in job.get("args", [])]
    notifies = job.get("notifyAgentId") == agent or any(
        args[i] == "--notify" and args[i + 1] == agent for i in range(len(args) - 1))
    if not notifies:
        fail(f"{spec_path} does not notify {agent} (--notify {agent} in its args)")
    if not runs:
        fail(f"scheduled ({spec.get('cron')}), but no run has finished yet in {runs_dir}")
    print(f"scheduled: {spec.get('cron')} UTC, notifies {agent}; "
          f"{len(runs)} run(s) finished, newest {runs[-1]}: {json.dumps(summary(runs[-1])['counts'])}")
elif mode == "first-pass":
    if not runs:
        fail(f"no run has finished yet in {runs_dir}")
    newest = summary(runs[-1])
    counts = newest.get("counts", {})
    backlog = newest.get("backlog", {})
    over = backlog.get("overBudget", 0) + backlog.get("setAside", 0)
    left = counts.get("deferred", 0) + counts.get("incomplete", 0) + counts.get("unresolved", 0) + over
    if left:
        fail(f"newest run {runs[-1]} left {left} item(s) deferred, incomplete, unresolved or set aside: "
             "the backlog is not through yet")
    register = os.path.join(shared, "reports", "register")
    names = sorted(os.listdir(register)) if os.path.isdir(register) else []
    text = "\n".join(open(os.path.join(register, n), encoding="utf-8").read()
                     for n in names if n.endswith(".md"))
    findings = {}
    for stamp in runs:
        path = os.path.join(runs_dir, stamp, "findings.json")
        if os.path.isfile(path):
            with open(path, encoding="utf-8") as f:
                for x in json.load(f):
                    findings.setdefault(x["item_id"], stamp)
    # Whole ids only: cs-4 must not be satisfied by cs-42.
    def recorded(i):
        return re.search(r"(?<![\w.-])" + re.escape(i) + r"(?![\w-])", text) is not None
    missing = [f"{i} (run {s})" for i, s in sorted(findings.items()) if not recorded(i)]
    if missing:
        fail(f"{len(missing)} finding(s) not yet in {register}, as verified or dismissed: "
             + ", ".join(missing[:20]))
    print(f"newest run {runs[-1]} left nothing deferred or incomplete ({json.dumps(newest['counts'])}); "
          f"all {len(findings)} finding(s) from {len(runs)} run(s) are in {register}")
else:
    fail("usage: check_triage.sh scheduled|first-pass [alert-triage|code-queue]")
EOF
