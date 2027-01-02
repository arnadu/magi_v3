/**
 * Characterization tests for runAgent's turn handling, written before
 * decomposing it (code-quality plan, step 2). The LLM loop is mocked; the
 * tools, mailbox tool, mental map and prompt code are real. They pin what a
 * turn does around the loop: tool filtering, the supervisor fallback, how a
 * hard limit and a crash finalize the turn, and the unreadable-history
 * recovery.
 */
import type { TeamConfig } from "@magi/agent-config";
import type { AssistantMessage, Message } from "@mariozechner/pi-ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

const loopCalls: Array<Record<string, unknown>> = [];
let loopImpl: (cfg: Record<string, unknown>) => Promise<unknown> =
	async () => ({
		messages: [],
		turnCount: 0,
	});

vi.mock("../src/loop.js", () => ({
	runInnerLoop: vi.fn(async (cfg: Record<string, unknown>) => {
		loopCalls.push(cfg);
		return loopImpl(cfg);
	}),
}));
vi.mock("../src/tools/browse-web.js", () => ({
	tryCreateBrowseWebTool: () => null,
}));
vi.mock("../src/tools/search-web.js", () => ({
	tryCreateSearchWebTool: () => null,
}));

const { runAgent } = await import("../src/agent-runner.js");
const { LimitExceededError } = await import("../src/limits.js");
const { turnStop } = await import("../src/turn-stop.js");

type Tool = {
	name: string;
	execute: (id: string, args: unknown) => Promise<unknown>;
};

function assistant(
	text: string,
	extra: Partial<AssistantMessage> = {},
): AssistantMessage {
	return {
		role: "assistant",
		content: [{ type: "text", text }],
		stopReason: "stop",
		usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 },
		...extra,
	} as AssistantMessage;
}

function harness(
	opts: {
		agent?: Record<string, unknown>;
		history?: Array<{ turnNumber: number; message: Message }>;
		additionalTools?: Tool[];
	} = {},
) {
	const appended: Array<Record<string, unknown>> = [];
	const posts: Array<{ to: string[]; subject: string; body: string }> = [];
	const endTurns: string[] = [];
	const compacts: number[] = [];
	let history = opts.history ?? [];
	const teamConfig = {
		mission: { id: "m1", name: "M" },
		agents: [
			{
				id: "a1",
				role: "worker",
				systemPrompt: "You work.",
				initialMentalMap: "<h1>Map</h1>",
				...opts.agent,
			},
		],
	} as unknown as TeamConfig;
	const ctx = {
		model: { id: "test-model", contextWindow: 200_000 },
		teamConfig,
		identity: { workdir: "/tmp/w", sharedDir: "/tmp/s", linuxUser: "magi-w1" },
		conversationRepo: {
			load: async () => history,
			loadMostRecentMentalMap: async () => null,
			lastTurnNumber: async () =>
				[...history, ...appended].reduce(
					(max, d) => Math.max(max, (d as { turnNumber: number }).turnNumber),
					-1,
				),
			append: async (
				_a: string,
				_m: string,
				docs: Array<Record<string, unknown>>,
			) => {
				appended.push(...docs);
			},
			compact: async (_a: string, _m: string, keepFrom: number) => {
				compacts.push(keepFrom);
				history = [];
			},
		},
		mailboxRepo: {
			post: async (msg: { to: string[]; subject: string; body: string }) => {
				posts.push(msg);
				return { ...msg, id: "x", timestamp: new Date(), readBy: [] };
			},
		},
		statsCollector: {
			startTurn: async () => {},
			noteReflection: async () => {},
			endTurn: async (
				_agent: string,
				close: { status: string; endedBy: { kind: string } },
			) => {
				endTurns.push(`${close.status}:${close.endedBy.kind}`);
				return null;
			},
			readTurn: async () => null,
			readLifetime: async () => null,
			recordToolResult: async () => {},
			recordLlmCall: async () => {},
		},
		additionalTools: opts.additionalTools,
	};
	return { ctx, appended, posts, endTurns, compacts };
}

const fromSupervisor = [
	{
		id: "mm1",
		missionId: "m1",
		from: "user",
		to: ["a1"],
		subject: "Do it",
		body: "Please do it.",
		timestamp: new Date(),
		readBy: [],
	},
];

/** The turn the dispatcher would start: the next number above the history. */
function turnOf(mail: typeof fromSupervisor | never[], turnNumber = 1) {
	return { turnNumber, mail };
}

beforeEach(() => {
	loopCalls.length = 0;
	loopImpl = async () => ({ messages: [], turnCount: 0 });
});

