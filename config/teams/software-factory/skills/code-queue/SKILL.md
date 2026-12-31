---
name: code-queue
description: Review every piece of code changed on main through the review pipeline, then verify what survived and record it in the findings register. Covers scheduling the hourly job, what a run produces, verifying leads, and watching the pipeline's own errors. For the code reviewer.
---

# Code queue

A background job finds every piece of code changed on `main` since its last run and runs the
pieces through the `review-pipeline`. You then verify what survived, by reading the code, and
record the result in the findings register. The pipeline narrows; it does not decide.

## What the job does

- **Finds the changes.** It reads the reference copy's history from the head of its last run to
  the current head. Each changed path is classified: TypeScript and Python files are cut into
  pieces (each changed function or method, each removed one, the rest of the file as its "top
  level"); a script, a configuration file or a test is one piece. Documentation goes to the
  documenter, workflows to appsec; lockfiles, generated files, pure renames and imports-only
  changes are skipped. Every skipped or routed path is listed, with the reason, in
  `$WORKDIR/code-review/producer/last-run.json`.
- **Briefs each piece.** The investigator gets the piece's code, its diff, the commits, the lines
  elsewhere that name it, and facts computed by code (its length and branches now and at the
  start of the range, the lines changed, past fixes to the file, its usual test and whether it
  changed).
- **Briefs it with what MAGI expects.** From the catalog (`docs/product/catalog.json`) and the
  trace's entry points: the file's component, the operations that component is the home of with
  their rules, the operations its entry points serve, the data it writes and its invariants. Also
  the scanner alerts on the piece's lines.
- **Asks one question: is the change accepted?** The investigator, briefed as a senior engineer
  reviewing a colleague's change, answers `accepted` or `changes needed`, with up to four
  defects, each with a failure scenario, a fix, its urgency (`now`: certain to break or open a
  breach once deployed; `soon`: will show within weeks or months; `later`: raises the cost of
  ownership), whether it is a security defect, and citations as file, line and exact text; and
  what it checked. A piece that grew over the range is also asked whether the change fits its
  design or works around it. Code checks the citations; an answer with a defect whose citations
  check out is a lead for you.
- **Can re-check a share of the "no defect" answers** (`--recheck-negatives <percent>`, with
  `--recheck-bands`; the share is the user's decision, and today it is none: your schedule passes
  `--recheck-negatives 0`). When set, a second investigator checks what the first one checked:
  the callers, the failure paths, the tests; a defect it finds and cites makes the piece
  `disputed`.
- **Keeps a piece queued 14 days after its last change.** The queue is worked highest priority
  first (trust-boundary files, larger changes, a source file changed without its usual test,
  files with past fixes; tests and configuration last) within a daily budget; a piece already
  judged is not investigated again until its text changes.
- **Announces claimed fixes.** A commit whose message carries `Fixes-finding: <ids>` sends each
  entry's owner a mail to verify the fix (skill `findings-register`, "A claimed fix"); this costs
  no model call and is not part of the daily budget.

The outcomes (`finding`, `disputed`, `negative`, `rejected`, `unresolved`, `incomplete`,
`set-aside`, `failed`, `deferred`, `held`, `over-budget`, `skipped`) mean what they mean in skill
`alert-triage`, whose table applies here unchanged.

## Schedule the job (once)

```bash
bash "$SHARED_DIR/skills/_platform/run-background/scripts/schedule-job.sh" --label code-queue \
  --cron '20 * * * *' --script "$SHARED_DIR/skills/_team/code-queue/scripts/run_code_review.sh" \
  --args "$SHARED_DIR $WORKDIR --notify $AGENT_ID --max-usd-per-day <day> --max-usd-per-item <item> --recheck-negatives <percent> --recheck-bands <bands>"
```

The budgets and the re-check are the user's decision: use the figures the user gave you, and ask
if there are none. The first run starts at the current head, with no backlog. Everything under
`$WORKDIR/code-review/` is private: never copy it into `shared/`. The run publishes counts only
to `$SHARED_DIR/status/code-queue.json` for the user's daily brief.

## After a run

The run mails you ("Code review: …") when it has a lead to verify, when an item failed, was
rejected or came back incomplete or unresolved, and otherwise once a day with the backlog line. Every mail says how many leads wait for your verification and since when; a lead waiting
over 2 hours sends "… lead(s) waiting for you", again every 4 hours while it waits.
Each run has a folder `$WORKDIR/code-review/state/runs/<stamp>/`.

1. **Check the run.** Read its `summary.json` (commit, items, counts per outcome, cost, the
   re-check line, the backlog), and the producer's `last-run.json` (the range, skipped, routed and
   unclassified paths).
