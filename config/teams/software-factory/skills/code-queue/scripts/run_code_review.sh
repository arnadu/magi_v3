#!/usr/bin/env bash
# One code-review run, as a background job: the pieces of code changed on main since the last run
# (produce_pieces.py), then the review pipeline over the queue, highest priority first, within
# today's budget. State stays in the agent's own workdir (private); its counts are published to
# $SHARED_DIR/status/code-queue.json (alert-triage's publish_status.py) for the daily brief.
#
#   run_code_review.sh <shared-dir> <workdir> [--branch work/<slug>] [--notify <agent>]
#                      [--max-usd-per-day <usd>] [--max-usd-per-item <usd>]
#                      [--recheck-negatives <percent>] [--recheck-bands <band,...>]
#                      [--max-calls <n>] [--max-minutes <n>]
#
# --branch reviews a work branch before it merges, from its reference copy (magi-v3--<slug>): what
# it changed since it left main, then the commits since its last run. Its state is its own
# (code-review/branches/<slug>/), with its own day's budget (the --max-usd-per-day it is run with;
# the code reviewer's own spending caps bound both). A main run first adopts
# the judgements of every branch that has merged (adopt_branch_reviews.py), so a merged piece is
# not paid for twice.
#
# The budgets and the re-check share are the user's decision, as for alert triage: the daily
# budget (default 4) sets the pace; --max-usd-per-item (default 1) bounds one piece's
# investigations together; --recheck-negatives (default 0) is the share of "no defect" answers
# re-checked, --recheck-bands the bands always re-checked (high, medium, low).
# A branch's run that leaves pieces for lack of time submits the next one itself, until every piece
# is reviewed or the day's budget is spent, and mails the agent the outcome (finish_branch_run.py).
# --max-minutes (default 12) and --max-calls (default 40) keep a run inside the job's limit.
# --notify <agent>: mails the agent only when there is work (notify_triage.py); a branch's runs need
# it, to go on and to report.
set -euo pipefail
SHARED_DIR="$1"
WORKDIR="$2"
shift 2
ARGS=("$@")
MAX_CALLS=40
MAX_MINUTES=12
MAX_USD_PER_DAY=4
MAX_USD_PER_ITEM=1
RECHECK_NEGATIVES=0
RECHECK_BANDS=""
NOTIFY=""
BRANCH=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --notify) NOTIFY="$2"; shift 2 ;;
    --branch) BRANCH="$2"; shift 2 ;;
    --max-usd-per-day) MAX_USD_PER_DAY="$2"; shift 2 ;;
    --max-usd-per-item) MAX_USD_PER_ITEM="$2"; shift 2 ;;
    --recheck-negatives) RECHECK_NEGATIVES="$2"; shift 2 ;;
    --recheck-bands) RECHECK_BANDS="$2"; shift 2 ;;
    --max-calls) MAX_CALLS="$2"; shift 2 ;;
    --max-minutes) MAX_MINUTES="$2"; shift 2 ;;
    *) echo "run_code_review.sh: unknown argument $1" >&2; exit 2 ;;
  esac
done
SK="$SHARED_DIR/skills/_team/code-queue"
TRIAGE="$SHARED_DIR/skills/_team/alert-triage/scripts"
# The folder this script makes, given as the workdir, would hide a branch's judgements from main's
# run: it adopts them from <workdir>/code-review/branches, and would pay for every piece again.
if [[ "$(basename "$WORKDIR")" == code-review ]]; then
  echo "run_code_review.sh: <workdir> is the agent's own folder (\$WORKDIR), not its code-review/ folder: use $(dirname "$WORKDIR")" >&2
  exit 2
fi
OUT="$WORKDIR/code-review"
mkdir -p "$OUT"
chmod 700 "$OUT"
# One run at a time over the same state (main's, or one branch's): two runs together once
# corrupted the verdicts. The whole run, producer included, holds the lock (run_locked.py).
if [[ -z "${MAGI_RUN_LOCKED:-}" ]]; then
  LOCK_DIR="$OUT"
  WAIT=0
  if [[ -n "$BRANCH" ]]; then
    LOCK_DIR="$OUT/branches/${BRANCH#work/}"
    WAIT=30  # the run that submitted this one may still be ending
  fi
  mkdir -p "$LOCK_DIR"
  MAGI_RUN_LOCKED=1 exec python3 "$SHARED_DIR/skills/_platform/review-pipeline/scripts/run_locked.py" \
    --wait "$WAIT" "$LOCK_DIR/.run.lock" bash "$0" "$SHARED_DIR" "$WORKDIR" "${ARGS[@]}"
fi
review() {  # review <reference> <run dir>
  python3 "$SHARED_DIR/skills/_platform/review-pipeline/scripts/review.py" \
    --items "$2/items.jsonl" --kinds "$SK/kinds" --state "$2/state" \
    --reference "$1" --max-calls "$MAX_CALLS" --max-minutes "$MAX_MINUTES" \
    --max-usd-per-day "$MAX_USD_PER_DAY" --max-usd-per-item "$MAX_USD_PER_ITEM" \
    --recheck-negatives "$RECHECK_NEGATIVES" --recheck-bands "$RECHECK_BANDS"
}
if [[ -n "$BRANCH" ]]; then
  [[ -n "$NOTIFY" ]] || { echo "run_code_review.sh: --branch needs --notify <agent>" >&2; exit 2; }
  SLUG="${BRANCH#work/}"
  [[ "$BRANCH" == work/* && "$SLUG" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] ||
    { echo "run_code_review.sh: --branch must be work/<lowercase-slug> (got $BRANCH)" >&2; exit 2; }
  RUN="$OUT/branches/$SLUG"
  mkdir -p "$RUN"
  python3 "$SK/scripts/produce_pieces.py" --reference "magi-v3--$SLUG" --main-branch main \
    --state "$RUN/producer" --out "$RUN/items.jsonl"
  review "magi-v3--$SLUG" "$RUN"
  # Last, because it may submit the next run, which needs the lock this one holds.
  exec python3 "$SK/scripts/finish_branch_run.py" "$RUN/state" "$BRANCH" "$NOTIFY" "$SHARED_DIR" \
    -- "$SHARED_DIR" "$WORKDIR" "${ARGS[@]}"
fi
python3 "$SK/scripts/produce_pieces.py" --reference magi-v3 --state "$OUT/producer" \
  --out "$OUT/items.jsonl"
python3 "$SK/scripts/adopt_branch_reviews.py" --reference magi-v3 --main-state "$OUT/state" \
  --branches "$OUT/branches"
review magi-v3 "$OUT"
# Counts only, for the daily brief; the state itself stays private.
python3 "$TRIAGE/publish_status.py" "$OUT/state" "$OUT/items.jsonl" \
  "$SHARED_DIR/reports/register" "$SHARED_DIR/status/code-queue.json"
# Fixes claimed for register entries go to each entry's owner to verify (findings-register).
# Its own failure never fails the run.
python3 "$SHARED_DIR/skills/_team/findings-register/scripts/fix_claims.py" commits --reference magi-v3 \
  --state "$OUT/fix-claims" --register "$SHARED_DIR/reports/register" \
  || echo "fix_claims.py commits failed (exit $?); the next run tries again" >&2
if [[ -n "$NOTIFY" ]]; then
  python3 "$TRIAGE/notify_triage.py" "$OUT/state" "$NOTIFY" "Code review" code-queue \
    --status "$SHARED_DIR/status/code-queue.json"
fi
