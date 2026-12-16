#!/usr/bin/env bash
# One alert-triage run, as a background job: the items from the open code-scanning alerts and the
# watched guards (and the dependency report, by code, from the Dependabot alerts), then the review
# pipeline over the items, highest priority first, within today's budget. State
# stays in the agent's own workdir (private); its counts are published to
# $SHARED_DIR/status/alert-triage.json (publish_status.py).
#
#   run_triage.sh <shared-dir> <workdir> [--notify <agent>] [--max-usd-per-day <usd>]
#                 [--max-usd-per-item <usd>] [--recheck-negatives <percent>]
#                 [--recheck-bands <band,...>] [--max-calls <n>] [--max-minutes <n>]
#
# --max-usd-per-day (default 2): no investigation starts once today's spend (UTC) reaches it. It,
#   not the schedule, sets the pace: run the job hourly and the day's budget is spent on the
#   highest-priority items first.
# --max-usd-per-item (default 1): what all of one alert's investigations (the first and its
#   re-check) may cost together; past it the alert is set aside as over-budget.
# --recheck-negatives (default 0): the share, in percent, of "not a problem" answers investigated
#   a second time by an investigator told to look for what the first missed; --recheck-bands
#   (default none): bands whose "not a problem" answers are always re-checked. Both are the
#   user's decision, like the budgets.
# --max-minutes (default 12): no investigation starts after it, so the run ends (and is recorded)
#   before the job's 30-minute limit. --max-calls (default 40): investigations per run.
# --notify <agent>: mails the agent only when there is work (notify_triage.py).
# What a run does not reach is deferred; each verdict is saved as it is reached.
set -euo pipefail
SHARED_DIR="$1"
WORKDIR="$2"
shift 2
ARGS=("$@")
MAX_CALLS=40
MAX_MINUTES=12
MAX_USD_PER_DAY=2
MAX_USD_PER_ITEM=1
RECHECK_NEGATIVES=0
RECHECK_BANDS=""
NOTIFY=""
# A bare number in third place is max-calls: the form this script took before its options.
if [[ $# -gt 0 && "$1" =~ ^[0-9]+$ ]]; then
  MAX_CALLS="$1"
  shift
fi
while [[ $# -gt 0 ]]; do
  case "$1" in
    --notify) NOTIFY="$2"; shift 2 ;;
    --max-usd-per-day) MAX_USD_PER_DAY="$2"; shift 2 ;;
    --max-usd-per-item) MAX_USD_PER_ITEM="$2"; shift 2 ;;
    --recheck-negatives) RECHECK_NEGATIVES="$2"; shift 2 ;;
    --recheck-bands) RECHECK_BANDS="$2"; shift 2 ;;
    --max-calls) MAX_CALLS="$2"; shift 2 ;;
    --max-minutes) MAX_MINUTES="$2"; shift 2 ;;
    *) echo "run_triage.sh: unknown argument $1" >&2; exit 2 ;;
  esac
done
SK="$SHARED_DIR/skills/_team/alert-triage"
OUT="$WORKDIR/review"
mkdir -p "$OUT"
chmod 700 "$OUT"
# One run at a time on this state: a second one stops at once rather than race the first.
if [[ -z "${MAGI_RUN_LOCKED:-}" ]]; then
  MAGI_RUN_LOCKED=1 exec python3 "$SHARED_DIR/skills/_platform/review-pipeline/scripts/run_locked.py" \
    "$OUT/.run.lock" bash "$0" "$SHARED_DIR" "$WORKDIR" "${ARGS[@]}"
fi
python3 "$SK/scripts/produce_items.py" --reference magi-v3 --out "$OUT/items.jsonl" \
  --dependencies "$OUT/dependencies.json"
python3 "$SHARED_DIR/skills/_platform/review-pipeline/scripts/review.py" \
  --items "$OUT/items.jsonl" --kinds "$SK/kinds" --state "$OUT/state" \
  --reference magi-v3 --max-calls "$MAX_CALLS" --max-minutes "$MAX_MINUTES" \
  --max-usd-per-day "$MAX_USD_PER_DAY" --max-usd-per-item "$MAX_USD_PER_ITEM" \
  --recheck-negatives "$RECHECK_NEGATIVES" --recheck-bands "$RECHECK_BANDS"
# Counts only, for the daily brief; the state itself stays private.
python3 "$SK/scripts/publish_status.py" "$OUT/state" "$OUT/items.jsonl" \
  "$SHARED_DIR/reports/register" "$SHARED_DIR/status/alert-triage.json" "$OUT/dependencies.json"
# Fixes claimed for register entries go to each entry's owner to verify (findings-register).
# Its own failure never fails the run.
python3 "$SHARED_DIR/skills/_team/findings-register/scripts/fix_claims.py" alerts \
  --state "$OUT/fix-claims" --register "$SHARED_DIR/reports/register" \
  || echo "fix_claims.py alerts failed (exit $?); the next run tries again" >&2
if [[ -n "$NOTIFY" ]]; then
  python3 "$SK/scripts/notify_triage.py" "$OUT/state" "$NOTIFY" \
    --status "$SHARED_DIR/status/alert-triage.json"
fi
