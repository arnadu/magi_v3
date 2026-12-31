/**
 * Stands in for the providers at `fetch`: records each request pi-ai sends and
 * answers with a canned provider response. Offline, and with keys that are not
 * real, so a recorded request can be committed as a snapshot.
 */

import { vi } from "vitest";

export interface SentRequest {
	url: string;
	headers: Record<string, string>;
	body: unknown;
}

export type Answer = () => Response | Promise<Response>;

/** Differ by machine, runtime or library build, and carry no meaning for the provider. */
const IGNORED_HEADERS = /^(x-stainless-|content-length$|accept-encoding$)/;
const SECRET_HEADERS = new Set(["authorization", "x-api-key"]);

function recordedHeaders(headers: Headers): Record<string, string> {
	const kept: [string, string][] = [];
	headers.forEach((value, name) => {
		if (IGNORED_HEADERS.test(name)) return;
		if (SECRET_HEADERS.has(name)) kept.push([name, "[key]"]);
		else if (name === "user-agent")
			kept.push([name, value.replace(/[ /(].*$/, "")]);
		else kept.push([name, value]);
	});
	return Object.fromEntries(kept.sort(([a], [b]) => a.localeCompare(b)));
}

/** Replace `fetch` for a test; `sent` fills with the requests made. Undone by `vi.unstubAllGlobals()`. */
export function stubProvider(answer: Answer): SentRequest[] {
	vi.stubEnv("OPENROUTER_API_KEY", "test-openrouter-key");
	vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
	const sent: SentRequest[] = [];
	vi.stubGlobal(
		"fetch",
		async (input: string | URL | Request, init?: RequestInit) => {
			const request = new Request(input, init);
			sent.push({
				url: request.url,
				headers: recordedHeaders(request.headers),
				body: JSON.parse(await request.text()),
			});
			return answer();
		},
	);
	return sent;
}

function eventStream(lines: string[]): Response {
	return new Response(lines.join(""), {
		headers: { "content-type": "text/event-stream" },
	});
}

/** An OpenAI-style streamed answer, ending with OpenRouter's `usage` block. */
export function chatAnswer(usage: Record<string, unknown>): Response {
	const chunk = (o: object) =>
		`data: ${JSON.stringify({ id: "gen-1", object: "chat.completion.chunk", created: 1, model: "m", ...o })}\n\n`;
	return eventStream([
		chunk({
			choices: [{ index: 0, delta: { role: "assistant", content: "ok" } }],
		}),
		chunk({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }),
		chunk({ choices: [], usage }),
		"data: [DONE]\n\n",
	]);
}

/** An Anthropic-style streamed answer; `usage` closes it, as OpenRouter's billing fields do. */
export function anthropicAnswer(usage: Record<string, unknown> = {}): Response {
	const event = (type: string, o: object) =>
		`event: ${type}\ndata: ${JSON.stringify({ type, ...o })}\n\n`;
	return eventStream([
		event("message_start", {
			message: {
				id: "msg-1",
				type: "message",
				role: "assistant",
				model: "m",
				content: [],
				stop_reason: null,
				stop_sequence: null,
				usage: { input_tokens: 10, output_tokens: 1 },
			},
		}),
		event("content_block_start", {
			index: 0,
			content_block: { type: "text", text: "" },
		}),
		event("content_block_delta", {
			index: 0,
			delta: { type: "text_delta", text: "ok" },
		}),
		event("content_block_stop", { index: 0 }),
		event("message_delta", {
			delta: { stop_reason: "end_turn", stop_sequence: null },
			usage: { output_tokens: 2, ...usage },
		}),
		event("message_stop", {}),
	]);
}
