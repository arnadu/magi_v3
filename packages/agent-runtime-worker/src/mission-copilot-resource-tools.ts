import { storedCollection } from "@magi/agent-config";
import { Type } from "@sinclair/typebox";
import type { MissionCopilotToolDeps } from "./mission-copilot-tool-deps.js";
import { err, ok, okJson } from "./mission-copilot-tool-result.js";
import type { MagiTool } from "./tools.js";

// ─── Family D — Resource Governance ──────────────────────────────────────
/** A tool's optional `since`/`until` (ISO dates or date-times, UTC), or what is wrong with them. */
export function parseWindow(
	args: Record<string, unknown>,
): { since?: Date; until?: Date } | { error: string } {
	const out: { since?: Date; until?: Date } = {};
	for (const key of ["since", "until"] as const) {
		const v = args[key];
		if (v === undefined) continue;
		const d = typeof v === "string" ? new Date(v) : new Date(Number.NaN);
		if (Number.isNaN(d.getTime()))
			return {
				error: `${key} must be an ISO date such as 2026-10-19 (got ${String(v)})`,
			};
		out[key] = d;
	}
	if (out.since && out.until && out.since >= out.until)
		return { error: "since must be before until" };
	return out;
}

export const WINDOW_PARAMS = {
	since: Type.Optional(
		Type.String({
			description:
				"Only turns from this UTC date or date-time on (e.g. 2026-10-19)",
		}),
	),
	until: Type.Optional(
		Type.String({
			description:
				"Only turns before this UTC date or date-time (e.g. 2026-10-22)",
		}),
	),
};

/** The turn-statistics filter for a mission, optionally one agent and a window on `completedAt`. */
export function costSeriesFilter(
	missionId: string,
	agentId: string | undefined,
	window: { since?: Date; until?: Date },
): Record<string, unknown> {
	const completedAt: Record<string, unknown> = { $exists: true };
	if (window.since) completedAt.$gte = window.since;
	if (window.until) completedAt.$lt = window.until;
	return { missionId, completedAt, ...(agentId ? { agentId } : {}) };
}

export interface TurnCost {
	agentId: string;
	completedAt?: Date;
	costUsd?: number;
	llmCallCount?: number;
}

/** One row per UTC day and agent, oldest first. */
export function costByDay(turns: TurnCost[]) {
	const rows = new Map<
		string,
		{
			day: string;
			agentId: string;
			turns: number;
			llmCalls: number;
			costUsd: number;
		}
	>();
	for (const t of turns) {
		if (!t.completedAt) continue; // a turn still running has no day yet
		const day = new Date(t.completedAt).toISOString().slice(0, 10);
		const key = `${day} ${t.agentId}`;
		const row = rows.get(key) ?? {
			day,
			agentId: t.agentId,
			turns: 0,
			llmCalls: 0,
			costUsd: 0,
		};
		row.turns += 1;
		row.llmCalls += t.llmCallCount ?? 0;
		row.costUsd += t.costUsd ?? 0;
		rows.set(key, row);
	}
	return [...rows.values()]
		.sort(
			(x, y) =>
				x.day.localeCompare(y.day) || x.agentId.localeCompare(y.agentId),
		)
		.map((r) => ({ ...r, costUsd: Math.round(r.costUsd * 10_000) / 10_000 }));
}

