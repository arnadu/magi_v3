# Software Factory phase 0 — setup for the mission copilot

The user asks you (the mission copilot) to apply this file once, right after launch. Do the
three steps in order, then PostMessage the user a summary: the objective count, the task ids,
and the schedule labels with their next delivery times. If something fails, report what and why
rather than improvising.

Before step 1, call ReadMissionObjectives: if objectives already exist, stop and ask the user,
because EditObjectiveTree replaces the whole tree.

## 1. Objectives — EditObjectiveTree with exactly this array

Budgets are placeholders; the user sets them later.

```json
[
  {"id":"SEC","parent":null,"title":"MAGI is secure by design","owner":"appsec","status":"active","budgetUsd":20,
   "kpis":[
     {"id":"K-sec-open-high","label":"open CRITICAL and HIGH findings","owner":"appsec","kind":"quantitative","source":"agent-reported","target":0},
     {"id":"K-sec-cost","label":"spend","owner":"appsec","kind":"quantitative","source":"auto-stat","metricKey":"objectiveCostUsd","target":20,"unit":"USD"}]},
  {"id":"SEC-1","parent":"SEC","title":"Change assurance: every change to main is security-reviewed promptly","owner":"appsec","status":"active",
   "kpis":[
     {"id":"K-sec1-lag","label":"days since the oldest unreviewed commit","owner":"appsec","kind":"quantitative","source":"agent-reported","target":1,"unit":"days"},
     {"id":"K-sec1-share","label":"share of commits reviewed","owner":"appsec","kind":"quantitative","source":"agent-reported","target":100,"unit":"%"}]},
  {"id":"SEC-2","parent":"SEC","title":"Findings management: the register is current and every finding is tracked to a verified fix","owner":"appsec","status":"active",
   "kpis":[
     {"id":"K-sec2-age","label":"median age of open HIGH findings","owner":"appsec","kind":"quantitative","source":"agent-reported","target":14,"unit":"days"},
     {"id":"K-sec2-verified","label":"share of closed findings with a verified fix","owner":"appsec","kind":"quantitative","source":"agent-reported","target":100,"unit":"%"}]},
  {"id":"SEC-3","parent":"SEC","title":"Security knowledge base: threat model, trust boundaries, findings tracker and practices match the code","owner":"appsec","status":"active",
   "kpis":[
     {"id":"K-sec3-boundaries","label":"trust boundaries reviewed in depth in the last 26 weeks","owner":"appsec","kind":"quantitative","source":"agent-reported"},
     {"id":"K-sec3-accuracy","label":"accuracy of the security documents","owner":"appsec","kind":"qualitative","source":"manual","rubric":"Would a new engineer be misled by them?"}]},
  {"id":"SEC-4","parent":"SEC","title":"Supply chain: no known HIGH or CRITICAL advisory in production dependencies","owner":"appsec","status":"active",
   "kpis":[
     {"id":"K-sec4-open","label":"open HIGH or CRITICAL production advisories","owner":"appsec","kind":"quantitative","source":"agent-reported","target":0},
     {"id":"K-sec4-lag","label":"days from a published advisory to its report","owner":"appsec","kind":"quantitative","source":"agent-reported","target":2,"unit":"days"}]},
  {"id":"SEC-5","parent":"SEC","title":"Secure design: planned work gets security requirements before it is built","owner":"appsec","status":"active",
   "kpis":[
     {"id":"K-sec5-usefulness","label":"usefulness of design reviews","owner":"appsec","kind":"qualitative","source":"manual","rubric":"Did the review change the design for the better?"}]},
  {"id":"SEC-6","parent":"SEC","title":"Monitoring and audit design (design only)","owner":"appsec","status":"active",
   "kpis":[{"id":"K-sec6-specs","label":"specifications delivered","owner":"appsec","kind":"quantitative","source":"task-rollup"}]},
  {"id":"SEC-7","parent":"SEC","title":"Security planning and budget: a costed security backlog","owner":"appsec","status":"active",
   "kpis":[{"id":"K-sec7-backlog","label":"planning tasks done","owner":"appsec","kind":"quantitative","source":"task-rollup"}]},
  {"id":"CODE","parent":null,"title":"Every change to main is reviewed for correctness and maintainability","owner":"code-reviewer","status":"active","budgetUsd":15,
   "kpis":[
     {"id":"K-code-lag","label":"days since the oldest unreviewed commit","owner":"code-reviewer","kind":"quantitative","source":"agent-reported","target":1,"unit":"days"},
     {"id":"K-code-precision","label":"usefulness of findings","owner":"code-reviewer","kind":"qualitative","source":"manual","rubric":"Share of findings the user judged real and worth fixing"},
     {"id":"K-code-cost","label":"spend","owner":"code-reviewer","kind":"quantitative","source":"auto-stat","metricKey":"objectiveCostUsd","target":15,"unit":"USD"}]},
  {"id":"DOCS","parent":null,"title":"The documentation is consistent with the code","owner":"documenter","status":"active","budgetUsd":10,
   "kpis":[
     {"id":"K-docs-lag","label":"days since the oldest unchecked commit","owner":"documenter","kind":"quantitative","source":"agent-reported","target":2,"unit":"days"},
     {"id":"K-docs-open","label":"open inconsistencies reported and not yet fixed","owner":"documenter","kind":"quantitative","source":"agent-reported"},
     {"id":"K-docs-cost","label":"spend","owner":"documenter","kind":"quantitative","source":"auto-stat","metricKey":"objectiveCostUsd","target":10,"unit":"USD"}]}
]
```

## 2. Initial tasks — AddTask, one call each, passing the `id` shown

Create only the tasks listed here. If an id is already taken, don't renumber silently: use the
next free id and list every renumbering (`CR-03 → CR-05`) in your summary to the user, because
the user refers to tasks by these ids.

