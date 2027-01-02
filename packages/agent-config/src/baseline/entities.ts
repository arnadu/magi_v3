import { defineEntity } from "./define-entity.js";
import { LIMIT, LLM_CALL, MESSAGE, TURN } from "./entities-record.js";
import { RESOURCE_ENTITIES } from "./entities-resources.js";

const mission = defineEntity({
	id: "mission",
	name: "Mission",
	store: {
		kind: "collection",
		collection: "missions",
		type: "MissionDoc",
		statusField: "status",
	},
	states: [
		{
			id: "draft",
			meaning: "An editable configuration; nothing runs, nothing is spent",
		},
		{ id: "provisioning", meaning: "Its machine is being created" },
		{
			id: "running",
			meaning: "Its machine runs; agents are dispatched within the spend cap",
		},
		{
			id: "suspended",
			meaning:
				"Its machine is stopped on request and stays stopped until resumed: no schedule, message or job starts it. Its work, mail and schedules are kept",
		},
		{
			id: "error",
			meaning:
				"Something failed or the machine stopped without a suspend; the reason is recorded",
		},
		{
			id: "archived",
			meaning: "Ended: no costs, results readable",
			planned: true,
		},
	],
	transitions: [
		{ from: null, event: "create a draft", to: "draft", actors: ["OP", "CC"] },
		{
			from: null,
			event: "create from a template, launching at once",
			to: "provisioning",
			actors: ["OP", "CC"],
		},
		{
			from: "draft",
			event: "launch",
			to: "provisioning",
			actors: ["OP", "CC"],
		},
		{
			from: "provisioning",
			event: "machine started",
			to: "running",
			actors: ["PLT"],
		},
		{
			from: "provisioning",
			event: "provisioning failed",
			to: "error",
			actors: ["PLT"],
		},
		{
			from: "running",
			event: "suspend",
			to: "suspended",
			actors: ["OP", "CC"],
		},
		{ from: "suspended", event: "resume", to: "running", actors: ["OP", "CC"] },
		{
			from: "running",
			event: "temporary upgrade, or its revert",
			to: "running",
			actors: ["MC", "PLT"],
			note: "Machine replaced",
		},
		{
			from: "running",
			event:
				"the machine stopped or disappeared without a suspend (crash, out of memory, provider)",
			to: "error",
			actors: ["PLT"],
			note: "With the reason; the operator is told",
		},
		{
			from: "suspended",
			event: "the machine is found running",
			to: "running",
			actors: ["PLT"],
		},
		{
			from: "running",
			event:
				"upgrade or revert failed and the default machine could not be restored",
			to: "error",
			actors: ["PLT"],
		},
		{
			from: "error",
			event: "resume on the default machine and the existing volume",
			to: "running",
			actors: ["OP", "CC"],
			note: "CC on its own, within its recovery budget",
		},
		{
			from: "suspended",
			event: "archive",
			to: "archived",
			actors: ["OP"],
			note: "Planned",
		},
	],
	invariants: [
		{
			id: "mission.capped",
			text: "A mission never runs without a spend cap, and the cap is never above its ceiling.",
			enforcedBy: [],
			decidedBy: "ADR-0034",
		},
		{
			id: "mission.suspend-holds",
			text: "A suspended mission stays stopped until the operator resumes it, or the control copilot does with the operator's confirmation: no schedule, message or job starts it, and it costs nothing but its storage. A schedule that falls due meanwhile waits; at the resume each one runs once, then on its usual times, and the resume says what fell due.",
			enforcedBy: [{ kind: "test" }],
			decidedBy: "ADR-0042",
		},
		{
			id: "mission.way-out",
			text: "Whatever state a mission is in, the operator can get it out of that state from the cockpit: no state is a dead end.",
			enforcedBy: [],
		},
		{
			id: "mission.work-kept",
			text: "A mission's volume (its work) survives every transition. Missions are not deleted: suspend is the end state until archive exists (decision D-6); archive will stop all costs and keep the results readable.",
			enforcedBy: [],
		},
		{
			id: "mission.status-follows-machine",
			text: "The status the cockpit shows is the machine's real state: when a machine stops or fails on its own, the platform notices on a timer and updates the status (`mission.reconcile`). Looking at a mission never changes it.",
			enforcedBy: [],
		},
	],
	notes:
		"A draft is a mission in state `draft`, until editable templates replace drafts: a mission will then start at `provisioning`. Budget pause is not a mission state: the mission keeps running and dispatches nothing until the cap is raised above the spend (see `mission.set-spend-cap`).",
});

