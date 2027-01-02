# ADR-0046: One gate for every model call, one ledger, one evaluation of limits

**Status:** Proposed (2026-12-26), for the sponsor's reading, then the Software Factory's review.
Roadmap deliverable `model-call-gate`. **Amended 2027-01-01** with the sponsor: a held turn is
stopped and continued from stored state (ADR-0047), not suspended in memory; background jobs and
the control copilot are held too; the ledger's data model is settled (`spendTotals` holds all
money, `missionStats` is removed, one call-log row per attempt written before the call); holds
are one per episode of a limit; branch 2 is split into 2a to 2d. Sections 2, 4 and 5, the order
of work, the catalog changes and the consequences are rewritten accordingly.
**Relates to:** ADR-0019 (objectives and cost allocation), ADR-0023 (the pi-ai patch for
OpenRouter's cost), ADR-0040 (work queues), ADR-0042 (suspend holds),
`docs/plans/configuration-redesign.md` (the configuration service, which later serves the
limits this gate reads).

## Context

Spend is the sponsor's first risk. Today metering is a convention each caller follows:

- **Three ways to call a model.** The agent loop (`loop-llm-call.ts`), used by turns,
  reflection, the Investigate and Research sub-agents and the image agent, with a metering hook
  (`onLlmCall`) that each of seven callers passes in. Tool-side calls through
  `meteredCompleteSimple` (`llm-meter.ts`): InspectImage, document captioning and OCR, FetchUrl's
  image descriptions; there the meter is optional, and a call without one runs unmetered. The
  control copilot, in the control plane, with its own cap (`copilot-spend.ts`).
- **A fourth caller outside all of them.** BrowseWeb's library (Stagehand) calls OpenRouter
  itself with the platform's key (`tools/browse-web-session.ts`); nothing records or caps it.
- **Uploads are not counted.** Processing a file the operator uploads (captioning, OCR) is metered
  "log only" under the agent id `operator-upload` (`daemon-boot/monitor-tool-servers.ts`): it is
  in the call log, but in no total and under no cap.
- **The control copilot has no account of its own.** Its calls are recorded under a made-up
  mission id, `copilot-<userId>`, with the agent id `copilot`.
- **Two ledgers.** `llmCallLog` has a row per call; `agentTurnStats` and `missionStats`, which the
  caps and the cockpit read, move at the end of a turn. Measured 2026-12-06, figures built from
  the second understate spend by 17.5% ($176 of $1,002).
- **Costs can be lost**: a connection dropped after the provider charged (no response, no usage);
  a failed write of the cost (logged, then gone); a daemon crash mid-turn (the turn's spend never
  reaches the lifetime totals); BrowseWeb; a provider that reports no cost (then a list-price
  estimate, which for a model missing from the price table was a guess).
- **At least seven limit checks**, each reading its own figures: a turn's rules
  (`agent-runner-phases.ts`), the agent's lifetime cap (`agent-spend-limit.ts`), the mission cap
  (`orchestration-callbacks.ts`, with an in-memory total for its notices), the control copilot's
  cap per user, the mission copilot's limits, the pipelines' daily budgets (enforced by the
  review scripts themselves, on their own counters), the CLI's cap.
- **A held agent is invisible.** An agent over its own cap is skipped by the dispatcher exactly
  like an agent the operator switched off (`heldAgents`); nothing records the hold or tells the
  operator. The sponsor found agents stopped without knowing why.
- **A mechanism to build on.** For the mission cap, a turn already waits before each model call
  while the mission is budget-paused (`budgetGate`, `agent-runner-turn.ts`) and a job's
  sub-agent is refused instead (`jobSubAgentHooks`, `tool-api-server.ts`). The flag is held only
  in memory (`budgetPaused`, `monitor-server.ts`).
- **The model library is behind.** We run pi-ai 0.82.1 with a local patch that reads
  OpenRouter's charged cost (ADR-0023). pi-ai 1.11.0 (2026-12-21) reads it itself, own-key case
  included (`applyOpenRouterReportedCost`), and its model list has the models added since July
  (GLM 5.4 among them), which the platform refuses today.

## Decision

### 1. One gate

One module is the only code that calls a model. Every call names its payer:

```ts
modelGate.call({ payer, model, context, options }): Promise<GateResult>

type Payer = {
  account: { mission: MissionId } | { operator: UserId },  // the control copilot is paid by its operator
  agentId: string,          // an agent, "mission-copilot", "copilot" or "operator-upload"
  run: { turn: number } | { job: JobId; queue?: QueueId } | { upload: UploadId },
  origin: "turn" | "reflection" | "sub-agent" | "tool" | "job" | "copilot" | "upload",
  tool?: string,            // for origin "tool": which tool spent it
  allocation: { objectiveId: string; taskId: string } | "unallocated" | "overhead",
};
```

Who pays, in each situation:

| Situation | Account | Agent | Run | Origin | Allocation |
|---|---|---|---|---|---|
| An agent's turn | mission | the agent | turn N | `turn` | the task the agent names |
| Reflection (memory compaction) | mission | the agent | turn N | `reflection` | `overhead` |
| A sub-agent in a turn (Investigate, Research) | mission | the calling agent | the caller's turn | `sub-agent` | the caller's |
| A tool's call in a turn (InspectImage, OCR, FetchUrl, images, BrowseWeb) | mission | the calling agent | the caller's turn | `tool`, with its name | the caller's |
| A background job, its tools and sub-agents | mission | the job's author | the job, and its queue when it works one | `job` | given when the job is submitted, or the queue's |
| The mission copilot | mission | `mission-copilot` | its turn | `copilot` | `overhead` |
| The control copilot | operator | `copilot` | its turn | `copilot` | `overhead` |
| Processing an uploaded file | mission | `operator-upload` | the upload | `upload` | `overhead` |

`unallocated` means an agent did not say what it works on: a figure the operator watches.
`overhead` is spend the platform makes on the mission's or the operator's behalf (copilots,
reflection, uploads), which belongs to no objective. Keeping the two apart keeps `unallocated` a
clean signal. Uploads now count against the mission's cap and totals.

It checks every limit that applies to the payer (section 3), calls the model (timeout and
retries as `callLlmWithRetry` does today), and records the call and its cost (section 2) before
it returns. A test fails the build when any other file imports pi-ai's call functions
(`complete*`, `stream*`, `generateImages`) or creates a Stagehand session outside the gate.

**BrowseWeb** gets a Stagehand model client that calls through the gate, so Stagehand no longer
holds the platform's key. A refusal reaches Stagehand as an error, the browse step fails, and
the tool returns the error to the agent.

### 2. One ledger, with totals moved by every call

**One row per attempt, written before the request.** The gate inserts the call's row in
`llmCallLog` with the payer, the model and the input, in state `sent`, before the request leaves;
a retry is a new row. When the provider answers or the attempt fails, the same row is completed
(`answered` or `failed`: output, tokens, cost, time). A crash leaves a `sent` row, visible with its
cost unknown, which the reconciliation can price by its id.

**The completion and the totals are one MongoDB transaction.** Completing the row matches it only
while it is still `sent`, so a completion written twice counts once. In the same transaction the
call adds its cost, tokens and count to the running totals it belongs to, in a new collection
`spendTotals`: one document per scope and period.

- **Scopes:** the agent, the mission, the operator (the control copilot), and the turn; later the
  job, the queue, the objective and the task.
- **Periods:** lifetime, the UTC day and the hour. The hours serve the windows read from turns
  today (the last 24 hours, the spend-spike alert).
- So a turn's call moves at most eight documents: the agent and the mission, each for its
  lifetime, day and hour, and the turn's total.

**All money is in `spendTotals`, and only there.** The turn record (`agentTurnStats`) keeps what
the turn did and no money (ADR-0047); the per-turn limit, the transcripts and the Trace tab read
the turn's total. `missionStats` is removed: its lifetime totals open the lifetime totals (the
log holds no rows before 2026-10-20, so history before that stays as approximate as it is), past
turns' costs are copied once into turn totals, and its other fields (turn count, consecutive
empty turns) come from the turn records. A script rebuilds `missionStats` from `spendTotals`, so
that reverting branch 2a stays possible. Pruning the log never touches the totals.

