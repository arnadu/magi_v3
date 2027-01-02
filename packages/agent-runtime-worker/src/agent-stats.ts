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
 * Collections: `agentTurnStats`, `missionStats` (stored by
 * agent-stats-repository.ts).
 */

import type {
	AgentTurnStats,
	MissionStats,
	SentMessage,
	TouchedFile,
} from "@magi/agent-config";

export type { AgentTurnStats, MissionStats, SentMessage, TouchedFile };

/** Tool-result facts fed to the collector after each tool execution. */
export interface ToolResultStats {
	toolName: string;
	/** The tool-call arguments (used to extract file paths, recipients, URLs). */
	args: Record<string, unknown>;
	isError: boolean;
}

import type {
	AgentStatsRepository,
	LlmCallStats,
	ToolResultDelta,
	TurnClose,
	TurnKey,
} from "./agent-stats-repository.js";

export type {
	AgentStatsRepository,
	LlmCallStats,
	ToolResultDelta,
	TurnClose,
	TurnKey,
};
export { createMongoAgentStatsRepository } from "./agent-stats-repository.js";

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
	 * Begin a turn, before its first model call (reflection's included): create
	 * its record if the dispatch has not, and close any earlier turn of the
	 * agent still marked running (its process is gone: the dispatcher runs one
	 * turn per agent) as interrupted by a crash.
	 */
	async startTurn(
		missionId: string,
		agentId: string,
		turnNumber: number,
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
				freshTurn(k.missionId, k.agentId, k.turnNumber, false),
			),
		);
	}

	/**
	 * At startup, before the first dispatch: every turn still `running` was
	 * left by a process that is gone (the pid lock guarantees it), so it is
	 * closed as interrupted by a crash, to be continued (ADR-0047).
	 */
	async closeCrashed(missionId: string): Promise<number> {
		const stale = await this.repo.listRunningInMission(missionId);
		for (const key of stale) {
			await this.repo.closeTurn(key, {
				status: "interrupted",
				endedBy: { kind: "crash", detail: "its process ended mid-turn" },
			});
		}
		if (stale.length > 0) {
			console.warn(
				`[agent-stats] closed ${stale.length} turn(s) left running in ${missionId} as interrupted, to be continued`,
			);
		}
		return stale.length;
	}

	/** The running turn began by reflecting on the previous session. */
	async noteReflection(agentId: string): Promise<void> {
		await this.write(agentId, "mark the turn as reflected", (k) =>
			this.repo.markReflection(k),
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
	 * Record an LLM call made outside any turn — a background job's call
	 * through the Tool API — against
	 * the agent's lifetime totals, which the mission cap reads.
	 */
	async recordOutOfTurnCost(
		missionId: string,
		agentId: string,
		costUsd: number,
		source: "background job",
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
