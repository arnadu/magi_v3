/**
 * `conversationMessages`: every agent's conversation history, one document
 * per message, written by the worker's ConversationRepository. Compacted and
 * reflection documents stay in the collection but are excluded from prompts.
 */

import type { Message } from "@mariozechner/pi-ai";

/** A MAGI-internal message that replaces compacted history. */
export interface SummaryMessage {
	role: "summary";
	content: string;
}

/**
 * How to find an agent's current mental map: the most recently saved
 * snapshot. Never by turn number — an agent whose turn counter once reset
 * (reflection compacting with no summary, before 2026-10-17) has older
 * sessions under higher turn numbers, and a turn-number sort returned their
 * stale map at every wake-up (#102).
 */
export const LATEST_MENTAL_MAP_SORT = { savedAt: -1, _id: -1 } as const;

/**
 * On a sub-agent's first stored step: which tool ran it and what it needs to
 * be continued from its steps (ADR-0047 §4).
 */
export interface SubAgentStart {
	tool: "Investigate" | "Research" | "CreateImage";
	/** Investigate: the reference copy it read; a moved commit means starting over. */
	reference?: { name: string; commit: string };
	/** CreateImage: the job folder under `shared/images/` it writes to. */
	imageJobId?: string;
}

export interface ConversationDoc {
	agentId: string;
	missionId: string;
	turnNumber: number;
	seqInTurn: number;
	message: Message | SummaryMessage;
	savedAt: Date;
	/**
	 * Set to true by compact() when reflection has summarised this turn.
	 * Compacted documents are excluded from load() (prompt preparation) but
	 * retained in MongoDB for auditability and future RAG-based retrieval.
	 */
	compacted?: boolean;
	/**
	 * Set to true for messages produced by the reflection inner loop.
	 * Excluded from load() so they never appear in the agent's prompt context,
	 * but retained in MongoDB for debugging and future UI display.
	 */
	isReflection?: boolean;
	/** Which LLM call (0-based) within the session this message belongs to. */
	callSeq?: number;
	callId?: string;
	/** Mental map HTML snapshot at the time of this LLM call (AssistantMessages only). */
	mentalMapHtml?: string;
	/** Parent tool_use block id for sub-loop messages. */
	parentToolUseId?: string;
	/** For a background job's sub-agent (turnNumber 0, outside any turn): the job's id. */
	jobId?: string;
	/** On a sub-agent's first step. */
	subAgent?: SubAgentStart;
}