| id | objective | assignee | title |
|---|---|---|---|
| T-01 | SEC | appsec | Onboard: clone the repository, read the security documents, practices and ADRs, write your system-model notes, set your review cursor (skill appsec-onboarding) |
| T-02 | SEC-2 | appsec | Baseline register: import the open findings of docs/security/findings.md and the open security-labelled issues, with your assessment of each |
| T-03 | SEC-1 | appsec | First change review: set your cursor (head of main if you have none), review the commits after it, then move the cursor |
| T-04 | SEC-4 | appsec | Supply-chain baseline: advisory triage of production and development dependencies |
| T-05 | SEC-5 | appsec | Design review of docs/plans/software-factory-requirements.md: production access (A), gateway (G), governance engine (E), egress (H), source control (B); a verdict and security requirements per deliverable |
| T-06 | SEC-3 | appsec | First drift sweep: compare the security documents (threat model, trust boundaries, findings tracker) with the code |
| T-07 | SEC-6 | appsec | Audit and detection requirements for A, E and G: what each must log, the audit record's fields, which events raise an alert |
| T-08 | SEC-7 | appsec | Costed security backlog from the register and the roadmap's security items |
| T-09 | SEC | appsec | First weekly summary to the user |
| CR-01 | CODE | code-reviewer | Onboard: clone, read the CLAUDE.md files and docs/practices, set your review cursor |
| CR-02 | CODE | code-reviewer | First change review: set your cursor (head of main if you have none), review the commits after it |
| DC-01 | DOCS | documenter | Onboard: clone, read the documentation map (README, spec, user guide, docs/), set your review cursor |
| DC-02 | DOCS | documenter | First check: set your cursor (head of main if you have none), check the commits after it |
| DC-03 | DOCS | documenter | First sweep: USER_GUIDE.md and the security documents |

## 3. Schedules — CreateScheduledMessage, one call each (cron in UTC)

Staggered so two reviewers never start on the same commits at the same time.

| label | to | cron | subject | body |
|---|---|---|---|---|
| appsec-change-review | appsec | `0 */6 * * *` | Change review | Run change-review on the commits since your cursor (SEC-1). If onboarding (T-01) isn't finished, continue onboarding instead. |
| appsec-weekly | appsec | `0 7 * * 1` | Weekly security duties | Weekly: advisory-triage; drift check of the security documents; one trust boundary in depth; then the weekly summary to the user. |
| appsec-monthly | appsec | `0 8 1 * *` | Monthly security duties | Monthly: review the register and update every KPI you own; refresh the security backlog estimates (SEC-2, SEC-7). |
| code-review | code-reviewer | `0 3,9,15,21 * * *` | Code review | Run code-review on the commits since your cursor. If onboarding (CR-01) isn't finished, continue it instead. |
| docs-check | documenter | `0 5 * * *` | Documentation check | Run doc-consistency on the commits since your cursor. If onboarding (DC-01) isn't finished, continue it instead. |
| docs-sweep | documenter | `0 6 * * 3` | Documentation sweep | Weekly sweep of the next area in your rotation (doc-consistency, sweep mode); then a short PostMessage to the user. |

## Addendum 2026-11-11 — code reviewer, wave 1

Apply only this section if the steps above were already applied. AddTask, passing the `id`
shown; if an id is taken, use the next free one and report the mapping to the user:

| id | objective | assignee | title |
|---|---|---|---|
| CR-03 | CODE | code-reviewer | First rules-enforcement audit: build the rules matrix (skill rules-enforcement-audit) |
| CR-04 | CODE | code-reviewer | First hotspot analysis and weekly report; choose the first module for a deep review |

CreateScheduledMessage:

| label | to | cron | subject | body |
|---|---|---|---|---|
| code-weekly | code-reviewer | `0 8 * * 2` | Weekly code health | Run hotspot-analysis and write the weekly report (top hotspots and change since last week, the module recommended for a deep review). |
| code-monthly | code-reviewer | `0 9 2 * *` | Monthly rules audit | Run rules-enforcement-audit: update the rules matrix and write the report with enforcement proposals. |

## Addendum 2026-11-13 — qa-lead, and checklists for everyone

Apply only this section if the earlier ones were already applied.

**1. Objectives.** EditObjectiveTree replaces the whole tree: call ReadMissionObjectives first,
keep every existing objective unchanged, add this one, and save the complete list.

```json
{"id":"QA","parent":null,"title":"Every operator journey works end to end, is quick, keeps the operator informed, and is tested","owner":"qa-lead","status":"active","budgetUsd":10,
 "kpis":[
   {"id":"K-qa-journeys","label":"journeys reviewed in the last 8 weeks","owner":"qa-lead","kind":"quantitative","source":"agent-reported","target":17},
   {"id":"K-qa-tested","label":"journeys with an end-to-end test","owner":"qa-lead","kind":"quantitative","source":"agent-reported","target":17},
   {"id":"K-qa-live-bugs","label":"bugs found by the operator in live use, last 30 days","owner":"qa-lead","kind":"quantitative","source":"agent-reported","target":0},
   {"id":"K-qa-cost","label":"spend","owner":"qa-lead","kind":"quantitative","source":"auto-stat","metricKey":"objectiveCostUsd","target":10,"unit":"USD"}]}
```

**2. Tasks.** AddTask, passing the `id` shown; if an id is taken, use the next free one and
report the mapping to the user.

| id | objective | assignee | title |
|---|---|---|---|
| QA-01 | QA | qa-lead | Onboard: clone, read docs/plans/scenario-test-harness.md, the cockpit's screens, the copilots' tools, actions, prompts and skills; build your journey rotation |
| QA-02 | QA | qa-lead | Journey review J-02 (create a mission from a request) at commit f4eb26d, in a worktree, then at HEAD; report both and the difference |
| QA-03 | QA | qa-lead | Test layers: fill the test-layers checklist for the repository as it is |
| QA-04 | QA | qa-lead | Where bugs are found: the bug fixes of the last 30 days and how each was found |
| QA-05 | QA | qa-lead | Usability review of the cockpit's draft editor and launch flow |
| SEC-T1 | SEC | appsec | First full pass of the security controls checklist, one area per weekly run until all areas are done |
| CR-T1 | CODE | code-reviewer | Use the change-completeness checklist on every commit read in depth from now on |
| DC-T1 | DOCS | documenter | First documentation coverage checklist |

**3. Schedules.** CreateScheduledMessage (cron in UTC):

| label | to | cron | subject | body |
|---|---|---|---|---|
| qa-weekly | qa-lead | `0 7 * * 4` | Weekly journey review | Review the next one or two journeys in your rotation with the journey checklist (qa-journeys), and write scenarios for those without a test. If onboarding (QA-01) isn't finished, continue it instead. |
| qa-monthly | qa-lead | `0 10 3 * *` | Monthly QA duties | Fill the test-layers checklist, review where the last 30 days' bugs were found, and do one usability review (ux-review). |
| docs-monthly | documenter | `0 10 4 * *` | Monthly documentation coverage | Fill the documentation coverage checklist (doc-consistency, "Coverage"). |

