/**
 * The task of a continuing turn (ADR-0047 §3): why the old turn stopped, what
 * was in progress, advice for a model error, and the mail again when it is no
 * longer in the live history.
 */
import type { AssistantMessage, Message } from "@mariozechner/pi-ai";
import { describe, expect, it, vi } from "vitest";
import type {
	StoredMessage,
	SubAgentStep,
} from "../src/conversation-repository.js";
import type { MagiTool } from "../src/tools.js";
import { continuationTask, finishSubAgents } from "../src/turn-continuation.js";

const mail = [
	{
		id: "m1",
		missionId: "m",
		from: "lead",
		to: ["a1"],
		subject: "Chart the gold price",
		body: "Please chart it.",
		timestamp: new Date("2027-01-01T10:00:00Z"),
		readBy: ["a1"],
	},
];

function turnOf(
	endedBy: { kind: string; detail?: string },
	continues = 3,
): Parameters<typeof continuationTask>[0] {
	return {
		turnNumber: continues + 1,
		mail,
		continuation: {
			continues,
			endedBy: endedBy as never,
			interruptions: 1,
		},
	};
}

const taskMessage: StoredMessage = {
	turnNumber: 3,
	message: { role: "user", content: "the mail", timestamp: 0 } as Message,
};
const callingAssistant: StoredMessage = {
	turnNumber: 3,
	message: {
		role: "assistant",
		content: [
			{
				type: "toolCall",
				id: "t1",
				name: "WriteFile",
				arguments: { path: "chart.md" },
			},
			{ type: "toolCall", id: "t2", name: "FetchUrl", arguments: { url: "u" } },
		],
		stopReason: "toolUse",
	} as unknown as AssistantMessage,
};
const finished: StoredMessage = {
	turnNumber: 3,
	message: {
		role: "toolResult",
		toolCallId: "t1",
		toolName: "WriteFile",
		content: [{ type: "text", text: "written" }],
		isError: false,
		timestamp: 0,
	} as Message,
};
const lost: StoredMessage = {
	turnNumber: 3,
	message: {
		role: "toolResult",
		toolCallId: "t2",
		toolName: "FetchUrl",
		content: [{ type: "text", text: "Tool result was lost — …" }],
		isError: true,
		timestamp: 0,
	} as Message,
};

describe("continuationTask", () => {
	it("names the model error and what the agent could change", () => {
		const task = continuationTask(
			turnOf({ kind: "model-error", detail: "glm-5.2: context too long" }),
			[taskMessage],
		);
		expect(task).toContain("continues your turn 3");
		expect(task).toContain("glm-5.2: context too long");
		expect(task).toContain("read in parts");
	});

	it("gives no model advice for a crash", () => {
		const task = continuationTask(turnOf({ kind: "crash" }), [taskMessage]);
		expect(task).toContain("the daemon stopped unexpectedly");
		expect(task).not.toContain("read in parts");
	});

	it("lists the calls in flight, and which results were lost", () => {
		const task = continuationTask(turnOf({ kind: "shutdown" }), [
			taskMessage,
			callingAssistant,
			finished,
			lost,
		]);
		expect(task).toContain('- WriteFile {"path":"chart.md"}: it finished');
		expect(task).toContain('- FetchUrl {"url":"u"}: its result was lost');
	});

	it("does not repeat the mail when the old turn's first message is in the history", () => {
		const task = continuationTask(turnOf({ kind: "crash" }), [taskMessage]);
		expect(task).not.toContain("Chart the gold price");
	});

	it("carries the mail again when the old turn is no longer in the live history", () => {
		const task = continuationTask(turnOf({ kind: "history-unreadable" }), []);
		expect(task).toContain("Chart the gold price");
		expect(task).toContain("no longer in your conversation");
	});

	it("leaves no placeholder unfilled", () => {
		const task = continuationTask(turnOf({ kind: "thrown", detail: "x" }), []);
		expect(task).not.toMatch(/\{\{\w+\}\}/);
	});
});

describe("turn.sub-agent-continued: finishSubAgents", () => {
	const call = (id: string, name: string): StoredMessage => ({
		turnNumber: 3,
		message: {
			role: "assistant",
			content: [{ type: "toolCall", id, name, arguments: { question: "q" } }],
			api: "openai-completions",
			provider: "openrouter",
			model: "m",
			usage: {
				input: 1,
				output: 1,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 2,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			},
			stopReason: "toolUse",
			timestamp: 1,
		} as AssistantMessage,
	});
	const stepsOf: Record<string, SubAgentStep[]> = {
		inv: [{ message: { role: "user", content: "task", timestamp: 1 } }],
	};
	function setup(history: StoredMessage[]) {
		const appended: StoredMessage[] = [];
		const recorded: unknown[] = [];
		const ctx = {
			conversationRepo: {
				load: async () => history,
				loadSubAgentSteps: async (_a: string, _m: string, id: string) =>
					stepsOf[id] ?? [],
				append: async (_a: string, _m: string, msgs: StoredMessage[]) =>
					void appended.push(...msgs),
			},
			statsCollector: {
				recordToolResult: async (_a: string, r: unknown) =>
					void recorded.push(r),
			},
		} as never;
		const investigate = {
			name: "Investigate",
			execute: vi.fn(),
			continueFrom: vi.fn(async () => ({
				content: [{ type: "text" as const, text: "answer" }],
			})),
		} as unknown as MagiTool;
		const bash = { name: "Bash", execute: vi.fn() } as unknown as MagiTool;
		return {
			ctx,
			appended,
			recorded,
			tools: [investigate, bash],
			investigate,
			bash,
		};
	}

	it("continues an open sub-agent call from its steps and stores its result at the old turn", async () => {
		const s = setup([call("inv", "Investigate")]);
		await finishSubAgents(
			s.ctx,
			{ agentId: "a1", missionId: "m", oldTurn: 3 },
			s.tools,
			undefined,
		);
		expect(s.investigate.continueFrom).toHaveBeenCalledWith(
			"inv",
			{ question: "q" },
			stepsOf.inv,
			expect.anything(),
		);
		expect(s.appended).toEqual([
			expect.objectContaining({
				turnNumber: 3,
				message: expect.objectContaining({
					role: "toolResult",
					toolCallId: "inv",
				}),
			}),
		]);
		expect(s.recorded).toHaveLength(1);
	});

	it("leaves alone a call that has a result, a tool that cannot continue, and a sub-agent with no steps", async () => {
		const answered: StoredMessage = {
			turnNumber: 3,
			message: {
				role: "toolResult",
				toolCallId: "inv",
				toolName: "Investigate",
				content: [],
				isError: false,
				timestamp: 2,
			},
		};
		const s = setup([
			call("inv", "Investigate"),
			answered,
			call("sh", "Bash"),
			call("none", "Investigate"),
		]);
		await finishSubAgents(
			s.ctx,
			{ agentId: "a1", missionId: "m", oldTurn: 3 },
			s.tools,
			undefined,
		);
		expect(s.investigate.continueFrom).not.toHaveBeenCalled();
		expect(s.investigate.execute).not.toHaveBeenCalled();
		expect(s.bash.execute).not.toHaveBeenCalled();
		expect(s.appended).toEqual([]);
	});
});
