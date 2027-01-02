/**
 * Investigate (agent.investigate): what the sub-agent is given, and what counts as an answer.
 * The model and the shell are scripted; the sub-loop is the real inner loop.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AssistantMessage, Context } from "@mariozechner/pi-ai";
import { Type } from "@sinclair/typebox";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SubAgentStep } from "../src/conversation-repository.js";
import { CLAUDE_SONNET } from "../src/models.js";
import {
	createInvestigateTool,
	extractJson,
} from "../src/tools/investigate.js";
import type { MagiTool } from "../src/tools.js";
import { recordingHooks } from "./sub-agent-hooks.js";

const COMMIT = "a".repeat(40);
const SCHEMA = {
	type: "object",
	required: ["verdict", "evidence"],
	properties: {
		verdict: { enum: ["real", "false-positive", "unknown"] },
		evidence: { type: "array", items: { type: "string" } },
	},
	additionalProperties: false,
};

function reply(text: string): AssistantMessage {
	return {
		role: "assistant",
		content: [{ type: "text", text }],
		api: "anthropic-messages",
		provider: "anthropic",
		model: "x",
		usage: {
			input: 1,
			output: 1,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 2,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "stop",
		timestamp: 0,
	} as AssistantMessage;
}

let root: string;
let workdir: string;
let outside: string;
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "investigate-"));
	workdir = join(root, "work");
	outside = join(root, "outside");
	mkdirSync(workdir);
	mkdirSync(outside);
	writeFileSync(join(workdir, "SKILL.md"), "Check whether the alert is real.");
	writeFileSync(join(outside, "SKILL.md"), "secret");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function setup(
	replies: (string | AssistantMessage)[],
	statusText = JSON.stringify({ commit: COMMIT }),
	timeBudgetMs?: number,
) {
	const recorded = recordingHooks();
	const contexts: Context[] = [];
	const shellCalls: string[] = [];
	const shell: MagiTool = {
		name: "Bash",
		operation: "agent.shell",
		description: "",
		parameters: Type.Object({ command: Type.String() }),
		async execute(_id, args) {
			const cmd = (args as { command: string }).command;
			shellCalls.push(cmd);
			if (cmd.includes("status.json"))
				return { content: [{ type: "text", text: statusText }] };
			return { content: [{ type: "text", text: "" }] };
		},
	};
	let i = 0;
	const tool = createInvestigateTool(
		CLAUDE_SONNET,
		{ agentId: "appsec", permittedPaths: [workdir], linuxUser: "appsec" },
		{
			workdir,
			shell,
			hooks: recorded.hooks,
			...(timeBudgetMs !== undefined ? { timeBudgetMs } : {}),
			completeFn: async (_m, ctx) => {
				contexts.push(structuredClone(ctx));
				const next = replies[Math.min(i++, replies.length - 1)];
				return typeof next === "string" ? reply(next) : next;
			},
		},
	);
	return { tool, contexts, shellCalls, ...recorded };
}

const ok = '```json\n{"verdict":"false-positive","evidence":["a.ts:3"]}\n```';

describe("Investigate", () => {
	it("answers as JSON, with the reference copy's commit", async () => {
		const { tool, contexts } = setup([`I read a.ts.\n${ok}`]);
		const r = await tool.execute("t1", {
			question: "Is alert 12 real?",
			answer_schema: SCHEMA,
			skill_file: join(workdir, "SKILL.md"),
			briefing: "Alert 12: semgrep path-from-request at a.ts:3",
			reference: "magi-v3",
		});
		expect(r.isError).toBeFalsy();
		const out = JSON.parse((r.content[0] as { text: string }).text);
		expect(out).toEqual({
			answer: { verdict: "false-positive", evidence: ["a.ts:3"] },
			reference: { name: "magi-v3", commit: COMMIT },
			turns: 1,
			cost_usd: expect.any(Number),
		});
		const ctx = contexts[0];
		expect(
			ctx.systemPrompt?.startsWith("Check whether the alert is real."),
		).toBe(true);
		expect(ctx.systemPrompt).toContain("You have 15 turns and 5 minutes");
		const task = JSON.stringify(ctx.messages);
		expect(task).toContain("Alert 12: semgrep path-from-request");
		expect(task).toContain(
			`/var/lib/magi/reference/magi-v3/current\` (commit ${COMMIT})`,
		);
		expect(task).toContain("false-positive");
	});

	it("investigates a work branch's copy, kept beside the mirror as <name>--<slug>", async () => {
		const { tool, contexts } = setup([ok]);
		const r = await tool.execute("t1", {
			question: "Q?",
			answer_schema: SCHEMA,
			reference: "magi-v3--review-before-merge",
		});
		expect(r.isError).toBeFalsy();
		expect(JSON.stringify(contexts[0].messages)).toContain(
			"/var/lib/magi/reference/magi-v3--review-before-merge/current",
		);
	});

	it("starts with none of the caller's history: one message, the task", async () => {
		const { tool, contexts } = setup([ok]);
		await tool.execute("t1", { question: "Q?", answer_schema: SCHEMA });
		expect(contexts[0].messages).toHaveLength(1);
		expect(contexts[0].messages[0].role).toBe("user");
	});

	it("gives one repair turn to an answer that does not match, without tools", async () => {
		const { tool, contexts } = setup(['{"verdict":"maybe"}', ok]);
		const r = await tool.execute("t1", {
			question: "Q?",
			answer_schema: SCHEMA,
		});
		expect(r.isError).toBeFalsy();
		expect(JSON.parse((r.content[0] as { text: string }).text).turns).toBe(2);
		expect(JSON.stringify(contexts[1].messages.at(-1))).toMatch(
			/does not match the schema/,
		);
		expect(contexts[1].tools ?? []).toHaveLength(0);
	});

	it("fails when the repair does not match either", async () => {
		const { tool } = setup(["no json here", "still none"]);
		const r = await tool.execute("t1", {
			question: "Q?",
			answer_schema: SCHEMA,
		});
		expect(r.isError).toBe(true);
		expect((r.content[0] as { text: string }).text).toMatch(
			/did not match the schema after one repair/,
		);
	});

	it("turn.sub-agent-bounded: out of turns, its last step has no tools and the answer is marked incomplete", async () => {
		const toolCall = {
			...reply(""),
			content: [
				{
					type: "toolCall",
					id: "c1",
					name: "Bash",
					arguments: { command: "ls" },
				},
			],
			stopReason: "toolUse",
		} as AssistantMessage;
		const { tool, contexts } = setup([
			toolCall,
			`I could not read b.ts in time.\n${ok}`,
		]);
		const r = await tool.execute("t1", {
			question: "Q?",
			answer_schema: SCHEMA,
			max_turns: 2,
		});
		expect(r.isError).toBeFalsy();
		const last = contexts.at(-1);
		expect(last?.tools).toEqual([]);
		const notice = last?.messages.at(-1);
		expect(notice?.role).toBe("user");
		expect(JSON.stringify(notice)).toContain("all 2 of your turns");
		const out = JSON.parse((r.content[0] as { text: string }).text);
		expect(out.answer.verdict).toBe("false-positive");
		expect(out.incomplete).toEqual({
			reason: "turns",
			note: "I could not read b.ts in time.",
		});
		expect(contexts).toHaveLength(2);
	});

	it("turn.sub-agent-bounded: out of time, the next call is its last, and says so", async () => {
		const { tool, contexts } = setup(
			[`Nothing read yet.\n${ok}`],
			undefined,
			0,
		);
		const r = await tool.execute("t1", {
			question: "Q?",
			answer_schema: SCHEMA,
		});
		const out = JSON.parse((r.content[0] as { text: string }).text);
		expect(out.incomplete).toEqual({
			reason: "time",
			note: "Nothing read yet.",
		});
		expect(contexts[0].tools).toEqual([]);
		expect(JSON.stringify(contexts[0].messages)).toMatch(/your 0 minutes/);
	});

	it("turn.persisted-per-step: every step is stored and every model call metered, through its hooks", async () => {
		const { tool, steps, calls } = setup([ok]);
		await tool.execute("t9", { question: "Q?", answer_schema: SCHEMA });
		expect(steps.map((s) => s.msg.role)).toEqual(["user", "assistant"]);
		expect(steps.every((s) => s.toolUseId === "t9")).toBe(true);
		expect(calls).toHaveLength(1);
	});

	it("turn.sub-agent-bounded: past its money budget, the next call is its last; every result reports its cost", async () => {
		const toolCall = {
			...reply(""),
			content: [
				{
					type: "toolCall",
					id: "c1",
					name: "Bash",
					arguments: { command: "ls" },
				},
			],
			stopReason: "toolUse",
		} as AssistantMessage;
		const { tool, contexts } = setup([toolCall, `Spent.\n${ok}`]);
		const r = await tool.execute("t1", {
			question: "Q?",
			answer_schema: SCHEMA,
			max_usd: 0.000001,
		});
		const out = JSON.parse((r.content[0] as { text: string }).text);
		expect(contexts).toHaveLength(2);
		expect(contexts[1].tools).toEqual([]);
		expect(out.incomplete.reason).toBe("cost");
		expect(out.cost_usd).toBeGreaterThan(0);
	});

	it("reports the cost of a failed investigation in its error", async () => {
		const { tool } = setup(["no json here", "still none"]);
		const r = await tool.execute("t1", {
			question: "Q?",
			answer_schema: SCHEMA,
		});
		expect(r.isError).toBe(true);
		expect((r.content[0] as { text: string }).text).toMatch(
			/\(cost_usd [0-9.e-]+\)$/,
		);
	});

	it("a finished investigation is not marked incomplete", async () => {
		const { tool } = setup([ok]);
		const r = await tool.execute("t1", {
			question: "Q?",
			answer_schema: SCHEMA,
		});
		expect(
			JSON.parse((r.content[0] as { text: string }).text),
		).not.toHaveProperty("incomplete");
	});

	it("reports a failed model call as such, without a repair turn", async () => {
		const failed = {
			...reply(""),
			content: [],
			stopReason: "error",
			errorMessage: '401 {"type":"authentication_error"}',
		} as AssistantMessage;
		const { tool, contexts } = setup([failed]);
		const r = await tool.execute("t1", {
			question: "Q?",
			answer_schema: SCHEMA,
		});
		expect(r.isError).toBe(true);
		expect((r.content[0] as { text: string }).text).toMatch(
			/model call failed \(error\): 401/,
		);
		expect(contexts).toHaveLength(1);
	});

	it.each([
		[
			"no question",
			{ question: " ", answer_schema: SCHEMA },
			/question is required/,
		],
		[
			"an invalid schema",
			{ question: "Q?", answer_schema: { type: "nonsense" } },
			/not a valid JSON Schema/,
		],
		[
			"a skill outside the permitted paths",
			{ question: "Q?", answer_schema: SCHEMA, skill_file: "SKILL_OUT" },
			/not within permitted paths/,
		],
		[
			"a reference that is not a name",
			{ question: "Q?", answer_schema: SCHEMA, reference: "../etc" },
			/not a valid name/,
		],
	])("refuses %s before any model call", async (_what, args, message) => {
		const { tool, contexts } = setup([ok]);
		const a = { ...args } as Record<string, unknown>;
		if (a.skill_file === "SKILL_OUT") a.skill_file = join(outside, "SKILL.md");
		const r = await tool.execute("t1", a);
		expect(r.isError).toBe(true);
		expect((r.content[0] as { text: string }).text).toMatch(message);
		expect(contexts).toHaveLength(0);
	});

	it("refuses a reference copy without a readable commit", async () => {
		const { tool, contexts } = setup([ok], "not json");
		const r = await tool.execute("t1", {
			question: "Q?",
			answer_schema: SCHEMA,
			reference: "magi-v3",
		});
		expect(r.isError).toBe(true);
		expect(contexts).toHaveLength(0);
	});
});

describe("turn.sub-agent-continued: Investigate continued from its stored steps", () => {
	const call = (id: string, at: number) =>
		({
			...reply(""),
			content: [
				{ type: "toolCall", id, name: "Bash", arguments: { command: "ls" } },
			],
			stopReason: "toolUse",
			timestamp: at,
			usage: {
				...reply("").usage,
				cost: { ...reply("").usage.cost, total: 0.02 },
			},
		}) as AssistantMessage;
	const stored = (commit = COMMIT): SubAgentStep[] => [
		{
			message: { role: "user", content: "the task", timestamp: 1_000 },
			subAgent: {
				tool: "Investigate",
				reference: { name: "magi-v3", commit },
			},
		},
		{ message: call("c1", 2_000) },
		{
			message: {
				role: "toolResult",
				toolCallId: "c1",
				toolName: "Bash",
				content: [{ type: "text", text: "a.ts" }],
				isError: false,
				timestamp: 3_000,
			},
		},
		{ message: call("c2", 4_000) },
	];
	const args = {
		question: "Q?",
		answer_schema: SCHEMA,
		reference: "magi-v3",
		max_turns: 5,
	};

	it("resumes after its last step, with a lost result for the cut-off call and its turns already counted", async () => {
		const { tool, contexts, steps } = setup([ok]);
		const r = await tool.continueFrom?.("t1", args, stored());
		const out = JSON.parse((r?.content[0] as { text: string }).text);
		expect(out.continued).toBe(true);
		expect(out.turns).toBe(3);
		expect(out.cost_usd).toBeGreaterThanOrEqual(0.04);
		expect(contexts).toHaveLength(1);
		const sent = contexts[0].messages;
		expect(sent[0]).toMatchObject({ role: "user", content: "the task" });
		const lost = sent.find(
			(m) => m.role === "toolResult" && m.toolCallId === "c2",
		);
		expect(JSON.stringify(lost)).toContain("Tool result was lost");
		expect(JSON.stringify(sent.at(-1))).toContain("interrupted");
		expect(contexts[0].systemPrompt).toContain("5 turns");
		expect(steps.some((s) => s.msg.role === "toolResult")).toBe(true);
		expect(steps.every((s) => s.start === undefined)).toBe(true);
	});

	it("answers from a stored final answer without a model call", async () => {
		const { tool, contexts } = setup([ok]);
		const done = [...stored().slice(0, 3), { message: reply(ok) }];
		const r = await tool.continueFrom?.("t1", args, done);
		expect(r?.isError).toBeFalsy();
		const out = JSON.parse((r?.content[0] as { text: string }).text);
		expect(out.answer.verdict).toBe("false-positive");
		expect(contexts).toHaveLength(0);
	});

	it("starts over, and says why, when the reference copy moved to another commit", async () => {
		const { tool, contexts, steps } = setup([ok]);
		const r = await tool.continueFrom?.("t1", args, stored("b".repeat(40)));
		const out = JSON.parse((r?.content[0] as { text: string }).text);
		expect(out.restarted).toMatch(/moved from b+ to a+/);
		expect(out.turns).toBe(1);
		expect(contexts[0].messages).toHaveLength(1);
		expect(steps[0].start?.reference?.commit).toBe(COMMIT);
	});
});

describe("extractJson", () => {
	it("takes the last json fence", () => {
		expect(
			extractJson('```json\n{"a":1}\n```\nthen\n```json\n{"a":2}\n```'),
		).toEqual({ a: 2 });
	});
	it("takes JSON after prose", () => {
		expect(extractJson('Done.\n{"a":[1,2]}')).toEqual({ a: [1, 2] });
	});
	it("is not misled by a fence in another language before the answer", () => {
		const text =
			'The guard:\n```typescript\nif (a) {\n```\nSo it holds.\n```json\n{"verdict": "real"}\n```';
		expect(extractJson(text)).toEqual({ verdict: "real" });
	});

	it("falls back to an earlier JSON fence when the last does not parse", () => {
		expect(extractJson('```json\n{"a":1}\n```\n```json\n{oops\n```')).toEqual({
			a: 1,
		});
	});

	it("finds nothing in prose", () => {
		expect(extractJson("no answer")).toBeUndefined();
	});
});
