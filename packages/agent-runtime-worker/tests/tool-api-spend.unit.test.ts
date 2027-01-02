/**
 * Background jobs' LLM calls through the Tool API are charged and gated like
 * an agent's own (CST-1, sprint-28f audit): metered into llmCallLog, charged
 * to the job's agent's lifetime cost, followed by the mission-cap check, and
 * refused while the cap has the mission paused. No LLM, no Mongo.
 */

import { createServer } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { createJobSpend } from "../src/daemon-boot/monitor-tool-servers.js";
import { CLAUDE_HAIKU, CLAUDE_SONNET } from "../src/models.js";
import { jobSubAgentHooks, ToolApiServer } from "../src/tool-api-server.js";

type SpendCtx = Parameters<typeof createJobSpend>[0];

function spendCtx(opts: {
	spentUsd: number;
	capUsd: number;
	missionPaused?: boolean;
	agentOver?: string;
}) {
	const append = vi.fn(async () => {});
	const recordOutOfTurnCost = vi.fn(async () => {});
	const notifyCostPause = vi.fn(async () => {});
	const conversationAppend = vi.fn(async () => {});
	const ctx = {
		conversationRepo: { append: conversationAppend },
		missionId: "m1",
		model: CLAUDE_SONNET,
		llmCallLog: { append },
		statsCollector: {
			recordOutOfTurnCost,
			readMissionSnapshot: async () => [
				{ agentId: "a1", lifetimeCostUsd: opts.spentUsd, turnCostUsd: 0 },
			],
		},
		missionConfigRepo: {
			readTeamConfig: async () => ({ mission: { maxCostUsd: opts.capUsd } }),
		},
		maxCostUsd: null,
		monitor: {
			notifyCostPause,
			isBudgetPaused: () => opts.missionPaused ?? false,
		},
		spendLimit: {
			overLimit: async () => new Map(),
			refusal: async (agentId: string) =>
				opts.agentOver === agentId ? `agent ${agentId} is over its cap` : null,
		},
		anomalyRecorder: { record: async () => {} },
		mailboxRepo: { post: async () => {} },
	} as unknown as SpendCtx;
	return {
		ctx,
		append,
		recordOutOfTurnCost,
		notifyCostPause,
		conversationAppend,
	};
}

