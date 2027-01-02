/**
 * The turn record and lifetime totals per agent.
 *
 *   - Per call    → `llmCallLog` (the audit trail, llm-call-log.ts)
 *   - Per turn    → `agentTurnStats` (this module: the turn record, ADR-0047)
 *   - Per agent   → `missionStats` (this module: lifetime totals)
 *
 * The turn record is written FIELD BY FIELD as each step happens: a model
 * call adds to its counters, a tool result adds its counts and appends what it
 * touched (`turn.record-incremental`). Nothing of a turn is kept in the
 * daemon's memory but its key, so a crash loses at most the step in flight and
 * two writers never overwrite each other.
 *
 * A turn's totals reach `missionStats` exactly once: in the transaction that
 * takes the turn out of `running` (complete, failed or interrupted), matched
 * only while it is still running. A crash between the two writes can no
 * longer lose or double them.
 *
 * Everything a limit is checked against is read fresh from MongoDB at
 * decision time: the running turn (`readTurn`) and the lifetime totals
 * (`readLifetime`, `readMissionSnapshot`). An earlier version cached lifetime
 * totals in memory and checked a mission's true spend ($60+) against a stale
 * $7 after a restart. A read costs milliseconds next to a model call's
 * seconds. Do not reintroduce a cache.
 *
 * Collections: `agentTurnStats`, `missionStats`.
 */

import {
	type AgentTurnStats,
	type MissionStats,
	type SentMessage,
	storedCollection,
	type TouchedFile,
	type TurnEnd,
} from "@magi/agent-config";
import type { Db } from "mongodb";
import { inTransaction } from "./mongo-transaction.js";

export type { AgentTurnStats, MissionStats, SentMessage, TouchedFile };

/** Token/cost figures for a single LLM call, fed to the collector. */
export interface LlmCallStats {
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
	costUsd: number;
}

/** Tool-result facts fed to the collector after each tool execution. */
export interface ToolResultStats {
	toolName: string;
	/** The tool-call arguments (used to extract file paths, recipients, URLs). */
	args: Record<string, unknown>;
	isError: boolean;
}

export interface TurnKey {
	missionId: string;
	agentId: string;
	turnNumber: number;
}

/** What one tool result adds to its turn's record. */
export interface ToolResultDelta {
	/** A field name: checked by `toolCountKey` before it reaches an update. */
	countKey: string;
	isError: boolean;
	file?: TouchedFile;
	message?: SentMessage;
	url?: string;
}

/** How a turn leaves `running`. */
export interface TurnClose {
	status: "complete" | "failed" | "interrupted";
	endedBy: TurnEnd;
	git?: { commit: string; changedFiles: { path: string; status: string }[] };
}

// ---------------------------------------------------------------------------
// Repository
// ---------------------------------------------------------------------------

export interface AgentStatsRepository {
	/** Create the turn record if it does not exist yet. */
	openTurn(turn: AgentTurnStats): Promise<void>;
	/** Add one model call to a running turn's counters. */
	addLlmCall(key: TurnKey, stats: LlmCallStats): Promise<void>;
	/** Add one tool result to a running turn's counts and lists. */
	addToolResult(key: TurnKey, delta: ToolResultDelta): Promise<void>;
	/**
	 * Take a running turn out of `running` and add its totals to the agent's
	 * lifetime totals, in one transaction. Returns the closed turn, or null if
	 * it was not running (already closed: nothing is added twice).
	 */
	closeTurn(key: TurnKey, close: TurnClose): Promise<AgentTurnStats | null>;
	/** The turn record as stored, or null. */
	loadTurn(key: TurnKey): Promise<AgentTurnStats | null>;
	/** Load lifetime totals for an agent, or null if none recorded yet. */
	loadMission(missionId: string, agentId: string): Promise<MissionStats | null>;
	/**
	 * Apply a lifetime cost delta outside any turn (reflection before its
	 * turn, a background job's call). Does not touch `lifetimeTurnCount` or
	 * `consecutiveZeroOutputTurns`.
	 */
	incrementLifetimeCostOnly(delta: {
		missionId: string;
		agentId: string;
		costUsd: number;
		llmCallCount: number;
	}): Promise<MissionStats>;
	/**
	 * Every agent's persisted lifetime cost plus its running turn's cost so
	 * far, for a mission-wide total. Always read fresh, never cached.
	 */
	readMissionSnapshot(
		missionId: string,
	): Promise<
		Array<{ agentId: string; lifetimeCostUsd: number; turnCostUsd: number }>
	>;
	/** Query turn docs for a mission, ascending by turnNumber. */
	queryTurns(filter: {
		missionId: string;
		agentId?: string;
	}): Promise<AgentTurnStats[]>;
	/** The agent's turns still `running` other than `exceptTurn`, oldest first. */
	listRunning(
		missionId: string,
		agentId: string,
		exceptTurn?: number,
	): Promise<TurnKey[]>;
}

