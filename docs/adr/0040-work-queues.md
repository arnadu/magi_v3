# ADR-0040: Work queues — a to-do list, a priority, a daily budget, and a report of what is left

**Status:** Accepted (2026-11-27). Amended 2026-11-28: positives go to the agent after the
citation check, with no confirmation runs and no refuter; a share of the negatives is re-checked
instead (decision 6). Amended 2026-12-01: an investigation cut short (time, turns or money) whose
final answer is positive and passes the citation check is a lead, recorded as incomplete
(decision 7). Amended 2026-12-12: the intended model of a queue is simpler than what is built
(decision 8).
**Relates to:** ADR-0039 (sub-agents bounded by time, turns and now money), the review pipeline
(`packages/skills/review-pipeline`), MAGI DEV's alert triage. Plan and the survey of existing
loops: [docs/plans/work-queues.md](../plans/work-queues.md).

## Context

MAGI DEV's alert triage cleared its backlog at an accidental pace (one run a day, as much as fit
in 12 minutes), in the order its producer happened to list the alerts, with no figure for how far
behind it was. When the pace looked wrong, the agents changed the job's arguments by guesswork.
The same loop shape (gather by code, process items with an LLM, consolidate for an agent) exists
in the data factory's news digests and, without the LLM step, in the report gate.

## Decision

A loop over many items is a **work queue** (`review-pipeline/scripts/work_queue.py`), built once
and domain-neutral; the processing step is passed in.

1. **The to-do list** is the items whose verdict is missing or out of date (a file it depends on
   changed). *Amended 2026-12-11:* no rotation by age, and a change to the review's own
   instructions (a kind, its skill), to the producer's facts or to the pipeline no longer brings
   a verdict back: unchanged code is not reviewed twice (the sponsor's decision, after reviews
   re-ran across the board each time the review prompts were edited). *Also 2026-12-11:* an
   investigation cut short whose answer settles the question and whose citations check out is
   kept, negative as well as positive, marked with what it did not finish; before, a cut-short
   negative was discarded, retried and set aside, a third of all investigations. New items join it when the producer lists them; items no longer
   listed leave it. When each item was first seen is kept, so its wait is known.
2. **The order is computed by code**, from what the producer knows: each item's `priority`
   (alert triage: severity, a bonus when the file implements a trust boundary according to the
   threat model, watched guards first), then new and changed before re-checks, then the longest
   waiting. The owning agent does not rank; it may **steer** with a reason
   (`priorities.json`: pin to the top, or hold until a date), which the queue applies and records.
3. **Money is limited at two levels, both the operator's decision.**
   - **Per day** (`--max-usd-per-day`): each investigation reports its cost (`cost_usd`, also on
     failure); the queue keeps the day's spend and starts no investigation once it reaches the
     budget. The job runs hourly; the budget, not the schedule, sets the pace.
   - **Per item** (`--max-usd-per-item`): all of an item's investigations together (the first
     and, for a selected negative, its re-check). Each investigation's own cap (`max_usd`, a third reason for
     ADR-0039's last step) is what is left of the item's budget, at most the kind's cap. An item
     that cannot afford its next step is **over-budget**: a marker, not a verdict, not asked again
     until something it depends on changes or the agent pins it (a pin says "worth more money").
   Turns and time stay as safeties. An item that comes back **incomplete**, or **unresolved**
   (the investigator could not establish an answer), twice in a row is **set aside** the same way
   as an over-budget one: asking again would buy the same answer, and wake the agent every run.
4. **Each run reports how far behind the work is:** items left by band, the oldest waiting,
   today's spend against the budget.
5. **The agent is woken only when there is work:** a lead to verify, an item that failed,
   was rejected or came back incomplete or unresolved, or once a day with the backlog line. An
   hourly job does not mean an hourly agent turn.