## Addendum 2026-11-16 — the scan

Apply only this section if the earlier ones were already applied. The reviewers now get a
"Scan to-do" region in their mental map, filled from `shared/analysis/` by a scheduled trace of
the repository against its baseline catalog (skill `trace-scan`).

**Tasks.** AddTask, passing the `id` shown; if an id is taken, use the next free one and report
the mapping to the user.

| id | objective | assignee | title |
|---|---|---|---|
| CR-T2 | CODE | code-reviewer | Set up the trace-scan job (skill trace-scan, "Setting up the job"), run it once now with submit-job.sh, and send the user the first scan's headline numbers from shared/analysis/index.md |
| SEC-T2 | SEC | appsec | Once the first scan is published: read "The trace" in docs/practices/traceability.md, then work through your Scan to-do (confirm, report, dispose) |
| CR-T3 | CODE | code-reviewer | Once the first scan is published: read "The trace" in docs/practices/traceability.md, then work through your Scan to-do (confirm, report, dispose) |
| DC-T2 | DOCS | documenter | Once the first scan is published: read "The trace" in docs/practices/traceability.md, then work through your Scan to-do (confirm, report, dispose) |
| QA-T2 | QA | qa-lead | Once the first scan is published: read "The trace" in docs/practices/traceability.md, then work through your Scan to-do (confirm, report, dispose) |

Then PostMessage code-reviewer: "CR-T2 is assigned to you: set up and run the trace-scan job
now." No schedule to create: the code reviewer creates the scan's own schedule as part of CR-T2.

## Addendum 2026-11-17 — when a scan task is done

Apply only this section if the earlier ones were already applied.

- A scan task (SEC-T2, CR-T3, DC-T2, QA-T2) is done when the assignee's
  `shared/analysis/todo-<agent>.md` shows `Open: 0` and `deferred: 0`. Read that file to decide;
  an agent's own notes are not evidence. Reopen any of these tasks marked done whose file still
  shows open or deferred findings, and tell its assignee why.
- A decision only counts with evidence for that finding (skill `trace-scan`). The to-do marks a
  decision that does not count, and says why.
- When a reviewer finds the code right and the catalog wrong, it records `catalog`; those are
  listed in `shared/analysis/catalog-questions.md`. Include their number, and any new ones, in
  your daily report to the user.

## Addendum 2026-11-18 — the code reviewer's trial

Apply only this section if the earlier ones were already applied.

- The code reviewer is on a trial: its role is now described by goals (code that is easy and
  safe to change, and how its work is judged) rather than by procedures. The scan's
  `status.undeclared-transition` findings move from the code reviewer to the QA lead. Its scan task CR-T3 is not judged by
  how many findings it closes; do not chase it, reopen it or report on its count. Mark CR-T3
  `in-progress` if it is marked done.
- Every to-do now lists the findings first and ends with a summary line, "Not yet examined: N
  … Deferred: N. Concluded: N." For the other reviewers, a scan task is done when that line
  shows nothing left to examine and nothing deferred.


## Addendum 2026-11-18 (2) — the trace as leads

Apply only this section if the earlier ones were already applied. It replaces the rules about
scan tasks in the two addenda above.

- The trace's findings are now leads for each reviewer's reviews, not a list to clear. Each
  reviewer's mental map shows a "Trace findings" region (what is new, and what it has
  concluded) in place of the "Scan to-do"; nothing counts the findings left to examine.
- Close the scan tasks SEC-T2, CR-T3, DC-T2 and QA-T2 with the note "superseded 2026-11-18: the
  trace's findings are leads, not a list". Do not chase, reopen or report on how many findings
  a reviewer has examined.
- The user checks a sample of the reviewers' dismissals against the code. In your daily report,
  give each reviewer's line "Your conclusions on this scan: …" from
  `shared/analysis/findings-<agent>.md` (findings raised, catalog questions), and the number of questions in `shared/analysis/catalog-questions.md`.
- PostMessage appsec, code-reviewer, documenter and qa-lead: "The trace's findings are now
  leads for your reviews, not a list to clear (see 'The trace' in your instructions). Remove
  from your mental map any conclusions about trace findings that you did not verify one
  finding at a time against the code."

## Addendum 2026-11-18 (3) — reporting on the trace

Apply only this section if the earlier ones were already applied.

- In your daily report, the line from each `shared/analysis/findings-<agent>.md` is now "Your
  conclusions on this scan: …". Report the findings raised and the catalog questions; do not
  report or comment on the number of dismissals. The user takes up a wrong dismissal with its
  reviewer directly.
- The command that records a conclusion on a finding is now `decisions.mjs record` (it was
  `dispose`).

## Addendum 2026-11-22 — appsec's work list and red team

Apply only this section if the earlier ones were already applied. appsec's change review now
fills a generated work list (every changed entry point crossed with the controls that apply to
it), and a separate weekly turn attacks one trust boundary (skill `red-team`).

**Task.** AddTask, passing the `id` shown; if the id is taken, use the next free one and report
the mapping to the user.

| id | objective | assignee | title |
|---|---|---|---|
| SEC-T3 | SEC-1 | appsec | First red-team pass (skill red-team): the interactive apps boundaries TB-23, TB-24, TB-25 and TB-26 at commit 16bba51, in a worktree, one boundary per red-team turn in that order |

**Schedule.** CreateScheduledMessage (cron in UTC):

| label | to | cron | subject | body |
|---|---|---|---|---|
| appsec-red-team | appsec | `0 13 * * 1,4` | Red-team turn | Run red-team on one boundary: SEC-T3's next boundary while it is open, then the oldest line of your red-team queue, otherwise the next boundary in your rotation. Do not mix it with a change review in the same turn. |

Then PostMessage appsec: "SEC-T3 is assigned to you; your first red-team turn is the next
scheduled one."

## Addendum 2026-11-23 — the report gate; appsec, the code reviewer and the QA lead paused

Apply only this section if the earlier ones were already applied. Reports are now checked by a
scheduled job, `report-gate` (code, not an agent): a report with a reference the repository does
not have is rejected and sent back to its author (`working-agreements`, rule 9). The security
review is being redesigned (`docs/plans/security-assurance-plan.md` in the repository): until
then **appsec, code-reviewer and qa-lead are paused**. The operator has cancelled their
schedules; do not re-create them, do not message those three, and do not assign them tasks.
Their open tasks stay as they are.