**Cost.** The provider's reported cost is the truth: OpenRouter's `usage.cost` (with the upstream
cost when our own key is used), read by pi-ai 1.x; for Anthropic called directly, exact token
counts times known prices. When no cost is reported, the list price is used and the row is
marked estimated. An image call with no reported charge is charged its ceiling price, as today.

**When a cost cannot be recorded** (after a few retries), the gate returns the answer, whose cost
is already incurred, and refuses every further call until recording works again; the operator is
alerted. Spending stops when it cannot be counted.

**Reconciliation.** A daily job in the control plane compares each day's totals with OpenRouter's
own figures (the key's usage, `GET /api/v1/key`; one call's cost by its id,
`GET /api/v1/generation`, for calls whose response was lost) and alerts above a set gap. OpenRouter
itself warns that the key's figure may not equal the sum of per-call costs, so the gap is a
signal, never a correction. Later, a separate OpenRouter key per mission with its own credit limit
would add a cap the provider enforces.

### 3. One evaluation of limits

One function evaluates, for a payer, every limit that applies, from the totals in `spendTotals`
and the limits in the configuration:

| Limit | What happens when it is reached |
|---|---|
| A turn's calls or cost (per-turn rules) | `turn-limit`: the turn ends |
| The agent's lifetime cap | `held` |
| The mission's cap (never above its ceiling) | `held` |
| A queue's budget per day and per item | `held` (for a job: refused) |
| The control copilot's cap, per operator | `held` |
| Later: an objective's or task's budget per period (`budgets-by-objective`) | `held` |

