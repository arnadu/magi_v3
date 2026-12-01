import { describe, expect, it } from "vitest";
import {
	costByDay,
	costSeriesFilter,
	parseWindow,
} from "../src/mission-copilot-resource-tools.js";

const at = (iso: string) => new Date(iso);

describe("the copilot's cost history window", () => {
	it("reads since and until as UTC dates or date-times, and refuses anything else", () => {
		expect(parseWindow({})).toEqual({});
		expect(
			parseWindow({ since: "2026-10-19", until: "2026-10-22T06:00:00Z" }),
		).toEqual({
			since: at("2026-10-19T00:00:00Z"),
			until: at("2026-10-22T06:00:00Z"),
		});
		expect(parseWindow({ since: "last week" })).toEqual({
			error: expect.stringContaining("since must be an ISO date"),
		});
		expect(parseWindow({ until: 20261019 })).toEqual({
			error: expect.stringContaining("until must be an ISO date"),
		});
		expect(parseWindow({ since: "2026-10-22", until: "2026-10-19" })).toEqual({
			error: "since must be before until",
		});
	});

	it("filters on the mission, the agent when given, and the window on completedAt", () => {
		expect(costSeriesFilter("m", undefined, {})).toEqual({
			missionId: "m",
			completedAt: { $exists: true },
		});
		expect(
			costSeriesFilter("m", "mission-copilot", {
				since: at("2026-10-19"),
				until: at("2026-10-22"),
			}),
		).toEqual({
			missionId: "m",
			agentId: "mission-copilot",
			completedAt: {
				$exists: true,
				$gte: at("2026-10-19"),
				$lt: at("2026-10-22"),
			},
		});
	});

	it("sums turns, calls and cost per UTC day and agent, oldest first", () => {
		const rows = costByDay([
			{
				agentId: "trader",
				completedAt: at("2026-10-20T01:00:00Z"),
				costUsd: 0.1,
				llmCallCount: 2,
			},
			{
				agentId: "mission-copilot",
				completedAt: at("2026-10-19T23:59:00Z"),
				costUsd: 0.12345,
				llmCallCount: 1,
			},
			{
				agentId: "mission-copilot",
				completedAt: at("2026-10-19T05:31:00Z"),
				costUsd: 0.2,
				llmCallCount: 3,
			},
			{ agentId: "mission-copilot", completedAt: undefined, costUsd: 9 },
		]);
		expect(rows).toEqual([
			{
				day: "2026-10-19",
				agentId: "mission-copilot",
				turns: 2,
				llmCalls: 4,
				costUsd: 0.3235,
			},
			{
				day: "2026-10-20",
				agentId: "trader",
				turns: 1,
				llmCalls: 2,
				costUsd: 0.1,
			},
		]);
	});
});