const agent = defineEntity({
	id: "agent",
	name: "Agent (within a mission), and the copilots",
	store: {
		kind: "other",
		where:
			"The mission's configuration (`agents`, the roster; a paused agent is `active: false` there) and the daemon's dispatch state",
	},
	states: [
		{
			id: "idle",
			meaning: "No turn running; dispatched when it has unread mail",
		},
		{ id: "running", meaning: "A turn is running" },
		{
			id: "paused",
			meaning:
				"Switched off (`active: false` in the mission's configuration, the same switch whether set by a pause or a config save): never dispatched until resumed",
		},
		{
			id: "cooling-down",
			meaning:
				"Its last turn ended on a model error; not dispatched until the cooldown ends",
		},
		{
			id: "held-budget",
			meaning:
				"A money limit that governs it is reached (its lifetime cap, the mission's cap; with ADR-0046 also a queue's budget, later an objective's or a task's) and something of it asked to spend: not dispatched, its mail stays unread, and a running turn stops at the refused call as `held` (`turn`), until the limit is raised. The hold is recorded in `holds` (`limit.hold-lifecycle`)",
		},
		{
			id: "held-provider",
			meaning:
				"The model provider refused a call for lack of credit: no call to that provider is made, for any agent of any mission, until its credit returns (ADR-0046)",
			planned: true,
		},
	],
	transitions: [
		{
			from: "idle",
			event: "dispatched: unread mail, within budget",
			to: "running",
			actors: ["PLT"],
		},
		{ from: "running", event: "turn ends", to: "idle", actors: ["PLT"] },
		{
			from: "running",
			event: "turn ends on a model error",
			to: "cooling-down",
			actors: ["PLT"],
		},
		{
			from: "cooling-down",
			event: "cooldown ends",
			to: "idle",
			actors: ["PLT"],
			note: "Dispatched again without new mail if mail is still unread",
		},
		{
			from: "idle",
			event: "a money limit that governs it is reached",
			to: "held-budget",
			actors: ["PLT"],
		},
		{
			from: "running",
			event: "a money limit refuses a model call",
			to: "held-budget",
			actors: ["PLT"],
			note: "The call is not made; the turn is stored as `held` and nothing waits in memory (ADR-0047)",
		},
		{
			from: "held-budget",
			event: "the limit is raised above the spend",
			to: "idle",
			actors: ["OP", "CC", "MC"],
			note: "Through `mission.set-spend-cap` or `mission.change-config`; a held turn is continued by a new turn from its stored steps, and the agent is running again",
		},
		{
			from: "running",
			event: "the provider refuses a call for lack of credit",
			to: "held-provider",
			actors: ["PLT"],
			note: "One platform-wide hold for that provider; idle agents are held at their next call",
		},
		{
			from: "held-provider",
			event: "the provider's credit returns",
			to: "idle",
			actors: ["OP", "PLT"],
			note: "Lifted by the operator, or by the platform when a check of the provider's credit shows it available",
		},
		{
			from: "idle",
			event: "pause",
			to: "paused",
			actors: ["OP", "CC", "MC"],
		},
		{
			from: "running",
			event: "pause",
			to: "paused",
			actors: ["OP", "CC", "MC"],
			note: "The running turn finishes; no next turn",
		},
		{
			from: "paused",
			event: "resume",
			to: "idle",
			actors: ["OP", "CC", "MC"],
		},
	],
	invariants: [
		{
			id: "agent.one-turn",
			text: "An agent runs at most one turn at a time.",
			enforcedBy: [],
		},
		{
			id: "agent.turn-ends",
			text: "Every turn ends, within the agent's limits and a wall-clock timeout. A held turn is not running: it ends as `held`, and its continuation is a turn with its own timeout.",
			enforcedBy: [],
		},
		{
			id: "agent.within-budget",
			text: "No model call is made once a money limit that governs it is reached: the agent's lifetime cap, the mission's cap, a queue's budget, later an objective's or a task's. A limit per turn ends the turn instead (one last call without tools, then the turn closes with its reason).",
			enforcedBy: [],
			decidedBy: "ADR-0046",
		},
		{
			id: "agent.hold-surfaces",
			text: "Every hold is recorded with its reason (the limit, its value and the spend) and when it began, and reaches the operator once, with what lifts it, however many calls it refuses; the cockpit tells a held agent from one the operator paused, and shows the hold lifted.",
			enforcedBy: [],
			decidedBy: "ADR-0046",
		},
		{
			id: "agent.spend-limit",
			text: "Everything done on an agent's behalf (its turns, its background jobs and their sub-agents) is charged to that agent's lifetime cost, and all of it stops while that cost is over the agent's cap: no turn or job starts and no job's model call is made until the cap is raised.",
			enforcedBy: [{ kind: "test" }],
		},
		{
			id: "agent.pause-holds",
			text: "A pause holds until someone resumes the agent, across any restart of the mission (resume, upgrade, crash).",
			enforcedBy: [{ kind: "test" }],
		},
		{
			id: "agent.no-teammate-control",
			text: "Agents never act on a teammate. A supervisor agent works with the agents it oversees through the mailbox only.",
			enforcedBy: [],
		},
	],
	notes:
		"The agent loop is the operations `agent.dispatch`, `agent.turn` and `agent.reflect`. A turn's work is the agent's tool calls, each an operation of its own. The copilots are agents with privileged access; the control copilot belongs to no mission, runs on the control plane and is stored there. Both copilots' turns are recorded, held and continued like any agent's (ADR-0047): a message to a held copilot waits, never dropped.",
});

