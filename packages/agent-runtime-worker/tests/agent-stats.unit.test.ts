import type { Db } from "mongodb";
import { beforeEach, describe, expect, it } from "vitest";
import { fakeDb } from "../../control-plane/tests/support/fake-db.js";
import {
	type AgentStatsRepository,
	type AgentTurnStats,
	createMongoAgentStatsRepository,
	type MissionStats,
	StatsCollector,
	type TurnClose,
	toolCountKey,
} from "../src/agent-stats.js";

// The real MongoDB repository over an in-memory fake database: the
// collector's writes go through the same $inc / $push / $max updates and the
// same close transaction as in production.
function seedLifetime(
	data: Record<string, Record<string, unknown>[]>,
	m: Partial<MissionStats> & { agentId: string },
): void {
	data.missionStats ??= [];
	data.missionStats.push({
		missionId: MISSION,
		lifetimeCostUsd: 0,
		lifetimeLlmCallCount: 0,
		lifetimeTurnCount: 0,
		consecutiveZeroOutputTurns: 0,
		lastTurnAt: new Date(),
		...m,
	});
}

const DONE: TurnClose = { status: "complete", endedBy: { kind: "normal" } };

const MISSION = "m1";
const AGENT = "analyst";

describe("StatsCollector", () => {
	let repo: AgentStatsRepository;
	let collector: StatsCollector;
	let data: Record<string, Record<string, unknown>[]>;

	beforeEach(() => {
		const fake = fakeDb();
		data = fake.data;
		repo = createMongoAgentStatsRepository(fake.db);
		collector = new StatsCollector(repo);
	});

	function turnDoc(
		turnNumber = 0,
		agentId = AGENT,
	): AgentTurnStats | undefined {
		return (data.agentTurnStats ?? []).find(
			(t) => t.agentId === agentId && t.turnNumber === turnNumber,
		) as AgentTurnStats | undefined;
	}

	it("closeCrashed interrupts every turn left running in the mission, counting each cost once", async () => {
		await collector.startTurn(MISSION, "a", 0);
		await collector.recordLlmCall("a", {
			inputTokens: 1,
			outputTokens: 1,
			cacheReadTokens: 0,
			cacheWriteTokens: 0,
			costUsd: 0.5,
		});
		await collector.startTurn(MISSION, "b", 3);
		const fresh = new StatsCollector(repo);
		expect(await fresh.closeCrashed(MISSION)).toBe(2);
		expect(turnDoc(0, "a")).toMatchObject({
			status: "interrupted",
			endedBy: { kind: "crash" },
		});
		expect(turnDoc(3, "b")?.status).toBe("interrupted");
		expect(await fresh.closeCrashed(MISSION)).toBe(0);
		expect((await repo.loadMission(MISSION, "a"))?.lifetimeCostUsd).toBe(0.5);
	});

	it("writes a running turn doc on startTurn", async () => {
		await collector.startTurn(MISSION, AGENT, 0);
		const doc = turnDoc();
		expect(doc?.status).toBe("running");
		expect(doc?.llmCallCount).toBe(0);
		expect(doc?.reflectionTriggered).toBe(false);
	});

	it("closes a stale 'running' turn left over from a crash as interrupted when the next turn starts, counting its cost once", async () => {
		// Turn 0 starts, spends, and never finalizes (its process died).
		await collector.startTurn(MISSION, AGENT, 0);
		await collector.recordLlmCall(AGENT, {
			inputTokens: 1,
			outputTokens: 1,
			cacheReadTokens: 0,
			cacheWriteTokens: 0,
			costUsd: 0.4,
		});
		expect(turnDoc(0)?.status).toBe("running");

		// Turn 1 starting is proof turn 0 is no longer really running.
		await collector.startTurn(MISSION, AGENT, 1);
		expect(turnDoc(0)?.status).toBe("interrupted");
		expect(turnDoc(0)?.endedBy?.kind).toBe("crash");
		expect(turnDoc(0)?.completedAt).toBeInstanceOf(Date);
		expect(
			(await repo.loadMission(MISSION, AGENT))?.lifetimeCostUsd,
		).toBeCloseTo(0.4, 10);
		// The NEW turn itself must not be touched by its own reconciliation pass.
		expect(turnDoc(1)?.status).toBe("running");
	});

	it("does not reconcile a turn that already finalized normally", async () => {
		await collector.startTurn(MISSION, AGENT, 0);
		await collector.endTurn(AGENT, DONE);
		expect(turnDoc(0)?.status).toBe("complete");

		await collector.startTurn(MISSION, AGENT, 1);
		// Still 'complete', not overwritten.
		expect(turnDoc(0)?.status).toBe("complete");
	});

	it("aggregates LLM calls and tracks peak context", async () => {
		await collector.startTurn(MISSION, AGENT, 0);
		await collector.recordLlmCall(AGENT, {
			inputTokens: 100,
			outputTokens: 20,
			cacheReadTokens: 1000,
			cacheWriteTokens: 0,
			costUsd: 0.01,
		});
		await collector.recordLlmCall(AGENT, {
			inputTokens: 50,
			outputTokens: 10,
			cacheReadTokens: 5000,
			cacheWriteTokens: 200,
			costUsd: 0.02,
		});
		const doc = turnDoc();
		expect(doc?.llmCallCount).toBe(2);
		expect(doc?.inputTokens).toBe(150);
		expect(doc?.outputTokens).toBe(30);
		expect(doc?.costUsd).toBeCloseTo(0.03, 10);
		// peak = max(100+1000+0, 50+5000+200) = 5250
		expect(doc?.peakContextTokens).toBe(5250);
	});

	it("counts tools, errors, and extracts files / messages / urls", async () => {
		await collector.startTurn(MISSION, AGENT, 0);
		await collector.recordToolResult(AGENT, {
			toolName: "Bash",
			args: { command: "ls" },
			isError: false,
		});
		await collector.recordToolResult(AGENT, {
			toolName: "Bash",
			args: { command: "boom" },
			isError: true,
		});
		await collector.recordToolResult(AGENT, {
			toolName: "WriteFile",
			args: { path: "/shared/report.md", content: "x" },
			isError: false,
		});
		await collector.recordToolResult(AGENT, {
			toolName: "PostMessage",
			args: { to: ["lead", "user"], subject: "status", body: "done" },
			isError: false,
		});
		await collector.recordToolResult(AGENT, {
			toolName: "FetchUrl",
			args: { url: "https://example.com" },
			isError: false,
		});

		const doc = turnDoc();
		expect(doc?.toolCalls).toEqual({
			Bash: 2,
			WriteFile: 1,
			PostMessage: 1,
			FetchUrl: 1,
		});
		expect(doc?.toolErrors).toEqual({ Bash: 1 });
		expect(doc?.filesWritten).toEqual([
			{ path: "/shared/report.md", tool: "WriteFile" },
		]);
		expect(doc?.messagesSent).toEqual([
			{ to: ["lead", "user"], subject: "status" },
		]);
		// The single-recipient string form (what models usually send) counts too.
		await collector.recordToolResult(AGENT, {
			toolName: "PostMessage",
			args: { to: "user", subject: "done", body: "x" },
			isError: false,
		});
		expect(turnDoc()?.messagesSent.at(-1)).toEqual({
			to: ["user"],
			subject: "done",
		});
		expect(doc?.urlsVisited).toEqual(["https://example.com"]);
	});

	it("counts a tool name that could address another field under 'other'", async () => {
		expect(toolCountKey("Bash")).toBe("Bash");
		for (const bad of [
			"a.b",
			"$set",
			"",
			"x".repeat(65),
			"1abc",
			"toolCalls.Bash",
		]) {
			expect(toolCountKey(bad)).toBe("other");
		}
		await collector.startTurn(MISSION, AGENT, 0);
		await collector.recordToolResult(AGENT, {
			toolName: "llmCallCount.$x",
			args: {},
			isError: true,
		});
		expect(turnDoc()?.toolCalls).toEqual({ other: 1 });
		expect(turnDoc()?.toolErrors).toEqual({ other: 1 });
		expect(turnDoc()?.llmCallCount).toBe(0);
	});

	it("closes the turn once: a second close adds nothing", async () => {
		await collector.startTurn(MISSION, AGENT, 0);
		await collector.recordLlmCall(AGENT, {
			inputTokens: 1,
			outputTokens: 1,
			cacheReadTokens: 0,
			cacheWriteTokens: 0,
			costUsd: 0.3,
		});
		const key = { missionId: MISSION, agentId: AGENT, turnNumber: 0 };
		expect(await repo.closeTurn(key, DONE)).not.toBeNull();
		expect(
			await repo.closeTurn(key, {
				status: "interrupted",
				endedBy: { kind: "crash" },
			}),
		).toBeNull();
		expect(turnDoc()?.status).toBe("complete");
		expect(
			(await repo.loadMission(MISSION, AGENT))?.lifetimeCostUsd,
		).toBeCloseTo(0.3, 10);
		expect((await repo.loadMission(MISSION, AGENT))?.lifetimeTurnCount).toBe(1);
	});

	it("finalizes the turn and increments lifetime totals exactly once", async () => {
		await collector.startTurn(MISSION, AGENT, 0);
		await collector.recordLlmCall(AGENT, {
			inputTokens: 10,
			outputTokens: 5,
			cacheReadTokens: 0,
			cacheWriteTokens: 0,
			costUsd: 0.05,
		});
		await collector.recordToolResult(AGENT, {
			toolName: "WriteFile",
			args: { path: "/shared/a.txt" },
			isError: false,
		});
		await collector.endTurn(AGENT, DONE);

		const doc = turnDoc();
		expect(doc?.status).toBe("complete");
		expect(doc?.endedBy).toEqual({ kind: "normal" });
		expect(doc?.completedAt).toBeInstanceOf(Date);
		expect(doc?.durationSeconds).toBeGreaterThanOrEqual(0);

		const mission = await repo.loadMission(MISSION, AGENT);
		expect(mission?.lifetimeCostUsd).toBeCloseTo(0.05, 10);
		expect(mission?.lifetimeLlmCallCount).toBe(1);
		expect(mission?.lifetimeTurnCount).toBe(1);
		// produced a file → streak resets to 0
		expect(mission?.consecutiveZeroOutputTurns).toBe(0);
	});

	it("tracks consecutive zero-output turns and resets on output", async () => {
		// Turn 0: no files, no messages → streak 1
		await collector.startTurn(MISSION, AGENT, 0);
		await collector.endTurn(AGENT, DONE);
		expect(
			(await repo.loadMission(MISSION, AGENT))?.consecutiveZeroOutputTurns,
		).toBe(1);

		// Turn 1: still nothing → streak 2
		await collector.startTurn(MISSION, AGENT, 1);
		await collector.endTurn(AGENT, DONE);
		expect(
			(await repo.loadMission(MISSION, AGENT))?.consecutiveZeroOutputTurns,
		).toBe(2);

		// Turn 2: sends a message → streak resets to 0
		await collector.startTurn(MISSION, AGENT, 2);
		await collector.recordToolResult(AGENT, {
			toolName: "PostMessage",
			args: { to: ["user"], subject: "hi", body: "there" },
			isError: false,
		});
		await collector.endTurn(AGENT, DONE);
		const mission = await repo.loadMission(MISSION, AGENT);
		expect(mission?.consecutiveZeroOutputTurns).toBe(0);
		expect(mission?.lifetimeTurnCount).toBe(3);
	});

	it("readLifetime reads persisted totals fresh — survives a restart with no pre-load step", async () => {
		// Pre-seed a mission-stats doc as if a prior daemon had run two turns.
		seedLifetime(data, {
			agentId: AGENT,
			lifetimeCostUsd: 1.0,
			lifetimeLlmCallCount: 10,
			consecutiveZeroOutputTurns: 2,
		});

		// A brand-new collector (simulates a daemon restart) has no cache to warm —
		// readLifetime hits the repo directly, with no startTurn prerequisite.
		const fresh = new StatsCollector(repo);
		const lifetime = await fresh.readLifetime(MISSION, AGENT);
		expect(lifetime?.lifetimeCostUsd).toBeCloseTo(1.0, 10);
		expect(lifetime?.consecutiveZeroOutputTurns).toBe(2);

		// A zero-output turn continues the streak from the persisted value —
		// endTurn reads it fresh internally, not from any in-memory cache.
		await fresh.startTurn(MISSION, AGENT, 5);
		await fresh.endTurn(AGENT, DONE);
		const mission = await repo.loadMission(MISSION, AGENT);
		expect(mission?.consecutiveZeroOutputTurns).toBe(3);
		expect(mission?.lifetimeCostUsd).toBeCloseTo(1.0, 10);
	});

	it("readLifetime reflects a change made by a different collector instance immediately", async () => {
		// Simulates two daemon processes (or a daemon restart) sharing one repo —
		// there is no in-memory cache to go stale between them.
		const other = new StatsCollector(repo);
		await other.startTurn(MISSION, AGENT, 0);
		await other.recordLlmCall(AGENT, {
			inputTokens: 1,
			outputTokens: 1,
			cacheReadTokens: 0,
			cacheWriteTokens: 0,
			costUsd: 2.5,
		});
		await other.endTurn(AGENT, DONE);

		// A second, independent collector reads the same fresh total.
		const second = new StatsCollector(repo);
		expect(
			(await second.readLifetime(MISSION, AGENT))?.lifetimeCostUsd,
		).toBeCloseTo(2.5, 10);
	});

	it("readMissionSnapshot combines persisted lifetime cost with each agent's in-flight turn cost", async () => {
		// Agent "a": a finished prior turn (persisted) plus a currently running turn.
		seedLifetime(data, { agentId: "a", lifetimeCostUsd: 1.0 });
		await collector.startTurn(MISSION, "a", 1);
		await collector.recordLlmCall("a", {
			inputTokens: 1,
			outputTokens: 1,
			cacheReadTokens: 0,
			cacheWriteTokens: 0,
			costUsd: 0.5,
		});
		// Agent "b": only a persisted lifetime total, nothing running right now.
		seedLifetime(data, { agentId: "b", lifetimeCostUsd: 3.0 });

		const snapshot = await collector.readMissionSnapshot(MISSION);
		const byAgent = new Map(snapshot.map((s) => [s.agentId, s]));
		expect(byAgent.get("a")).toEqual({
			agentId: "a",
			lifetimeCostUsd: 1.0,
			turnCostUsd: 0.5,
		});
		expect(byAgent.get("b")).toEqual({
			agentId: "b",
			lifetimeCostUsd: 3.0,
			turnCostUsd: 0,
		});
	});

	it("recordOutOfTurnCost persists lifetime cost without touching lifetimeTurnCount", async () => {
		await collector.recordOutOfTurnCost(MISSION, AGENT, 0.75, "background job");
		const mission = await repo.loadMission(MISSION, AGENT);
		expect(mission?.lifetimeCostUsd).toBeCloseTo(0.75, 10);
		expect(mission?.lifetimeLlmCallCount).toBe(1);
		expect(mission?.lifetimeTurnCount).toBe(0);

		// A second reflection call accumulates rather than overwriting.
		await collector.recordOutOfTurnCost(MISSION, AGENT, 0.25, "background job");
		const updated = await repo.loadMission(MISSION, AGENT);
		expect(updated?.lifetimeCostUsd).toBeCloseTo(1.0, 10);
		expect(updated?.lifetimeLlmCallCount).toBe(2);
	});

	it("isolates concurrent agents by id", async () => {
		await collector.startTurn(MISSION, "a", 0);
		await collector.startTurn(MISSION, "b", 0);
		await collector.recordLlmCall("a", {
			inputTokens: 1,
			outputTokens: 1,
			cacheReadTokens: 0,
			cacheWriteTokens: 0,
			costUsd: 0.1,
		});
		await collector.recordToolResult("b", {
			toolName: "Bash",
			args: {},
			isError: false,
		});
		expect((await collector.readTurn("a"))?.llmCallCount).toBe(1);
		expect((await collector.readTurn("a"))?.toolCalls).toEqual({});
		expect((await collector.readTurn("b"))?.llmCallCount).toBe(0);
		expect((await collector.readTurn("b"))?.toolCalls).toEqual({ Bash: 1 });
	});
});

describe("createMongoAgentStatsRepository indexes", () => {
	it("indexes agentTurnStats by (missionId, startedAt) for the windowed spend queries of ADR-0032", () => {
		const created: { collection: string; spec: unknown }[] = [];
		const db = {
			collection(name: string) {
				return {
					createIndex: async (spec: unknown) => {
						created.push({ collection: name, spec });
						return "ok";
					},
				};
			},
		} as unknown as Db;

		createMongoAgentStatsRepository(db);

		expect(created).toContainEqual({
			collection: "agentTurnStats",
			spec: { missionId: 1, startedAt: 1 },
		});
	});
});