6. **The second opinion is spent on the negatives** (amendment, 2026-11-28). A positive answer
   whose citations code accepts is a **lead**, sent to the owning agent, which verifies it by
   reading the code; Claude Code reads it again before fixing anything. A negative answer is
   never looked at again until its code changes, so the queue re-checks a share of them: every
   negative in the bands the operator lists (`--recheck-bands`), and a share of the rest
   (`--recheck-negatives`, 0 to 100 percent, chosen by a hash of the item and the commit so a run
   can be reproduced). The re-check is a second investigation, shown the first answer and told to
   look for what it missed (the kind's `recheck_skill`). A re-check that finds a problem with
   accepted citations makes the item **disputed**: a lead carrying both answers. Each run reports
   the re-checks and the share that disagreed, the **false-negative rate**, so the operator can
   tell whether the share is enough. "Could not establish" is **unresolved**, never a negative.

   Why: over appsec's first 28 runs, the two confirmation runs disagreed once, no lead survived
   to the agent, and the refuter never ran, while 51 negatives were never re-examined. The
   confirmations guarded against the error that is caught downstream anyway; the citation check
   by code, which stays, already removes the invented evidence they were added against.

7. **An investigation cut short can still produce a lead** (2026-12-01). Investigate answers
   from what it has when it runs out of time, turns or money; the pipeline used to discard that
   answer as `incomplete`. On the code reviewer's known-answer benchmark, five of the bugs it
   missed as scored were in such answers, cited correctly: the investigator had found the defect
   and ran out of turns while still double-checking. A positive answer cut short whose citations
   code accepts is now a `finding` (a `disputed` lead when it is a re-check), stored with what the
   investigation did not finish (`incomplete`), for the agent to verify like any other lead. A
   negative or unresolved answer cut short still settles nothing and is retried: the checks it
   did not finish are exactly what would make it trustworthy.

8. **The intended model, simpler than what is built** (2026-12-12, the sponsor's decision after
   reading the queue's catalog page; not built yet). The catalog describes it on
   [the skill's page](../product/skills/review-pipeline.md):
   - **The queue is an object** with an owner, a producer, a question, limits and a schedule, and
     one append-only log. Everything else is computed from the log. Today its state is spread over
     about ten files that have to be kept in agreement.
   - **An item is waiting, held, answered or set aside** (or removed, when the producer stops
     listing it). Incomplete, unresolved, failed and over budget describe an attempt.
   - **The citation check annotates instead of rejecting.** Every positive goes to the agent, with
     the citations code could not find marked. Of the first 76 positives the check rejected 5, and
     none of the five has been shown to be wrong; the agent reads the code in any case.
   - **Precision and recall are measured** and someone other than the queue's owner answers for
     them. Precision comes from the conclusion the agent records on each positive, recall from
     known defects put through the queue. The share of negatives asked twice (decision 6) is kept,
     but it measures neither: 95 re-checks disputed nothing, while the known-answer benchmark found
     4 of 7 defects.

## Alternatives considered

- **The agent ranks the list.** It would use what the agent knows, but puts the whole backlog in
  its context on every run and an LLM back inside the loop, where its interventions (resubmitting
  jobs, changing arguments) were what went wrong.
- **An LLM ranking pass outside the agent.** It can weigh context, but costs on every run, ranks
  differently each time, and a bad ranking is silent. Kept as a later option: a re-rank of the
  head of the list, if the fixed rule is seen to misrank.
- **A budget in turns or calls.** Simpler to count, but not what the user decides on; money is,
  and the per-investigation cost is now recorded (ADR-0039).
- **A longer job.** Rejected in ADR-0039: the pace comes from the budget, not from the time one
  job may run.
- **Keep the confirmations and the refuter** (the decision before the amendment). They cost three
  investigations per positive and protect the agent's attention; but the agent reads every lead
  anyway, and they did nothing for the negatives. If leads outgrow what an agent can read in a
  day, a filter on them (a severity threshold) is the remedy, added when measured.

## Consequences

- Alert triage clears its backlog in priority order within the user's budget, and appsec's weekly
  summary says how far behind it is.
- The budgets are the operator's decision, set per mission in the job's arguments. Today nothing
  stops the owning agent from changing them; the catalog records this as an open question
  (`work-item.within-budget`), with the mission config as the follow-up.
- The catalog has the work item as an entity (states due, deferred, held, incomplete,
  unresolved, set-aside, failed, over-budget, judged; invariants `work-item.lead-checked` and
  `work-item.negative-sampled` since the amendment) and journey A-11 as "Work through a backlog of items within a budget".
  *Since 2026-12-12 (decision 8)* the entries are those of
  [the skill's page](../product/skills/review-pipeline.md); `work-item.lead-checked` is retired,
  replaced by `work-item.citations-checked` and `work-item.positive-read`.
- The news digest (data factory) is the second candidate; adopting the queue there will show
  whether `work_queue.py` is generic, and is a separate slice.
