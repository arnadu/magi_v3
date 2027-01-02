/**
 * Why a turn ended, as the turn record states it (ADR-0047).
 *
 * A turn stopped on purpose (its wall-clock limit, a spend limit) carries the
 * reason on its abort signal, so the close can tell it from a shutdown. An
 * abort without a reason is the process stopping: the turn is interrupted and
 * continued at the next start.
 */

import type { AssistantMessage, Message } from "@mariozechner/pi-ai";
import type { TurnClose } from "./agent-stats.js";

/** A deliberate stop of one turn: it ends as `failed`, not continued. */
export interface TurnStop {
	readonly turnStop: "timeout" | "limit";
	readonly detail: string;
}

export function turnStop(kind: TurnStop["turnStop"], detail: string): TurnStop {
	return { turnStop: kind, detail };
}

function stopOf(signal: AbortSignal | undefined): TurnStop | undefined {
	const r = signal?.reason as Partial<TurnStop> | undefined;
	return r && (r.turnStop === "timeout" || r.turnStop === "limit")
		? (r as TurnStop)
		: undefined;
}

/** What the runner knows when a turn is over. */
export interface TurnOutcome {
	signal: AbortSignal | undefined;
	/** The messages of the attempt that counts (empty when the loop never ran). */
	messages: Message[];
	/** The loop's last call was cut by its own per-call deadline. */
	lastCallAborted: boolean;
	/** The first call failed on the stored history's structure (compacted since). */
	historyUnreadable?: boolean;
	/** A per-turn hard limit ended it (LimitExceededError). */
	hardLimit?: string;
	/** The runner threw this (a store failure, a bug). */
	thrown?: Error;
	/** The model the loop called, for a model error's detail. */
	modelId: string;
}

/** The status and reason the turn is closed with. */
export function turnCloseFor(
	o: TurnOutcome,
): Pick<TurnClose, "status" | "endedBy"> {
	if (o.hardLimit)
		return {
			status: "failed",
			endedBy: { kind: "limit", detail: o.hardLimit },
		};
	if (o.signal?.aborted) {
		const stop = stopOf(o.signal);
		if (stop)
			return {
				status: "failed",
				endedBy: { kind: stop.turnStop, detail: stop.detail },
			};
		return {
			status: "interrupted",
			endedBy: { kind: "shutdown", detail: "the process was stopping" },
		};
	}
	if (o.thrown)
		return {
			status: "interrupted",
			endedBy: { kind: "thrown", detail: o.thrown.message },
		};
	if (o.historyUnreadable)
		return {
			status: "interrupted",
			endedBy: {
				kind: "history-unreadable",
				detail:
					"the stored conversation could not be replayed and was compacted",
			},
		};
	if (o.lastCallAborted)
		return {
			status: "interrupted",
			endedBy: {
				kind: "model-error",
				detail: `${o.modelId}: the model call did not answer within its deadline`,
			},
		};
	const last = o.messages.at(-1);
	if (last?.role === "assistant" && last.stopReason === "error")
		return {
			status: "interrupted",
			endedBy: {
				kind: "model-error",
				detail: `${o.modelId}: ${(last as AssistantMessage).errorMessage ?? "the provider returned an error"}`,
			},
		};
	return { status: "complete", endedBy: { kind: "normal" } };
}
