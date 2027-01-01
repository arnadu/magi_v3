/**
 * What MAGI sends to its providers, byte for byte, through the real pi-ai.
 *
 * A pi-ai upgrade changes requests without failing a type check: a reasoning
 * level raised, an output limit lifted, a header added. The snapshot makes each
 * such change a line in the diff, to be fixed or accepted with a reason.
 *
 * Accepted from 0.82.1 to 1.12.0:
 * - every request: the user agent names pi instead of the provider's SDK;
 * - Claude, direct: Anthropic's beta endpoint (`?beta=true`), same body;
 * - Claude through OpenRouter: the system prompt's role is `system`, not
 *   `developer`, and tools no longer carry `strict: false`, the default;
 * - the vision call: an output limit of 32,000 (MAX_OUTPUT_TOKENS), where the
 *   old registry said 4,096;
 * - Recraft and FLUX: OpenRouter's `/images` endpoint;
 * - images: no `usage.include`, which OpenRouter no longer needs to report cost.
 */

import type { Context, Message } from "@mariozechner/pi-ai";
import { type Static, Type } from "@sinclair/typebox";
import { afterEach, describe, expect, it, vi } from "vitest";
import { generateImage } from "../src/images/image-client.js";
import { meteredCompleteSimple } from "../src/llm-meter.js";
import type { InnerLoopConfig } from "../src/loop.js";
import { callLlmWithRetry } from "../src/loop-llm-call.js";
import { CLAUDE_SONNET, resolveModel } from "../src/models.js";
import {
	anthropicAnswer,
	chatAnswer,
	type SentRequest,
	stubProvider,
} from "./pi-ai-wire-fixture.js";

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

const PIXEL =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const USAGE = {
	prompt_tokens: 100,
	completion_tokens: 10,
	total_tokens: 110,
	cost: 0.001,
	is_byok: false,
};

const Params = Type.Object({
	path: Type.String({ description: "File to read" }),
	limit: Type.Optional(Type.Number()),
});
type Params = Static<typeof Params>;
const call: Params = { path: "a.txt" };

/** A turn under way: a thinking block, a tool call and its result, as the daemon stores them. */
function turnContext(model: { id: string; api: string; provider: string }) {
	const messages: Message[] = [
		{ role: "user", content: "Read a.txt", timestamp: 1 },
		{
			role: "assistant",
			content: [
				{
					type: "thinking",
					thinking: "I need the file.",
					thinkingSignature: "reasoning",
				},
				{ type: "toolCall", id: "call_1", name: "ReadFile", arguments: call },
			],
			api: model.api,
			provider: model.provider,
			model: model.id,
			usage: {
				input: 5,
				output: 5,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 10,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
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
	];
	const context: Context = {
		systemPrompt: "You are an agent.",
		messages,
		tools: [
			{ name: "ReadFile", description: "Read a file.", parameters: Params },
		],
	};
	return context;
}

/** One call as an agent's turn makes it: medium reasoning, a session, tools. */
async function turnRequest(
	modelId: string,
	answer: () => Response,
): Promise<SentRequest[]> {
	const model = resolveModel(modelId);
	const sent = stubProvider(answer);
	const config: InnerLoopConfig = {
		model,
		getSystemPrompt: () => "",
		task: "",
		tools: [],
		reasoning: "medium",
		sessionId: "mission:agent",
	};
	const message = await callLlmWithRetry(config, turnContext(model));
	expect(message.errorMessage).toBeUndefined();
	return sent;
}

describe("requests sent to the providers", () => {
	it("an agent's turn on glm-5.2", async () => {
		expect(
			await turnRequest("z-ai/glm-5.2", () => chatAnswer(USAGE)),
		).toMatchSnapshot();
	});

	it("an agent's turn on deepseek-chat (no reasoning)", async () => {
		expect(
			await turnRequest("deepseek/deepseek-chat", () => chatAnswer(USAGE)),
		).toMatchSnapshot();
	});

	it("an agent's turn on Claude, direct", async () => {
		expect(
			await turnRequest(CLAUDE_SONNET.id, () => anthropicAnswer()),
		).toMatchSnapshot();
	});

	it("an agent's turn on Claude, through OpenRouter", async () => {
		expect(
			await turnRequest("anthropic/claude-sonnet-5", () => chatAnswer(USAGE)),
		).toMatchSnapshot();
	});

	it("a tool's vision call", async () => {
		const sent = stubProvider(() => chatAnswer(USAGE));
		const response = await meteredCompleteSimple(
			resolveModel("mistralai/ministral-14b-2512"),
			{
				messages: [
					{
						role: "user",
						content: [
							{ type: "text", text: "Describe this image." },
							{ type: "image", mimeType: "image/png", data: PIXEL },
						],
						timestamp: 1,
					},
				],
			},
			undefined,
			undefined,
		);
		expect(response.errorMessage).toBeUndefined();
		expect(sent).toMatchSnapshot();
	});

	for (const modelId of [
		"recraft/recraft-v4.1-vector",
		"google/gemini-3.1-flash-lite-image",
	]) {
		it(`an image from ${modelId}`, async () => {
			const url = `data:image/png;base64,${PIXEL}`;
			const sent = stubProvider(() =>
				Response.json({
					id: "gen-1",
					model: modelId,
					choices: [
						{
							index: 0,
							finish_reason: "stop",
							message: {
								role: "assistant",
								content: "",
								images: [{ type: "image_url", image_url: { url } }],
							},
						},
					],
					data: [{ b64_json: PIXEL, media_type: "image/png" }],
					usage: USAGE,
				}),
			);
			const result = await generateImage({
				modelId,
				prompt: "A green leaf.",
				aspectRatio: "16:9",
				references: [{ mimeType: "image/png", data: PIXEL }],
			});
			expect(result).toMatchObject({ costUsd: 0.001, costEstimated: false });
			expect(sent).toMatchSnapshot();
		});
	}
});
