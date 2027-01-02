import { defineEntity } from "./define-entity.js";

/** One agent's turn: from dispatch to its end, every step stored as it happens. */
export const TURN = defineEntity({
	id: "turn",
	name: "Turn (one agent's run from dispatch to its end)",
	store: {
		kind: "collection",
		collection: "agentTurnStats",
		type: "AgentTurnStats",
		statusField: "status",
	},
	states: [
		{
			id: "running",
			meaning: "Dispatched; its steps are being stored as they happen",
		},
		{
			id: "held",
			meaning:
				"Stopped at a model call that a money limit refused; the call was not made, its steps so far are stored, and it names its hold. Nothing of it waits in memory",
			planned: true,
		},
		{ id: "completed", meaning: "Ended normally", stored: "complete" },
		{
			id: "failed",
			meaning:
				"Ended by a limit per turn, the wall-clock timeout, or a third interruption, with the reason recorded",
		},
		{
			id: "interrupted",
			meaning:
				"Cut short by a crash, a deploy or a suspend of the mission, an error thrown inside it, or a model error; to be continued from its stored steps",
			stored: "interrupted",
		},
		{
			id: "continued",
			meaning:
				"Closed: a new turn, which it names, continues it from its stored conversation with the mail it consumed",
			planned: true,
		},
	],
	transitions: [
		{
			from: null,
			event: "dispatched",
			to: "running",
			actors: ["PLT"],
			note: "The turn record, naming the mail it consumes, is written in the same transaction that marks that mail read (`turn.dispatch-recorded`)",
		},
		{
			from: null,
			event: "continues a held or interrupted turn",
			to: "running",
			actors: ["PLT"],
			note: "One transaction closes the old turn as `continued` and creates this one with the old turn's mail and its count of interruptions; it starts from the stored conversation, with a note that it was interrupted and why",
		},
		{
			from: "running",
			event: "ends normally",
			to: "completed",
			actors: ["PLT"],
		},
		{
			from: "running",
			event: "a limit per turn or the timeout",
			to: "failed",
			actors: ["PLT"],
		},
		{
			from: "running",
			event: "a model error, or an error thrown inside it",
			to: "interrupted",
			actors: ["PLT"],
			note: "A model error is continued once its cooldown ends, and the continuation is told the error (ADR-0047)",
		},
		{
			from: "running",
			event: "a money limit refuses a model call",
			to: "held",
			actors: ["PLT"],
			note: "The gate opens the limit's hold, or names the one already open (`limit`)",
		},
		{
			from: "held",
			event: "the hold is lifted",
			to: "continued",
			actors: ["PLT"],
			note: "The limit was raised (`mission.set-spend-cap`, `mission.change-config`, the copilot's cap), or in branch 3 its period rolled over or the provider's credit returned",
		},
		{
			from: "running",
			event: "the daemon crashes, restarts or the mission is suspended",
			to: "interrupted",
			actors: ["PLT"],
			note: "Found at the daemon's next start, before the first dispatch",
		},
		{
			from: "interrupted",
			event:
				"the daemon starts, the next dispatch pass, or a model error's cooldown ends; no limit holds the agent",
			to: "continued",
			actors: ["PLT"],
		},
		{
			from: "interrupted",
			event: "the daemon starts while a money limit holds the agent",
			to: "held",
			actors: ["PLT"],
		},
		{
			from: "interrupted",
			event: "the daemon starts, and the turn is its third interruption",
			to: "failed",
			actors: ["PLT"],
			note: "The operator is told; the mail it consumed is named in the alert. Holds do not count: a hold is not a fault",
		},
	],
	invariants: [
		{
			id: "turn.reconstructible",
			text: "Any turn can be reconstructed from what is stored: the prompt and mental map it started from, every model call, every tool call with its arguments and result, its cost, and how it ended.",
			enforcedBy: [],
		},
		{
			id: "turn.persisted-per-step",
			text: "Each step of a turn (a model answer, a tool result) is stored before the next step starts, so a crash loses at most the step in progress. A sub-agent's steps are stored the same way, whether it runs in a turn or in a background job.",
			enforcedBy: [
				{
					kind: "runtime",
					where:
						"agent-runtime-worker/src/loop.ts: runInnerLoop (onMessage before the next step); agent-runtime-worker/src/tools/sub-agent-hooks.ts: SubAgentHooks (required by Investigate and Research)",
				},
				{ kind: "test" },
			],
		},
		{
			id: "turn.sub-agent-bounded",
			text: "A sub-agent (Investigate, Research) ends within its time, turn and (Investigate) money budget: its last step has no tools and tells it to answer from what it has, and its answer says what it did not finish and why. It is never extended, and never cut off without that last step except by its caller's abort or the backstop above its budget.",
			enforcedBy: [
				{
					kind: "runtime",
					where:
						"agent-runtime-worker/src/loop.ts: windDownReason, runInnerLoop (finalStep)",
				},
				{ kind: "test" },
			],
			decidedBy: "ADR-0039",
		},
		{
			id: "turn.no-silent-loss",
			text: "An unfinished turn (held or interrupted) is continued from its stored steps by a new turn, with the mail it consumed; it is never silently dropped, replayed from the start or kept waiting in memory. A turn interrupted before its first step is given the same mail again. A turn interrupted a third time is closed as failed and the operator is told.",
			enforcedBy: [
				{
					kind: "runtime",
					where:
						"agent-runtime-worker/src/turn-records.ts: nextTurn, continueTurn; agent-runtime-worker/src/agent-stats.ts: closeCrashed; agent-runtime-worker/src/turn-continuation.ts: continuationTask",
				},
				{ kind: "test" },
			],
			decidedBy: "ADR-0047",
		},
		{
			id: "turn.dispatch-recorded",
			text: "A turn's record, naming the mail it consumes, is written in the same transaction that marks that mail read, before the turn's first model call: mail is never read without a turn that holds it.",
			enforcedBy: [
				{
					kind: "runtime",
					where:
						"agent-runtime-worker/src/turn-records.ts: dispatch (one transaction with the mail's read marks)",
				},
				{ kind: "test" },
			],
			decidedBy: "ADR-0047",
		},
		{
			id: "turn.record-incremental",
			text: "The turn record is updated field by field as each step happens (counters added, lists appended), never rewritten whole from the daemon's memory. It holds no money: a turn's cost is its total in `spendTotals`, moved by each call (`llm-call.cost-counted`).",
			enforcedBy: [
				{
					kind: "runtime",
					where:
						"agent-runtime-worker/src/agent-stats-repository.ts: addLlmCall, addToolResult, closeInTransaction",
				},
				{ kind: "test" },
			],
			decidedBy: "ADR-0047",
		},
		{
			id: "turn.sub-agent-continued",
			text: "A sub-agent cut off with its caller (Investigate and its repair step, Research, the image agent) is continued from its own stored steps with the same arguments and what is left of its budgets; the image agent reopens its job folder. What cannot be stored (a browser session, a shell command cut off mid-run) comes back as a lost result, never repeated silently.",
			enforcedBy: [
				{
					kind: "runtime",
					where:
						"agent-runtime-worker/src/tools/sub-agent-resume.ts: resumeFrom, runOrContinue; agent-runtime-worker/src/turn-continuation.ts: finishSubAgents; agent-runtime-worker/src/images/image-job.ts: open",
				},
				{ kind: "test" },
			],
			decidedBy: "ADR-0047",
		},
	],
	notes:
		"Its messages are in `conversationMessages`, one per step (a sub-agent's under its `parentToolUseId`); its model calls are `llm-call`s. The record (`agentTurnStats`) holds the status, the mail consumed, the links between a turn and its continuation and the count of interruptions, how it ended, and what it did (tools, errors, files written, messages sent, links visited, the git commit). The control copilot's turns are kept the same way. Turns closed before ADR-0047 keep the stored status `aborted`: closed, never continued.",
});