Soft limits (warn at N calls, context size, tool errors, empty turns) never refuse a call; they
raise alerts, as today. The same function answers the cockpit (section 6), so the figure shown and
the figure enforced are one.

**Queues are registered with the mission.** A review queue becomes an entry of the mission's
configuration: its id, its owning agent, its job, its budgets per day and per item. The operator
sets the budgets (`review-queue.limits-are-the-operators`); the job's payer names the queue; the
gate enforces the budget, which the skill's scripts enforce today on their own counters. The entry
is added to today's configuration format and moves with the configuration refactoring later.

### 4. Five results, handled in three places

```ts
type GateResult =
  | { kind: "answered"; response }                     // called and recorded
  | { kind: "turn-limit"; limit }                      // not called
  | { kind: "held"; limit; holdId }                    // not called
  | { kind: "provider-exhausted"; provider; holdId }   // the provider refused for credit
  | { kind: "unrecorded"; response }                   // called, cost not stored
```

The gate is the safety net: once a payer is held, no call is made for it, whatever its caller
does. A caller that loops on refusals spends nothing; the gate slows repeated refusals for one
payer and alerts on the pattern.

The decision is written in three places, each switching on the union with a check that fails to
compile when a case is missing, and each with a test driving all five results:

| Result | The agent loop (turns, reflection, sub-agents, the image agent) | The Tool API's job path | The control copilot's runtime |
|---|---|---|---|
| `turn-limit` | one last call with no tools, as sub-agents do, then the turn ends with its reason | — | ends its turn, says why |
| `held` | the turn stops as `held`, with its sub-agents, and is continued from stored state when the hold lifts (ADR-0047) | answered `held`: the job stops as `held` and is restarted when the hold lifts | the same as an agent: its turn is held, its messages wait |
| `provider-exhausted` | as `held` | as `held` | as `held` |
| `unrecorded` | uses the answer; the next call is refused | same | same |

