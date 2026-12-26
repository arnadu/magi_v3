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
		{ id: "completed", meaning: "Ended normally", stored: "complete" },
		{
			id: "failed",
			meaning:
				"Ended on a model error, a limit or the wall-clock timeout, with the reason recorded",
		},
		{
			id: "interrupted",
			meaning: "Cut short by a crash or a restart of the daemon",
			stored: "aborted",
		},
	],
	transitions: [
		{ from: null, event: "dispatched", to: "running", actors: ["PLT"] },
		{
			from: "running",
			event: "ends normally",
			to: "completed",
			actors: ["PLT"],
		},
		{
			from: "running",
			event: "a model error, a limit or the timeout",
			to: "failed",
			actors: ["PLT"],
		},
		{
			from: "running",
			event: "the daemon crashes or restarts",
			to: "interrupted",
			actors: ["PLT"],
			note: "What happens next is an open decision (`turn.no-silent-loss`)",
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
			text: "An interrupted turn is either resumed from its last stored step or closed with a recorded reason; it is never silently dropped or replayed from the start.",
			enforcedBy: [],
			open: "Resume from the last stored step (needs tools that are safe to repeat), or close the turn and start a new one",
		},
	],
	notes:
		"Its messages are in `conversationMessages`, one per step; its model calls are `llm-call`s.",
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
			from: "recorded",
			event: "the retention period ends",
			to: "summarized",
			actors: ["PLT"],
		},
	],
	invariants: [
		{
			id: "llm-call.recorded",
			text: "Every model call made on a mission's behalf (by an agent, a copilot, a sub-agent, a tool or a job) is recorded with who made it, the model, tokens, cost and time, and its full input and output are kept for the retention period the operator sets.",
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
			open: "Not yet true for every call: BrowseWeb's calls are not counted, uploads' calls are recorded but not counted, and a turn's spend reaches the lifetime totals only at its end, so a crash mid-turn loses it; model-call-gate closes these (ADR-0046)",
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
		"Who pays, per situation (ADR-0046): an agent's turn: its mission, the agent, the turn, the task it names; reflection: the same turn, `overhead`; a sub-agent or a tool in a turn: the calling agent's turn and allocation; a background job and its tools and sub-agents: the job's author, the job and its queue, the job's or the queue's allocation; the mission copilot: its mission, `mission-copilot`, `overhead`; the control copilot: the operator, `copilot`, `overhead`; processing an uploaded file: the mission, `operator-upload`, `overhead`. Totals are moved by every call in the same write as its record, so pruning the log never changes them.",
});

/** A bound on spend or on a turn's work, set by an actor above the one it binds. */
export const LIMIT = defineEntity({
	id: "limit",
	name: "Limit (a bound on spend or on a turn)",
	store: {
		kind: "other",
		where:
			"The mission's configuration (`agents[].limits`, `mission.maxCostUsd`, the mission copilot's limits), the `missions` document's ceiling, the users' copilot caps, and today the review pipelines' own budget files; the totals it is measured against are `missionStats` and `agentTurnStats`. ADR-0046 adds the totals `spendTotals`, the record of holds `holds`, and queues' budgets in the mission's configuration",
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
				"A money limit holds its payer (`agent` state `held-budget`); a limit per turn ends the turn",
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
	],
	notes:
		"Soft limits (warn at a number of calls, a context size, tool errors, empty turns) never stop anything: they raise alerts.",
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
			text: "A message wakes its recipient.",
			enforcedBy: [],
		},
	],
	notes: "Read or unread per recipient.",
});
