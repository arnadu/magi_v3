/** Sub-agent hooks for tests: every stored step and every metered call, kept for assertions. */
import type { SubAgentStart } from "@magi/agent-config";
import type { Message } from "@mariozechner/pi-ai";
import type { LlmCallEvent } from "../src/llm-meter.js";
import type { SubAgentHooks } from "../src/tools/sub-agent-hooks.js";

/** What each recorded call is priced at. */
export const COST_PER_CALL_USD = 0.001;

export function recordingHooks(): {
	hooks: SubAgentHooks;
	steps: { toolUseId: string; msg: Message; start?: SubAgentStart }[];
	calls: LlmCallEvent[];
} {
	const steps: { toolUseId: string; msg: Message; start?: SubAgentStart }[] =
		[];
	const calls: LlmCallEvent[] = [];
	return {
		hooks: {
			onMessage: async (toolUseId, msg, start) =>
				void steps.push({ toolUseId, msg, ...(start ? { start } : {}) }),
			onLlmCall: async (event) => void calls.push(event),
			beforeLlmCall: async () => {},
			costOf: () => COST_PER_CALL_USD,
		},
		steps,
		calls,
	};
}
