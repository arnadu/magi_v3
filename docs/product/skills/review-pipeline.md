<!-- Generated from packages/skills/review-pipeline/baseline.yaml by `npm run docs:baseline`. Edit the catalog, not this file. -->

# Review pipeline

**Approved 2026-12-13.** Works through a queue of items, one investigation each, within a budget. Code decides what is due and in what order, and checks the citations; the agent that owns the queue reads every positive answer. Scope `skill:review-pipeline`: what this platform skill is meant to do, beyond what the platform does ([README](../README.md)). Ids not defined here are the platform's.

## Actors

Who takes part. The platform's are defined in [actors.md](../actors.md).

| Id | Actor | Authority | Reaches MAGI through |
|---|---|---|---|
| `OP` | Operator: a signed-in user, owner of their missions | Everything on their own missions, within the platform's ceilings; confirms what a copilot proposes. A platform admin (`CONTROL_API_KEY`, or a user in `PLATFORM_ADMIN_USER_IDS`) is an operator with wider authority, written as rules ("ADM: …"): any mission, ceilings above the platform maximum, platform alerts | Cockpit → control-plane routes under `/api` (session or admin key); the mission's cockpit pages through the proxy to the mission machine |
| `MC` | Mission copilot: an agent with privileged access that supervises one mission from inside it | Configuration, objectives, schedules and spend cap of its own mission, within the ceiling; reports each change to the operator; receives the reports and alerts about its mission | Mission-copilot tools on the mission machine, on top of every agent tool; the control plane's mission-copilot routes |
| `AG` | Agent: a team member of a mission | Its own work: files, messages, tasks, schedules and jobs it authors | Agent tools; files it writes in `shared/` (schedules, jobs) |
| `SUB` | Sub-agent: a model loop an agent's tool starts (the Research loop, CreateImage's image agent) | Acts with the calling agent's identity and budget, through a narrower set of tools; the agent sees only its answer | The tools its loop is given: Research's SearchWeb, FetchUrl, BrowseWeb and Bash; the image agent's own tools |
| `JOB` | Background job: a script an agent submitted, running as that agent | What its author could do, through scoped tools | The Tool API on the mission machine |

## Review queue (`review-queue`)

Stored in: The owning agent's private workdir. Intended: one append-only log per queue, from which everything else is computed.

A queue is defined by: its **owner** (the agent that reads its positive answers), its **producer** (the script that lists the items and gives each a priority and a band), its **question** and the form of the answer, its **limits** (money per day and per item, time per run, the share of negatives asked twice) and its **schedule**. Not built yet: the queue as one object with one log. Today its definition is spread over the job's arguments and the skill's files, and its state over about ten files.

| State | Meaning |
|---|---|
| `active` | Its job is scheduled; each run works the due items until a budget runs out |
| `spent` | The day's budget is used up; runs still list items and report, and investigate nothing |
| `paused` | Its schedule is cancelled, or the mission is suspended; nothing is lost |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | its owner schedules the job with the operator's limits | `active` | AG |  |
| `active` | the day's budget is reached | `spent` | JOB |  |
| `spent` | the next day (UTC) | `active` | JOB |  |
| `active` | its schedule is cancelled | `paused` | AG, MC, OP |  |
| `spent` | its schedule is cancelled | `paused` | AG, MC, OP |  |
| `paused` | it is scheduled again | `active` | AG |  |

Invariants:
- `review-queue.one-record`: Everything a queue knows is in one append-only log, with one writer at a time: items listed, held, pinned and removed, each attempt with its outcome and cost, each conclusion. Every other file or figure is computed from it and can be rebuilt; a run that did nothing to an item records nothing about it. *(not yet enforced)*
- `review-queue.limits-are-the-operators`: Only the operator sets a queue's limits; the agent that owns the queue and its job cannot change them. *(not yet enforced; decided in ADR-0040; **open decision:** Where they are set: today in the job's arguments, which the owning agent writes. A place only the operator or the mission copilot can set (the mission config) is the follow-up)*
- `review-queue.measured`: A queue's precision and recall are known and dated. Precision is the share of positive answers the agent confirmed, duplicates left out. Recall is the share of known cases (items whose right answer is positive, and known) found when they are put through the queue unannounced, read with the problems others found later in what it had cleared. *(not yet enforced)*

## Work item (one entry of a review queue) (`work-item`)

Stored in: Its queue's record (`review-queue`).

The queue is worked by priority, not first in, first out. What went wrong with an attempt is the attempt's outcome, not a state of the item. Not built yet: today the code stores those outcomes (incomplete, unresolved, failed, over-budget) as the item's status, and a positive answer with a citation that does not check out is `rejected`: it stays out of the agent's leads and is kept for inspection.

