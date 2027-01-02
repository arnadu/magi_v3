# ADR-0047: Unfinished work continues from stored state

**Status:** Accepted (2027-01-02). Sections 1-5 and the call ids of section 6 are built
(`work-continuation`); the held state of turns and jobs, and holding the control copilot's
messages at its cap, come with ADR-0046 branch 2b. Roadmap deliverables `work-continuation-docs`
(this ADR and its catalog changes) and `work-continuation` (the code).
**Relates to:** ADR-0046 (the model-call gate, whose section 5 this replaces on how a held turn
waits), ADR-0039 (sub-agents' budgets), ADR-0042 (a suspend holds), ADR-0033 (background jobs),
ADR-0017 (the call log).

## Context

A turn can stop before it ends for four reasons: the daemon crashes, a deploy restarts it, the
operator suspends the mission, or (with ADR-0046) a money limit refuses a model call. Today each
case is handled differently, and none of them continues the work:

- **Mail is read before the turn exists.** The dispatcher marks the agent's mail read
  (`orchestrator-dispatch.ts`, `markRead` in the dispatch pass) and only then starts the run;
  the turn record is created later, after preparation and reflection. A crash in between loses
  the mail: it is read, and no turn holds it.
- **An interrupted turn is closed, not continued.** At the next start `reconcileStaleRunning`
  (`agent-stats.ts`) marks any `running` turn `aborted` and adds its cost. The work it was doing
  is picked up only if new mail arrives, and the agent is not told it was interrupted.
- **The turn record is rewritten from memory.** `StatsCollector` keeps the turn's figures in the
  daemon's memory and replaces the whole document after each step. What the last write missed is
  lost in a crash, and two writers would overwrite each other.
- **Sub-agents start again.** Investigate, Research and the image agent store their steps
  (`turn.persisted-per-step`), but nothing reads them back: an interrupted Investigate is
  repeated from the start, and the image agent always creates a new job folder
  (`ImageJob.create`).
- **The control copilot drops work.** It marks its messages read after its turn, and over its cap
  it marks them read without answering (`copilot-daemon.ts`).
- **ADR-0046 section 5** made a held turn wait in memory at its call. A restart during the hold
  then loses the waiting turn; the ADR assumed the agent's unread mail would start a new turn,
  which it cannot, since the mail was marked read at dispatch.

The platform's rule is that every piece of state that decides what happens next is stored and
rebuilt after a restart (`platform-invariants.ts`). Waiting in memory breaks it.

## Decision

**One mechanism for every interruption: unfinished work is continued from what is stored.
Nothing waits in memory.** A crash, a deploy, a suspend and a hold all leave the same stored
state, and the same code continues it.

### 1. The turn record

`agentTurnStats` becomes the turn's record (its name is kept; renaming a collection would need a
migration for no change in behaviour). One document per turn:

| Field | Meaning |
|---|---|
| `status` | `running`, `held`, `complete`, `failed`, `interrupted`, `continued`; `aborted` stays on turns closed before this ADR (closed, never continued) |
| `consumedMail` | the ids of the messages this turn read |
| `continues` / `continuedBy` | the turn it continues, the turn that continued it |
| `interruptions` | how many times this work was interrupted (carried to the continuation) |
| `holdId` | the hold that stopped it, when `held` |
| `endedBy` | how it ended: normally, a limit per turn (which), the timeout, a model error, a third interruption |
| what it did | tools used, errors, files written, messages sent, links visited, the git commit, peak context |

**It holds no money.** A turn's cost is its total in `spendTotals` (ADR-0046, amended), moved by
each call in the same transaction as the call's row.

**It is updated field by field** (`$inc`, `$push`, `$max`, `$set` of one field) as each step
happens, never rewritten whole from memory.

### 2. Dispatch writes the turn with its mail

The dispatcher creates the turn record, naming the mail it consumes, **in the same transaction
that marks that mail read**, before preparation, reflection or any model call. At no moment is
mail read without a turn that holds it.