const zeroOutputStreak = (turn: AgentTurnStats, prior: MissionStats | null) =>
	turn.filesWritten.length > 0 || turn.messagesSent.length > 0
		? 0
		: (prior?.consecutiveZeroOutputTurns ?? 0) + 1;

export function createMongoAgentStatsRepository(db: Db): AgentStatsRepository {
	const turns = storedCollection(db, "agentTurnStats");
	const missions = storedCollection(db, "missionStats");

	turns
		.createIndex({ missionId: 1, agentId: 1, turnNumber: 1 }, { unique: true })
		.catch((e: unknown) =>
			console.warn(
				"[agent-stats] Failed to create agentTurnStats index:",
				(e as Error).message,
			),
		);
	// Backs the windowed spend queries of ADR-0032 (24 h spend, 7-day baseline):
	// the unique index above only helps a missionId prefix scan.
	turns
		.createIndex({ missionId: 1, startedAt: 1 })
		.catch((e: unknown) =>
			console.warn(
				"[agent-stats] Failed to create agentTurnStats startedAt index:",
				(e as Error).message,
			),
		);
	missions
		.createIndex({ missionId: 1, agentId: 1 }, { unique: true })
		.catch((e: unknown) =>
			console.warn(
				"[agent-stats] Failed to create missionStats index:",
				(e as Error).message,
			),
		);

	const running = (key: TurnKey) => ({ ...key, status: "running" as const });

	return {
		async openTurn(turn) {
			const { missionId, agentId, turnNumber } = turn;
			await turns.updateOne(
				{ missionId, agentId, turnNumber },
				{ $setOnInsert: turn },
				{ upsert: true },
			);
		},

		async addLlmCall(key, stats) {
			const context =
				stats.inputTokens + stats.cacheReadTokens + stats.cacheWriteTokens;
			await turns.updateOne(running(key), {
				$inc: {
					llmCallCount: 1,
					inputTokens: stats.inputTokens,
					outputTokens: stats.outputTokens,
					cacheReadTokens: stats.cacheReadTokens,
					cacheWriteTokens: stats.cacheWriteTokens,
					costUsd: stats.costUsd,
				},
				$max: { peakContextTokens: context },
			});
		},

		async addToolResult(key, d) {
			const inc: Record<string, number> = { [`toolCalls.${d.countKey}`]: 1 };
			if (d.isError) inc[`toolErrors.${d.countKey}`] = 1;
			const push: Record<string, unknown> = {};
			if (d.file) push.filesWritten = d.file;
			if (d.message) push.messagesSent = d.message;
			if (d.url) push.urlsVisited = d.url;
			await turns.updateOne(running(key), {
				$inc: inc,
				...(Object.keys(push).length > 0 ? { $push: push } : {}),
			});
		},

		async closeTurn(key, close) {
			return inTransaction(db, async (session) => {
				const turn = await turns.findOne(running(key), { session });
				if (!turn) return null;
				const completedAt = new Date();
				const durationSeconds = Math.max(
					0,
					(completedAt.getTime() - turn.startedAt.getTime()) / 1000,
				);
				const claimed = await turns.updateOne(
					running(key),
					{
						$set: {
							status: close.status,
							endedBy: close.endedBy,
							completedAt,
							durationSeconds,
							...(close.git
								? {
										gitCommit: close.git.commit,
										gitChangedFiles: close.git.changedFiles,
									}
								: {}),
						},
					},
					{ session },
				);
				if (claimed.matchedCount === 0) return null;
				const { missionId, agentId } = key;
				const prior = await missions.findOne(
					{ missionId, agentId },
					{ session },
				);
				await missions.updateOne(
					{ missionId, agentId },
					{
						$inc: {
							lifetimeCostUsd: turn.costUsd,
							lifetimeLlmCallCount: turn.llmCallCount,
							lifetimeTurnCount: 1,
						},
						$set: {
							consecutiveZeroOutputTurns: zeroOutputStreak(turn, prior),
							lastTurnAt: completedAt,
						},
						$setOnInsert: { missionId, agentId },
					},
					{ upsert: true, session },
				);
				const { _id: _discarded, ...rest } = turn;
				return {
					...rest,
					status: close.status,
					endedBy: close.endedBy,
					completedAt,
					durationSeconds,
				} as AgentTurnStats;
			});
		},

		async loadTurn(key) {
			const doc = await turns.findOne(key);
			if (!doc) return null;
			const { _id: _discarded, ...rest } = doc;
			return rest as AgentTurnStats;
		},

		async loadMission(missionId, agentId) {
			const doc = await missions.findOne({ missionId, agentId });
			if (!doc) return null;
			const { _id: _discarded, ...rest } = doc;
			return rest as MissionStats;
		},

		async incrementLifetimeCostOnly(delta) {
			const { missionId, agentId } = delta;
			const result = await missions.findOneAndUpdate(
				{ missionId, agentId },
				{
					$inc: {
						lifetimeCostUsd: delta.costUsd,
						lifetimeLlmCallCount: delta.llmCallCount,
					},
					$setOnInsert: {
						missionId,
						agentId,
						lifetimeTurnCount: 0,
						consecutiveZeroOutputTurns: 0,
						lastTurnAt: new Date(),
					},
				},
				{ upsert: true, returnDocument: "after" },
			);
			const doc = result as MissionStats | null;
			return (
				doc ?? {
					missionId,
					agentId,
					lifetimeCostUsd: delta.costUsd,
					lifetimeLlmCallCount: delta.llmCallCount,
					lifetimeTurnCount: 0,
					consecutiveZeroOutputTurns: 0,
					lastTurnAt: new Date(),
				}
			);
		},

		async readMissionSnapshot(missionId) {
			const [lifetimeDocs, runningTurns] = await Promise.all([
				missions.find({ missionId }).toArray(),
				turns.find({ missionId, status: "running" }).toArray(),
			]);
			const turnCostByAgent = new Map<string, number>();
			for (const t of runningTurns) {
				turnCostByAgent.set(
					t.agentId,
					(turnCostByAgent.get(t.agentId) ?? 0) + t.costUsd,
				);
			}
			const agentIds = new Set<string>([
				...lifetimeDocs.map((d) => d.agentId),
				...turnCostByAgent.keys(),
			]);
			return [...agentIds].map((agentId) => ({
				agentId,
				lifetimeCostUsd:
					lifetimeDocs.find((d) => d.agentId === agentId)?.lifetimeCostUsd ?? 0,
				turnCostUsd: turnCostByAgent.get(agentId) ?? 0,
			}));
		},

		async queryTurns(filter) {
			const q: Record<string, unknown> = { missionId: filter.missionId };
			if (filter.agentId !== undefined) q.agentId = filter.agentId;
			const docs = await turns.find(q).sort({ turnNumber: 1 }).toArray();
			return docs.map(({ _id: _discarded, ...rest }) => rest as AgentTurnStats);
		},

		async listRunning(missionId, agentId, exceptTurn) {
			const docs = await turns
				.find({
					missionId,
					agentId,
					status: "running",
					...(exceptTurn !== undefined
						? { turnNumber: { $ne: exceptTurn } }
						: {}),
				})
				.sort({ turnNumber: 1 })
				.toArray();
			return docs.map((d) => ({
				missionId,
				agentId,
				turnNumber: d.turnNumber,
			}));
		},
	};
}