function readMissionCostSeriesTool(deps: MissionCopilotToolDeps): MagiTool {
	const { db, missionId } = deps;
	return {
		name: "ReadMissionCostSeries",
		operation: "spend.report",
		description:
			"Per-turn cost series for the mission, optionally filtered to one agent — the same data backing the cockpit's Trace chart, kept for the mission's whole life. Also the spend side of the alignment-review cost-vs-progress cross-check. Without a window it returns the most recent turns (default 100); with `since`/`until` it returns that period from its start. `byDay: true` returns one row per UTC day (and agent) instead — turns, LLM calls, cost — the cheap way to find when spend changed, then narrow with a window.",
		parameters: Type.Object({
			agentId: Type.Optional(
				Type.String({ description: "Filter to one agent" }),
			),
			...WINDOW_PARAMS,
			byDay: Type.Optional(
				Type.Boolean({
					description: "One row per UTC day (and agent) instead of per turn",
				}),
			),
			limit: Type.Optional(
				Type.Number({
					description: "Max rows to return (default 100, at most 500)",
				}),
			),
		}),
		async execute(_id, args) {
			const agentId = args.agentId as string | undefined;
			const limit = Math.min((args.limit as number | undefined) ?? 100, 500);
			const window = parseWindow(args);
			if ("error" in window) return err(window.error);
			const filter = costSeriesFilter(missionId, agentId, window);
			const turns = storedCollection(db, "agentTurnStats");
			if (args.byDay === true) {
				// A mission's turns are a few thousand small documents: grouped here, not in a pipeline.
				const all: TurnCost[] = await turns
					.find(filter, {
						projection: {
							agentId: 1,
							completedAt: 1,
							costUsd: 1,
							llmCallCount: 1,
							_id: 0,
						},
					})
					.toArray();
				const rows = costByDay(all);
				return okJson(window.since ? rows.slice(0, limit) : rows.slice(-limit));
			}
			const docs = await turns
				.find(filter, {
					projection: {
						agentId: 1,
						turnNumber: 1,
						completedAt: 1,
						costUsd: 1,
						llmCallCount: 1,
						_id: 0,
					},
				})
				.sort({ completedAt: window.since ? 1 : -1 })
				.limit(limit)
				.toArray();
			return okJson(window.since ? docs : docs.reverse());
		},
	};
}

function readMissionLifetimeStatsTool(deps: MissionCopilotToolDeps): MagiTool {
	const { db, missionId } = deps;
	return {
		name: "ReadMissionLifetimeStats",
		operation: "spend.report",
		description: "Lifetime cost/call/turn totals per agent.",
		parameters: Type.Object({}),
		async execute() {
			const docs = await storedCollection(db, "missionStats")
				.find(
					{ missionId },
					{
						projection: {
							agentId: 1,
							lifetimeCostUsd: 1,
							lifetimeLlmCallCount: 1,
							lifetimeTurnCount: 1,
							_id: 0,
						},
					},
				)
				.toArray();
			return okJson(docs);
		},
	};
}

function setMissionSpendCapTool(deps: MissionCopilotToolDeps): MagiTool {
	const { monitorPost, auditPost } = deps;
	return {
		name: "SetMissionSpendCap",
		operation: "mission.set-spend-cap",
		description:
			"Set the mission-wide hard spending cap — pauses the entire mission if exceeded (distinct from an objective's own budgetUsd, which is soft/informational and set with EditObjectiveTree). Raise only when justified by the mission's objectives. Posts an audit message to the user's mailbox — this is self-referential: raising it also funds the copilot's own further calls.",
		parameters: Type.Object({
			capUsd: Type.Number({ description: "New absolute spending cap in USD" }),
		}),
		async execute(_id, args) {
			const capUsd = args.capUsd as number;
			if (!Number.isFinite(capUsd) || capUsd <= 0 || capUsd > 100_000) {
				return err(
					`SetMissionSpendCap: capUsd must be a positive finite amount in USD (got ${String(capUsd)})`,
				);
			}
			const result = await monitorPost("/set-budget", { capUsd });
			if (!result.ok) return err(`Failed to set budget: ${result.body}`);
			await auditPost(
				"Mission spend cap changed",
				`I set the mission's spending cap to $${capUsd.toFixed(2)}.`,
			);
			return ok(result.body);
		},
	};
}

export function createResourceTools(deps: MissionCopilotToolDeps) {
	return {
		readMissionCostSeries: readMissionCostSeriesTool(deps),
		readMissionLifetimeStats: readMissionLifetimeStatsTool(deps),
		setMissionSpendCap: setMissionSpendCapTool(deps),
	};
}