/** One call to a model made on a mission's behalf. */
export const LLM_CALL = defineEntity({
	id: "llm-call",
	name: "Model call",
	store: {
		kind: "collection",
		collection: "llmCallLog",
		type: "LlmCallLogEntry",
	},
	states: [
		{
			id: "sent",
			meaning:
				"Its row (payer, model, input) is stored and the request is on its way; a crash leaves it here, visible, with its cost unknown",
			planned: true,
		},
		{
			id: "recorded",
			meaning:
				"Its row (who, model, tokens, cost, time) and its full input and output are stored",
		},
		{
			id: "summarized",
			meaning:
				"Past the retention period: the full input and output are removed, the row is kept",
		},
	],
	transitions: [
		{ from: null, event: "a model is called", to: "recorded", actors: ["PLT"] },
		{
			from: null,
			event: "the gate sends a request",
			to: "sent",
			actors: ["PLT"],
			note: "Written before the request; one row per attempt, so a retry is a new row (ADR-0046)",
		},
		{
			from: "sent",
			event: "the provider answers or the attempt fails",
			to: "recorded",
			actors: ["PLT"],
			note: "The same row is completed, in the same transaction as the totals the call moves; a row already completed is never counted twice",
		},
		{
			from: "recorded",
			event: "the retention period ends",
			to: "summarized",
			actors: ["PLT"],
		},
	],
	invariants: [
		{
			id: "llm-call.recorded",
			text: "Every model call made on a mission's behalf (by an agent, a copilot, a sub-agent, a tool or a job) is recorded with who made it, the model, tokens, cost and time, and its full input and output are kept for the retention period the operator sets. Each attempt is its own row, written before the request is sent and completed after it, failed attempts included.",
			enforcedBy: [
				{
					kind: "runtime",
					where:
						"agent-runtime-worker/src/llm-meter.ts: createLogOnlyMeter (loopModel required); agent-runtime-worker/src/tools/sub-agent-hooks.ts: SubAgentHooks",
				},
				{ kind: "test" },
			],
			decidedBy: "ADR-0017",
			open: "The retention period and where the bodies are kept (MongoDB, the mission's volume, object storage); whether tool results are kept in full. Not yet true for every call: BrowseWeb's calls (Stagehand) are not recorded, and a cost is lost when its write fails; model-call-gate closes both (ADR-0046)",
		},
		{
			id: "llm-call.cost-counted",
			text: "Every recorded call's cost counts against its mission's spend. A sub-agent's calls count as its calling agent's: in a turn, that turn's; in a background job, the job's agent's.",
			enforcedBy: [
				{
					kind: "runtime",
					where:
						"agent-runtime-worker/src/daemon-boot/monitor-tool-servers.ts: createJobSpend; agent-runtime-worker/src/tool-api-server.ts: jobSubAgentHooks",
				},
				{ kind: "test" },
			],
			decidedBy: "ADR-0017",
			open: "Not yet true for every call: BrowseWeb's calls are not counted, uploads' calls are recorded but not counted, and a turn's spend reaches the lifetime totals only at its end, so a crash mid-turn loses it; model-call-gate closes these (ADR-0046: 2a the totals, 2c BrowseWeb)",
		},
		{
			id: "llm-call.through-gate",
			text: "No code calls a model except the gate: it checks the payer's limits before the call and records the call and its cost before returning, and refuses further calls when a cost cannot be recorded. A model call planted anywhere else fails the build.",
			enforcedBy: [],
			decidedBy: "ADR-0046",
		},
		{
			id: "llm-call.payer-named",
			text: "Every call names its payer: the account (a mission, or the operator for the control copilot), the agent, the run (a turn, a job and its queue, an upload), the origin (turn, reflection, sub-agent, tool and which, job, copilot, upload) and the allocation (an objective and a task, `unallocated` when an agent names none, `overhead` for the copilots, reflection and uploads). The definition per situation is in this entity's notes.",
			enforcedBy: [],
			decidedBy: "ADR-0046",
		},
		{
			id: "llm-call.cost-source",
			text: "A call's cost is the one the provider reports; only when none is reported is it estimated from the model's list price, and the record says it was estimated.",
			enforcedBy: [],
			decidedBy: "ADR-0046",
		},
	],
	notes:
		"Who pays, per situation (ADR-0046): an agent's turn: its mission, the agent, the turn, the task it names; reflection: the same turn, `overhead`; a sub-agent or a tool in a turn: the calling agent's turn and allocation; a background job and its tools and sub-agents: the job's author, the job and its queue, the job's or the queue's allocation; the mission copilot: its mission, `mission-copilot`, `overhead`; the control copilot: the operator, `copilot`, `overhead`; processing an uploaded file: the mission, `operator-upload`, `overhead`. Totals are moved by every call in the same transaction as its record, so pruning the log never changes them. The totals (`spendTotals`, ADR-0046) are one document per scope and period: the scopes an agent, a mission, the operator (the control copilot) and a turn, later a job, a queue, an objective and a task; the periods its lifetime, a UTC day and an hour. They are the only place money is kept: a turn's record and `missionStats` (removed in model-call-gate-2a) hold none.",
});

