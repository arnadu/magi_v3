/**
 * Where the turn records and lifetime totals are stored (`agentTurnStats`,
 * `missionStats`); the collector in agent-stats.ts is its only writer.
 */

import {
	type AgentTurnStats,
	type MissionStats,
	type SentMessage,
	storedCollection,
	type TouchedFile,
	type TurnEnd,
} from "@magi/agent-config";
import type { Collection, Db } from "mongodb";
import { inTransaction } from "./mongo-transaction.js";

/** Token/cost figures for a single LLM call, fed to the collector. */
export interface LlmCallStats {
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
	costUsd: number;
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
	/** Record that the turn began by reflecting on the previous session. */
	markReflection(key: TurnKey): Promise<void>;
	/** The turn record as stored, or null. */
	loadTurn(key: TurnKey): Promise<AgentTurnStats | null>;
	/** Load lifetime totals for an agent, or null if none recorded yet. */
	loadMission(missionId: string, agentId: string): Promise<MissionStats | null>;
	/**
	 * Apply a lifetime cost delta outside any turn (a background job's
	 * call). Does not touch `lifetimeTurnCount` or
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
	/** Every turn of the mission still `running`, oldest first. */
	listRunningInMission(missionId: string): Promise<TurnKey[]>;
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

	ensureIndexes(turns, missions);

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

		closeTurn: (key, close) =>
			closeInTransaction(db, { turns, missions }, key, close),

		async markReflection(key) {
			await turns.updateOne(key, { $set: { reflectionTriggered: true } });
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

		incrementLifetimeCostOnly: (delta) => addCostOutsideTurns(missions, delta),

		readMissionSnapshot: (missionId) =>
			missionSnapshot({ turns, missions }, missionId),

		async queryTurns(filter) {
			const q: Record<string, unknown> = { missionId: filter.missionId };
			if (filter.agentId !== undefined) q.agentId = filter.agentId;
			const docs = await turns.find(q).sort({ turnNumber: 1 }).toArray();
			return docs.map(({ _id: _discarded, ...rest }) => rest as AgentTurnStats);
		},

		async listRunningInMission(missionId) {
			const docs = await turns
				.find({ missionId, status: "running" })
				.sort({ turnNumber: 1 })
				.toArray();
			return docs.map((d) => ({
				missionId,
				agentId: d.agentId,
				turnNumber: d.turnNumber,
			}));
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

const running = (key: TurnKey) => ({ ...key, status: "running" as const });

type TurnsCol = Collection<AgentTurnStats>;
type MissionsCol = Collection<MissionStats>;

function ensureIndexes(turns: TurnsCol, missions: MissionsCol): void {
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
}

/**
 * Take a running turn out of `running` and add its totals to the agent's
 * lifetime totals, in one transaction, matched only while it runs: a second
 * close finds nothing and adds nothing.
 */
async function closeInTransaction(
	db: Db,
	{ turns, missions }: { turns: TurnsCol; missions: MissionsCol },
	key: TurnKey,
	close: TurnClose,
): Promise<AgentTurnStats | null> {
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
		const prior = await missions.findOne({ missionId, agentId }, { session });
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
}

/** Every agent's lifetime cost plus its running turn's cost so far, read fresh. */
async function missionSnapshot(
	{ turns, missions }: { turns: TurnsCol; missions: MissionsCol },
	missionId: string,
): Promise<
	Array<{ agentId: string; lifetimeCostUsd: number; turnCostUsd: number }>
> {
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
}

/** Add a cost made outside any turn to the agent's lifetime totals. */
async function addCostOutsideTurns(
	missions: MissionsCol,
	delta: Parameters<AgentStatsRepository["incrementLifetimeCostOnly"]>[0],
): Promise<MissionStats> {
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
}