**The gate's schedule** runs as the documenter, whose clone it uses. PostMessage documenter:

"Please run this once, exactly as written, then reply with its output:

```bash
bash "$SHARED_DIR/skills/_platform/run-background/scripts/schedule-job.sh" \
  --label report-gate --cron '15 * * * *' \
  --script "$SHARED_DIR/skills/_team/working-agreements/scripts/report-gate.sh" \
  --args "$SHARED_DIR $WORKDIR"
```

It schedules the report gate, which checks every new or changed report hourly. appsec,
code-reviewer and qa-lead are paused: send anything you would hand to them to the user instead."

When the documenter replies, check with ListScheduledMessages that `report-gate` is pending, and
tell the user its next run time. The gate's results are in `reports/gate/ledger.md`.

## Addendum 2026-11-26 — appsec returns, on alert triage

Apply only this section if the earlier ones were already applied, and only once the mission runs
the image with work-order tasks (ADR-0038): `AddTask` must accept `instructions`, `doneWhen`,
`check` and `skills`. If it does not, stop and tell the user. Before this, the operator has
replaced appsec's system prompt and its mental map.

appsec returns with a new role: it triages the repository's security alerts and re-reviews the
watched guards through the review pipeline, verifies what survives, and keeps the register. Its
commit-by-commit review, red team, drift sweeps and design work are paused: their objectives go
back to `proposed` until the user reactivates them.

**Objectives.** Call ReadMissionObjectives, then EditObjectiveTree with the same tree, changing
only appsec's branch (SEC and its children) as follows. Keep every other objective, and every
KPI not named here, exactly as it is.
- SEC: add the description "Secure by design, and the user always knows, with evidence, where
  MAGI's security stands. appsec is the named reader of the security checks that only report."
- SEC-4: title "Every security signal gets a verdict appsec checked", description "Each open
  code-scanning alert, and each watched guard, is examined by the review pipeline
  (skill alert-triage) and, where the pipeline could not dismiss it, by appsec reading the
  code." KPIs: keep `K-sec4-open` with the label "verified HIGH or CRITICAL alerts still open"
  (target 0); remove `K-sec4-lag`; add
  `{"id":"K-sec4-untriaged","label":"open security alerts without a verdict","owner":"appsec","kind":"quantitative","source":"agent-reported","target":0}`.
- SEC-2: description "The findings register tells the truth: a real issue is in it with its
  evidence; a fixed one is marked fixed only after appsec read the fix; a dismissed one says
  why, with the code that shows it." Add the KPI
  `{"id":"K-sec2-held","label":"share of pipeline findings that held when verified","owner":"appsec","kind":"quantitative","source":"agent-reported","unit":"%"}`.
- New SEC-8, parent SEC, owner appsec, status active: title "The user knows the security
  state", description "A new HIGH or CRITICAL is mailed at once; a weekly summary gives the
  runs, the findings verified and dismissed, and what needs a decision, every number with its
  source; what could not be established is reported as unknown (skill security-reporting)."
  No KPI.
- New SEC-9, parent SEC, owner appsec, status active: title "The checks get better",
  description "Where the pipeline or a scanner errs, appsec says so with the evidence (item
  ids, ledger reasons) and proposes the change; it never does a broken check's job by hand."
  KPI `{"id":"K-sec9-errors","label":"rejected or failed items in the last triage run","owner":"appsec","kind":"quantitative","source":"agent-reported","target":0}`.
- SEC-1, SEC-3, SEC-5, SEC-6 and SEC-7: status `proposed`, each with the description "Paused
  2026-11-26 until the review pipeline supports this work; the user reactivates it."

- SEC (the root): relabel `K-sec-open-high` to "open CRITICAL and HIGH issues, from the register
  and the untriaged alerts". It stays `unknown` while any alert is untriaged: the register alone
  does not answer it.

**KPIs.** RecordKpi `K-sec-open-high` and `K-sec4-open` with the value `unknown` and the note
"2026-11-26: the earlier 0 came from npm audit and appsec's own reviews; the scanners report
open alerts at these severities, unverified until the first triage pass (SEC-T6)".

**Tasks.** UpdateTask to `cancelled`, each with its note:
- T-10: "Cancelled 2026-11-26: recurring work is not a task. Change review returns, as a
  pipeline kind, when the user reactivates SEC-1."
- SEC-T1: "Cancelled 2026-11-26: the controls checklist returns as a pipeline kind."
- SEC-T3: "Cancelled 2026-11-26: TB-23 done (report 2026-11-23-red-team-tb23.md); TB-24, TB-25
  and TB-26 remain for when red team returns."

Then AddTask, one call each, with exactly these fields (assignee `appsec`; if an id is taken,
use the next free one and report the mapping).

SEC-T5 · objective SEC-4 · priority high · title "Schedule the hourly alert-triage job and run
it once now"
- instructions: "Follow skill alert-triage, 'Schedule the job (once)': schedule run_triage.sh
  hourly with --notify set to you, --max-usd-per-day 2 and --max-usd-per-item 1 (the user's
  budgets, 2026-11-27; do not change them). Then start the same script once now as a background
  job (skill run-background) rather than waiting for the hour. Reply to the user with both
  commands' output. A run mails you ('Alert triage: ...') only when there is work, and once a day
  with the backlog line."
- doneWhen: "shared/schedules/alert-triage.json runs alert-triage/scripts/run_triage.sh and
  notifies you, and at least one run has finished in your review/state/runs/."
- check: `{"script":"alert-triage/scripts/check_triage.sh","args":["scheduled"]}`
- skills: `["alert-triage","run-background"]`

SEC-T6 · objective SEC-4 · priority high · title "First triage pass: verify what the pipeline
found until the backlog is through"
- instructions: "When a run mails you ('Alert triage: ...'), follow skill alert-triage, 'After
  a run': read summary.json and findings.json in the newest run's folder in review/state/runs/,
  verify each finding by reading the code in the reference copy, and record it in the register
  (skill findings-register), as a finding or as dismissed, with its item id and run stamp. The
  runs work the backlog highest priority first, within the user's budgets. Mail a new HIGH or
  CRITICAL to the user at once (skill security-reporting). Report repeated rejected, incomplete,
  failed or over-budget items; never investigate them yourself instead."
