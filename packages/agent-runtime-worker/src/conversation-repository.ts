import {
	type ConversationDoc,
	LATEST_MENTAL_MAP_SORT,
	type SubAgentStart,
	type SummaryMessage,
	storedCollection,
} from "@magi/agent-config";
import type { Message } from "@mariozechner/pi-ai";
import type { Collection, Db } from "mongodb";
import { excerptAround, matchedWords, queryWords } from "./memory-search.js";

/** Most recent messages with any of a query's words that are ranked when too few have all. */
const ANY_WORD_CANDIDATES = 200;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * MAGI-internal message type for reflection summaries.
 * Stored alongside pi-ai messages in conversationMessages but never sent to
 * the LLM verbatim — convertToLlm converts them to user messages.
 */
export type { SummaryMessage };

export interface StoredMessage {
	/**
	 * Incremented each time runAgent() is called for this agent × mission.
	 * This is the compaction anchor: compact(keepFrom) marks all documents
	 * with turnNumber < keepFrom as compacted (excluded from prompt, retained
	 * for auditability and future RAG-based memory retrieval).
	 */
	turnNumber: number;
	/** Verbatim pi-ai message or a MAGI-internal summary. */
	message: Message | SummaryMessage;
	/**
	 * Set to true for messages produced by the reflection inner loop.
	 * Excluded from load() so they never appear in the agent's prompt context,
	 * but retained in MongoDB for debugging and future UI display.
	 */
	isReflection?: boolean;
	/**
	 * Which LLM call (0-based) within the session produced/preceded this message.
	 * -1 for the task user message (before any LLM call).
	 * undefined for reflection messages.
	 */
	callSeq?: number;
	/** The `llmCallLog` entry that produced this assistant message (exact join; see loop.ts). */
	callId?: string;
	/**
	 * Snapshot of the agent's mental map HTML at the time of this LLM call.
	 * Only set on AssistantMessage documents.
	 */
	mentalMapHtml?: string;
	/**
	 * Set on sub-loop messages (e.g. Research tool inner loop).
	 * Holds the tool_use block id of the parent tool call that spawned this sub-loop.
	 */
	parentToolUseId?: string;
	/** A background job's sub-agent step (turnNumber 0): the job's id. */
	jobId?: string;
	/** On a sub-agent's first step: what it needs to be continued (ADR-0047 §4). */
	subAgent?: SubAgentStart;
}

/** A sub-agent's stored step, as it is continued from. */
export interface SubAgentStep {
	message: Message;
	subAgent?: SubAgentStart;
}

export interface ConversationRepository {
	/** Load all non-compacted messages for this agent on this mission, oldest first. */
	load(agentId: string, missionId: string): Promise<StoredMessage[]>;
	/** Append messages produced in the current turn. */
	append(
		agentId: string,
		missionId: string,
		messages: StoredMessage[],
	): Promise<void>;
	/**
	 * Mark all messages with turnNumber < keepFrom as compacted.
	 * Compacted documents are excluded from load() but kept in MongoDB for
	 * auditability and future RAG-based memory retrieval.
	 */
	compact(agentId: string, missionId: string, keepFrom: number): Promise<void>;
	/**
	 * Return the HTML of the most recently stored mental map for this agent,
	 * or null if none has been saved yet.
	 */
	loadMostRecentMentalMap(
		agentId: string,
		missionId: string,
	): Promise<string | null>;
	/**
	 * The highest turn number this agent has ever used — compacted and
	 * reflection documents included — or -1. A new turn takes the next one,
	 * so the counter never goes back, whatever compaction removed from load()
	 * (#102: a counter that restarted at 0 reused turn numbers).
	 */
	lastTurnNumber(agentId: string, missionId: string): Promise<number>;
	/**
	 * A sub-agent's stored steps, oldest first: those of the agent's own tool
	 * call `parentToolUseId`, or with `jobId`, of that background job's call.
	 * Matched on values only, scoped to the agent and the mission.
	 */
	loadSubAgentSteps(
		agentId: string,
		missionId: string,
		parentToolUseId: string,
		jobId?: string,
	): Promise<SubAgentStep[]>;
	/**
	 * Full-text search through ALL stored messages (including compacted and
	 * reflection) for this agent+mission. Used by AnalyzeMemories to recover
	 * content that was pruned from the in-memory context.
	 *
	 * The query is a few keywords, each matched on its own, case-insensitively
	 * (memory-search.ts): messages with every word come first, most recent
	 * first; when too few, messages with the most of them. At most `limit`.
	 */
	findRelevant(
		agentId: string,
		missionId: string,
		query: string,
		limit: number,
	): Promise<HistoryHit[]>;
}

// ---------------------------------------------------------------------------
// MongoDB implementation
/**
 * The collection's indexes, created at startup without blocking it: a failed
 * creation degrades a read to a scan, it never stops the repository.
 */