// ---------------------------------------------------------------------------
// Collector
// ---------------------------------------------------------------------------

/** File-writing tools whose `path` argument is recorded as a touched file. */
const FILE_WRITE_TOOLS = new Set(["WriteFile", "EditFile"]);
/** Tools whose `url` argument is recorded as a visited URL. */
const URL_TOOLS = new Set(["FetchUrl", "BrowseWeb"]);
/**
 * A tool name becomes a field name (`toolCalls.<name>`). The model chooses
 * the name, so anything that could address another field (a dot, a `$`, an
 * empty or huge key) is counted under `other` instead.
 */
const SAFE_COUNT_KEY = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

export function toolCountKey(toolName: string): string {
	return SAFE_COUNT_KEY.test(toolName) ? toolName : "other";
}

export function freshTurn(
	missionId: string,
	agentId: string,
	turnNumber: number,
	reflectionTriggered: boolean,
): AgentTurnStats {
	return {
		missionId,
		agentId,
		turnNumber,
		startedAt: new Date(),
		status: "running",
		llmCallCount: 0,
		inputTokens: 0,
		outputTokens: 0,
		cacheReadTokens: 0,
		cacheWriteTokens: 0,
		costUsd: 0,
		peakContextTokens: 0,
		toolCalls: {},
		toolErrors: {},
		filesWritten: [],
		messagesSent: [],
		urlsVisited: [],
		reflectionTriggered,
		interruptions: 0,
	};
}