describe("runAgent tools", () => {
	it("drops disabled tools and appends additional tools unfiltered", async () => {
		const extra: Tool = { name: "ExtraTool", execute: async () => ({}) };
		const h = harness({
			agent: { disabledTools: ["FetchUrl", "ExtraTool"] },
			additionalTools: [extra],
		});
		await runAgent("a1", turnOf([]), h.ctx as never);
		const names = (loopCalls[0].tools as Tool[]).map((t) => t.name);
		expect(names).not.toContain("FetchUrl");
		expect(names).toContain("ExtraTool");
		expect(names).toContain("PostMessage");
	});
});

describe("runAgent supervisor fallback", () => {
	it("replies to the supervisor with the last text when the agent never posted", async () => {
		const h = harness();
		loopImpl = async (cfg) => {
			const msg = assistant("All done.");
			await (cfg.onMessage as (m: Message, all: Message[]) => Promise<void>)(
				msg,
				[msg],
			);
			return { messages: [msg], turnCount: 1 };
		};
		await runAgent("a1", turnOf(fromSupervisor), h.ctx as never);
		expect(h.posts).toEqual([
			expect.objectContaining({
				to: ["user"],
				subject: "Re: Do it",
				body: "All done.",
			}),
		]);
	});

	it("does not reply when the agent posted to its supervisor itself", async () => {
		const h = harness();
		loopImpl = async (cfg) => {
			const post = (cfg.tools as Tool[]).find((t) => t.name === "PostMessage");
			await post?.execute("t1", {
				to: ["user"],
				subject: "Report",
				body: "Here.",
			});
			return { messages: [assistant("Sent.")], turnCount: 2 };
		};
		await runAgent("a1", turnOf(fromSupervisor), h.ctx as never);
		expect(h.posts.map((p) => p.subject)).toEqual(["Report"]);
	});

	it("does not reply to a message that did not come from the supervisor", async () => {
		const h = harness();
		loopImpl = async () => ({ messages: [assistant("ok")], turnCount: 1 });
		await runAgent(
			"a1",
			turnOf([{ ...fromSupervisor[0], from: "peer" }]),
			h.ctx as never,
		);
		expect(h.posts).toEqual([]);
	});
});

describe("runAgent turn finalization", () => {
	it("a hard limit ends the turn as failed, with the limit, without throwing", async () => {
		const h = harness();
		loopImpl = async () => {
			throw new LimitExceededError({
				rule: {
					id: "r",
					metric: "turnCostUsd",
					threshold: 1,
					label: "cost",
					severity: "hard",
				},
				value: 2,
			} as never);
		};
		await expect(
			runAgent("a1", turnOf([]), h.ctx as never),
		).resolves.toBeUndefined();
		expect(h.endTurns).toEqual(["failed:limit"]);
	});

	it("any other error closes the turn as interrupted, to be continued, then propagates", async () => {
		const h = harness();
		loopImpl = async () => {
			throw new Error("boom");
		};
		await expect(runAgent("a1", turnOf([]), h.ctx as never)).rejects.toThrow(
			"boom",
		);
		expect(h.endTurns).toEqual(["interrupted:thrown"]);
	});

	it("a last call cut short by the loop's own deadline is a model error, to be continued", async () => {
		const h = harness();
		loopImpl = async () => ({
			messages: [assistant("", { stopReason: "aborted" })],
			turnCount: 1,
		});
		await runAgent("a1", turnOf([]), h.ctx as never);
		expect(h.endTurns).toEqual(["interrupted:model-error"]);
	});

	it("a provider error that ends the turn is a model error, to be continued", async () => {
		const h = harness();
		loopImpl = async () => ({
			messages: [
				assistant("", { stopReason: "error", errorMessage: "502 upstream" }),
			],
			turnCount: 1,
		});
		await runAgent("a1", turnOf([]), h.ctx as never);
		expect(h.endTurns).toEqual(["interrupted:model-error"]);
	});

	it("a shutdown is an interruption; a deliberate stop on the signal is a failure", async () => {
		const shut = harness();
		const off = new AbortController();
		off.abort();
		loopImpl = async () => ({ messages: [], turnCount: 0 });
		await runAgent("a1", turnOf([]), shut.ctx as never, off.signal);
		expect(shut.endTurns).toEqual(["interrupted:shutdown"]);

		const timed = harness();
		const late = new AbortController();
		late.abort(turnStop("timeout", "past 4 h"));
		await runAgent("a1", turnOf([]), timed.ctx as never, late.signal);
		expect(timed.endTurns).toEqual(["failed:timeout"]);
	});
});

