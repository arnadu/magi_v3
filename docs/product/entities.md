<!-- Generated from packages/agent-config/src/baseline/ by `npm run docs:baseline`. Edit the catalog, not this file. -->

# Entities and their states

**Approved 2026-11-19.** What actors work with, each one's states, and the transitions the product intends. "Stored as" is the join with the code. A status write the code makes that is not a transition below is a finding, and so is a transition below that no code makes.

## Mission (`mission`)

Stored as `missions` (`MissionDoc`, field `status`).

A draft is a mission in state `draft`, until editable templates replace drafts: a mission will then start at `provisioning`. Budget pause is not a mission state: the mission keeps running and dispatches nothing until the cap is raised above the spend (see `mission.set-spend-cap`).

| State | Meaning |
|---|---|
| `draft` | An editable configuration; nothing runs, nothing is spent |
| `provisioning` | Its machine is being created |
| `running` | Its machine runs; agents are dispatched within the spend cap |
| `suspended` | Its machine is stopped on request and stays stopped until resumed: no schedule, message or job starts it. Its work, mail and schedules are kept |
| `error` | Something failed or the machine stopped without a suspend; the reason is recorded |
| `archived` (planned) | Ended: no costs, results readable |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | create a draft | `draft` | OP, CC |  |
| — | create from a template, launching at once | `provisioning` | OP, CC |  |
| `draft` | launch | `provisioning` | OP, CC |  |
| `provisioning` | machine started | `running` | PLT |  |
| `provisioning` | provisioning failed | `error` | PLT |  |
| `running` | suspend | `suspended` | OP, CC |  |
| `suspended` | resume | `running` | OP, CC |  |
| `running` | temporary upgrade, or its revert | `running` | MC, PLT | Machine replaced |
| `running` | the machine stopped or disappeared without a suspend (crash, out of memory, provider) | `error` | PLT | With the reason; the operator is told |
| `suspended` | the machine is found running | `running` | PLT |  |
| `running` | upgrade or revert failed and the default machine could not be restored | `error` | PLT |  |
| `error` | resume on the default machine and the existing volume | `running` | OP, CC | CC on its own, within its recovery budget |
| `suspended` | archive | `archived` | OP | Planned |

Invariants:
- `mission.capped`: A mission never runs without a spend cap, and the cap is never above its ceiling. *(not yet enforced; decided in ADR-0034)*
- `mission.suspend-holds`: A suspended mission stays stopped until the operator resumes it, or the control copilot does with the operator's confirmation: no schedule, message or job starts it, and it costs nothing but its storage. A schedule that falls due meanwhile waits; at the resume each one runs once, then on its usual times, and the resume says what fell due. *(enforced by a test; decided in ADR-0042)*
- `mission.way-out`: Whatever state a mission is in, the operator can get it out of that state from the cockpit: no state is a dead end. *(not yet enforced)*
- `mission.work-kept`: A mission's volume (its work) survives every transition. Missions are not deleted: suspend is the end state until archive exists (decision D-6); archive will stop all costs and keep the results readable. *(not yet enforced)*
- `mission.status-follows-machine`: The status the cockpit shows is the machine's real state: when a machine stops or fails on its own, the platform notices on a timer and updates the status (`mission.reconcile`). Looking at a mission never changes it. *(not yet enforced)*

## Agent (within a mission), and the copilots (`agent`)

Stored in: The mission's configuration (`agents`, the roster; a paused agent is `active: false` there) and the daemon's dispatch state.

The agent loop is the operations `agent.dispatch`, `agent.turn` and `agent.reflect`. A turn's work is the agent's tool calls, each an operation of its own. The copilots are agents with privileged access; the control copilot belongs to no mission, runs on the control plane and is stored there. Both copilots' turns are recorded, held and continued like any agent's (ADR-0047): a message to a held copilot waits, never dropped.