/** What one tool result adds to the record, from the tool's name and arguments. */
export function toolResultDelta(stats: ToolResultStats): ToolResultDelta {
	const { toolName, args, isError } = stats;
	const delta: ToolResultDelta = { countKey: toolCountKey(toolName), isError };
	if (FILE_WRITE_TOOLS.has(toolName) && typeof args.path === "string") {
		delta.file = { path: args.path, tool: toolName };
	}
	if (toolName === "PostMessage") {
		// PostMessage accepts `to` as one id or a list (models usually send a
		// single string); both must count, or messages sent to one recipient
		// vanish from the turn stats.
		const to =
			typeof args.to === "string"
				? [args.to]
				: Array.isArray(args.to)
					? (args.to.filter((t) => typeof t === "string") as string[])
					: [];
		const subject = typeof args.subject === "string" ? args.subject : "";
		delta.message = { to, subject };
	}
	if (URL_TOOLS.has(toolName) && typeof args.url === "string") {
		delta.url = args.url;
	}
	return delta;
}

/**
 * Feeds each agent's running turn record. One instance per daemon; the only
 * thing it keeps per agent is which turn is running (its key).
 *
 * Lifecycle per turn:
 *   startTurn() → recordLlmCall()/recordToolResult() (repeated) → endTurn()
 *
 * A failed write is logged and never thrown into the agent loop (statistics
 * must not break a mission).
 */
export class StatsCollector {
	private readonly current = new Map<string, TurnKey>();

	constructor(private readonly repo: AgentStatsRepository) {}

	/**
	 * Begin a turn: create its record if the dispatch has not, and close any
	 * earlier turn of the agent still marked running (its process is gone:
	 * the dispatcher runs one turn per agent) as interrupted by a crash.
	 */
	async startTurn(
		missionId: string,
		agentId: string,
		turnNumber: number,
		reflectionTriggered: boolean,
	): Promise<void> {
		const key = { missionId, agentId, turnNumber };
		this.current.set(agentId, key);
		try {
			const stale = await this.repo.listRunning(missionId, agentId, turnNumber);
			for (const s of stale) {
				await this.repo.closeTurn(s, {
					status: "interrupted",
					endedBy: { kind: "crash", detail: "its process ended mid-turn" },
				});
			}
			if (stale.length > 0) {
				console.warn(
					`[agent-stats] closed ${stale.length} stale 'running' turn(s) for ${agentId} in ${missionId} as interrupted`,
				);
			}
		} catch (e) {
			console.error(
				`[agent-stats] closing stale running turns failed { missionId: ${missionId}, agentId: ${agentId} }: ${(e as Error).message} — they stay running until the next start`,
			);
		}
		await this.write(agentId, "create the turn record", (k) =>
			this.repo.openTurn(
				freshTurn(k.missionId, k.agentId, k.turnNumber, reflectionTriggered),
			),
		);
	}