### 3. Continuing a turn

A turn is unfinished when it is `running` at a daemon start (it was interrupted) or `held` when
its hold lifts. Continuing it:

- **One transaction** closes the old turn as `continued` (naming the new one) and creates the new
  turn with the old one's `consumedMail`, `continues` and `interruptions`.
- The new turn **starts from the stored conversation** (`loadRepairedHistory`, which already
  turns a tool call with no stored result into "Tool result was lost"), with a short platform
  note: it was interrupted, why, and what was in progress.
- **A turn interrupted before its first step** (no message stored) is given the same mail again
  as its input, as if it had just been dispatched.
- **Reflection** that was running is run again by the continuation; it stores nothing until it
  ends.
- **At daemon start**, unfinished turns are continued before the first dispatch, one per agent
  (`agent.one-turn`). A turn whose agent is held is set `held` instead and waits for the hold.
- **A model error** (a provider error after the retries, a call past its deadline) also
  interrupts the turn (amended 2027-01-02 with the sponsor). Once the agent's error cooldown ends,
  the turn is continued, and the continuation's note names the error: its kind, the model and the
  provider's message, so the agent can change what it does. It counts as an interruption.
- **A turn interrupted a third time** (`interruptions` reaches 3) is closed as `failed` and the
  operator is alerted, naming the agent, the turn and its mail: something in it keeps crashing
  the daemon. A hold is not an interruption and does not count.

### 4. Sub-agents

Investigate (with its repair step), Research and the image agent store their steps in
`conversationMessages` under the calling tool's id (`parentToolUseId`). When their caller is
continued, a tool call that had started one of them is **continued from its stored steps, with
the same arguments**, not run again:

- its budgets carry on: time, turns and money already used count;
- the image agent reopens its job folder (`shared/images/<job>/`) and reads its spend so far from
  the manifest;
- what cannot be stored comes back as a lost result, never repeated silently: a Research browser
  session is not restored, and a shell command cut off mid-run inside a sub-agent returns
  "lost".

### 5. The copilots

The mission copilot is an agent: the same code. The control copilot (`copilot-daemon.ts`, in the
control plane) moves to the same turn records, the same dispatch transaction and the same
continuation, through shared code. Its messages are **held, not dropped**, while its cap is
reached: they stay with its held turn and are answered when the cap is raised.

### 6. Background jobs

When a job's call is refused by a hold, the Tool API answers `held` and the daemon records the job
`held` with its hold, in its own record (authoritative) and the job's status file
(`shared/jobs/`); the script stops cleanly (the platform's `magi_tool.py` turns the answer into a
clean exit, where a `503` today reads as a failure). While held it is neither restarted nor started again by its
schedule. When the hold lifts it is restarted, same script, author and id.

Each Tool API call that runs a sub-agent carries a **call id the script chooses and keeps**
(stored as `subAgentCallId` on the sub-agent's messages). A restarted job repeats its calls; a
call whose id has stored steps is continued from them (section 4) instead of starting again. The
lookup is limited to the job's own agent and mission: a script can never reach another agent's
sub-agent by guessing an id (threat model).

### 7. Calls that are not a loop

- **A tool that makes one call** (InspectImage, FetchUrl's captions and OCR, an image generated or
  judged) makes no call when refused: it returns "not done: held by <limit>", which is stored as
  its result, and the turn is then held. The agent runs the tool again after the continuation if
  it still needs it.
- **BrowseWeb** runs Stagehand's own loop, which stores nothing of ours: cut off, it is run again
  in full by the agent.
- **An uploaded file** processed during a hold is processed without its vision steps (captions,
  OCR), the fallback that exists today, and the agent's mail says so.
- **The CLI** and `scripts/test-openrouter.ts` go through the gate like every caller.

### 8. Editing an agent's mental map

Unchanged: only while the agent is paused (`mission.change-config`). A held or interrupted turn
is not paused; the operator pauses the agent first.

## Consequences

- One code path for crash, deploy, suspend and hold, tested once. A suspend during a hold needs
  nothing special.
- Work is never lost or silently repeated: mail is always held by a turn, a turn is always
  closed, held or continued, and a sub-agent's paid steps are reused.
- The turn record changes shape: money leaves it (to `spendTotals`, ADR-0046 branch 2a) and the
  collector writes field by field. Readers of the turn's cost (transcripts, the Trace tab, the
  per-turn limit) read the turn's total instead.