| State | Meaning |
|---|---|
| `idle` | No turn running; dispatched when it has unread mail |
| `running` | A turn is running |
| `paused` | Switched off (`active: false` in the mission's configuration, the same switch whether set by a pause or a config save): never dispatched until resumed |
| `cooling-down` | Its last turn ended on a model error; not dispatched until the cooldown ends |
| `held-budget` | A money limit that governs it is reached (its lifetime cap, the mission's cap; with ADR-0046 also a queue's budget, later an objective's or a task's) and something of it asked to spend: not dispatched, its mail stays unread, and a running turn stops at the refused call as `held` (`turn`), until the limit is raised. The hold is recorded in `holds` (`limit.hold-lifecycle`) |
| `held-provider` (planned) | The model provider refused a call for lack of credit: no call to that provider is made, for any agent of any mission, until its credit returns (ADR-0046) |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| `idle` | dispatched: unread mail, within budget | `running` | PLT |  |
| `running` | turn ends | `idle` | PLT |  |
| `running` | turn ends on a model error | `cooling-down` | PLT |  |
| `cooling-down` | cooldown ends | `idle` | PLT | Its interrupted turn is continued, told the error (ADR-0047) |
| `idle` | a money limit that governs it is reached | `held-budget` | PLT |  |
| `running` | a money limit refuses a model call | `held-budget` | PLT | The call is not made; the turn is stored as `held` and nothing waits in memory (ADR-0047) |
| `held-budget` | the limit is raised above the spend | `idle` | OP, CC, MC | Through `mission.set-spend-cap` or `mission.change-config`; a held turn is continued by a new turn from its stored steps, and the agent is running again |
| `running` | the provider refuses a call for lack of credit | `held-provider` | PLT | One platform-wide hold for that provider; idle agents are held at their next call |
| `held-provider` | the provider's credit returns | `idle` | OP, PLT | Lifted by the operator, or by the platform when a check of the provider's credit shows it available |
| `idle` | pause | `paused` | OP, CC, MC |  |
| `running` | pause | `paused` | OP, CC, MC | The running turn finishes; no next turn |
| `paused` | resume | `idle` | OP, CC, MC |  |

Invariants:
- `agent.one-turn`: An agent runs at most one turn at a time. *(not yet enforced)*
- `agent.turn-ends`: Every turn ends, within the agent's limits and a wall-clock timeout. A held turn is not running: it ends as `held`, and its continuation is a turn with its own timeout. *(not yet enforced)*
- `agent.within-budget`: No model call is made once a money limit that governs it is reached: the agent's lifetime cap, the mission's cap, a queue's budget, later an objective's or a task's. A limit per turn ends the turn instead (one last call without tools, then the turn closes with its reason). *(not yet enforced; decided in ADR-0046)*
- `agent.hold-surfaces`: Every hold is recorded with its reason (the limit, its value and the spend) and when it began, and reaches the operator once, with what lifts it, however many calls it refuses; the cockpit tells a held agent from one the operator paused, and shows the hold lifted. *(not yet enforced; decided in ADR-0046)*
- `agent.spend-limit`: Everything done on an agent's behalf (its turns, its background jobs and their sub-agents) is charged to that agent's lifetime cost, and all of it stops while that cost is over the agent's cap: no turn or job starts and no job's model call is made until the cap is raised. *(enforced by a test)*
- `agent.pause-holds`: A pause holds until someone resumes the agent, across any restart of the mission (resume, upgrade, crash). *(enforced by a test)*
- `agent.no-teammate-control`: Agents never act on a teammate. A supervisor agent works with the agents it oversees through the mailbox only. *(not yet enforced)*

## Schedule (`schedule`)

Stored as `scheduledMessages` (`ScheduledMessageDoc`, field `status`).

Either a message to agents or a job to run, one-off or recurring.

| State | Meaning |
|---|---|
| `pending` | Waiting for its next occurrence |
| `delivering` | Claimed for delivery |
| `delivered` | A one-off, delivered |
| `failed` | Retries exhausted; the operator was told |
| `cancelled` | Stopped on request |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | create | `pending` | OP, CC, MC, AG | OP in the cockpit, or through CC |
| `pending` | falls due | `delivering` | PLT |  |
| `delivering` | delivered, one-off | `delivered` | PLT |  |
| `delivering` | delivered, recurring | `pending` | PLT | Next occurrence |
| `delivering` | delivery failed, retries left | `pending` | PLT |  |
| `delivering` | retries exhausted | `failed` | PLT | The operator is told |
| `pending` | cancel | `cancelled` | OP, CC, MC, AG | AG: its own schedules only |

Invariants:
- `schedule.min-interval`: A recurring schedule fires at most every 5 minutes, whoever creates it. *(not yet enforced)*
- `schedule.roster`: Recipients are on the mission's roster. *(not yet enforced)*

## Pending action (a copilot's proposal) (`pending-action`)

Stored as `copilotPendingActions` (`PendingAction`).

| State | Meaning |
|---|---|
| `proposed` | Waiting for the operator |
| `executed` | Confirmed and carried out |
| `failed` | Confirmed; carrying it out failed |
| `dismissed` | Refused by the operator |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | propose | `proposed` | CC, MC | MC: issues and resource requests |
| `proposed` | confirm | `executed` | OP | The proposer is told |
| `proposed` | confirm, execution fails | `failed` | OP | The proposer is told |
| `proposed` | dismiss | `dismissed` | OP | The proposer is told |

## Background job (`job`)

Stored in: Files under `shared/jobs/`; the daemon's private record is authoritative.

| State | Meaning |
|---|---|
| `pending` | Submitted, not started |
| `running` | Running as its author |
| `held` (planned) | Stopped cleanly when the Tool API answered that a money limit holds its author; it names the hold and is neither restarted nor duplicated by a schedule while held (ADR-0047) |
| `done` | Finished |
| `failed` | Finished with an error, or lost |
| `cancelled` | Stopped on request while running |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | submit | `pending` | AG, PLT | PLT: a job schedule |
| `pending` | started, as its author | `running` | PLT |  |
| `running` | finished | `done` | PLT | The author is told |
| `running` | finished with an error | `failed` | PLT | The author is told |
| `running` | daemon restarted, job lost | `failed` | PLT | A job still running after the restart stays `running` |
| `running` | a money limit refuses one of its model calls | `held` | PLT | The Tool API answers `held` and the daemon records the job held, with its hold, in its own record and the status file; the script stops cleanly |
| `held` | the hold is lifted | `running` | PLT | Restarted, same script, author and id. A sub-agent it called is continued from its stored steps, found by the call id the script gives each Tool API call, only within the job's agent and mission |
| `running` | cancel | `cancelled` | MC | The operator is told |
| — | restart a failed or cancelled job, as a new job | `pending` | MC | Same script and author as the original |

Invariants:
- `job.as-author`: A job runs as its author, with no secrets, whether its author submitted it or scheduled it; a job schedule names only its author. *(not yet enforced; decided in ADR-0033)*
- `job.held-continues`: A job that a hold stops waits as `held` and is restarted once when the hold lifts; a schedule that fires meanwhile starts no second copy. A sub-agent it had called is continued from its stored steps, never run again from the start. *(not yet enforced; decided in ADR-0047)*

## Objective (`objective`)

Stored as `objectivesGoals` (`GoalsFile`).

The objective tree is edited by CC and MC. Its transitions are not yet specified.

| State | Meaning |
|---|---|
| `proposed` | Suggested, not yet adopted |
| `active` | Being worked on |
| `achieved` | Met |
| `abandoned` | Dropped |

Invariants:
- `objective.well-formed`: Objectives and their tasks form one tree (no duplicate ids, unknown parents or cycles), and each is changed only by those entitled to: the objective tree by the copilots; a task by its assignee, its creator, the objective's owner or the mission copilot. *(not yet enforced)*

## Task (`task`)

Stored as `objectivesEvents` (`TaskEvent`).

A piece of work under an objective, with an assignee and a status; agents create and update tasks with their objectives tools. A task may be a work order (ADR-0038): instructions, a finish line (`doneWhen`, optionally checked by a script), and the skills it must follow, all shown to the assignee every turn. `objective.well-formed` covers who may change it. Its transitions are not yet specified.

| State | Meaning |
|---|---|
| `open` | Not started |
| `in-progress` | Being worked on |
| `blocked` | Waiting on something |
| `completed` | Done |
| `deferred` | Postponed |
| `cancelled` | Dropped |

Invariants:
- `task.done-checked`: A task with a finish line is completed only when it is met: its check script, run as the agent completing it, passes; or, without a check, the completion note says how. Only the operator or the mission copilot may complete it otherwise, and the reason is recorded. *(enforced by runtime check in agent-runtime-worker/src/objectives/work-order.ts: completionNote, runCheck (called by UpdateTask), a test; decided in ADR-0038)*
- `task.terms-guarded`: A task's finish line, check and required skills are set by whoever assigned it (its creator, its objective's owner or the mission copilot), never by an assignee alone; its check script and required skills come only from the team and platform skills, which agents cannot write, and the assignee must have each required skill. *(enforced by runtime check in agent-runtime-worker/src/objectives/work-order.ts: termsChangeDenied, requiredSkillsError; agent-runtime-worker/src/agent-runner-work-orders.ts: resolveCheckScript, a test; decided in ADR-0038)*