Calls made by tools decide nothing. A tool that makes one call returns "not done: held by
<limit>" and the turn is then held; a sub-agent's loop is held with its caller; BrowseWeb's refusal
fails the browse step, and the agent runs it again after the continuation; an upload is processed
without its vision steps (ADR-0047, section 7). A refused call leaves no trace in the
conversation.

### 5. Holds

**A hold is stored, and what it stopped is stored with it.** Nothing waits in memory: a held turn
ends as `held`, a held job as `held`, each naming its hold, and when the hold lifts they are
continued from stored state by the mechanism that also continues them after a crash (ADR-0047).
A restart or a suspend during a hold needs nothing more.

- **What a hold is.** The record of one episode of a reached money limit that actually stopped
  something: it is opened when the gate refuses a call or a dispatch, not when the spend crosses
  the limit. A limit has many holds over time and at most one open (a unique index on the open
  hold per limit); a hold has one limit; a hold stops many things (a mission cap's hold stops
  every agent). Two limits reached at once are two holds: what is stopped names the first found,
  and when that one lifts the check finds the second.
- **Its key.** Each limit has a stable id, shared with the total it is measured against:
  `mission:<id> / agent:<id> / lifetime`, `mission:<id> / mission / lifetime`,
  `operator:<user> / copilot / lifetime`, later `mission:<id> / queue:<id> / <day>`. "Is it
  reached?" is the limit's value (from the configuration) against the total under that id; "is it
  held?" is the open hold under that id. When the configuration redesign moves limits into one
  service, they keep their ids.
- **The record.** A new collection `holds`, not the configuration, which operators and copilots
  edit and which keeps revisions: a hold there would read as a configuration change, a save and
  the gate could overwrite each other, and restoring a revision would bring old holds back. Each
  hold: the limit's id, its value and the spend when opened, when it began, `notifiedAt`, when it
  was lifted and by whom. Lifted holds are kept as history for the mission's lifetime, and
  deleted with the mission's other data at a reset.