- doneWhen: "The newest run left no item deferred, incomplete or over budget, and every finding
  of every run is in shared/reports/security/register.md by its item id, verified or dismissed."
- check: `{"script":"alert-triage/scripts/check_triage.sh","args":["first-pass"]}`
- skills: `["alert-triage","security-judgement","findings-register"]`

SEC-T7 · objective SEC-2 · title "Review the findings register against the current code"
- instructions: "Follow skill findings-register, 'Monthly review', for
  shared/reports/security/register.md, against the reference copy at its current commit
  (/var/lib/magi/reference/magi-v3/status.json). Start with MD-001 to MD-004, imported on
  2026-11-10 from F-022, F-026, F-029 and F-031: check each against docs/security/findings.md
  and the code. Then update the findings summary in your mental map."
- doneWhen: "Every register entry not at an end state carries today's date in its History with
  what was checked, and your mental map's findings summary matches the register."
- skills: `["findings-register","security-judgement"]`

SEC-T8 · objective SEC-2 · title "Mark your three unestablished reports as superseded"
- instructions: "Three of your reports state that no HIGH or CRITICAL issue was open, which was
  never established: shared/reports/security/2026-11-10-change-review.md,
  2026-11-10-advisory-triage.md and 2026-11-11-security-backlog.md. Add one line at the top of
  each: 'Superseded 2026-11-26: its conclusion that no HIGH or CRITICAL issue was open was not
  established; see the alert triage (task SEC-T6).' Change nothing else."
- doneWhen: "Each of the three files begins with that line, and nothing else in them changed."
- skills: `["security-reporting"]`

**Schedules.** First cancel every schedule addressed to appsec that is still pending (from
the earlier sections: `appsec-change-review`, `appsec-weekly`, `appsec-monthly`,
`appsec-red-team`). Then CreateScheduledMessage (cron in UTC):

| label | to | cron | subject | body |
|---|---|---|---|---|
| appsec-weekly | appsec | `0 7 * * 1` | Weekly summary | Write and send the weekly summary (skill security-reporting, "The weekly summary"). |
| appsec-monthly | appsec | `0 8 1 * *` | Monthly register review | Review the findings register (skill findings-register, "Monthly review"). |

**Check what you wrote.** Read the objectives back (ListObjectives) and compare each new task's
instructions, doneWhen, check and skills with this text, word for word. A call can be cut short
(a long argument, an unusual character) and still create the task: fix every difference with
UpdateTask. Do not report the addendum applied until they match.

**Then PostMessage appsec** (subject "Your role has changed"), exactly:

"Your role has changed: read your system prompt and your mental map, both rewritten on
2026-11-26; trust them over anything earlier. Your work is in 'Your objectives', each task with
its instructions, finish line and the skills it must follow. Mail older than this message was
written for your earlier role: answer it only where it still bears on these tasks. Start SEC-T5;
do SEC-T8 and SEC-T7 while the first triage run works; SEC-T6 when it finishes."

Report to the user what you changed, with the task ids as created and what your comparison
found.

## Addendum 2026-11-27 — the user's daily brief

Apply only this section. Schedule the brief (skill `daily-brief`), as yourself:

```bash
bash "$SHARED_DIR/skills/_platform/run-background/scripts/schedule-job.sh" --label daily-brief \
  --cron '0 22,23 * * *' --script "$SHARED_DIR/skills/_team/daily-brief/scripts/daily_brief.py" \
  --args "$SHARED_DIR $WORKDIR"
```

Then run `python3 "$SHARED_DIR/skills/_team/daily-brief/scripts/daily_brief.py" "$SHARED_DIR"
"$WORKDIR" --dry-run` and PostMessage the user: the schedule's label and next run, and the dry
run's output exactly as printed. Do not send a brief of your own.

## Addendum 2026-12-02 — the code reviewer returns, on the change review

Apply only this section, and only once the mission runs the image with the code queue
(`/opt/magi/review-units/review-units.mjs` exists). Before this, the operator has replaced the
code reviewer's system prompt and its mental map, and named it in `securityAlerts`.

code-reviewer returns as the change review: a background job cuts every change to `main` into
pieces and runs them through the review pipeline (skill `code-queue`), asking of each whether it
does what MAGI expects (the catalog's rules), stays easy to change, and stays secure; the code
reviewer verifies what survives and keeps its entries in the register (`CR-NNN`, security ones
routed to appsec). Its earlier procedures (commit-by-commit review, trace scan, hotspots, rules
audit) are retired.

**Objectives.** Call ReadMissionObjectives, then EditObjectiveTree with the same tree, changing
only the CODE objective as follows. Keep every other objective, and every KPI not named here,
exactly as it is.
- CODE: title "Every change is reviewed; every lead is verified", description "Each piece
  of code changed on main is examined by the review pipeline (skill code-queue) for intent,
  maintainability and security, and each lead it raises is verified by the code reviewer reading
  the code." KPIs: remove `K-code-lag`; add
  `{"id":"K-cr-judged","label":"share of changed pieces with a verdict","owner":"code-reviewer","kind":"quantitative","source":"agent-reported","target":100,"unit":"%"}`
  and
  `{"id":"K-cr-oldest","label":"age of the oldest changed piece without a verdict","owner":"code-reviewer","kind":"quantitative","source":"agent-reported","target":2,"unit":"days"}`;
  keep `K-code-precision` and `K-code-cost`.

**Tasks.** UpdateTask to `cancelled` every open task assigned to code-reviewer (CR-01 to CR-04,
CR-T1 to CR-T3, whichever are still open), each with the note "Cancelled 2026-12-02: the code
reviewer's role was replaced by the change review (skill code-queue)."

Then AddTask, one call each, with exactly these fields (assignee `code-reviewer`; if an id is
taken, use the next free one and report the mapping).

CR-T4 · objective CODE · priority high · title "Schedule the hourly code-queue job and run it
once now"
- instructions: "Follow skill code-queue, 'Schedule the job (once)': schedule run_code_review.sh
  hourly at minute 20 with --notify set to you, --max-usd-per-day 4, --max-usd-per-item 1,
  --recheck-negatives 0 and no --recheck-bands (the user's figures, 2026-12-15: your verification
  of each lead is the measure of precision, so negatives are not re-checked; do not change
  them). Then start the same script once now as a background job (skill run-background). Reply
  to the user with both commands' output. The first run starts at the current head of main: it
  reviews only changes made from now on."
- doneWhen: "shared/schedules/code-queue.json runs code-queue/scripts/run_code_review.sh and
  notifies you, and at least one run has finished in your code-review/state/runs/."
- check: `{"script":"alert-triage/scripts/check_triage.sh","args":["scheduled","code-queue"]}`
- skills: `["code-queue","run-background"]`

CR-T5 · objective CODE · priority high · title "Verify what the code queue finds, run by run"
- instructions: "When a run mails you ('Code review: ...'), follow skill code-queue, 'After a
  run': verify each lead by reading the code in the reference copy, judge it (skills
  review-judgement, and security-judgement for a security defect), and record it in the register
  (skill findings-register) as CR-NNN or as dismissed, with its item id and run stamp. A
  security finding gets Route: appsec. Report repeated rejected, incomplete, failed or
  over-budget items; never investigate a piece yourself instead."