2. **Record it** in your mental map's "Review state": the run stamp, commit, counts, cost, the
   backlog line. Replace the previous entry.
3. **Queue the leads.** Add each entry of the run's `findings.json` to the "Verification queue" in
   your map: item id, status, the defects' kinds, one line.
4. **Verify, oldest first.** For each lead, read its answer in
   `$WORKDIR/code-review/state/verdicts.json` (for a `disputed` lead, also `firstAnswer`), then the
   code in the reference copy:
   - open every cited line; if the reference copy has moved past the run's commit, check the code
     is still the same;
   - check the claim, not only the quotes: can the input it names really reach the piece (find
     the caller)? For a security defect, who really controls it? For a broken catalog rule, does
     the rule apply here? Would the scenario really happen? Is the test it says is missing really
     missing (search the tests)?
   - judge it with `review-judgement` (label, blocking, failure scenario).
   - **It holds:** add a register entry (`CR-NNN`, skill `findings-register`) with your severity
     (the investigator's urgency is a starting point: `now` HIGH, `soon` MEDIUM, `later` LOW),
     the citations, the item id and run stamp, "verified by reading at <commit>", and the fix.
     A security defect also gets **Route:** appsec, which adds its view; a defect against a
     catalog rule quotes the rule it breaks.
   - **It does not:** add it to your dismissed list (`reports/register/dismissed-code-reviewer.md`)
     with its item id and run stamp, the reason, and the file and line that show it; note it under
     "Pipeline calibration".

   Remove it from the queue either way. If the turn ends first, the rest stay queued.
5. **Watch the pipeline.** Under "Pipeline calibration", record items that come back `rejected`,
   `incomplete`, `unresolved` or `failed` more than once, and unclassified paths, with the ledger's
   reasons. Do not investigate those pieces yourself instead: the skill or the producer gets fixed.

Done when the queue is empty, or what is left is in it, and the map is current.

## A work branch, before it merges

The developer works on a branch `work/<item>` and mails you and the development lead
"ready <item> at work/<item> <commit>" when it is ready for review. The platform keeps a copy of
each work branch beside the mirror, `/var/lib/magi/reference/magi-v3--<item>`, refreshed every 15
minutes.

1. **Check the copy has the commit:** `cat /var/lib/magi/reference/magi-v3--<item>/status.json`.
   If it shows an older commit, wait for the next refresh.
2. **Start the review** as a background job, with the figures of your schedule. Start it once: a run
   that ends before every piece is reviewed submits the next one itself, until all are or the day's
   budget is spent. Nothing else reviews a branch: your hourly job covers `main` only.

   ```bash
   bash "$SHARED_DIR/skills/_platform/run-background/scripts/submit-job.sh" \
     --script "$SHARED_DIR/skills/_team/code-queue/scripts/run_code_review.sh" \
     --args "$SHARED_DIR $WORKDIR --branch work/<item> --notify $AGENT_ID --max-usd-per-day <day> --max-usd-per-item <item-usd> --recheck-negatives <percent>"
   ```

   The first run covers everything the branch changed since it left `main`; a later run, only
   the commits since the last (after a rebase or a merge of `main` into the branch, the whole
   branch again, never `main`'s own changes; pieces already judged are not investigated again
   unless their code changed).
3. **Verify its leads** as after any run. A mail "review still running" brings leads early; the
   review ends with the mail "every piece reviewed" or "NOT COMPLETE". If an hour passes without a
   mail, read the job's status and log (`run-background`). The review's folder is
   `$WORKDIR/code-review/branches/<item>/`. Record each defect that holds with `--parent <item>`,
   so it belongs to the deliverable.
4. **Answer the developer and the lead** once the review has ended (`working-agreements`, rule 12):
   - after "every piece reviewed": the ids of the defects open on the branch, or "none open at
     <commit>";
   - after "NOT COMPLETE": "<n> pieces not reviewed", the reason and the list the mail gives, with
     the defects open so far. Never "none open". If the day's budget stopped it, say so: start the
     review again the next day, or sooner if the sponsor raises the budget.

   Either way name the pieces routed to another reviewer. Every open defect blocks the merge,
   whatever its severity or kind (`factory.every-defect-blocks`): never write that one does not.
   Whether it merges is the sponsor's decision, not yours.

When the developer has fixed and mails "ready" again, run again. Once the branch is merged, your
next scheduled run adopts its judgements, so its pieces are not reviewed a second time on `main`.

## Rules

- A lead is a defect whose citations were checked, not a verdict. You verify; the user decides.
- Never edit `verdicts.json`, and never rerun an item to get a different answer.
- Do not look for findings outside the queue: a recurring kind of finding becomes a proposal for a
  tool rule or a check, in your report.
