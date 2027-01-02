/**
 * Continuing a sub-agent from its stored steps (ADR-0047 §4): what it already
 * spent of its budgets, a result for every call cut off in flight, and
 * whether it had already answered. Investigate, Research and the image agent
 * resume their loop from this; the platform chooses between continuing and
 * starting again (`runOrContinue`) for a continued turn and a job's repeated
 * call alike.
 */

import type { SubAgentStart } from "@magi/agent-config";
import type {
	AssistantMessage,
	Message,
	ToolResultMessage,
} from "@mariozechner/pi-ai";
import type { SubAgentStep } from "../conversation-repository.js";
import type { MagiTool, ToolResult } from "../tools.js";

/** The task a resumed sub-agent is given, after its stored steps. */
export const CONTINUE_NOTE =
	"[Platform note] Your work on this was interrupted (the daemon stopped or restarted) and now continues. " +
	"Carry on from where you stopped. A tool result marked lost did not finish, or finished without its result being saved: check its effect before repeating it.";

export interface Resume {
	/** The stored steps, with a lost result after every call that has none. */
	messages: Message[];
	/** The lost results added, to be stored like any other step. */
	lost: ToolResultMessage[];
	turnsUsed: number;
	msUsed: number;
	usdUsed: number;
	/** The last step is a final answer: nothing is left to run. */
	finished: boolean;
	start?: SubAgentStart;
}

function lostResult(id: string, name: string): ToolResultMessage {
	return {
		role: "toolResult",
		toolCallId: id,
		toolName: name,
		content: [
			{
				type: "text",
				text: `Tool result was lost — the work was interrupted before ${name} completed. Treat the call as failed; re-run it only if its effect is not visible.`,
			},
		],
		isError: true,
		timestamp: Date.now(),
	};
}

/**
 * The stored steps as the resumed loop starts from them: those of its latest
 * run, from the last step marked as a start (a run that started over marks
 * its first step again).
 */
export function resumeFrom(allSteps: SubAgentStep[]): Resume {
	let from = 0;
	allSteps.forEach((s, i) => {
		if (s.subAgent !== undefined) from = i;
	});
	const steps = allSteps.slice(from);
	const messages: Message[] = [];
	const lost: ToolResultMessage[] = [];
	let waiting = new Map<string, string>();
	const closeWaiting = () => {
		for (const [id, name] of waiting) {
			const r = lostResult(id, name);
			lost.push(r);
			messages.push(r);
		}
		waiting = new Map();
	};
	for (const { message } of steps) {
		if (message.role === "toolResult") {
			waiting.delete(message.toolCallId);
			messages.push(message);
			continue;
		}
		closeWaiting();
		messages.push(message);
		if (message.role === "assistant") {
			for (const b of message.content) {
				if (b.type === "toolCall") waiting.set(b.id, b.name);
			}
		}
	}
	closeWaiting();
	const answers = messages.filter(
		(m): m is AssistantMessage => m.role === "assistant",
	);
	const last = steps.at(-1)?.message;
	const finished =
		last?.role === "assistant" &&
		last.stopReason !== "error" &&
		last.stopReason !== "aborted" &&
		!last.content.some((b) => b.type === "toolCall");
	const times = steps
		.map((s) => s.message.timestamp)
		.filter((t): t is number => typeof t === "number");
	return {
		messages,
		lost,
		turnsUsed: answers.length,
		msUsed: times.length > 1 ? Math.max(...times) - Math.min(...times) : 0,
		usdUsed: answers.reduce((sum, m) => sum + (m.usage?.cost?.total ?? 0), 0),
		finished,
		...(steps[0]?.subAgent ? { start: steps[0].subAgent } : {}),
	};
}

/** Continue the sub-agent from its steps when it has some and can; otherwise run the call. */
export function runOrContinue(
	tool: MagiTool,
	toolCallId: string,
	args: Record<string, unknown>,
	steps: SubAgentStep[],
	signal?: AbortSignal,
): Promise<ToolResult> {
	if (steps.length > 0 && tool.continueFrom)
		return tool.continueFrom(toolCallId, args, steps, signal);
	return tool.execute(toolCallId, args, signal);
}