/** A bound on spend or on a turn's work, set by an actor above the one it binds. */
export const LIMIT = defineEntity({
	id: "limit",
	name: "Limit (a bound on spend or on a turn)",
	store: {
		kind: "other",
		where:
			"The limit's value: the mission's configuration (`agents[].limits`, `mission.maxCostUsd`, the mission copilot's limits), the `missions` document's ceiling, the users' copilot caps, and today the review pipelines' own budget files. What it is measured against: today `missionStats` and `agentTurnStats`; from model-call-gate-2a `spendTotals`, under the limit's id. Its holds: `holds` (model-call-gate-2b), its own collection, never in the configuration, which operators and copilots edit and revision. Queues' budgets join the configuration with ADR-0046",
	},
	states: [
		{ id: "within", meaning: "Usage is below the warning threshold" },
		{
			id: "near",
			meaning:
				"Usage has passed the threshold the operator sets (80% by default): shown first in the cockpit",
			planned: true,
		},
		{
			id: "reached",
			meaning:
				"The total under its id is at or above the limit. A money limit holds what it governs once something asks to spend (`agent` state `held-budget`); a limit per turn ends the turn",
		},
	],
	transitions: [
		{
			from: "within",
			event: "usage passes the threshold",
			to: "near",
			actors: ["PLT"],
		},
		{
			from: "near",
			event: "usage reaches the limit",
			to: "reached",
			actors: ["PLT"],
		},
		{
			from: "within",
			event: "usage reaches the limit",
			to: "reached",
			actors: ["PLT"],
		},
		{
			from: "reached",
			event: "the limit is raised above the usage",
			to: "within",
			actors: ["OP", "CC", "MC"],
			note: "Never above the limit above it: a mission's cap below its ceiling, an agent's cap within the mission's",
		},
	],
	invariants: [
		{
			id: "limit.one-evaluation",
			text: "One evaluation decides every limit, for the gate before each model call and for every figure the cockpit and the copilots show: the figure shown is the figure enforced.",
			enforcedBy: [],
			decidedBy: "ADR-0046",
		},
		{
			id: "limit.kinds",
			text: "The limits are: per turn (model calls, cost), an agent's lifetime cost, a mission's cap under its ceiling, the control copilot's cap per operator, a review queue's budget per day and per item, and later an objective's or a task's budget per period. Each is set by the actor above the one it binds; a queue's budget only by the operator.",
			enforcedBy: [],
			decidedBy: "ADR-0046",
		},
		{
			id: "limit.stable-id",
			text: "Each limit has a stable id (account, scope, period: `mission:<id> / agent:<id> / lifetime`, `operator:<user> / copilot / lifetime`, `mission:<id> / queue:<id> / <day>`), the same id as the total it is measured against and as its holds, and keeps it when limits move to another home.",
			enforcedBy: [],
			decidedBy: "ADR-0046",
		},
		{
			id: "limit.hold-lifecycle",
			text: "A hold records one episode of a reached money limit that stopped something: at most one is open per limit, it names the limit, its value and the spend, and when it began. The gate opens it when it refuses a call or a dispatch; it reaches the operator once; what it stopped (turns, jobs, the copilot's messages) names it. It is lifted only when the limit no longer is reached: raised, or in branch 3 its period rolled over or the provider's credit returned, never by a switch that leaves the limit reached. The gate checks right after every change of a limit and every minute, records who lifted it and when, and what it stopped is continued. Lifted holds are kept as history for the mission's lifetime.",
			enforcedBy: [],
			decidedBy: "ADR-0046",
		},
	],
	notes:
		"Soft limits (warn at a number of calls, a context size, tool errors, empty turns) never stop anything: they raise alerts. Two limits reached at once are two holds: what is stopped names the first found, and when it lifts the check finds the second. Not a hold: an operator's pause (`active: false`), and a failure to record spend: while the database cannot be written nothing runs, and the one cost that could not be written goes to the daemon's log and becomes an anomaly once it can.",
});