const schedule = defineEntity({
	id: "schedule",
	name: "Schedule",
	store: {
		kind: "collection",
		collection: "scheduledMessages",
		type: "ScheduledMessageDoc",
		statusField: "status",
	},
	states: [
		{ id: "pending", meaning: "Waiting for its next occurrence" },
		{ id: "delivering", meaning: "Claimed for delivery" },
		{ id: "delivered", meaning: "A one-off, delivered" },
		{ id: "failed", meaning: "Retries exhausted; the operator was told" },
		{ id: "cancelled", meaning: "Stopped on request" },
	],
	transitions: [
		{
			from: null,
			event: "create",
			to: "pending",
			actors: ["OP", "CC", "MC", "AG"],
			note: "OP in the cockpit, or through CC",
		},
		{ from: "pending", event: "falls due", to: "delivering", actors: ["PLT"] },
		{
			from: "delivering",
			event: "delivered, one-off",
			to: "delivered",
			actors: ["PLT"],
		},
		{
			from: "delivering",
			event: "delivered, recurring",
			to: "pending",
			actors: ["PLT"],
			note: "Next occurrence",
		},
		{
			from: "delivering",
			event: "delivery failed, retries left",
			to: "pending",
			actors: ["PLT"],
		},
		{
			from: "delivering",
			event: "retries exhausted",
			to: "failed",
			actors: ["PLT"],
			note: "The operator is told",
		},
		{
			from: "pending",
			event: "cancel",
			to: "cancelled",
			actors: ["OP", "CC", "MC", "AG"],
			note: "AG: its own schedules only",
		},
	],
	invariants: [
		{
			id: "schedule.min-interval",
			text: "A recurring schedule fires at most every 5 minutes, whoever creates it.",
			enforcedBy: [],
		},
		{
			id: "schedule.roster",
			text: "Recipients are on the mission's roster.",
			enforcedBy: [],
		},
	],
	notes: "Either a message to agents or a job to run, one-off or recurring.",
});