| State | Meaning |
|---|---|
| `waiting` | Listed, with no current answer: new, a file it depends on changed, or an attempt settled nothing and it is asked once more |
| `held` | Waiting, put aside by the agent until a date, with a reason |
| `answered` | Has a current answer, negative or positive. A positive one waits for the agent's conclusion: confirmed, duplicate or dismissed |
| `set-aside` | Two attempts in a row settled nothing, or its own budget ran out; not asked again until something it depends on changes or the agent pins it |
| `removed` | No longer listed by the producer; its history stays in the queue's record |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | the producer lists it | `waiting` | JOB |  |
| `waiting` | the agent holds it until a date, with a reason | `held` | AG |  |
| `held` | the date passes | `waiting` | JOB |  |
| `held` | the agent lifts the hold | `waiting` | AG |  |
| `waiting` | an attempt settles the question | `answered` | JOB, SUB |  |
| `waiting` | an attempt fails, or settles nothing for the first time | `waiting` | JOB, SUB |  |
| `waiting` | an attempt settles nothing for the second time in a row, or the item's budget runs out | `set-aside` | JOB, SUB |  |
| `answered` | the agent reads a positive answer and records its conclusion | `answered` | AG |  |
| `answered` | a file the answer depends on changes | `waiting` | JOB |  |
| `set-aside` | something it depends on changes, or the agent pins it | `waiting` | JOB, AG |  |
| `waiting` | the producer no longer lists it | `removed` | JOB |  |
| `held` | the producer no longer lists it | `removed` | JOB |  |
| `answered` | the producer no longer lists it | `removed` | JOB |  |
| `set-aside` | the producer no longer lists it | `removed` | JOB |  |
| `removed` | the producer lists it again | `waiting` | JOB |  |