function ensureConversationIndexes(col: Collection<ConversationDoc>): void {
	// #102: an agent's current mental map is its newest snapshot (by savedAt).
	col
		.createIndex({ agentId: 1, missionId: 1, savedAt: -1 })
		.catch((e: unknown) =>
			console.warn(
				`[conversation-repository] Failed to create agentId/missionId/savedAt index: ${(e as Error).message} — loading the latest mental map falls back to a scan of the agent's messages`,
			),
		);
	// CR2: mission-wide reads (SearchMissionHistory, newest first) have no
	// agentId, so the unique index below cannot serve them.
	col
		.createIndex({ missionId: 1, savedAt: -1 })
		.catch((e: unknown) =>
			console.warn(
				`[conversation-repository] Failed to create missionId/savedAt index: ${(e as Error).message} — mission-wide history search falls back to a collection scan`,
			),
		);

	// A sub-agent's steps, read when it is continued (ADR-0047 §4); only its
	// steps carry a parentToolUseId, so the index holds nothing else.
	col
		.createIndex(
			{ agentId: 1, missionId: 1, parentToolUseId: 1 },
			{ partialFilterExpression: { parentToolUseId: { $exists: true } } },
		)
		.catch((e: unknown) =>
			console.warn(
				`[conversation-repository] Failed to create the sub-agent steps index: ${(e as Error).message} — continuing a sub-agent falls back to a scan of the agent's messages`,
			),
		);

	// Unique compound index — enforces exactly one message per position.
	// On first run after the Sprint 9→11 upgrade the index exists without
	// unique:true (error code 85 IndexOptionsConflict). Drop it and recreate.
	(async () => {
		const KEY = { agentId: 1, missionId: 1, turnNumber: 1, seqInTurn: 1 };
		const NAME = "agentId_1_missionId_1_turnNumber_1_seqInTurn_1";
		try {
			await col.createIndex(KEY, { unique: true });
		} catch (e: unknown) {
			const code = (e as { code?: number }).code;
			if (code === 85) {
				// Existing index lacks unique:true — drop and recreate.
				try {
					await col.dropIndex(NAME);
					await col.createIndex(KEY, { unique: true });
				} catch (e2: unknown) {
					console.warn(
						"[conversation-repository] Failed to recreate unique index:",
						(e2 as Error).message,
					);
				}
			} else {
				console.warn(
					"[conversation-repository] Failed to create index:",
					(e as Error).message,
				);
			}
		}
	})();
}

// ---------------------------------------------------------------------------

export function createMongoConversationRepository(
	db: Db,
): ConversationRepository {
	const col = storedCollection(db, "conversationMessages");

	ensureConversationIndexes(col);

	return {
		async load(agentId, missionId) {
			const docs = await col
				.find({
					agentId,
					missionId,
					compacted: { $ne: true },
					isReflection: { $ne: true },
					// Sub-loop messages (Research internal turns) are stored with
					// parentToolUseId set for the dashboard sessions tree. They must
					// not appear in the agent's LLM context — their tool_use/result
					// pairs interleave with main-loop messages and produce sequences
					// the Anthropic API rejects.
					parentToolUseId: { $exists: false },
				})
				.sort({ turnNumber: 1, seqInTurn: 1 })
				.toArray();
			return docs.map((d) => ({
				turnNumber: d.turnNumber,
				message: d.message,
				...(d.callSeq !== undefined ? { callSeq: d.callSeq } : {}),
				...(d.mentalMapHtml !== undefined
					? { mentalMapHtml: d.mentalMapHtml }
					: {}),
				...(d.parentToolUseId !== undefined
					? { parentToolUseId: d.parentToolUseId }
					: {}),
			}));
		},

		async append(agentId, missionId, messages) {
			if (messages.length === 0) return;
			// seqInTurn is computed by counting existing documents for the turn, then
			// inserting. This count-then-insert is non-atomic: correctness normally
			// relies on append() never being called concurrently for the same
			// (agentId, missionId, turnNumber), which the inner loop's serialised
			// onMessage callbacks maintain — but a turn retried after a transient LLM
			// error can re-enter the same turn while an earlier append is still in
			// flight. The unique index on (agentId, missionId, turnNumber, seqInTurn)
			// catches that as a duplicate-key error (11000); retry with a freshly
			// recomputed seqInTurn instead of crashing the agent.
			const MAX_ATTEMPTS = 5;
			for (const sm of messages) {
				let inserted = false;
				let lastError: unknown;
				for (let attempt = 1; attempt <= MAX_ATTEMPTS && !inserted; attempt++) {
					const seqInTurn = await col.countDocuments({
						agentId,
						missionId,
						turnNumber: sm.turnNumber,
					});
					try {
						await col.insertOne({
							agentId,
							missionId,
							turnNumber: sm.turnNumber,
							seqInTurn,
							message: sm.message,
							savedAt: new Date(),
							...(sm.isReflection ? { isReflection: true } : {}),
							...(sm.callSeq !== undefined ? { callSeq: sm.callSeq } : {}),
							...(sm.callId !== undefined ? { callId: sm.callId } : {}),
							...(sm.mentalMapHtml !== undefined
								? { mentalMapHtml: sm.mentalMapHtml }
								: {}),
							...(sm.parentToolUseId !== undefined
								? { parentToolUseId: sm.parentToolUseId }
								: {}),
							...(sm.jobId !== undefined ? { jobId: sm.jobId } : {}),
							...(sm.subAgent !== undefined ? { subAgent: sm.subAgent } : {}),
						});
						inserted = true;
					} catch (e: unknown) {
						lastError = e;
						if ((e as { code?: number }).code !== 11000) throw e;
					}
				}
				if (!inserted) throw lastError;
			}
		},

		async compact(agentId, missionId, keepFrom) {
			await col.updateMany(
				{ agentId, missionId, turnNumber: { $lt: keepFrom } },
				{ $set: { compacted: true } },
			);
		},

		async loadMostRecentMentalMap(agentId, missionId) {
			const doc = await col.findOne(
				{ agentId, missionId, mentalMapHtml: { $exists: true } },
				{ sort: LATEST_MENTAL_MAP_SORT },
			);
			return doc?.mentalMapHtml ?? null;
		},

		async loadSubAgentSteps(agentId, missionId, parentToolUseId, jobId) {
			const docs = await col
				.find({
					agentId,
					missionId,
					parentToolUseId,
					jobId: jobId === undefined ? { $exists: false } : jobId,
				})
				.sort({ turnNumber: 1, seqInTurn: 1, savedAt: 1 })
				.toArray();
			return docs.map((d) => ({
				message: d.message as Message,
				...(d.subAgent ? { subAgent: d.subAgent } : {}),
			}));
		},

		async lastTurnNumber(agentId, missionId) {
			const doc = await col.findOne(
				{ agentId, missionId },
				{ sort: { turnNumber: -1 }, projection: { turnNumber: 1 } },
			);
			return doc?.turnNumber ?? -1;
		},

		async findRelevant(agentId, missionId, query, limit) {
			return searchHistory(col, { missionId, agentId }, query, limit);
		},
	};
}