const pendingAction = defineEntity({
	id: "pending-action",
	name: "Pending action (a copilot's proposal)",
	store: {
		kind: "collection",
		collection: "copilotPendingActions",
		type: "PendingAction",
	},
	states: [
		{ id: "proposed", meaning: "Waiting for the operator" },
		{ id: "executed", meaning: "Confirmed and carried out" },
		{ id: "failed", meaning: "Confirmed; carrying it out failed" },
		{ id: "dismissed", meaning: "Refused by the operator" },
	],
	transitions: [
		{
			from: null,
			event: "propose",
			to: "proposed",
			actors: ["CC", "MC"],
			note: "MC: issues and resource requests",
		},
		{
			from: "proposed",
			event: "confirm",
			to: "executed",
			actors: ["OP"],
			note: "The proposer is told",
		},
		{
			from: "proposed",
			event: "confirm, execution fails",
			to: "failed",
			actors: ["OP"],
			note: "The proposer is told",
		},
		{
			from: "proposed",
			event: "dismiss",
			to: "dismissed",
			actors: ["OP"],
			note: "The proposer is told",
		},
	],
	invariants: [],
});

const job = defineEntity({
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

const objective = defineEntity({
	id: "objective",
	name: "Objective",
	store: {
		kind: "collection",
		collection: "objectivesGoals",
		type: "GoalsFile",
	},
	states: [
		{ id: "proposed", meaning: "Suggested, not yet adopted" },
		{ id: "active", meaning: "Being worked on" },
		{ id: "achieved", meaning: "Met" },
		{ id: "abandoned", meaning: "Dropped" },
	],
	transitions: [],
	invariants: [
		{
			id: "objective.well-formed",
			text: "Objectives and their tasks form one tree (no duplicate ids, unknown parents or cycles), and each is changed only by those entitled to: the objective tree by the copilots; a task by its assignee, its creator, the objective's owner or the mission copilot.",
			enforcedBy: [],
		},
	],
	notes:
		"The objective tree is edited by CC and MC. Its transitions are not yet specified.",
});

const task = defineEntity({
	id: "task",
	name: "Task",
	store: {
		kind: "collection",
		collection: "objectivesEvents",
		type: "TaskEvent",
	},
	states: [
		{ id: "open", meaning: "Not started" },
		{ id: "in-progress", meaning: "Being worked on" },
		{ id: "blocked", meaning: "Waiting on something" },
		{ id: "completed", meaning: "Done" },
		{ id: "deferred", meaning: "Postponed" },
		{ id: "cancelled", meaning: "Dropped" },
	],
	transitions: [],
	invariants: [
		{
			id: "task.done-checked",
			text: "A task with a finish line is completed only when it is met: its check script, run as the agent completing it, passes; or, without a check, the completion note says how. Only the operator or the mission copilot may complete it otherwise, and the reason is recorded.",
			enforcedBy: [
				{
					kind: "runtime",
					where:
						"agent-runtime-worker/src/objectives/work-order.ts: completionNote, runCheck (called by UpdateTask)",
				},
				{ kind: "test" },
			],
			decidedBy: "ADR-0038",
		},
		{
			id: "task.terms-guarded",
			text: "A task's finish line, check and required skills are set by whoever assigned it (its creator, its objective's owner or the mission copilot), never by an assignee alone; its check script and required skills come only from the team and platform skills, which agents cannot write, and the assignee must have each required skill.",
			enforcedBy: [
				{
					kind: "runtime",
					where:
						"agent-runtime-worker/src/objectives/work-order.ts: termsChangeDenied, requiredSkillsError; agent-runtime-worker/src/agent-runner-work-orders.ts: resolveCheckScript",
				},
				{ kind: "test" },
			],
			decidedBy: "ADR-0038",
		},
	],
	notes:
		"A piece of work under an objective, with an assignee and a status; agents create and update tasks with their objectives tools. A task may be a work order (ADR-0038): instructions, a finish line (`doneWhen`, optionally checked by a script), and the skills it must follow, all shown to the assignee every turn. `objective.well-formed` covers who may change it. Its transitions are not yet specified.",
});

/** What actors work with, each one's states, and the transitions the product intends. */
export const ENTITIES = [
	mission,
	agent,
	schedule,
	pendingAction,
	job,
	objective,
	task,
	MESSAGE,
	TURN,
	LLM_CALL,
	LIMIT,
	...RESOURCE_ENTITIES,
] as const;

export type EntityId = (typeof ENTITIES)[number]["id"];