describe("runAgent conversation recovery", () => {
	const structureError = assistant("", {
		stopReason: "error",
		errorMessage:
			"messages.3.content.0: unexpected `tool_use_id` found in tool_result",
	});

	const earlier = (turnNumber: number) => ({
		history: [
			{
				turnNumber,
				message: {
					role: "user",
					content: "earlier",
					timestamp: 0,
				} as Message,
			},
		],
	});

	it("compacts the history on a structure error at the first call, and ends the turn to be continued", async () => {
		const h = harness(earlier(4));
		loopImpl = async () => ({ messages: [structureError], turnCount: 1 });
		await runAgent("a1", turnOf([], 5), h.ctx as never);
		expect(loopCalls).toHaveLength(1);
		// The recovery summary lands above the turn (6), and everything below it,
		// the failed attempt included, is compacted.
		expect(h.compacts).toEqual([6]);
		expect(h.endTurns).toEqual(["interrupted:history-unreadable"]);
	});

	it("does not report an interrupted turn to the supervisor: its continuation answers", async () => {
		const h = harness(earlier(2));
		loopImpl = async () => ({ messages: [structureError], turnCount: 1 });
		await runAgent("a1", turnOf(fromSupervisor, 3), h.ctx as never);
		expect(h.posts).toEqual([]);
	});

	it("does not compact on the agent's very first turn", async () => {
		const h = harness();
		loopImpl = async () => ({ messages: [structureError], turnCount: 1 });
		await runAgent("a1", turnOf([]), h.ctx as never);
		expect(loopCalls).toHaveLength(1);
		expect(h.compacts).toEqual([]);
	});

	it("does not compact when tools already ran (the error came from this session)", async () => {
		const h = harness({
			history: [
				{
					turnNumber: 0,
					message: { role: "user", content: "x", timestamp: 0 } as Message,
				},
			],
		});
		loopImpl = async () => ({ messages: [structureError], turnCount: 2 });
		await runAgent("a1", turnOf([]), h.ctx as never);
		expect(loopCalls).toHaveLength(1);
	});
});

describe("runAgent reflection numbering", () => {
	it("writes the summary at the dispatched turn and compacts everything below it", async () => {
		const h = harness({
			history: [
				{
					turnNumber: 4,
					message: assistant("long session", {
						usage: {
							input: 190_000,
							output: 5,
							cacheRead: 0,
							cacheWrite: 0,
						} as AssistantMessage["usage"],
					}),
				},
			],
		});
		let reflected = false;
		const noteReflection = vi.fn(async () => {});
		(h.ctx.statsCollector as Record<string, unknown>).noteReflection =
			noteReflection;
		loopImpl = async () => {
			if (!reflected) {
				reflected = true;
				return { messages: [assistant("The summary.")], turnCount: 1 };
			}
			return { messages: [assistant("ok")], turnCount: 1 };
		};
		await runAgent("a1", turnOf([], 5), h.ctx as never);
		const summary = h.appended.find(
			(d) => (d.message as { role: string }).role === "summary",
		);
		expect(summary).toMatchObject({ turnNumber: 5 });
		expect(h.compacts).toEqual([5]);
		expect(noteReflection).toHaveBeenCalledWith("a1");
	});
});

describe("runAgent continuation and mental map (ADR-0047)", () => {
	it("stores a mental-map edit with the tool result that made it", async () => {
		const h = harness({
			agent: { initialMentalMap: '<h1>Map</h1><p id="notes">old</p>' },
		});
		loopImpl = async (cfg) => {
			const tools = cfg.tools as Tool[];
			const update = tools.find((t) => t.name === "mental_map_update");
			await update?.execute("t1", {
				target_id: "notes",
				mode: "replace",
				content: "new",
			});
			const onMessage = cfg.onMessage as (
				m: Message,
				all: Message[],
			) => Promise<void>;
			await onMessage(
				{
					role: "toolResult",
					toolCallId: "t1",
					toolName: "mental_map_update",
					content: [{ type: "text", text: "Updated #notes" }],
					isError: false,
					timestamp: 0,
				} as Message,
				[],
			);
			return { messages: [], turnCount: 1 };
		};
		await runAgent("a1", turnOf([]), h.ctx as never);
		const stored = h.appended.find(
			(d) => (d.message as { role: string }).role === "toolResult",
		);
		expect(stored?.mentalMapHtml).toContain('<p id="notes">new</p>');
	});

	it("gives a continuing turn the continuation note as its task", async () => {
		const h = harness();
		loopImpl = async () => ({ messages: [assistant("ok")], turnCount: 1 });
		await runAgent(
			"a1",
			{
				turnNumber: 6,
				mail: fromSupervisor,
				continuation: {
					continues: 5,
					endedBy: { kind: "model-error", detail: "test-model: overloaded" },
					interruptions: 1,
				},
			},
			h.ctx as never,
		);
		const task = loopCalls[0]?.task as string;
		expect(task).toContain("continues your turn 5");
		expect(task).toContain("test-model: overloaded");
		// Turn 5 is not in the (empty) live history: the mail comes again.
		expect(task).toContain("Please do it.");
	});
});