export const MESSAGE = defineEntity({
	id: "message",
	name: "Message",
	store: { kind: "collection", collection: "mailbox", type: "MailboxMessage" },
	states: [
		{ id: "unread", meaning: "Not yet read by a recipient" },
		{ id: "read", meaning: "Read" },
	],
	transitions: [
		{
			from: null,
			event: "send",
			to: "unread",
			actors: ["OP", "MC", "AG", "PLT"],
			note: "PLT: alerts and audits",
		},
		{
			from: "unread",
			event: "read by the recipient",
			to: "read",
			actors: ["AG", "MC"],
		},
	],
	invariants: [
		{
			id: "message.wakes",
			text: "A message wakes its recipient. Mail read at a dispatch is named by the turn that read it, and a continuation of that turn carries it, so a crash or a hold never loses a message a turn had not finished handling.",
			enforcedBy: [],
		},
	],
	notes: "Read or unread per recipient.",
});

/** A script an agent runs in the background, as itself. */
export const JOB = defineEntity({
	id: "job",
	name: "Background job",
	store: {
		kind: "other",
		where:
			"Files under `shared/jobs/`; the daemon's private record is authoritative",
	},
	states: [
		{ id: "pending", meaning: "Submitted, not started" },
		{ id: "running", meaning: "Running as its author" },
		{
			id: "held",
			meaning:
				"Stopped cleanly when the Tool API answered that a money limit holds its author; it names the hold and is neither restarted nor duplicated by a schedule while held (ADR-0047)",
			planned: true,
		},
		{ id: "done", meaning: "Finished" },
		{ id: "failed", meaning: "Finished with an error, or lost" },
		{ id: "cancelled", meaning: "Stopped on request while running" },
	],
	transitions: [
		{
			from: null,
			event: "submit",
			to: "pending",
			actors: ["AG", "PLT"],
			note: "PLT: a job schedule",
		},
		{
			from: "pending",
			event: "started, as its author",
			to: "running",
			actors: ["PLT"],
		},
		{
			from: "running",
			event: "finished",
			to: "done",
			actors: ["PLT"],
			note: "The author is told",
		},
		{
			from: "running",
			event: "finished with an error",
			to: "failed",
			actors: ["PLT"],
			note: "The author is told",
		},
		{
			from: "running",
			event: "daemon restarted, job lost",
			to: "failed",
			actors: ["PLT"],
			note: "A job still running after the restart stays `running`",
		},
		{
			from: "running",
			event: "a money limit refuses one of its model calls",
			to: "held",
			actors: ["PLT"],
			note: "The Tool API answers `held` and the daemon records the job held, with its hold, in its own record and the status file; the script stops cleanly",
		},
		{
			from: "held",
			event: "the hold is lifted",
			to: "running",
			actors: ["PLT"],
			note: "Restarted, same script, author and id. A sub-agent it called is continued from its stored steps, found by the call id the script gives each Tool API call, only within the job's agent and mission",
		},
		{
			from: "running",
			event: "cancel",
			to: "cancelled",
			actors: ["MC"],
			note: "The operator is told",
		},
		{
			from: null,
			event: "restart a failed or cancelled job, as a new job",
			to: "pending",
			actors: ["MC"],
			note: "Same script and author as the original",
		},
	],
	invariants: [
		{
			id: "job.as-author",
			text: "A job runs as its author, with no secrets, whether its author submitted it or scheduled it; a job schedule names only its author.",
			enforcedBy: [],
			decidedBy: "ADR-0033",
		},
		{
			id: "job.held-continues",
			text: "A job that a hold stops waits as `held` and is restarted once when the hold lifts; a schedule that fires meanwhile starts no second copy. A sub-agent it had called is continued from its stored steps, never run again from the start.",
			enforcedBy: [],
			decidedBy: "ADR-0047",
		},
	],
});