/** One message found by a history search. */
export interface HistoryHit {
	agentId: string;
	turnNumber: number;
	role: string;
	toolName?: string;
	savedAt: Date;
	excerpt: string;
	/** How many of the query's words the message contains, of `of`. */
	matched: number;
	of: number;
}

/**
 * Search stored messages, compacted and reflection ones included, for a few keywords
 * (memory-search.ts), in one agent's history or, without `agentId`, the whole mission's.
 * Messages with every word come first, most recent first; when too few, those with the most of
 * them. AnalyzeMemories and the mission copilot's SearchMissionHistory both search through here.
 */
export async function searchHistory(
	col: Collection<ConversationDoc>,
	scope: { missionId: string; agentId?: string },
	query: string,
	limit: number,
): Promise<HistoryHit[]> {
	const words = queryWords(query);
	if (words.length === 0) return [];
	// Both string content (user/summary messages) and array content (toolResult and assistant
	// messages: [{ type, text }]). Each word is escaped by queryWords, so it matches literally.
	const has = (w: string) => ({
		$or: [
			{ "message.content": { $regex: w, $options: "i" } },
			{ "message.content.text": { $regex: w, $options: "i" } },
		],
	});
	const where = scope.agentId
		? { missionId: scope.missionId, agentId: scope.agentId }
		: { missionId: scope.missionId };
	const found = await col
		.find({ ...where, $and: words.map(has) })
		.sort({ savedAt: -1 })
		.limit(limit)
		.toArray();
	if (found.length < limit && words.length > 1) {
		const seen = new Set(found.map((d) => String(d._id)));
		const some = await col
			.find({ ...where, $or: words.map(has) })
			.sort({ savedAt: -1 })
			.limit(ANY_WORD_CANDIDATES)
			.toArray();
		const ranked = some
			.filter((d) => !seen.has(String(d._id)))
			.map((d) => ({ d, n: matchedWords(messageText(d.message), words) }))
			.filter((x) => x.n > 0)
			.sort(
				(a, b) => b.n - a.n || b.d.savedAt.getTime() - a.d.savedAt.getTime(),
			);
		found.push(...ranked.slice(0, limit - found.length).map((x) => x.d));
	}
	return found.map((doc) => {
		const text = messageText(doc.message);
		return {
			agentId: doc.agentId,
			turnNumber: doc.turnNumber,
			role: doc.message.role,
			toolName:
				doc.message.role === "toolResult" ? doc.message.toolName : undefined,
			savedAt: doc.savedAt,
			excerpt: excerptAround(text, words),
			matched: matchedWords(text, words),
			of: words.length,
		};
	});
}

/** The searchable text of a stored message: its string content, or its text blocks joined. */
export function messageText(message: Message | SummaryMessage): string {
	const { content } = message;
	if (typeof content === "string") return content;
	const blocks: ReadonlyArray<{ type: string; text?: string }> = content;
	return blocks
		.map((b) => (b.type === "text" ? (b.text ?? "") : ""))
		.filter(Boolean)
		.join("\n");
}