- The dispatch and the continuation are MongoDB transactions, as the ledger's are (the dev
  database is a replica set that supports them).
- A continued turn is a new turn number: transcripts show the chain through `continues`.
- **Security.** The job-supplied call id is new input into a lookup: it is matched as a value,
  only within the job's agent and mission (`docs/security/threat-model.md`).
- **Resilience.** A turn that crashes the daemon is stopped after three attempts instead of
  looping (`docs/operational-resilience.md`).
- **Rejected: waiting in memory** (ADR-0046 section 5 as first written). Simpler for a hold that
  ends while the process lives, but a restart loses the waiting turn, and it is a second way of
  resuming beside the one a crash needs.
- **Rejected: closing an interrupted turn with a reason and waiting for new mail.** The mail was
  already read; the work would be lost unless someone noticed.
- **Rejected: replaying a turn from its start.** It repeats paid calls and tool actions that
  already had effects (mail sent, files written, commits).

## Catalog changes

Made with this ADR (`packages/agent-config/src/baseline/`):

- **Entity `turn`**: states `held` and `continued` (planned); `interrupted` now means "to be
  continued"; transitions for the dispatch transaction, a hold, a continuation and the third
  interruption. `turn.no-silent-loss` is decided (its open question closed). New invariants
  `turn.dispatch-recorded`, `turn.record-incremental`, `turn.sub-agent-continued`.
- **Entity `agent`**: `held-budget` stops the turn instead of waiting in it; `agent.turn-ends`
  loses the clause on time held; the copilots are held and continued like agents.
- **Entity `job`**: state `held` (planned), its transitions, invariant `job.held-continues`.
- **Entity `message`**: `message.wakes` adds that read mail is carried by the turn and its
  continuation.
- **Operation `llm.call`**: what each kind of caller does when refused (section 7).
- **Journey J-10**: raising a limit lifts the hold and the work goes on where it stopped.

## Implementation notes (2027-01-02)

Choices made while building, within the decision:

- **A call cut off by the run's own abort has no stored result.** Before, the loop stored the
  result a tool returned after the run was aborted (for Investigate, an "aborted" error), so a
  continued turn would have found the call answered and never continued the sub-agent. The loop
  now leaves such a call open; the continuation finishes it (a sub-agent) or gives it the lost
  result (any other tool). A call that had not started when the abort came still gets "not
  run".
- **An image job stopped by its caller's abort is marked `interrupted`** in its manifest, beside
  its `partial` status, so a continued call resumes it instead of reporting it as finished.
- **A job's call id** is stored as the sub-agent's `parentToolUseId`, prefixed `jobcall:`, and
  looked up within the job's own agent, **job** and mission: a restarted job keeps its id
  (`job-recovery.ts`), a new run of the same script starts its sub-agents afresh.
- **The first stored step of a sub-agent** carries `subAgent` (the tool, the reference commit,
  the image job): a continuation reads its budgets from the steps after the last such marker, so
  a sub-agent that started over is not charged for its earlier run twice.
- **One function chooses the next turn** (`nextTurn`, `turn-records.ts`) for the dispatcher and
  the control copilot alike; a crashed turn is closed only by the start-up pass (`closeCrashed`),
  never when another turn starts.

## Order of work

`work-continuation` is built after this ADR and before ADR-0046 branch 2b (limits and holds),
which needs it; ADR-0046 branch 2a (the gate and the ledger) may be built alongside. Inside
`work-continuation`: the turn record written field by field and by the dispatch transaction
first; then the continuation at start; then sub-agents, the control copilot and jobs.