- **The notice.** Each new hold reaches the operator once (the cockpit, the limit-breach anomaly,
  and the mission's mail to `user`), naming the agent, the limit, and what lifts it.
- **Lifting.** Only by the limit no longer being reached: raised (`mission.set-spend-cap`,
  `mission.change-config`, the copilot's cap), or in branch 3 its period rolled over or the
  provider's credit returned. There is no "lift" switch, since lifting a limit still reached would
  spend past it. The gate re-checks right after any change of a limit, inside the operation that
  changes it, and every minute as a backstop. The dispatcher, the job runner and the copilot
  daemon then continue what the hold stopped. The mission's in-memory `budgetPaused` flag is
  replaced by the records.
- **Not a hold:** an operator's pause (`active: false`, in the configuration), and a failure to
  record spend. While the database cannot be written, no hold can be written either: nothing
  runs, the one cost that could not be written goes to the daemon's log, becomes an anomaly when
  the database is back, and is caught by the daily reconciliation.
- **Only money limits hold.** The per-turn limits end the turn, since they exist to stop a
  runaway turn; a hold and a raise would only let it continue.

**The provider.** A 402 from OpenRouter (out of credit, or a request needing more credit than is
left) writes one platform-wide hold for that provider. Every later call to that provider is
refused before it is made (`provider-exhausted`); other agents hitting the same 402 find the hold
already there. The control plane reads the same record: an admin banner, a notice to the
operators. The hold is lifted by the admin or an operator, or by the gate when a check of the
provider's credit (`GET /api/v1/key`) shows it available again. Only the platform sets this hold,
and only on a credit refusal: no one sets it by hand, and no copilot or agent can set or lift it.
An outage, a rate limit or a transient error is retried as today and is not a hold; the daily
reconciliation only raises an alert.

### 6. Spend against limits, in one read

One read operation answers, for a mission, an agent, a copilot, a queue (later an objective or a
task): each limit that applies, its usage including the turn in progress, the headroom, the state
(running, paused by the operator, held for budget, held for provider credit, with the reason),
and who may change each limit. Every cockpit figure reads it: the Limits tab, the mission header,
the Trace tab's cost charts, the missions list, the copilot's usage.

**The Limits tab** opens on what needs the operator: the payers held or above 80% of a limit
(a setting), each with the action that lifts it; then one row per agent with its state, its
closest limit as a percentage, its lifetime and today's spend, sorted by that closest limit; the
details (every limit, its default, editing, the history of holds) open from the row. A work-queues
card shows each queue's spend against its budgets, its backlog and its state.

### 7. pi-ai 1.x

The upgrade from 0.82.1 to 1.11 comes first: it removes our patch (ADR-0023 is superseded on that
point), brings the current model list (GLM 5.4 included, for the vision model the sponsor asked
for) and its handling of OpenRouter's cost. Its API changes are assessed at the start of the work.

## Order of work

Four branches in a row, each reviewed and merged before the next:

1. **pi-ai 1.x**, alone: the upgrade, the patch removed, the model checks moved to the new
   registry. Built on 1.12.0, released since (ADR-0023, amendment).
2. **The gate and the ledger**, in four deliverables. `work-continuation` (ADR-0047) comes
   between 2a and 2b.
   - **2a, the gate and the ledger:** one module; the payer; one `llmCallLog` row per attempt,
     written before and completed after, with the totals in one transaction; `spendTotals` with
     the opening balances and the turn totals; `missionStats` removed, with its rebuild script;
     recording that fails closed. Limits behave as today. The build test, with BrowseWeb as its
     one exception.
   - **2b, one evaluation of limits, and holds:** the evaluation, `holds`, the notice, the
     re-check after a change of a limit, jobs and the control copilot held. Needs
     `work-continuation`.
   - **2c, BrowseWeb through the gate:** Stagehand's client (`AISdkClient` with the `llmClient`
     option; the installed Stagehand refuses our default vision model's provider otherwise), and
     the exception removed from the build test.
   - **2d, the complete call log:** the full input and output of every call, and their
     retention.
3. **The provider and queues**: the provider hold, queues registered with their budgets, holds
   lifted when a period rolls over.
4. **In view**: the spend-against-limits read, the Limits tab and the work-queues card, the daily
   reconciliation.

## Catalog changes

Made with this ADR (`packages/agent-config/src/baseline/`, the review pipeline's
`baseline.yaml`), each marked planned or unenforced until built:

- **Operation `llm.call`** (new; PLT, every caller): make a model call on someone's behalf. Rules:
  the payer is named; every applicable limit is checked first; the call is recorded before it
  returns; when it cannot be, further calls are refused. Home: `mm-agent-loop`, which already owns
  the model and metering code (`llm-*`, `limits.ts`, `agent-spend-limit.ts`); the control plane
  imports it as it already imports the agent runner.
- **Operation `spend.reconcile`** (new; PLT, daily): compare the totals with the provider's and
  alert above a set gap.
- **Entity `limit`** (new): states within, near (planned), reached. Invariants `limit.kinds` (per
  turn, agent lifetime, mission under its ceiling, copilot per operator, queue per day and per
  item, later objective and task per period; each set by the actor above the one it binds) and
  `limit.one-evaluation` (one evaluation behind every check and every figure shown).
- **Entity `agent`**: `held` splits into `held-budget` (naming the limit) and `held-provider`; both
  also entered from `running` (the turn stops as held, ADR-0047); `held-provider` → `idle` by the operator,
  the admin, or the platform when the provider's credit returns.
- **Invariants on `llm-call`**: `llm-call.through-gate` (no model call outside the gate; a planted
  one fails the build); `llm-call.payer-named` (every call names its payer: account, agent, run,
  origin and allocation, as the table of section 1 defines for each situation; the table goes into
  the catalog as the definition behind this invariant); `llm-call.cost-source` (the provider's
  reported cost is preferred; an estimate is marked).
- **Invariant `agent.hold-surfaces`** (new): every hold is recorded with its reason and time, and
  reaches the operator once.
- **`agent.within-budget`** rewritten at call level: no model call is made once a limit that
  governs it is reached.
- **`agent.turn-ends`**: a held turn is not running; its continuation has its own time
  (amended: the clause on time held is removed).
- **`cost.allocate`** (sponsor's decision D1): kept only for moving `unallocated` spend to a task
  afterwards; `overhead` is never moved.
- **`work-item.within-budget`** and **`queue.set-limits`** (decision D2): the budget is enforced by
  the platform at the gate; the queue is registered in the mission's configuration.
- **`spend.report`**: rules for the per-payer view and for what needs the operator first (held,
  near a limit). Its home (`cp-mission-ops`, while half of it is in the monitor,
  `monitor-routes/budget.ts`) is settled when the read is built, in branch 4.
- **Journey J-10**, "Watch and control cost": a step for being told of a hold.
- **Stores**: `spendTotals` (branch 2a) and `holds` (branch 2b), owner `mm-agent-loop`, are added
  to the catalog's stores with their collections when built; `missionStats` is removed in 2a. The
  entity `limit` names them in its store description meanwhile.
- **Amendment (2027-01-01)**: `llm-call` gains the state `sent` (planned) and one row per attempt;
  `limit` gains `limit.stable-id` and `limit.hold-lifecycle`; `llm.call`, `mission.set-spend-cap`
  and `mission.change-config` say what a refusal does and that a change of a limit re-checks the
  holds. The turn, agent, job and message changes are ADR-0047's.
- **Corrections now**, independent of the build: `llm-call.recorded` and `llm-call.cost-counted`
  claim to be enforced, but BrowseWeb's calls are neither recorded nor counted, and a cost is lost
  when its write fails or the daemon crashes mid-turn: both are marked unenforced until the gate
  lands; uploads are recorded but not counted. The agent state `held` says only the mission cap
  holds an agent; the code also holds an agent over its own cap.

**Roadmap.** `new-models` (sprint 34, pi-ai 1.x) is absorbed by branch 1; the per-agent model
stays with the configuration refactoring. The catalog gap "Configuration and spend in view"
(work-queue budgets in the configuration, a work-queues card) is closed by branches 3 and 4.
`budgets-by-objective` (sprint 31) builds on the gate.

## Consequences

- One place to read and to change how spend is counted and stopped; every figure the operator
  sees is the figure the gate enforces.
- A database outage stops all model calls: spending cannot outrun its record. Nothing runs until
  it is back; the operator is alerted.
- Agents must name an objective and a task for each call; `unallocated` keeps that from blocking
  work, and the share of unallocated spend becomes a figure the operator sees.
- The first MongoDB transactions in the codebase (the configuration service will use them too):
  a transaction timeout and the handling of an expired transaction are part of branch 2.
- **Security.** The reconciliation is a new outbound call from the control plane, to a constant
  OpenRouter URL, with the key OpenRouter already receives. Stagehand stops holding the key. The
  threat model and `docs/operational-resilience.md` (the gate, the ledger's transaction, the
  provider hold, the reconciliation) are updated in the branches that build them.
- **Rejected: refusing a call in advance** when its worst case would cross a limit. A reached
  limit is handled gracefully by the hold anyway; refusing early adds a calculation and stops
  agents short of their cap.
- **Reversed by the amendment: suspending a held turn in memory.** First chosen as needing less
  code, on the assumption that a restart during a hold would take an existing path. It does not
  exist: mail is read at dispatch, so no new turn would start. Ending the held turn and continuing
  it from stored state is one mechanism for holds and crashes alike (ADR-0047).
- **Reversed by the amendment: failing held background jobs.** A failed job loses the paid steps
  of its sub-agents and waits for its schedule; a held job is restarted when the hold lifts and
  continues its sub-agents (ADR-0047).
