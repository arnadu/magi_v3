#!/usr/bin/env bash
# One code-review run, as a background job: the pieces of code changed on main since the last run
# (produce_pieces.py), then the review pipeline over the queue, highest priority first, within
# today's budget. State stays in the agent's own workdir (private); its counts are published to
# $SHARED_DIR/status/code-queue.json (alert-triage's publish_status.py) for the daily brief.
#
#   run_code_review.sh <shared-dir> <workdir> [--notify <agent>] [--max-usd-per-day <usd>]
#                      [--max-usd-per-item <usd>] [--recheck-negatives <percent>]
#                      [--recheck-bands <band,...>] [--max-calls <n>] [--max-minutes <n>]
#
# The budgets and the re-check share are the user's decision, as for alert triage: the daily
# budget (default 4) sets the pace; --max-usd-per-item (default 1) bounds one piece's
# investigations together; --recheck-negatives (default 0) is the share of "no defect" answers
# re-checked, --recheck-bands the bands always re-checked (high, medium, low).
# --max-minutes (default 12) and --max-calls (default 40) keep a run inside the job's limit.
# --notify <agent>: mails the agent only when there is work (notify_triage.py).
set -euo pipefail
SHARED_DIR="$1"
WORKDIR="$2"
shift 2
MAX_CALLS=40
MAX_MINUTES=12
MAX_USD_PER_DAY=4
MAX_USD_PER_ITEM=1
RECHECK_NEGATIVES=0
RECHECK_BANDS=""
NOTIFY=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --notify) NOTIFY="$2"; shift 2 ;;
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
OUT="$WORKDIR/code-review"
mkdir -p "$OUT"
chmod 700 "$OUT"
python3 "$SK/scripts/produce_pieces.py" --reference magi-v3 --state "$OUT/producer" \
  --out "$OUT/items.jsonl"
python3 "$SHARED_DIR/skills/_platform/review-pipeline/scripts/review.py" \
  --items "$OUT/items.jsonl" --kinds "$SK/kinds" --state "$OUT/state" \
  --reference magi-v3 --max-calls "$MAX_CALLS" --max-minutes "$MAX_MINUTES" \
  --max-usd-per-day "$MAX_USD_PER_DAY" --max-usd-per-item "$MAX_USD_PER_ITEM" \
  --recheck-negatives "$RECHECK_NEGATIVES" --recheck-bands "$RECHECK_BANDS"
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