- doneWhen: "The newest run left no item deferred, incomplete or over budget, and every lead of
  every run is in shared/reports/register/ by its item id, verified or dismissed."
- check: `{"script":"alert-triage/scripts/check_triage.sh","args":["first-pass","code-queue"]}`
- skills: `["code-queue","review-judgement","security-judgement","findings-register"]`

**Check what you wrote.** Read the objectives back (ListObjectives) and compare each new task's
instructions, doneWhen, check and skills with this text, word for word; fix every difference with
UpdateTask before reporting the addendum applied.

**Then PostMessage code-reviewer** (subject "Your role has changed"), exactly:

"Your role has changed: read your system prompt and your mental map, both rewritten on
2026-12-02; trust them over anything earlier. You are now the change review. Your work is in
'Your objectives', each task with its instructions, finish line and the skills it must follow.
Mail older than this message was written for your earlier role: answer it only where it still
bears on these tasks. Start CR-T4; CR-T5 when the first run mails you."

**And PostMessage appsec** (subject "The code reviewer is back"): "The code reviewer now reviews
every change to main for intent, maintainability and security (skill code-queue). Its verified
security findings are opened in the register routed to appsec: add your view to each with
items.py note (skill findings-register, 'Opening an item')."

Report to the user what you changed, with the task ids as created and what your comparison
found.

## Addendum 2026-12-05 — the development lead

Apply only this section, and only once the mission has the agent `dev-lead` (the operator adds it
to the mission's configuration before the resume, with the reviewers now reporting to it).

The development lead directs the developer's work (Claude Code): it picks the one item the
developer works on next, meets and manages its team (appsec, code-reviewer, documenter), and
keeps the sponsor agreeing with the direction and its cost (skills `next-item` and
`team-meetings`). It sets its own pace and keeps its own schedules.

**Objectives.** EditObjectiveTree replaces the whole tree, and a retyped tree has drifted before.
So: call ReadMissionObjectives and keep its output as your snapshot; call EditObjectiveTree with
the snapshot's tree unchanged plus these three objectives appended; then call
ReadMissionObjectives again and compare every other objective and KPI with the snapshot, field by
field. Any difference is your error: restore it from the snapshot before going on, and report it.

`{"id":"LEAD","parent":null,"title":"Direct the developer's work so that MAGI succeeds","description":"Pick the one item the developer works on next, balancing the product's priorities against security, quality and every other need of the team, by the sponsor's concerns.","owner":"dev-lead","status":"active","budgetUsd":5,"kpis":[{"id":"K-lead-judgement","label":"the developer works on what matters most","owner":"dev-lead","kind":"qualitative","source":"manual","rubric":"In the sponsor's judgement, was the developer working on the right thing this month?"},{"id":"K-lead-cost","label":"spend","owner":"dev-lead","kind":"quantitative","source":"auto-stat","metricKey":"objectiveCostUsd","target":5,"unit":"USD"}]}`

`{"id":"LEAD-2","parent":"LEAD","title":"The sponsor understands and agrees with the direction of travel and its cost","description":"A regular touch-base presents what was achieved, current issues, spend and the direction until the next one, and the sponsor confirms or corrects it.","owner":"dev-lead","status":"active","kpis":[{"id":"K-lead-agreed","label":"days since the sponsor last confirmed the direction","owner":"dev-lead","kind":"quantitative","source":"agent-reported","unit":"days"}]}`

`{"id":"LEAD-3","parent":"LEAD","title":"The team delivers value for its cost","description":"The development lead manages its reviewers as a manager would: it reviews each against its objectives and its spend, gives feedback, assigns work, and proposes to the sponsor the changes it cannot make itself (skill team-meetings, Supervising).","owner":"dev-lead","status":"active","kpis":[{"id":"K-team-spend","label":"the reviewers' spend this month","owner":"dev-lead","kind":"quantitative","source":"agent-reported","unit":"USD"},{"id":"K-team-value","label":"the team is worth its cost","owner":"dev-lead","kind":"qualitative","source":"manual","rubric":"In the sponsor's judgement, did the team's work this month justify what it cost?"}]}`

**Tasks.** AddTask, one call each, with exactly these fields (assignee `dev-lead`; if an id is
taken, use the next free one and report the mapping).

DL-T1 · objective LEAD · priority high · title "Meet the team, then make the first pick"
- instructions: "Hold the first check-in with appsec, code-reviewer and documenter (skill
  team-meetings). With their answers, pick the developer's next item (skill next-item), write
  reports/next/next.md and the first line of reports/next/log.md, and mail the user the pick."
- doneWhen: "Each reviewer has answered the check-in or is named as not answering, and
  reports/next/next.md has its header fields."
- skills: `["team-meetings","next-item"]`

DL-T2 · objective LEAD-2 · priority high · title "First touch-base with the sponsor"
- instructions: "After DL-T1, hold the first touch-base (skill team-meetings). Also present the
  sponsor's concerns as your mental map states them (Risk appetite) and ask whether they are
  right and in the right order, and agree how often the touch-base comes; record the answers.
  Then schedule your own check-ins and touch-bases (skill schedule-task)."
- doneWhen: "The touch-base file is written and mailed, and the sponsor has confirmed or
  corrected the direction and the concerns, and your schedules exist."
- skills: `["team-meetings","schedule-task"]`

DL-T3 · objective LEAD-3 · priority medium · title "First review of your team"
- instructions: "Once each reviewer has answered a check-in, review each one (skill
  team-meetings, Supervising): ask the mission copilot for its objectives, KPI values and spend
  since the mission started, look at what its findings became, and give it feedback. Record what
  you found under Team performance, record K-team-spend, and put what you propose to change in
  your next touch-base."
