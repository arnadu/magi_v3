/**
 * What MAGI relies on in pi-ai's reading of a provider's answer: the charge the
 * meters record, the errors the loop retries, and the replay of conversations
 * stored by an earlier release. Raw answers through the real pi-ai, so an
 * upgrade that changes any of them fails here first (ADR-0023).
 */

import type { Context, Message } from "@mariozechner/pi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type LlmCallEvent, resolveEventCost } from "../src/llm-meter.js";
import {
	callLlmWithRetry,
	is429,
	isTransientError,
} from "../src/loop-llm-call.js";
import { CLAUDE_SONNET, piModels, resolveModel } from "../src/models.js";
import {
	type Answer,
	anthropicAnswer,
	chatAnswer,
	stubProvider,
} from "./pi-ai-wire-fixture.js";

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

const GLM = "z-ai/glm-5.2";
const TOKENS = {
	prompt_tokens: 1000,
	completion_tokens: 100,
	total_tokens: 1100,
};
const hello: Context = {
	messages: [{ role: "user", content: "hi", timestamp: 1 }],
};

async function call(modelId: string, answer: Answer, context = hello) {
	const model = resolveModel(modelId);
	const sent = stubProvider(answer);
	const response = await piModels.completeSimple(model, context);
	const event: LlmCallEvent = {
		systemPrompt: "",
		messages: [],
		toolNames: [],
		response,
	};
	return { sent, response, ...resolveEventCost(event, model) };
}

describe("the charge recorded for an OpenRouter call", () => {
	it("is the one OpenRouter reports", async () => {
		const r = await call(GLM, () =>
			chatAnswer({ ...TOKENS, cost: 0.0123, is_byok: false }),
		);
		expect(r.cost.totalCostUsd).toBe(0.0123);
		expect(r.costEstimated).toBe(false);
	});

	it("includes what the upstream billed when the call used our own key", async () => {
		const r = await call(GLM, () =>
			chatAnswer({
				...TOKENS,
				cost: 0.001,
				is_byok: true,
				cost_details: { upstream_inference_cost: 0.02 },
			}),
		);
		expect(r.cost.totalCostUsd).toBeCloseTo(0.021, 10);
		expect(r.costEstimated).toBe(false);
	});

	it("is an estimate, marked as one, when no charge can be trusted", async () => {
		for (const usage of [TOKENS, { ...TOKENS, cost: 0.0123 }]) {
			const r = await call(GLM, () => chatAnswer(usage));
			expect(r.costEstimated).toBe(true);
			expect(r.cost.totalCostUsd).toBeGreaterThan(0);
			expect(r.cost.totalCostUsd).not.toBe(0.0123);
		}
	});
});

describe("provider errors, as the loop recognises them", () => {
	const refusal = (status: number, message: string) => () =>
		Response.json({ error: { code: status, message } }, { status });

	for (const id of [GLM, CLAUDE_SONNET.id]) {
		it(`${id}: a rate limit is retryable, and pi-ai does not retry it itself`, async () => {
			const r = await call(id, refusal(429, "Rate limit exceeded"));
			expect(is429(r.response)).toBe(true);
			expect(r.sent).toHaveLength(1);
		});

		it(`${id}: a credit refusal keeps its status and is not retryable`, async () => {
			const r = await call(id, refusal(402, "Insufficient credits"));
			expect(r.response.stopReason).toBe("error");
			expect(r.response.errorMessage).toContain("402");
			expect(is429(r.response) || isTransientError(r.response)).toBe(false);
		});

		it(`${id}: a stream cut before its end is transient`, async () => {
			const r = await call(id, async () => {
				const whole = id === GLM ? chatAnswer(TOKENS) : anthropicAnswer();
				const text = await whole.text();
				return new Response(text.slice(0, text.indexOf("\n\n") + 2), {
					headers: { "content-type": "text/event-stream" },
				});
			});
			expect(r.response.stopReason).toBe("error");
			expect(isTransientError(r.response), r.response.errorMessage).toBe(true);
		});
	}

	it("a stalled call ends at our own deadline, as an error and not an abort", async () => {
		vi.stubEnv("OPENROUTER_API_KEY", "test-key");
		vi.stubGlobal(
			"fetch",
			(_input: unknown, init?: RequestInit) =>
				new Promise((_resolve, reject) => {
					init?.signal?.addEventListener("abort", () =>
						reject(new DOMException("Aborted", "AbortError")),
					);
				}),
		);
		const message = await callLlmWithRetry(
			{
				model: resolveModel(GLM),
				getSystemPrompt: () => "",
				task: "",
				tools: [],
				llmCallTimeoutMs: 50,
			},
			hello,
		);
		expect(message.stopReason).toBe("error");
		expect(message.errorMessage).toMatch(/exceeded its 0\.05s deadline/);
	});
});

describe("a conversation stored by pi-ai 0.82.1", () => {
	/** As MongoDB returns it, with the old patch's cost field. */
	const stored = (modelId: string): Message[] =>
		JSON.parse(
			JSON.stringify([
				{ role: "user", content: "Read a.txt", timestamp: 1 },
				{
					role: "assistant",
					content: [
						{
							type: "thinking",
							thinking: "I need the file.",
							thinkingSignature: "reasoning",
						},
						{
							type: "toolCall",
							id: "call_1",
							name: "ReadFile",
							arguments: { path: "a.txt" },
						},
					],
					api: "openai-completions",
					provider: "openrouter",
					model: modelId,
					usage: {
						input: 5,
						output: 5,
						cacheRead: 0,
						cacheWrite: 0,
						totalTokens: 10,
						cost: {
							input: 0,
							output: 0,
							cacheRead: 0,
							cacheWrite: 0,
							total: 0,
						},
						providerCost: 0.01,
					},
					stopReason: "toolUse",
					timestamp: 2,
				},
				{
					role: "toolResult",
					toolCallId: "call_1",
					toolName: "ReadFile",
					content: [{ type: "text", text: "hello" }],
					isError: false,
					timestamp: 3,
				},
			]),
		);

	it("replays with its reasoning, on glm and on Claude", async () => {
		for (const id of [GLM, "anthropic/claude-sonnet-5"]) {
			const r = await call(id, () => chatAnswer(TOKENS), {
				messages: stored(id),
			});
			expect(r.response.stopReason, id).toBe("stop");
			const body = JSON.stringify(r.sent[0].body);
			expect(body, id).toContain("I need the file.");
			expect(body, id).toContain("call_1");
		}
	});
});
