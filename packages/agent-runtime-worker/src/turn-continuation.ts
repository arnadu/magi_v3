/**
 * The task of a turn that continues an interrupted one (ADR-0047 §3): why the
 * turn stopped, what was in progress, and, for a model error, what the agent
 * could change. The old turn's mail is already in the stored conversation,
 * as that turn's first message; when it is no longer in the live history
 * (reflection or the unreadable-history recovery compacted it, or the turn
 * stopped before its first step was stored) the note carries the mail again.
 */

import type { TurnEnd } from "@magi/agent-config";
import type { AssistantMessage, ToolResultMessage } from "@mariozechner/pi-ai";
import type { StoredMessage } from "./conversation-repository.js";
import { formatMessages } from "./prompt.js";
import { loadPrompt } from "./prompts.js";
import type { DispatchedTurn } from "./turn-records.js";

/** The longest a tool call's arguments are quoted in the note. */
const ARGS_PREVIEW = 200;

function reasonFor(endedBy: TurnEnd): string {
	const detail = endedBy.detail ? ` (${endedBy.detail})` : "";
	switch (endedBy.kind) {
		case "crash":
			return "the daemon stopped unexpectedly.";
		case "shutdown":
			return "the mission was stopped or redeployed.";
		case "thrown":
			return `an error in the platform${detail}.`;
		case "history-unreadable":
			return "your stored conversation could not be replayed, so it was replaced by a short note.";
		case "model-error":
			return `the model call failed${detail}.`;
		default:
			return `${endedBy.kind}${detail}.`;
	}
}

function adviceFor(endedBy: TurnEnd): string {
	if (endedBy.kind !== "model-error") return "";
	return (
		"The error came from the model call itself. If your request may have caused it (a very " +
		"large context, a huge tool output, a file read whole), change what you do: ask for less, " +
		"read in parts, use a lighter tool or another approach. If it looks like the provider's own " +
		"trouble (overloaded, timeout, rate limit), carry on as before.\n\n"
	);
}

/** The old turn's last tool calls and whether each got a result. */
function inProgressOf(history: StoredMessage[], oldTurn: number): string {
	const ofTurn = history.filter((sm) => sm.turnNumber === oldTurn);
	if (ofTurn.length === 0)
		return "not known: that turn's messages are no longer in your conversation.";
	const lastAssistant = ofTurn
		.map((sm) => sm.message)
		.filter((m): m is AssistantMessage => m.role === "assistant")
		.at(-1);
	const calls =
		lastAssistant?.content.filter((b) => b.type === "toolCall") ?? [];
	if (calls.length === 0) return "no tool call was in flight.";
	const results = new Map(
		ofTurn
			.map((sm) => sm.message)
			.filter((m): m is ToolResultMessage => m.role === "toolResult")
			.map((m) => [m.toolCallId, m]),
	);
	return calls
		.map((c) => {
			const args = JSON.stringify(c.arguments ?? {});
			const shown =
				args.length > ARGS_PREVIEW ? `${args.slice(0, ARGS_PREVIEW)}…` : args;
			const result = results.get(c.id);
			const lost =
				!result ||
				result.content.some(
					(b) => b.type === "text" && b.text.startsWith("Tool result was lost"),
				);
			return `- ${c.name} ${shown}: ${lost ? "its result was lost" : "it finished"}`;
		})
		.join("\n");
}

/** The task of a continuing turn. */
export function continuationTask(
	turn: DispatchedTurn & {
		continuation: NonNullable<DispatchedTurn["continuation"]>;
	},
	history: StoredMessage[],
): string {
	const { continues, endedBy } = turn.continuation;
	const mailInHistory = history.some(
		(sm) => sm.turnNumber === continues && sm.message.role === "user",
	);
	const mail =
		mailInHistory || turn.mail.length === 0
			? ""
			: `\n\nThe mail that turn was answering:\n\n${formatMessages(turn.mail)}`;
	return loadPrompt("continuation.md", {
		turn: continues,
		reason: reasonFor(endedBy),
		advice: adviceFor(endedBy),
		inProgress: inProgressOf(history, continues),
		mail,
	});
}