- doneWhen: "Each active reviewer has had feedback from you, Team performance has an entry per
  reviewer, and K-team-spend has a value."
- skills: `["team-meetings","objectives"]`

**Schedules.** None: the development lead keeps its own (skill `schedule-task`).

**Check what you wrote.** Compare the tasks with this text, word for word; fix any
difference before reporting.

**Then PostMessage appsec, code-reviewer and documenter** (subject "You now report to the
development lead"): "Software Factory has a development lead (dev-lead), and you now report to it rather
than to the user: findings, summaries, questions and failures go to dev-lead, which decides what
the developer works on next and what reaches the user (skill working-agreements, rule 0). It will
check in with you regularly and review your work against your objectives and cost (skill
team-meetings): answer in the same turn. A new HIGH or
CRITICAL still goes out at once, to dev-lead."

Report to the user what you changed, with the ids as created and what your comparison found.

## Addendum 2026-12-05 (2) — the product manager

Apply only this section, and only once the mission has the agent `product-manager` (the operator
adds it to the mission's configuration before the resume). It does not depend on the development
lead's addendum. Revised 2026-12-14 before it was first applied.

The product manager is the interface between MAGI's users and the team that builds it: it learns
what users need (GitHub issues, touchpoints with the sponsor, what the other agents hear), frames
it as enhancements, consults the technical team on feasibility and dependencies, brings the
strategic options to the sponsor, keeps the roadmap in its working copy
`$SHARED_DIR/product/roadmap.json` (skill `product-roadmap`) and hands it to the development lead,
and judges what was delivered against what was required, with qa-lead's evidence. It orders the
roadmap; the development lead orders the defects. It sets its own pace and keeps its own schedules.

**Objectives.** EditObjectiveTree replaces the whole tree, and a retyped tree has drifted before.
So: call ReadMissionObjectives and keep its output as your snapshot; call EditObjectiveTree with
the snapshot's tree unchanged plus these six objectives appended, in this order; then call
ReadMissionObjectives again and compare every other objective and KPI with the snapshot, field by
field. Any difference is your error: restore it from the snapshot before going on, and report it.
The budget is $15 a month: `budgetUsd` has no period yet, so the sponsor resets it monthly.

`{"id":"PROD","parent":null,"title":"MAGI delivers what its users need most, in an order the sponsor agreed","description":"The product manager is the interface between MAGI's users and the team: it learns their needs, turns them into deliverables the team can build, orders them with the sponsor, hands the roadmap to the development lead, and judges what was delivered (skill product-roadmap). Budget: $15 a month, all its work included.","owner":"product-manager","status":"active","budgetUsd":15,"kpis":[{"id":"K-prod-cost","label":"spend","owner":"product-manager","kind":"quantitative","source":"auto-stat","metricKey":"objectiveCostUsd","target":15,"unit":"USD"}]}`

`{"id":"PROD-1","parent":"PROD","title":"Know the users' needs","description":"Every GitHub issue analysed; regular touchpoints with the sponsor; what the other agents hear from users collected, each need with its source and date.","owner":"product-manager","status":"active","kpis":[{"id":"K-prod-issues","label":"open issues not analysed after 7 days","owner":"product-manager","kind":"quantitative","source":"agent-reported","target":0},{"id":"K-prod-touch","label":"days since the last touchpoint with the sponsor","owner":"product-manager","kind":"quantitative","source":"agent-reported","unit":"days"}]}`

`{"id":"PROD-2","parent":"PROD","title":"Turn needs into deliverables the team can build","description":"Each need framed as an enhancement; the technical team consulted on feasibility, options and dependencies; strategic options brought to the sponsor before a direction is chosen.","owner":"product-manager","status":"active","kpis":[{"id":"K-prod-waiting","label":"candidate enhancements waiting for the team's feedback more than 14 days","owner":"product-manager","kind":"quantitative","source":"agent-reported","target":0},{"id":"K-prod-nocheck","label":"deliverables of the next sprint without an acceptance check","owner":"product-manager","kind":"quantitative","source":"agent-reported","target":0}]}`

`{"id":"PROD-3","parent":"PROD","title":"A roadmap agreed with the sponsor and handed to the development lead","description":"Sprints of manageable deliverables, each saying what and why; reviewed periodically with the sponsor; every change told to the development lead, who orders the defects against it.","owner":"product-manager","status":"active","kpis":[{"id":"K-prod-agreed","label":"days since the sponsor last agreed the roadmap's order","owner":"product-manager","kind":"quantitative","source":"agent-reported","target":30,"unit":"days"},{"id":"K-prod-late","label":"deliverables more than a month past when they are needed (roadmap.py check)","owner":"product-manager","kind":"quantitative","source":"agent-reported","target":0}]}`

`{"id":"PROD-4","parent":"PROD","title":"What was delivered matches what was required","description":"At an important milestone and near a sprint's end, qa-lead's evidence judged against each deliverable's intent and acceptance check; every gap discussed with the team before it is reported to the sponsor.","owner":"product-manager","status":"active","kpis":[{"id":"K-prod-unjudged","label":"finished deliverables not judged after 7 days","owner":"product-manager","kind":"quantitative","source":"agent-reported","target":0}]}`

`{"id":"PROD-5","parent":"PROD","title":"The documentation serves each of its audiences","description":"Users, application support and developers each find what they need: the documentation map says, per audience, what exists, what is missing and what is planned; documentation needs are deliverables in the roadmap; the documenter drafts them and the product manager judges them from the reader's side.","owner":"product-manager","status":"active","kpis":[{"id":"K-prod-docgaps","label":"documentation gaps reported and not placed in the roadmap after 14 days","owner":"product-manager","kind":"quantitative","source":"agent-reported","target":0},{"id":"K-prod-docmap","label":"days since the sponsor last reviewed the documentation map","owner":"product-manager","kind":"quantitative","source":"agent-reported","target":90,"unit":"days"}]}`

**Tasks.** AddTask, one call each, with exactly these fields (assignee `product-manager`; if an
id is taken, use the next free one and report the mapping).

PM-T1 · objective PROD-3 · priority high · title "Take over the roadmap"
- instructions: "Copy the published roadmap (docs/roadmap.json in the reference copy) to
  shared/product/roadmap.json, unless that file already exists. Read it whole, with the plans
  and ADRs it cites. List the open issues and run the roadmap's check (skill product-roadmap,
  'Check before publishing'). Note in your mental map what is stale, unclear or missing, with
  the evidence, and add your questions to the roadmap's questions list."
- doneWhen: "shared/product/roadmap.json exists and its check passes against the open issues, and
  your mental map's Roadmap state lists what you found."
- skills: `["product-roadmap","working-agreements"]`

PM-T2 · objective PROD-1 · priority high · title "Analyse every open GitHub issue"
- instructions: "After PM-T1, read every open issue. For each: is it an idea, a problem or a
  defect; which journey step it concerns; the need behind it, in the user's terms. Place it in
  the roadmap: in a deliverable, left to the development lead when it is a defect, or to be
  closed. For each defect left to the lead, tell the reviewer of its kind (appsec for security,
  code-reviewer for a bug or code quality) so that it verifies it and opens a register item
  naming the issue. Record the needs in your mental map, Users and their needs."
- doneWhen: "Every open issue has its row, the roadmap's check passes against the open issues,
  and each defect left to the lead has been sent to its reviewer."
- skills: `["product-roadmap"]`

PM-T3 · objective PROD-1 · priority medium · title "Collect what users told the team"
- instructions: "Ask mission-copilot, dev-lead, qa-lead and each reviewer what users said or
  struggled with in their own work (skill team-meetings, 'What users told you'). Record the
  answers with source and date in your mental map, What the team hears from users, and frame
  each new need as a candidate enhancement."
- doneWhen: "Every agent asked has answered, or was asked again once; the answers are recorded."
- skills: `["team-meetings"]`

PM-T4 · objective PROD-2 · priority high · title "First review with the sponsor"
- instructions: "After PM-T2 and PM-T3, consult the technical team on the candidate enhancements
  that could change the next sprints (skill team-meetings, 'The product manager's
  consultations'). Then mail the user: the next deliverables as they stand (which places are the
  sponsor's decisions and which are proposals), what you found stale or unclear, the candidate
  enhancements with the team's view, the strategic options with your recommendation, and your
  questions. Agree how often you meet and review the roadmap together. Record the answers in
  the roadmap and your mental map, tell the development lead what changed, then schedule your
  own issue scans (at least weekly) and touchpoints (skill schedule-task)."
- doneWhen: "The sponsor has answered, the answers are in the roadmap, its check passes, the
  development lead has been told, and your schedules exist."
- skills: `["product-roadmap","team-meetings","schedule-task"]`

PM-T5 · objective PROD-4 · priority medium · title "Judge sprint 30 so far"
- instructions: "When qa-lead has evidence on sprint 30's finished deliverables, judge each
  against its intent and acceptance check. Discuss every gap with the team (skill
  team-meetings, 'The gap discussion'), then report the gaps to the user with the team's view.
  Record each judgement in your mental map, Validation."
- doneWhen: "Each finished deliverable of sprint 30 has a judgement recorded, and the gaps have
  been reported to the sponsor after the team's discussion."
- skills: `["product-roadmap","team-meetings"]`

PM-T6 · objective PROD-5 · priority medium · title "Draw the documentation map"
- instructions: "Read the documentation as its readers would (README.md, USER_GUIDE.md,
  docs/product/, docs/deployment.md, docs/env.md, docs/spend-limits.md, the specification and the
  ADRs' index) and write shared/product/documentation-map.md: for each audience (users,
  application support, developers), what exists and for whom it is actually written, what is
  missing, and what you propose first, each with its evidence. Ask the documenter for its view,
  then review the map with the sponsor and place the agreed documentation needs in the roadmap."
- doneWhen: "The map exists, the sponsor has reviewed it, and the agreed needs are deliverables in
  the roadmap with acceptance checks written from the reader's side."
- skills: `["product-roadmap","team-meetings"]`

**Schedules.** None: the product manager keeps its own (skill `schedule-task`).

**Check what you wrote.** Compare the objectives and the tasks with this text, word for word; fix any difference
before reporting.

**Then PostMessage dev-lead, qa-lead, appsec, code-reviewer and documenter** (subject "A product
manager"): "Software Factory has a product manager (product-manager), the interface between MAGI's
users and this team: it keeps MAGI's roadmap with the user, and orders it; the development lead
orders the defects. It will consult you on candidate enhancements and ask what users told you
(skill team-meetings). When something you find is a missing capability rather than a defect
(operators cannot do something they need, a feature is incomplete), tell product-manager in one
line, with the register id or report."

Report to the user what you changed, with the ids as created and what your comparison found.

## Addendum 2026-12-14 — the documenter's readers

Apply only this section, after the product manager's addendum.

The documenter keeps the documentation true to the code, and now also fit for its reader: users,
application support and developers (its prompt, "Your readers"; skill `doc-consistency`, "Fit for
its reader"). The product manager steers what is documented and for whom; the documenter drafts
the documentation deliverables it places.

**Objective.** As in the product manager's addendum: snapshot with ReadMissionObjectives,
EditObjectiveTree with the snapshot's tree unchanged plus this objective appended, then compare
every other objective and KPI with the snapshot, field by field, and restore any difference.

`{"id":"DOCS-A","parent":"DOCS","title":"Each document serves its reader","description":"Beyond truth to the code: users, application support and developers each find what they need and can act on it (skill doc-consistency, 'Fit for its reader'). The documenter drafts the documentation deliverables the product manager places.","owner":"documenter","status":"active","kpis":[{"id":"K-docs-fit","label":"documents checked against their reader this quarter","owner":"documenter","kind":"quantitative","source":"agent-reported"},{"id":"K-docs-drafts","label":"documentation deliverables placed and not drafted after 14 days","owner":"documenter","kind":"quantitative","source":"agent-reported","target":0}]}`

**Task.** AddTask (assignee `documenter`; if the id is taken, use the next free one and report it):

DOC-T1 · objective DOCS-A · priority medium · title "Check the main documents against their readers"
- instructions: "Check README.md and USER_GUIDE.md as a user would read them, and
  docs/deployment.md as application support would (skill doc-consistency, 'Fit for its
  reader'). Report what each reader could not find or do, with the change you propose, and send
  it to product-manager for its documentation map."
- doneWhen: "A report with the three documents' fit for their readers is in reports/docs/, and the
  product manager has it."
- skills: `["doc-consistency","working-agreements"]`

**Check what you wrote** against this text, word for word, and report to the user what you
changed, with the ids as created.