Invariants:
- `work-item.within-budget`: No investigation starts once the day's budget is spent, and an item's investigations together stay within the item's budget; an item that settles nothing twice in a row is not paid for again until something changes or the agent pins it; every investigation's cost is counted, a failed one's too. The day's and the item's budgets are enforced by the platform's model-call gate, on the queue the job names, not by the queue's own scripts (ADR-0046). *(enforced by a test; decided in ADR-0040)*
- `work-item.ordered`: Waiting items are worked pinned first, then new and changed before retries, then by the producer's priority, then the longest waiting; the agent changes the order only with a recorded reason. *(enforced by a test; decided in ADR-0040)*
- `work-item.not-a-verdict`: An attempt that settles nothing is recorded with its reason and never counts as an answer. One cut short answers from what it had: when that settles the question, with at least one citation that checks out, it is an answer, stored with what it did not finish. *(enforced by a test; decided in ADR-0040)*
- `work-item.citations-checked`: Code checks that every source an answer cites (a file and line, a document, a quote) exists in the version of the item that was reviewed, and records with the answer each one it could not find. *(enforced by a test; decided in ADR-0040)*
- `work-item.positive-read`: Every positive answer reaches the owning agent, one with a citation that does not check out included, marked so. The agent reads what the answer cites, at its source, and records its conclusion: confirmed (with the record it filed), duplicate (of which), or dismissed (why, and what shows it). *(not yet enforced; decided in ADR-0040)*
- `work-item.negative-sampled`: A share of the negative answers set by the operator (0 to 100 percent, chosen reproducibly), and every one in the bands the operator lists, is investigated a second time by an investigator shown the first answer; a problem it finds makes the answer positive, with both kept. The share that disagree is reported; it is not a measure of recall (review-queue.measured). *(enforced by a test; decided in ADR-0040)*
- `work-item.verdict-stands`: An answer is replaced only when a file it depends on (the item's own, or one the answer cites) changes; never by hand, by age, or because the review's instructions, the producer's facts or the pipeline changed. *(enforced by a test)*

## Attempt (one investigation of an item) (`attempt`)

Stored in: Its queue's record (`review-queue`); the investigation's model calls are the platform's (`llm-call`).

| State | Meaning |
|---|---|
| `running` | A sub-agent in a clean context is investigating the item, within its time, turns and money |
| `settled` | It answered the question, negative or positive |
| `unsettled` | It ran out of time, turns or money without an answer, or could not establish one |
| `failed` | It errored, or its answer did not have the required form; it says nothing about the item |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | the job puts the item's question | `running` | JOB |  |
| `running` | it answers | `settled` | SUB |  |
| `running` | a limit is reached, or the question cannot be established | `unsettled` | SUB |  |
| `running` | it errors | `failed` | SUB, JOB |  |

Invariants:
- `attempt.failures-stop-the-run`: Three failed attempts in a row stop the run: the cause is the provider or the pipeline, not the items, which stay waiting. *(enforced by a test)*

## Operations

What its actors can ask for. "(planned)" marks one decided and not built yet.

| Id | Intent | Actors | Home | Rules that hold for every actor |
|---|---|---|---|---|
| `queue.define` | Set up a review queue, or change what it asks | AG | `skills` | Names its owner, producer, question, form of answer, limits and schedule; Rewording the question does not bring answered items back; Starts with the limits the operator gave; without them, the agent asks |
| `queue.set-limits` (planned) | Set a queue's money per day and per item, and the share of negatives asked twice | OP, MC | `skills` | Takes effect at the next run; MC: only as the operator asked; The queue is registered in the mission's configuration (its owner, its job, its budgets), where only the operator sets the budgets (ADR-0046) |
| `queue.list-items` | Bring the queue's items up to date: add, change and remove | JOB | `skills` | The producer decides what is an item, by code; nobody adds or removes one by hand; Each item has a stable id, a priority, a band and the files its answer depends on; An item no longer listed leaves the queue; when it was first seen is kept while it is listed |
| `queue.steer` | Put an item first, or hold it until a date | AG | `skills` | The owning agent only, with a reason; one without a reason is ignored and reported; A pin also brings back an item that was set aside; Steers the order only; it never removes an item or changes an answer |
| `queue.run` | Work the waiting items in order, until the work or a budget runs out | JOB | `skills` | One investigation per item, in a clean context; a selected negative gets a second one; Each answer is saved as it is reached, so a run cut short loses nothing; The agent is mailed only when there is something to read or to repair, and once a day with the backlog |
| `queue.conclude` (planned) | Record what the agent found when it read a positive answer | AG | `skills` | Confirmed, duplicate or dismissed, each with what shows it; Reminded while one waits: after 2 hours, then every 4 |
| `queue.status` (read) | How far behind a queue is, what it costs, and how good its answers are | OP, MC, AG | `skills` | The same figure wherever it is shown; reading never changes it; Items waiting by band and since when, positives waiting for the agent, today's spend against the budget; Precision and recall, each with its date and the counts behind it (planned); Counts only outside the owning agent's workdir |
| `queue.test-recall` (planned) | Put known cases through the queue and count how many it finds | JOB | `skills` | Known cases only, in the version of the item that had them, with nothing in the briefing that gives them away; Its cost is shown apart from the review's |

## Journeys

The goals of its actors, end to end.

### A-11: Work through a backlog of items within a budget

**Starts when:** The queue's schedule fires (hourly is usual; the budget, not the schedule, sets the pace)

Code review is the first case (ADR-0040); the news digest is the next.

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | OP, AG | Once: the agent sets up the queue and its schedule, with the limits the operator gives | `queue.define`, `queue.set-limits`, `schedule.create` | The queue, active |
| 2 | JOB | Lists the items by code from its source: the repository, alerts, articles | `job.run`, `queue.list-items`, `mission.platform-task`, `security.read-alerts` | Items added, changed and removed, each with its priority |
| 3 | JOB, SUB | Puts each waiting item to a clean-context sub-agent, in order, until a budget runs out; code checks what the answer cites | `queue.run`, `agent.investigate` | An attempt per item, with its outcome and cost |
| 4 | JOB | Mails the owning agent when there is something to read or repair | `message.send`, `queue.status` | Mail with the positives waiting and the backlog |
| 5 | AG | Reads what each positive answer cites, at its source, and concludes: confirmed, duplicate or dismissed; files what it confirmed | `queue.conclude`, `file.write`, `task.update` | A conclusion per positive; a filed record for each confirmed one |
| 6 | AG | Steers the order when it has a reason, and reports how far behind the queue is | `queue.steer`, `queue.status`, `kpi.record` | Pins and holds with their reasons; the KPIs |

### A-12: Know how far a queue's answers can be trusted, and act when they get worse

**Starts when:** Monthly, and whenever the question, the model or the pipeline changes

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | JOB | Puts a set of known cases through the queue (planned) | `queue.test-recall` | Recall, with the cases it missed |
| 2 | JOB | Computes precision from the agent's conclusions since the last time (planned) | `queue.status` | Precision, duplicates counted apart, with the reasons for dismissal |
| 3 | AG | The agent responsible for the queue compares both with the operator's thresholds; when one has slipped, finds the cause in the misses or the dismissals and asks for a change to the question, the producer or the model (planned) | `queue.status`, `message.send`, `kpi.record` | A proposed change with its evidence, or the dated figures |
| 4 | OP | Decides what changes a limit, a threshold or the model (planned) | `queue.set-limits` | New limits or thresholds |