const event = {
	systemPrompt: "s",
	messages: [],
	toolNames: [],
	model: CLAUDE_HAIKU,
	response: {
		role: "assistant",
		content: [{ type: "text", text: "ok" }],
		stopReason: "stop",
		usage: {
			input: 10_000,
			output: 1_000,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 11_000,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
	},
} as never;

describe("createJobSpend", () => {
	it("logs a job's call under its agent, charges that agent's lifetime cost, and checks the cap", async () => {
		const s = spendCtx({ spentUsd: 6, capUsd: 5 });
		const meter = createJobSpend(s.ctx).meterFor("a1");
		await meter(event);
		expect(s.append).toHaveBeenCalledWith(
			expect.objectContaining({ missionId: "m1", agentId: "a1" }),
		);
		expect(s.recordOutOfTurnCost).toHaveBeenCalledWith(
			"m1",
			"a1",
			expect.any(Number),
			"background job",
		);
		const charged = (s.recordOutOfTurnCost.mock.calls[0] as unknown[])[2];
		expect(charged).toBeGreaterThan(0);
		expect(s.notifyCostPause).toHaveBeenCalledWith(6, 5);
	});

	it("llm-call.recorded: logs and charges a sub-agent's call, which names no model, at the loop model's price", async () => {
		const s = spendCtx({ spentUsd: 1, capUsd: 5 });
		const { model: _named, ...subLoopEvent } = event as { model: unknown };
		await createJobSpend(s.ctx).meterFor("a1")(subLoopEvent as never);
		expect(s.append).toHaveBeenCalledWith(
			expect.objectContaining({ agentId: "a1", model: CLAUDE_SONNET.id }),
		);
		const charged = (s.recordOutOfTurnCost.mock.calls[0] as unknown[])[2];
		expect(charged).toBeGreaterThan(0);
	});

	it("turn.persisted-per-step: stores a job's sub-agent step under its agent and job, outside any turn", async () => {
		const s = spendCtx({ spentUsd: 1, capUsd: 5 });
		const msg = { role: "user", content: "task", timestamp: 1 } as const;
		await jobSubAgentHooks(
			createJobSpend(s.ctx),
			"a1",
			"job-7",
			CLAUDE_SONNET,
		).onMessage("call-3", msg);
		expect(s.conversationAppend).toHaveBeenCalledWith("a1", "m1", [
			{
				turnNumber: 0,
				parentToolUseId: "call-3",
				jobId: "job-7",
				message: msg,
			},
		]);
	});

	it("llm-call.cost-counted: a job's sub-agent is charged to its agent, and stopped by the cap's pause", async () => {
		const s = spendCtx({ spentUsd: 1, capUsd: 5 });
		let paused = false;
		const spend = {
			...createJobSpend(s.ctx),
			refusal: async () =>
				paused ? "the mission's spend cap is reached" : null,
		};
		const hooks = jobSubAgentHooks(spend, "a1", "job-7", CLAUDE_SONNET);
		await hooks.beforeLlmCall();
		const { model: _named, ...subLoopEvent } = event as { model: unknown };
		await hooks.onLlmCall(subLoopEvent as never);
		expect(hooks.costOf(subLoopEvent as never)).toBeGreaterThan(0);
		expect(s.recordOutOfTurnCost).toHaveBeenCalledWith(
			"m1",
			"a1",
			expect.any(Number),
			"background job",
		);
		paused = true;
		await expect(hooks.beforeLlmCall()).rejects.toThrow(/spend cap/);
	});

	it("agent.spend-limit: a job's model calls are refused while its agent is over its cap or the mission is paused", async () => {
		const over = createJobSpend(
			spendCtx({ spentUsd: 1, capUsd: 5, agentOver: "a1" }).ctx,
		);
		expect(await over.refusal("a1")).toMatch(/over its cap/);
		expect(await over.refusal("a2")).toBeNull();
		await expect(
			jobSubAgentHooks(over, "a1", "job-7", CLAUDE_SONNET).beforeLlmCall(),
		).rejects.toThrow(/over its cap; the sub-agent stopped/);
		const paused = createJobSpend(
			spendCtx({ spentUsd: 1, capUsd: 5, missionPaused: true }).ctx,
		);
		expect(await paused.refusal("a2")).toMatch(/mission is paused/);
	});

	it("does not pause below the cap", async () => {
		const s = spendCtx({ spentUsd: 1, capUsd: 5 });
		await createJobSpend(s.ctx).meterFor("a1")(event);
		expect(s.notifyCostPause).not.toHaveBeenCalled();
	});
});

async function freePort(): Promise<number> {
	return new Promise((resolve) => {
		const srv = createServer();
		srv.listen(0, "127.0.0.1", () => {
			const addr = srv.address();
			const port = typeof addr === "object" && addr ? addr.port : 0;
			srv.close(() => resolve(port));
		});
	});
}

describe("ToolApiServer while the mission is budget-paused", () => {
	it("refuses LLM-backed tools with 503 and still serves the others", async () => {
		const server = new ToolApiServer(
			CLAUDE_SONNET,
			CLAUDE_HAIKU,
			"/tmp/magi-tool-api-spend",
			{ post: async () => {} } as never,
			{ mission: { id: "m1", name: "t" }, agents: [{ id: "a1" }] } as never,
			{
				meterFor: () => async () => {},
				refusal: async () =>
					"the mission's spend cap is reached and the mission is paused",
				recordStep: async () => {},
			},
		);
		const port = await freePort();
		server.listen(port);
		await new Promise((r) => setTimeout(r, 50));
		try {
			const token = server.issueToken(
				{ agentId: "a1", linuxUser: "magi-w1", permittedPaths: ["/tmp"] },
				{ workdir: "/tmp", sharedDir: "/tmp", linuxUser: "magi-w1" },
				"job-1",
			);
			const call = (tool: string, body: unknown) =>
				fetch(`http://127.0.0.1:${port}/tools/${tool}`, {
					method: "POST",
					headers: {
						Authorization: `Bearer ${token}`,
						"Content-Type": "application/json",
					},
					body: JSON.stringify(body),
				});
			for (const tool of ["research", "fetch-url", "inspect-image"]) {
				const r = await call(tool, { question: "q" });
				expect(r.status).toBe(503);
				expect(((await r.json()) as { error: string }).error).toMatch(
					/spend cap/,
				);
			}
			const other = await call("post-message", {});
			expect(other.status).not.toBe(503);
		} finally {
			server.stop();
		}
	});
});

describe("a job's named call (X-Magi-Call-Id, ADR-0047 §4)", () => {
	const finished = [
		{
			message: { role: "user", content: "task", timestamp: 1 },
			subAgent: { tool: "Investigate" },
		},
		{
			message: {
				role: "assistant",
				content: [{ type: "text", text: '```json\n{"verdict":"ok"}\n```' }],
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
				stopReason: "stop",
				timestamp: 2,
			},
		},
	];

	async function serve(loadSteps: ReturnType<typeof vi.fn>) {
		const server = new ToolApiServer(
			CLAUDE_SONNET,
			CLAUDE_HAIKU,
			"/tmp/magi-tool-api-callid",
			{ post: async () => {} } as never,
			{ mission: { id: "m1", name: "t" }, agents: [{ id: "a1" }] } as never,
			{
				meterFor: () => async () => {},
				refusal: async () => null,
				recordStep: async () => {},
				loadSteps: loadSteps as never,
			},
		);
		const port = await freePort();
		server.listen(port);
		await new Promise((r) => setTimeout(r, 50));
		const token = server.issueToken(
			{ agentId: "a1", linuxUser: "magi-w1", permittedPaths: ["/tmp"] },
			{ workdir: "/tmp", sharedDir: "/tmp", linuxUser: "magi-w1" },
			"job-1",
		);
		const call = (headers: Record<string, string>) =>
			fetch(`http://127.0.0.1:${port}/tools/investigate`, {
				method: "POST",
				headers: {
					Authorization: `Bearer ${token}`,
					"Content-Type": "application/json",
					...headers,
				},
				body: JSON.stringify({
					question: "q",
					answer_schema: { type: "object" },
				}),
			});
		return { server, call };
	}

	it("refuses a malformed call id before anything runs", async () => {
		const loadSteps = vi.fn(async () => []);
		const { server, call } = await serve(loadSteps);
		try {
			const r = await call({ "X-Magi-Call-Id": "a b/../c" });
			expect(r.status).toBe(400);
			expect(loadSteps).not.toHaveBeenCalled();
		} finally {
			server.stop();
		}
	});

	it("looks up the steps of this job's agent and job only, and answers a finished call from them at no cost", async () => {
		const loadSteps = vi.fn(async () => finished);
		const { server, call } = await serve(loadSteps);
		try {
			const r = await call({ "X-Magi-Call-Id": "CR-9:abc:investigation" });
			expect(r.status).toBe(200);
			expect(loadSteps).toHaveBeenCalledWith(
				"a1",
				"job-1",
				"jobcall:CR-9:abc:investigation",
			);
			const body = (await r.json()) as {
				result: { content: { text: string }[] };
			};
			const out = JSON.parse(body.result.content[0].text);
			expect(out).toMatchObject({ answer: { verdict: "ok" }, continued: true });
		} finally {
			server.stop();
		}
	});
});

describe("createJobSpend.loadSteps", () => {
	it("reads a job's steps by value: this mission, agent, job and call", async () => {
		const s = spendCtx({ spentUsd: 1, capUsd: 5 });
		const loadSubAgentSteps = vi.fn(async () => []);
		(
			s.ctx.conversationRepo as unknown as Record<string, unknown>
		).loadSubAgentSteps = loadSubAgentSteps;
		await createJobSpend(s.ctx).loadSteps("a1", "job-7", "jobcall:x");
		expect(loadSubAgentSteps).toHaveBeenCalledWith(
			"a1",
			"m1",
			"jobcall:x",
			"job-7",
		);
	});
});
