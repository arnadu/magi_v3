/**
 * resumeFrom / runOrContinue (ADR-0047 §4): a sub-agent continues from its
 * stored steps with its budgets already spent, a lost result for every call
 * cut off, and no model call when it had already answered.
 */
import type { AssistantMessage, Message } from "@mariozechner/pi-ai";
import { describe, expect, it, vi } from "vitest";
import type { SubAgentStep } from "../src/conversation-repository.js";
import { resumeFrom, runOrContinue } from "../src/tools/sub-agent-resume.js";
import type { MagiTool } from "../src/tools.js";

function assistant(
	at: number,
	cost: number,
	calls: { id: string; name: string }[] = [],
	text = "",
): AssistantMessage {
	return {
		role: "assistant",
		content: [
			...(text ? [{ type: "text" as const, text }] : []),
			...calls.map((c) => ({
				type: "toolCall" as const,
				id: c.id,
				name: c.name,
				arguments: {},
			})),
		],
		api: "openai-completions",
		provider: "openrouter",
		model: "m",
		usage: {
			input: 1,
			output: 1,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 2,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: cost },
		},
		stopReason: calls.length > 0 ? "toolUse" : "stop",
		timestamp: at,
	};
}

function result(id: string, at: number): Message {
	return {
		role: "toolResult",
		toolCallId: id,
		toolName: "Bash",
		content: [{ type: "text", text: "ok" }],
		isError: false,
		timestamp: at,
	};
}

const user = (at: number): Message => ({
	role: "user",
	content: "q",
	timestamp: at,
});

describe("turn.sub-agent-continued: resumeFrom", () => {
	it("counts the turns, time and cost already spent", () => {
		const steps: SubAgentStep[] = [
			{ message: user(1_000), subAgent: { tool: "Investigate" } },
			{ message: assistant(2_000, 0.01, [{ id: "a", name: "Bash" }]) },
			{ message: result("a", 3_000) },
			{ message: assistant(61_000, 0.02, [{ id: "b", name: "Bash" }]) },
			{ message: result("b", 62_000) },
		];
		const r = resumeFrom(steps);
		expect(r.turnsUsed).toBe(2);
		expect(r.usdUsed).toBeCloseTo(0.03);
		expect(r.msUsed).toBe(61_000);
		expect(r.finished).toBe(false);
		expect(r.lost).toEqual([]);
		expect(r.start).toEqual({ tool: "Investigate" });
	});

	it("gives every call cut off in flight a lost result, right after its call", () => {
		const steps: SubAgentStep[] = [
			{ message: user(1), subAgent: { tool: "Research" } },
			{
				message: assistant(2, 0, [
					{ id: "a", name: "Bash" },
					{ id: "b", name: "FetchUrl" },
				]),
			},
			{ message: result("a", 3) },
		];
		const r = resumeFrom(steps);
		expect(r.lost.map((m) => m.toolCallId)).toEqual(["b"]);
		expect(r.messages.map((m) => m.role)).toEqual([
			"user",
			"assistant",
			"toolResult",
			"toolResult",
		]);
		expect(r.lost[0].isError).toBe(true);
	});

	it("is finished when the last step is an answer without calls", () => {
		const r = resumeFrom([
			{ message: user(1), subAgent: { tool: "Investigate" } },
			{ message: assistant(2, 0.01, [], '{"verdict":"real"}') },
		]);
		expect(r.finished).toBe(true);
	});

	it("is not finished when the last answer was a model error", () => {
		const a = assistant(2, 0, [], "");
		a.stopReason = "error";
		const r = resumeFrom([
			{ message: user(1), subAgent: { tool: "Investigate" } },
			{ message: a },
		]);
		expect(r.finished).toBe(false);
	});

	it("starts from the latest run when the sub-agent started over", () => {
		const r = resumeFrom([
			{
				message: user(1),
				subAgent: {
					tool: "Investigate",
					reference: { name: "r", commit: "old" },
				},
			},
			{ message: assistant(2, 0.5) },
			{
				message: user(10),
				subAgent: {
					tool: "Investigate",
					reference: { name: "r", commit: "new" },
				},
			},
			{ message: assistant(11, 0.01, [{ id: "c", name: "Bash" }]) },
		]);
		expect(r.start?.reference?.commit).toBe("new");
		expect(r.usdUsed).toBeCloseTo(0.01);
		expect(r.turnsUsed).toBe(1);
	});
});

describe("runOrContinue", () => {
	const tool = () =>
		({
			execute: vi.fn(async () => ({
				content: [{ type: "text", text: "fresh" }],
			})),
			continueFrom: vi.fn(async () => ({
				content: [{ type: "text", text: "continued" }],
			})),
		}) as unknown as MagiTool;

	it("continues when there are stored steps", async () => {
		const t = tool();
		await runOrContinue(t, "id", {}, [{ message: user(1) }]);
		expect(t.continueFrom).toHaveBeenCalledOnce();
		expect(t.execute).not.toHaveBeenCalled();
	});

	it("runs the call when there are none, or the tool cannot continue", async () => {
		const t = tool();
		await runOrContinue(t, "id", {}, []);
		expect(t.execute).toHaveBeenCalledOnce();
		const plain = {
			execute: vi.fn(async () => ({ content: [] })),
		} as unknown as MagiTool;
		await runOrContinue(plain, "id", {}, [{ message: user(1) }]);
		expect(plain.execute).toHaveBeenCalledOnce();
	});
});
