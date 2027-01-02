import { describe, expect, it } from "vitest";
import type { TurnCost } from "../src/data";
import { inspectKeyHandler } from "../src/trace/inspect-key";
import {
	cumulativeCostLines,
	fullTimeDomain,
	LANE_ROW,
	laneY,
	seqColor,
} from "../src/trace/trace-geometry";

const turn = (
	agentId: string,
	start: string,
	end: string,
	costUsd: number,
): TurnCost =>
	({
		agentId,
		turnNumber: 1,
		startedAt: start,
		completedAt: end,
		costUsd,
		llmCallCount: 1,
		status: "complete",
	}) as TurnCost;

describe("seqColor", () => {
	it("snaps to the ramp's ends and switches label colour on dark steps", () => {
		expect(seqColor(0)).toEqual({ bg: "var(--seq-100)", fg: "var(--txt)" });
		expect(seqColor(1)).toEqual({ bg: "var(--seq-700)", fg: "#fff" });
	});
});

describe("fullTimeDomain", () => {
	it("spans turns and messages and is never zero-width", () => {
		const t = "2026-10-19T10:00:00.000Z";
		const [min, max] = fullTimeDomain([turn("a", t, t, 1)], []);
		expect(max - min).toBe(1);
		const [lo, hi] = fullTimeDomain(
			[turn("a", "2026-10-19T10:00:00Z", "2026-10-19T11:00:00Z", 1)],
			[{ timestamp: "2026-10-19T12:00:00Z" } as never],
		);
		expect(hi - lo).toBe(2 * 3600_000);
	});
});

describe("cumulativeCostLines", () => {
	it("builds step-after lines per agent, boxes at the pre-jump level, and the max total", () => {
		const series = [
			turn("b", "2026-10-19T10:30:00Z", "2026-10-19T10:40:00Z", 2),
			turn("a", "2026-10-19T10:00:00Z", "2026-10-19T10:10:00Z", 1),
			turn("a", "2026-10-19T11:00:00Z", "2026-10-19T11:10:00Z", 0.5),
		];
		const domain: [number, number] = [0, 10];
		const { perAgentLine, boxes, maxCum } = cumulativeCostLines(
			["a", "b", "idle"],
			series,
			domain,
			(t) => t,
		);
		const a = perAgentLine.get("a") ?? [];
		expect(a.map((p) => p.cum)).toEqual([0, 0, 1, 1, 1.5, 1.5]);
		expect(a[0].t).toBe(0);
		expect(a.at(-1)?.t).toBe(10);
		expect(perAgentLine.has("idle")).toBe(false);
		expect(boxes.map((b) => b.cumBefore)).toEqual([0, 1, 0]);
		expect(maxCum).toBe(2);
	});

	it("never returns a zero maximum (the y scale divides by it)", () => {
		expect(
			cumulativeCostLines([], [], [0, 1], (t) => t).maxCum,
		).toBeGreaterThan(0);
	});
});

describe("laneY", () => {
	it("stacks the lanes in definition order, one row apart", () => {
		expect(laneY("messages") - laneY("files")).toBe(LANE_ROW);
		expect(laneY("anomalies")).toBeGreaterThan(laneY("wakeups"));
	});
});

describe("inspectKeyHandler", () => {
	it("Enter and Space jump to the turn; other keys do nothing", () => {
		const jumps: Array<[string, number]> = [];
		const handler = inspectKeyHandler((a, t) => jumps.push([a, t]), "lead", 7);
		let prevented = 0;
		const key = (k: string) =>
			handler({ key: k, preventDefault: () => prevented++ } as never);
		key("Enter");
		key(" ");
		key("a");
		expect(jumps).toEqual([
			["lead", 7],
			["lead", 7],
		]);
		expect(prevented).toBe(2);
	});
});

describe("isAnomalousTurn (ADR-0047)", () => {
	it("marks failed, interrupted and legacy aborted turns, not complete, running or continued ones", async () => {
		const { isAnomalousTurn } = await import("../src/data");
		const of = (status: TurnCost["status"]) => isAnomalousTurn({ status });
		expect(
			["failed", "interrupted", "aborted"].map((s) => of(s as never)),
		).toEqual([true, true, true]);
		expect(
			["complete", "running", "continued"].map((s) => of(s as never)),
		).toEqual([false, false, false]);
	});
});