	/** Add one LLM call to the running turn. */
	async recordLlmCall(agentId: string, stats: LlmCallStats): Promise<void> {
		await this.write(agentId, "add a model call", (k) =>
			this.repo.addLlmCall(k, stats),
		);
	}

	/** Add one tool result to the running turn. */
	async recordToolResult(
		agentId: string,
		stats: ToolResultStats,
	): Promise<void> {
		await this.write(agentId, "add a tool result", (k) =>
			this.repo.addToolResult(k, toolResultDelta(stats)),
		);
	}

	/**
	 * Close the running turn: its status and how it ended, and its totals
	 * added to the lifetime totals, in one transaction (exactly once).
	 * Returns the closed record, or null when nothing was closed.
	 */
	async endTurn(
		agentId: string,
		close: TurnClose,
	): Promise<AgentTurnStats | null> {
		const key = this.current.get(agentId);
		if (!key) return null;
		this.current.delete(agentId);
		try {
			return await this.repo.closeTurn(key, close);
		} catch (e) {
			console.error(
				`[agent-stats] failed to close the turn { missionId: ${key.missionId}, agentId: ${agentId}, turnNumber: ${key.turnNumber}, status: ${close.status} }: ${(e as Error).message} — it stays running and is closed as interrupted at the agent's next turn`,
			);
			return null;
		}
	}

	/** The running turn's record, read fresh (for limit checks). */
	async readTurn(agentId: string): Promise<AgentTurnStats | null> {
		const key = this.current.get(agentId);
		return key ? this.repo.loadTurn(key) : null;
	}

	/**
	 * Read lifetime totals fresh from `missionStats` — never cached. Callers
	 * that need restart-durable, always-correct totals (limit checks, cost
	 * attribution) must use this instead of any in-memory value.
	 */
	async readLifetime(
		missionId: string,
		agentId: string,
	): Promise<Readonly<MissionStats> | null> {
		return this.repo.loadMission(missionId, agentId);
	}

	/**
	 * Snapshot every agent's persisted lifetime cost plus in-flight turn cost,
	 * fresh from MongoDB — the basis for the mission-wide spend cap.
	 */
	async readMissionSnapshot(
		missionId: string,
	): Promise<
		Array<{ agentId: string; lifetimeCostUsd: number; turnCostUsd: number }>
	> {
		return this.repo.readMissionSnapshot(missionId);
	}

	/**
	 * Record an LLM call made outside any turn — reflection (before
	 * `startTurn`) or a background job's call through the Tool API — against
	 * the agent's lifetime totals, which the mission cap reads.
	 */
	async recordOutOfTurnCost(
		missionId: string,
		agentId: string,
		costUsd: number,
		source: "reflection" | "background job",
	): Promise<void> {
		try {
			await this.repo.incrementLifetimeCostOnly({
				missionId,
				agentId,
				costUsd,
				llmCallCount: 1,
			});
		} catch (e) {
			console.error(
				`[agent-stats] failed to record ${source} cost { missionId: ${missionId}, agentId: ${agentId}, costUsd: ${costUsd} }: ${(e as Error).message} — it is missing from the spend cap`,
			);
		}
	}

	private async write(
		agentId: string,
		what: string,
		op: (key: TurnKey) => Promise<void>,
	): Promise<void> {
		const key = this.current.get(agentId);
		if (!key) return;
		try {
			await op(key);
		} catch (e) {
			console.error(
				`[agent-stats] failed to ${what} { missionId: ${key.missionId}, agentId: ${agentId}, turnNumber: ${key.turnNumber} }: ${(e as Error).message} — the turn record misses this step`,
			);
		}
	}
}
