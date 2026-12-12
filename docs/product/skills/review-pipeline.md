<!-- Generated from packages/skills/review-pipeline/baseline.yaml by `npm run docs:baseline`. Edit the catalog, not this file. -->

# Review pipeline

**Approved 2026-12-11.** Works through a backlog of items, one investigation each, within a budget; code decides what is due and checks the evidence. Scope `skill:review-pipeline`: what this platform skill is meant to do, beyond what the platform does ([README](../README.md)). Ids not defined here are the platform's.

## Work item (one entry of a review's backlog) (`work-item`)

Stored in: Files in the owning agent's workdir, written by its job through the review pipeline: `review/state/verdicts.json` (the verdict or marker), `ledger.jsonl` (every outcome), `seen.json`, `spend.json`; `priorities.json` is the agent's.

The agent verifies a finding and files it in its own register; that step is the agent's work, not the item's state. Items no longer listed leave the backlog.

| State | Meaning |
|---|---|
| `due` (not stored distinctly) | Listed and without a current verdict: new, or a file it depends on changed |
| `deferred` (not stored distinctly) | Due, not reached: a run's calls or minutes, or the day's budget, ran out first |
| `held` (not stored distinctly) | Due, put aside by the agent until a date, with a reason |
| `incomplete` | An investigation ran out of time, turns or money: no verdict; a marker counts the attempts, and the next run asks once more |
| `unresolved` | The investigation could not establish an answer: no verdict; a marker counts the attempts, and the next run asks once more |
| `set-aside` | Incomplete or unresolved twice in a row: a marker, not asked again until something it depends on changes or the agent pins it |
| `failed` (not stored distinctly) | An investigation errored: no verdict, asked again next run |
| `over-budget` | Its own budget ran out before a verdict: a marker, not asked again until something it depends on changes or the agent pins it |
| `judged` (not stored distinctly) | A verdict is stored: negative (re-checked or not), rejected (a positive whose citations did not check out), or a lead for the agent to verify: a finding, or disputed (a negative whose re-check found a problem) |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | the producer lists it | `due` | JOB |  |
| `due` | a run's or the day's budget runs out first | `deferred` | JOB |  |
| `deferred` | the next run | `due` | JOB |  |
| `due` | the agent holds it until a date, with a reason | `held` | AG |  |
| `held` | the date passes | `due` | JOB |  |
| `due` | investigated: a verdict | `judged` | JOB, SUB |  |
| `due` | an investigation runs out of time, turns or money | `incomplete` | JOB, SUB |  |
| `due` | the investigation cannot establish an answer | `unresolved` | JOB, SUB |  |
| `unresolved` | the next run, once | `due` | JOB |  |
| `unresolved` | unresolved again | `set-aside` | JOB, SUB |  |
| `due` | an investigation errors | `failed` | JOB |  |
| `due` | its own budget cannot cover the next investigation | `over-budget` | JOB |  |
| `incomplete` | the next run, once | `due` | JOB |  |
| `incomplete` | incomplete again | `set-aside` | JOB, SUB |  |
| `set-aside` | something it depends on changes, or the agent pins it | `due` | JOB, AG |  |
| `failed` | the next run | `due` | JOB |  |
| `over-budget` | something it depends on changes, or the agent pins it | `due` | JOB, AG |  |
| `judged` | something it depends on changes | `due` | JOB |  |

Invariants:
- `work-item.within-budget`: No investigation starts once the day's budget is spent, and an item's investigations together stay within the item's budget; an item that comes back incomplete or unresolved twice in a row is not paid for again until something changes or the agent pins it; every investigation's cost is counted, a failed one's too. *(enforced by a test; decided in ADR-0040; **open decision:** Who may set the budgets: today the job's arguments, which the owning agent writes; the skill says they are the operator's, but nothing enforces it. A place only the operator or the mission copilot can set (the mission config) is the follow-up)*
- `work-item.ordered`: Due items are worked pinned first, then new and changed before retries, then by the producer's priority, then the longest waiting; the agent changes the order only with a recorded reason. *(enforced by a test; decided in ADR-0040)*
- `work-item.not-a-verdict`: An incomplete, unresolved, set-aside, failed or over-budget outcome is recorded with its reason and never stored as a verdict. An investigation cut short answers from what it had: when that answer settles the question (positive or negative) and passes the citation check, with at least one citation, it is not incomplete; it is stored with what it did not finish, a positive one as a lead (work-item.lead-checked). *(enforced by a test; decided in ADR-0040)*
- `work-item.lead-checked`: A positive answer reaches the owning agent only once code has checked that every file, line and quote it cites exists at the reviewed commit; it is a lead the agent verifies by reading the code, not a verdict on the defect. *(enforced by a test; decided in ADR-0040)*
- `work-item.negative-sampled`: A share of the negative answers set by the operator (0 to 100 percent, chosen reproducibly), and every one in the bands the operator lists, is investigated a second time by an investigator shown the first answer; a re-check that finds a problem with checked citations makes the item a lead, with both answers kept. The share of re-checks that disagree is reported as the false-negative rate. *(enforced by a test; decided in ADR-0040; **open decision:** Who may set the share: today the job's arguments, like the budgets (work-item.within-budget))*
- `work-item.verdict-stands`: A verdict changes only when a file it depends on (the item's own, or one its answer cites) changes; never by hand, by age, or because the review's instructions, the producer's facts or the pipeline changed. *(enforced by a test)*

## Journeys

The goals of its actors, end to end.

| Id | Journey | Actors | Operations | Note |
|---|---|---|---|---|
| A-11 | Work through a backlog of items within a budget | AG, JOB | `mission.platform-task`, `security.read-alerts`, `schedule.create`, `job.submit`, `job.run`, `agent.investigate`, `file.write`, `message.send`, `task.update`, `kpi.record` | Code review is the first case (ADR-0040); the news digest is the next. A scheduled job gathers the items by code, ranks them, and puts each to a clean-context sub-agent within the day's and the item's budget; code checks the answers; the agent is mailed only when there is work, verifies what survived, files it and reports the backlog. The agent steers the order with a reason; the budgets are the operator's |