## Message (`message`)

Stored as `mailbox` (`MailboxMessage`).

Read or unread per recipient.

| State | Meaning |
|---|---|
| `unread` | Not yet read by a recipient |
| `read` | Read |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | send | `unread` | OP, MC, AG, PLT | PLT: alerts and audits |
| `unread` | read by the recipient | `read` | AG, MC |  |

Invariants:
- `message.wakes`: A message wakes its recipient. Mail read at a dispatch is named by the turn that read it, and a continuation of that turn carries it, so a crash or a hold never loses a message a turn had not finished handling. *(not yet enforced)*

## Turn (one agent's run from dispatch to its end) (`turn`)

Stored as `agentTurnStats` (`AgentTurnStats`, field `status`).

Its messages are in `conversationMessages`, one per step (a sub-agent's under its `parentToolUseId`); its model calls are `llm-call`s. The record (`agentTurnStats`) holds the status, the mail consumed, the links between a turn and its continuation and the count of interruptions, how it ended, and what it did (tools, errors, files written, messages sent, links visited, the git commit). The control copilot's turns are kept the same way. Turns closed before ADR-0047 keep the stored status `aborted`: closed, never continued.

| State | Meaning |
|---|---|
| `running` | Dispatched; its steps are being stored as they happen |
| `held` (planned) | Stopped at a model call that a money limit refused; the call was not made, its steps so far are stored, and it names its hold. Nothing of it waits in memory |
| `completed` (stored as `complete`) | Ended normally |
| `failed` | Ended by a limit per turn, the wall-clock timeout, or a third interruption, with the reason recorded |
| `interrupted` (stored as `interrupted`) | Cut short by a crash, a deploy or a suspend of the mission, an error thrown inside it, or a model error; to be continued from its stored steps |
| `continued` (planned) | Closed: a new turn, which it names, continues it from its stored conversation with the mail it consumed |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | dispatched | `running` | PLT | The turn record, naming the mail it consumes, is written in the same transaction that marks that mail read (`turn.dispatch-recorded`) |
| — | continues a held or interrupted turn | `running` | PLT | One transaction closes the old turn as `continued` and creates this one with the old turn's mail and its count of interruptions; it starts from the stored conversation, with a note that it was interrupted and why |
| `running` | ends normally | `completed` | PLT |  |
| `running` | a limit per turn or the timeout | `failed` | PLT |  |
| `running` | a model error, or an error thrown inside it | `interrupted` | PLT | A model error is continued once its cooldown ends, and the continuation is told the error (ADR-0047) |
| `running` | a money limit refuses a model call | `held` | PLT | The gate opens the limit's hold, or names the one already open (`limit`) |
| `held` | the hold is lifted | `continued` | PLT | The limit was raised (`mission.set-spend-cap`, `mission.change-config`, the copilot's cap), or in branch 3 its period rolled over or the provider's credit returned |
| `running` | the daemon crashes, restarts or the mission is suspended | `interrupted` | PLT | Found at the daemon's next start, before the first dispatch |
| `interrupted` | the daemon starts, the next dispatch pass, or a model error's cooldown ends; no limit holds the agent | `continued` | PLT |  |
| `interrupted` | the daemon starts while a money limit holds the agent | `held` | PLT |  |
| `interrupted` | the daemon starts, and the turn is its third interruption | `failed` | PLT | The operator is told; the mail it consumed is named in the alert. Holds do not count: a hold is not a fault |

Invariants:
- `turn.reconstructible`: Any turn can be reconstructed from what is stored: the prompt and mental map it started from, every model call, every tool call with its arguments and result, its cost, and how it ended. *(not yet enforced)*
- `turn.persisted-per-step`: Each step of a turn (a model answer, a tool result) is stored before the next step starts, so a crash loses at most the step in progress. A sub-agent's steps are stored the same way, whether it runs in a turn or in a background job. *(enforced by runtime check in agent-runtime-worker/src/loop.ts: runInnerLoop (onMessage before the next step); agent-runtime-worker/src/tools/sub-agent-hooks.ts: SubAgentHooks (required by Investigate and Research), a test)*
- `turn.sub-agent-bounded`: A sub-agent (Investigate, Research) ends within its time, turn and (Investigate) money budget: its last step has no tools and tells it to answer from what it has, and its answer says what it did not finish and why. It is never extended, and never cut off without that last step except by its caller's abort or the backstop above its budget. *(enforced by runtime check in agent-runtime-worker/src/loop.ts: windDownReason, runInnerLoop (finalStep), a test; decided in ADR-0039)*
- `turn.no-silent-loss`: An unfinished turn (held or interrupted) is continued from its stored steps by a new turn, with the mail it consumed; it is never silently dropped, replayed from the start or kept waiting in memory. A turn interrupted before its first step is given the same mail again. A turn interrupted a third time is closed as failed and the operator is told. *(enforced by runtime check in agent-runtime-worker/src/turn-records.ts: nextTurn, continueTurn; agent-runtime-worker/src/agent-stats.ts: closeCrashed; agent-runtime-worker/src/turn-continuation.ts: continuationTask, a test; decided in ADR-0047)*
- `turn.dispatch-recorded`: A turn's record, naming the mail it consumes, is written in the same transaction that marks that mail read, before the turn's first model call: mail is never read without a turn that holds it. *(enforced by runtime check in agent-runtime-worker/src/turn-records.ts: dispatch (one transaction with the mail's read marks), a test; decided in ADR-0047)*
- `turn.record-incremental`: The turn record is updated field by field as each step happens (counters added, lists appended), never rewritten whole from the daemon's memory. It holds no money: a turn's cost is its total in `spendTotals`, moved by each call (`llm-call.cost-counted`). *(enforced by runtime check in agent-runtime-worker/src/agent-stats-repository.ts: addLlmCall, addToolResult, closeInTransaction, a test; decided in ADR-0047)*
- `turn.sub-agent-continued`: A sub-agent cut off with its caller (Investigate and its repair step, Research, the image agent) is continued from its own stored steps with the same arguments and what is left of its budgets; the image agent reopens its job folder. What cannot be stored (a browser session, a shell command cut off mid-run) comes back as a lost result, never repeated silently. *(enforced by runtime check in agent-runtime-worker/src/tools/sub-agent-resume.ts: resumeFrom, runOrContinue; agent-runtime-worker/src/turn-continuation.ts: finishSubAgents; agent-runtime-worker/src/images/image-job.ts: open, a test; decided in ADR-0047)*

## Model call (`llm-call`)

Stored as `llmCallLog` (`LlmCallLogEntry`).

Who pays, per situation (ADR-0046): an agent's turn: its mission, the agent, the turn, the task it names; reflection: the same turn, `overhead`; a sub-agent or a tool in a turn: the calling agent's turn and allocation; a background job and its tools and sub-agents: the job's author, the job and its queue, the job's or the queue's allocation; the mission copilot: its mission, `mission-copilot`, `overhead`; the control copilot: the operator, `copilot`, `overhead`; processing an uploaded file: the mission, `operator-upload`, `overhead`. Totals are moved by every call in the same transaction as its record, so pruning the log never changes them. The totals (`spendTotals`, ADR-0046) are one document per scope and period: the scopes an agent, a mission, the operator (the control copilot) and a turn, later a job, a queue, an objective and a task; the periods its lifetime, a UTC day and an hour. They are the only place money is kept: a turn's record and `missionStats` (removed in model-call-gate-2a) hold none.

| State | Meaning |
|---|---|
| `sent` (planned) | Its row (payer, model, input) is stored and the request is on its way; a crash leaves it here, visible, with its cost unknown |
| `recorded` | Its row (who, model, tokens, cost, time) and its full input and output are stored |
| `summarized` | Past the retention period: the full input and output are removed, the row is kept |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | a model is called | `recorded` | PLT |  |
| — | the gate sends a request | `sent` | PLT | Written before the request; one row per attempt, so a retry is a new row (ADR-0046) |
| `sent` | the provider answers or the attempt fails | `recorded` | PLT | The same row is completed, in the same transaction as the totals the call moves; a row already completed is never counted twice |
| `recorded` | the retention period ends | `summarized` | PLT |  |

Invariants:
- `llm-call.recorded`: Every model call made on a mission's behalf (by an agent, a copilot, a sub-agent, a tool or a job) is recorded with who made it, the model, tokens, cost and time, and its full input and output are kept for the retention period the operator sets. Each attempt is its own row, written before the request is sent and completed after it, failed attempts included. *(enforced by runtime check in agent-runtime-worker/src/llm-meter.ts: createLogOnlyMeter (loopModel required); agent-runtime-worker/src/tools/sub-agent-hooks.ts: SubAgentHooks, a test; decided in ADR-0017; **open decision:** The retention period and where the bodies are kept (MongoDB, the mission's volume, object storage); whether tool results are kept in full. Not yet true for every call: BrowseWeb's calls (Stagehand) are not recorded, and a cost is lost when its write fails; model-call-gate closes both (ADR-0046))*
- `llm-call.cost-counted`: Every recorded call's cost counts against its mission's spend. A sub-agent's calls count as its calling agent's: in a turn, that turn's; in a background job, the job's agent's. *(enforced by runtime check in agent-runtime-worker/src/daemon-boot/monitor-tool-servers.ts: createJobSpend; agent-runtime-worker/src/tool-api-server.ts: jobSubAgentHooks, a test; decided in ADR-0017; **open decision:** Not yet true for every call: BrowseWeb's calls are not counted, uploads' calls are recorded but not counted, and a turn's spend reaches the lifetime totals only at its end, so a crash mid-turn loses it; model-call-gate closes these (ADR-0046: 2a the totals, 2c BrowseWeb))*
- `llm-call.through-gate`: No code calls a model except the gate: it checks the payer's limits before the call and records the call and its cost before returning, and refuses further calls when a cost cannot be recorded. A model call planted anywhere else fails the build. *(not yet enforced; decided in ADR-0046)*
- `llm-call.payer-named`: Every call names its payer: the account (a mission, or the operator for the control copilot), the agent, the run (a turn, a job and its queue, an upload), the origin (turn, reflection, sub-agent, tool and which, job, copilot, upload) and the allocation (an objective and a task, `unallocated` when an agent names none, `overhead` for the copilots, reflection and uploads). The definition per situation is in this entity's notes. *(not yet enforced; decided in ADR-0046)*
- `llm-call.cost-source`: A call's cost is the one the provider reports; only when none is reported is it estimated from the model's list price, and the record says it was estimated. *(not yet enforced; decided in ADR-0046)*

## Limit (a bound on spend or on a turn) (`limit`)

Stored in: The limit's value: the mission's configuration (`agents[].limits`, `mission.maxCostUsd`, the mission copilot's limits), the `missions` document's ceiling, the users' copilot caps, and today the review pipelines' own budget files. What it is measured against: today `missionStats` and `agentTurnStats`; from model-call-gate-2a `spendTotals`, under the limit's id. Its holds: `holds` (model-call-gate-2b), its own collection, never in the configuration, which operators and copilots edit and revision. Queues' budgets join the configuration with ADR-0046.

Soft limits (warn at a number of calls, a context size, tool errors, empty turns) never stop anything: they raise alerts. Two limits reached at once are two holds: what is stopped names the first found, and when it lifts the check finds the second. Not a hold: an operator's pause (`active: false`), and a failure to record spend: while the database cannot be written nothing runs, and the one cost that could not be written goes to the daemon's log and becomes an anomaly once it can.

| State | Meaning |
|---|---|
| `within` | Usage is below the warning threshold |
| `near` (planned) | Usage has passed the threshold the operator sets (80% by default): shown first in the cockpit |
| `reached` | The total under its id is at or above the limit. A money limit holds what it governs once something asks to spend (`agent` state `held-budget`); a limit per turn ends the turn |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| `within` | usage passes the threshold | `near` | PLT |  |
| `near` | usage reaches the limit | `reached` | PLT |  |
| `within` | usage reaches the limit | `reached` | PLT |  |
| `reached` | the limit is raised above the usage | `within` | OP, CC, MC | Never above the limit above it: a mission's cap below its ceiling, an agent's cap within the mission's |

Invariants:
- `limit.one-evaluation`: One evaluation decides every limit, for the gate before each model call and for every figure the cockpit and the copilots show: the figure shown is the figure enforced. *(not yet enforced; decided in ADR-0046)*
- `limit.kinds`: The limits are: per turn (model calls, cost), an agent's lifetime cost, a mission's cap under its ceiling, the control copilot's cap per operator, a review queue's budget per day and per item, and later an objective's or a task's budget per period. Each is set by the actor above the one it binds; a queue's budget only by the operator. *(not yet enforced; decided in ADR-0046)*
- `limit.stable-id`: Each limit has a stable id (account, scope, period: `mission:<id> / agent:<id> / lifetime`, `operator:<user> / copilot / lifetime`, `mission:<id> / queue:<id> / <day>`), the same id as the total it is measured against and as its holds, and keeps it when limits move to another home. *(not yet enforced; decided in ADR-0046)*
- `limit.hold-lifecycle`: A hold records one episode of a reached money limit that stopped something: at most one is open per limit, it names the limit, its value and the spend, and when it began. The gate opens it when it refuses a call or a dispatch; it reaches the operator once; what it stopped (turns, jobs, the copilot's messages) names it. It is lifted only when the limit no longer is reached: raised, or in branch 3 its period rolled over or the provider's credit returned, never by a switch that leaves the limit reached. The gate checks right after every change of a limit and every minute, records who lifted it and when, and what it stopped is continued. Lifted holds are kept as history for the mission's lifetime. *(not yet enforced; decided in ADR-0046)*

## Template (planned: editable templates, on the roadmap) (`template`)

Stored in: Today: read-only files in `config/teams/` (ADR-0021). Planned: a database collection, with the preset templates loaded into it at install.

Everything needed to start a mission: its parameters, the roster, the objective tree, and each agent's prompt, tasks, initial mental map, tools and skills. Every template is visible to every operator.

| State | Meaning |
|---|---|

Invariants:
- `template.decoupled`: Once launched, a mission is independent of its template: a change to either never reaches the other. *(not yet enforced)*

## Mission machine (`machine`)

Stored as `machineSegments` (`MachineSegment`).

One stored segment per stretch the machine ran with one size; the runtime by size and the allowance are computed from them.

| State | Meaning |
|---|---|
| `default` | Running on the mission's own size |
| `upgraded` | Running bigger for a while |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| `default` | upgrade | `upgraded` | MC |  |
| `upgraded` | revert on time | `default` | PLT |  |

Invariants:
- `machine.upgrade-bounded`: An upgrade reverts on time, and a mission's upgrades stay within the daily allowance until the operator resets it. *(not yet enforced; decided in ADR-0031)*

## Mental map (`mental-map`)

Stored in: Saved with the agent's conversation (`conversationMessages`).

An agent's working memory, in its prompt every turn.

| State | Meaning |
|---|---|

Invariants:
- `mental-map.platform-regions`: The regions the platform manages are written by the platform only; the agent edits its own sections. *(not yet enforced)*
- `mental-map.edit-between-turns`: An operator's or a copilot's edit to an agent's mental map never lands during that agent's turn. *(not yet enforced)*

## Mission file (`file`)

Stored in: The mission's volume: the shared folder and each agent's workdir, with the history of each file.

Who changed a file and when is the platform invariant `files.attributed`.

| State | Meaning |
|---|---|

## Interactive app (`app`)

Stored as `missionApps` (`MissionAppDoc`, field `status`).

A long-running program an agent serves on the mission machine for the operator to use in a browser: a notebook, a Gradio app, a static site. Declared by a request file the agent writes (`shared/apps/requests/`), like a job. Withdrawing the declaration stops the app and removes it.

| State | Meaning |
|---|---|
| `starting` | Declared or started; the platform is launching it and waiting for it to answer |
| `running` | Answering on its port |
| `stopped` | Stopped on request, when the mission was suspended or the daemon restarted, or after the idle time unopened; still declared |
| `failed` | Exited, or stopped answering, more often than the restart limit allows |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | declare | `stopped` | AG | Started at once (stopped → starting) unless the limit on apps running or the firewall prevents it |
| `starting` | answers on its port | `running` | PLT |  |
| `starting` | exits or never answers, past the restart limit | `failed` | PLT | Its owner is told |
| `starting` | stop, mission suspended, or daemon restarted before it answers | `stopped` | OP, MC, AG, PLT | AG: its own apps |
| `running` | exits or stops answering, within the restart limit | `starting` | PLT | Restarted at once; the restart is counted |
| `running` | exits or stops answering, past the restart limit | `failed` | PLT | Its owner is told |
| `running` | stop | `stopped` | OP, MC, AG | AG: its own apps; its owner is told when someone else stops it |
| `running` | mission suspended, daemon restarted, or unopened past the idle time | `stopped` | PLT |  |
| `stopped` | start, or the operator opens it | `starting` | OP, MC, AG | AG: its own apps |
| `failed` | start, or the operator opens it | `starting` | OP, MC, AG | AG: its own apps |

Invariants:
- `app.loopback-only`: An app is reachable only through the apps host: it never listens on an address another machine can reach. *(enforced by runtime check in agent-runtime-worker/src/app-commands.ts: appLaunch (every kind bound to 127.0.0.1); machine-firewall.ts: initMachineFirewall (inbound dropped but for 22 and 4000, loopback app ports only for the daemon and the owner), a test)*
- `app.as-owner`: An app runs as its owner's OS user, with no secrets. *(enforced by runtime check in agent-runtime-worker/src/app-processes.ts: appProcesses (sudo -u the owner through magi-app, whose rule keeps only the app variables), a test)*
- `app.bounded`: No app runs while its mission is suspended or after the idle time unopened; no more than the limit run at once; a failing app is not restarted without limit. *(enforced by runtime check in agent-runtime-worker/src/app-supervisor.ts: createAppSupervisor (the limit, the idle stop, three restarts an hour); app-store.ts: markAllStopped (nothing survives a restart), a test)*

## Resource alert (`alert`)

Stored as `resourceAlertState` (`AlertState`).

One per mission (or the platform) and category. The control copilot receives the platform's alerts and reports; the mission copilot those about its mission.

| State | Meaning |
|---|---|
| `raised` | The condition holds; its recipients were told |
| `cleared` | The condition no longer holds |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | condition met | `raised` | PLT |  |
| `raised` | condition gone | `cleared` | PLT |  |
| `cleared` | condition met again | `raised` | PLT |  |

Invariants:
- `alert.once-per-episode`: An alert is raised once per episode, not on every sample, and the daily report is sent once per user per day, even across restarts. *(not yet enforced; decided in ADR-0032)*

## Platform-wide invariants

What holds across entities: the record of what happened, and what survives a restart.

- `files.attributed`: Every change to a mission's files is attributed to an agent and a turn. *(not yet enforced)*
- `platform.no-memory-only-state`: Every piece of state that decides what the platform does next (pauses, holds, cooldowns, claims, queued work) is stored, and rebuilt after a restart. *(not yet enforced)*
- `platform.changes-audited`: Every change to a mission by the operator, a copilot or the platform (configuration, cap, schedule, pause, machine) is recorded: who, what, when and why. *(not yet enforced)*
- `platform.failures-surface`: Every failure that stops work (a crashed turn, a timeout, a failed delivery, a failed provisioning) is recorded with its reason and reaches the operator. *(not yet enforced)*
- `platform.config-in-view`: Every parameter that changes what a mission does or spends (agents' prompts, tools and skills, limits and caps, schedules, budgets, and the platform's safety bounds such as a sub-agent's time, turn and money caps or a job's time limit) is visible to the operator in the cockpit and editable there, by the operator or through a copilot; none lives only where an agent writes it, or only in code. *(not yet enforced; **open decision:** Known gaps (2026-11-27): a work queue's daily and per-item budgets are in the job's arguments, which the agent writes; the sub-agents' defaults (Investigate 5 minutes and $0.50, Research 6 minutes, the turn caps), a job's 30-minute limit and the triage run's 12-minute cut-off are in code or scripts. An inventory of every parameter against this invariant comes with the work that closes them)*
- `platform.spend-in-view`: Every cost and usage the platform records is visible to the operator in the cockpit, attributed (mission, agent, turn or background job, and the tool or queue that spent it) and shown against the limit that governs it. *(not yet enforced; **open decision:** Known gaps (2026-11-27): a work queue's spend against its daily budget, its backlog and its over-budget items are not shown; a background job's spend is folded into its agent's lifetime cost, with no line of its own; whether the Transcripts tab shows a job's sub-agent steps (turn 0) is unchecked)*

## Security invariants

What must always hold for MAGI to be safe. The threats and trust boundaries they guard against are in [the threat model](../security/threat-model.md) and [the trust-boundaries table](../security/trust-boundaries.md).

- `sec.authenticated`: Every route and Tool API name requires an authenticated caller (a session, the admin key, the mission's monitor token, a job's tool token), except the entry points of the `infrastructure` class. *(enforced by runtime check in control-plane/src/auth.ts: createAuthMiddleware (session or admin key), runtime check in agent-runtime-worker/src/monitor-server.ts: tokenOk (the mission's monitor token, every route), runtime check in agent-runtime-worker/src/tool-api-server.ts: the job's bearer token, runtime check in control-plane/src/mission-copilot-router.ts: the mission's monitor token, a test)*
- `sec.authorized`: Every request about a mission is checked against the caller's right to that mission before it reaches the operation's home. *(enforced by runtime check in control-plane/src/mission-scope.ts: userFilter (owner, or any mission for an admin), runtime check in control-plane/src/proxy.ts: owner filter before forwarding to a mission machine, a test; **open decision:** `mission-resource-routes.ts` keeps a second copy of `userFilter`: one rule, two homes)*
- `sec.tenant-scoped`: Every database query on mission data is scoped to one mission, and to one user where the data is a user's; input supplies values, never operators or field names. *(enforced by runtime check in control-plane/src/mission-scope.ts: userFilter on mission queries, review; **open decision:** Nothing checks that input supplies values only (never an operator or a field name); a reviewer checks each new query)*
- `sec.no-secrets-to-agents`: No secret reaches an agent's or a job's environment, prompt, files or tool results. *(enforced by runtime check in agent-runtime-worker/src/tools.ts: runIsolatedToolCall (sudo child with PATH and HOME only), runtime check in agent-runtime-worker/src/job-runner.ts: startJob (minimal env and a scoped, revocable tool token), runtime check in agent-runtime-worker/src/tools/data-provider-proxy.ts: providers' keys stay in the daemon)*
- `sec.secrets-not-recorded`: No secret value is written to logs, conversations or model-call records. *(not yet enforced; **open decision:** Nothing enforces it yet: no redaction before logs, conversations or call records are written)*
- `sec.contained-paths`: Every path that comes from input is resolved inside its root, after following symlinks, before it is used. *(enforced by runtime check in agent-runtime-worker/src/safe-path.ts: resolveInside, readInside, writeFileInside, a test)*
- `sec.safe-egress`: Every outbound request to a URL an agent or the web can influence is checked against internal addresses, at every redirect. *(enforced by runtime check in agent-runtime-worker/src/ssrf.ts: resolveVetted; safe-http.ts: safeGet (every redirect), runtime check in agent-runtime-worker/src/tools/browse-web-egress-proxy.ts: the browser's egress proxy, a test)*
- `sec.input-validated`: Every input from outside a component's trust boundary is checked against a schema before it is used. *(enforced by runtime check in agent-runtime-worker/src/tool-args.ts: checkToolArguments (every tool call and Tool API request), runtime check in control-plane/src/copilot-actions.ts: parseActionPayload (every copilot action), runtime check in agent-config/src/loader.ts: the team config schema, a test)*
- `sec.untrusted-text-labelled`: Text written by agents or taken from the web, when placed in a more privileged actor's context, is marked as data, not instructions. *(enforced by runtime check in agent-runtime-worker/src/mental-map-regions.ts: file-fed regions labelled as data, runtime check in agent-runtime-worker/src/tools/fetch-url.ts: the banner on fetched content, a test; **open decision:** Anomaly text relayed into the copilots' inboxes is not yet marked (AN1, trust-boundaries.md))*
- `sec.output-safe`: Content written by agents or taken from the web is escaped or sandboxed wherever the cockpit shows it. *(enforced by runtime check in cockpit/src/markdown-render.ts: renderMarkdown (escapes text, allow-lists link schemes), runtime check in agent-runtime-worker/src/monitor-files.ts: handleDownload (SVG and HTML as attachments under a sandbox CSP), a test)*
- `sec.served-apart`: Code an agent serves live runs in the operator's browser from an origin other than the cockpit's, so it never acts with the operator's cockpit session; and one mission's app cannot reach another mission's app through that browser. *(enforced by runtime check in control-plane/src/apps-host/server.ts: createAppsHost (a separate Fly app, so another site, and a session bound to one app's capability and slot); policy.ts: fetchSiteAllowed (requests from another app's port refused), a test)*
- `sec.least-privilege`: Each agent's tools and jobs run as its own OS user. Only the daemon may use `sudo`, only to become an agent's user, with a minimal environment. *(enforced by runtime check in agent-runtime-worker/src/tools.ts: runIsolatedToolCall (sudo -u the agent's user), runtime check in agent-runtime-worker/src/job-runner.ts: startJob (sudo -u the file owner's user), a test)*
- `sec.own-authority`: Code runs with an agent's authority only if that agent or the platform wrote it: a job's spec and script, an app's code and a task's check come from the agent itself, its own workdir or a read-only skill tier, so no agent can make its code run as another. *(enforced by runtime check in agent-runtime-worker/src/job-runner.ts: startJob (a spec runs as the owner of its file, never as the agent it names), runtime check in agent-runtime-worker/src/agent-runner-work-orders.ts: resolveCheckScript (a task's check only from a team or platform skill), a test; **open decision:** A job's script and an app's code may still lie anywhere in shared/, which every agent can write (A-001): the job runner to accept only the agent's workdir and the read-only skill tiers (warning first, then refusing), and an app that only reads to run as an identity that holds no authority)*
- `sec.confirmed-effects`: Every change the control copilot makes, and every GitHub write from either copilot, is a proposal the operator confirms. The mission copilot changes only its own mission, within its ceilings, and reports each change to the operator. *(enforced by runtime check in control-plane/src/copilot-pending-routes.ts: /confirm (claims the action once, runs it as the proposer), runtime check in control-plane/src/copilot-actions.ts: parseActionPayload (validated when proposed and again when carried out), review)*
