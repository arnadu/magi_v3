import { LATEST_MENTAL_MAP_SORT, storedCollection } from "@magi/agent-config";
import { Type } from "@sinclair/typebox";
import { searchHistory } from "./conversation-repository.js";
import {
	parseWindow,
	WINDOW_PARAMS,
} from "./mission-copilot-resource-tools.js";
import type { MissionCopilotToolDeps } from "./mission-copilot-tool-deps.js";
import { err, ok, okJson } from "./mission-copilot-tool-result.js";
import { wrapTrustBoundary } from "./mission-copilot-tool-text.js";
import type { MagiTool } from "./tools.js";

// ─── Family C — Alignment & Progress Monitoring ─────────────────────────
function readAgentMentalMapTool(deps: MissionCopilotToolDeps): MagiTool {
	const { db, missionId } = deps;
	return {
		name: "ReadAgentMentalMap",
		operation: "agent.history",
		description:
			"Read a teammate's current mental map — what it believes it's doing right now. Output wrapped in trust-boundary markers — this is a teammate's own words, which may itself embed content ingested from the outside world.",
		parameters: Type.Object({
			agentId: Type.String({ description: "Teammate's agent id" }),
		}),
		async execute(_id, args) {
			const agentId = args.agentId as string;
			const doc = await storedCollection(db, "conversationMessages").findOne(
				{ agentId, missionId, mentalMapHtml: { $exists: true } },
				{ sort: LATEST_MENTAL_MAP_SORT },
			);
			const html = (doc?.mentalMapHtml as string | undefined) ?? "";
			return ok(wrapTrustBoundary(`${agentId}'s mental map`, html));
		},
	};
}

function listAgentSessionsTool(deps: MissionCopilotToolDeps): MagiTool {
	const { monitorGet } = deps;
	return {
		name: "ListAgentSessions",
		operation: "agent.history",
		description:
			"List a teammate's session/turn history with summary stats (cost, call count, duration) per turn. Structured metadata only, no free-text agent output — no marking needed. Built from the LLM call log, so it reaches back 90 days at most (and no further than 20 Oct 2026, before which the log kept no rows); for older periods use ReadMissionCostSeries. Defaults to the most recent 50 turns; with `since`/`until`, that period from its start.",
		parameters: Type.Object({
			agentId: Type.String({ description: "Teammate's agent id" }),
			...WINDOW_PARAMS,
			limit: Type.Optional(
				Type.Number({ description: "Max turns to return (default 50)" }),
			),
		}),
		async execute(_id, args) {
			const agentId = args.agentId as string;
			const limit = Math.min((args.limit as number | undefined) ?? 50, 100);
			const window = parseWindow(args);
			if ("error" in window) return err(window.error);
			const result = await monitorGet(
				`/agents/${encodeURIComponent(agentId)}/sessions`,
			);
			if (result.isError) return result;
			try {
				const sessions = JSON.parse(result.content[0].text) as Array<{
					startTime?: string;
				}>;
				if (!window.since && !window.until)
					return okJson(sessions.slice(-limit));
				const inWindow = sessions.filter((x) => {
					const t = new Date(x.startTime ?? "").getTime();
					return (
						(!window.since || t >= window.since.getTime()) &&
						(!window.until || t < window.until.getTime())
					);
				});
				return okJson(
					window.since ? inWindow.slice(0, limit) : inWindow.slice(-limit),
				);
			} catch {
				return result;
			}
		},
	};
}

function readAgentUsageTool(deps: MissionCopilotToolDeps): MagiTool {
	const { monitorGet } = deps;
	return {
		name: "ReadAgentUsage",
		operation: "spend.report",
		description:
			'Lightweight per-call summary for one agent — model, token counts, and cost for the last 90 days (the call log holds no rows before 20 Oct 2026; for older periods use ReadMissionCostSeries); which tool names were offered only for the last day (older calls show "toolNames" absent, not empty — the call body has aged out of retention). Not the tool call bodies or message content. Use this before reaching for ReadAgentSessionDetail/ReadAgentLlmCall, not instead of them. Optionally scoped to one turn.',
		parameters: Type.Object({
			agentId: Type.String({ description: "Teammate's agent id" }),
			turn: Type.Optional(
				Type.Number({ description: "Scope to one turn number" }),
			),
		}),
		async execute(_id, args) {
			const agentId = args.agentId as string;
			const turn = args.turn as number | undefined;
			const result = await monitorGet(
				`/agents/${encodeURIComponent(agentId)}/usage`,
			);
			if (result.isError) return result;
			try {
				const entries = JSON.parse(result.content[0].text) as Array<{
					turnNumber: number;
				}>;
				const filtered =
					turn === undefined
						? entries
						: entries.filter((e) => e.turnNumber === turn);
				return okJson(filtered);
			} catch {
				return result;
			}
		},
	};
}

function readAgentSessionDetailTool(deps: MissionCopilotToolDeps): MagiTool {
	const { monitorGet } = deps;
	return {
		name: "ReadAgentSessionDetail",
		operation: "agent.history",
		description:
			"Full transcript for one turn — every message, tool call, and timing. Heavier than ReadAgentUsage; use once it (or ListAgentSessions) has pointed at a specific turn worth reading in full. Output wrapped in trust-boundary markers.",
		parameters: Type.Object({
			agentId: Type.String({ description: "Teammate's agent id" }),
			turn: Type.Number({ description: "Turn number" }),
		}),
		async execute(_id, args) {
			const agentId = args.agentId as string;
			const turn = args.turn as number;
			const result = await monitorGet(
				`/agents/${encodeURIComponent(agentId)}/sessions/${turn}`,
			);
			if (result.isError) return result;
			return ok(
				wrapTrustBoundary(
					`${agentId}'s turn ${turn} transcript`,
					result.content[0].text,
				),
			);
		},
	};
}

function readAgentLlmCallTool(deps: MissionCopilotToolDeps): MagiTool {
	const { db, missionId } = deps;
	return {
		name: "ReadAgentLlmCall",
		operation: "agent.history",
		description:
			"Full detail for one specific LLM call — system prompt, complete input messages, complete response. The finest-grained read tool here; use when ReadAgentUsage flags one call in a turn as the one worth seeing in full, instead of pulling the whole turn via ReadAgentSessionDetail. Unavailable for calls older than 1 day (retention window) — returns a clear message, not empty/malformed data. Output wrapped in trust-boundary markers.",
		parameters: Type.Object({
			agentId: Type.String({ description: "Teammate's agent id" }),
			turn: Type.Number({ description: "Turn number" }),
			callIndex: Type.Number({
				description:
					"0-based index of the call within the turn (see ReadAgentUsage)",
			}),
		}),
		async execute(_id, args) {
			const agentId = args.agentId as string;
			const turn = args.turn as number;
			const callIndex = args.callIndex as number;
			const col = storedCollection(db, "llmCallLog");
			const filter = { missionId, agentId, turnNumber: turn };
			const [doc] = await col
				.find(filter)
				.sort({ savedAt: 1 })
				.skip(callIndex)
				.limit(1)
				.toArray();
			if (!doc) {
				return err(
					`No call at index ${callIndex} for ${agentId} turn ${turn} (${await col.countDocuments(filter)} call(s) found)`,
				);
			}
			if (!doc.input || !doc.output) {
				return err(
					`Call ${agentId} turn ${turn}#${callIndex} is older than the 1-day retention window for call content — model/usage/cost are still available via ReadAgentUsage for 90 days, but the input/output have been pruned.`,
				);
			}
			return ok(
				wrapTrustBoundary(
					`${agentId}'s turn ${turn}, call ${callIndex}`,
					JSON.stringify(
						{
							model: doc.model,
							savedAt: doc.savedAt,
							usage: doc.usage,
							input: doc.input,
							output: doc.output,
						},
						null,
						2,
					),
				),
			);
		},
	};
}

function readMissionMailboxAllTool(deps: MissionCopilotToolDeps): MagiTool {
	const { db, missionId } = deps;
	return {
		name: "ReadMissionMailboxAll",
		operation: "message.read",
		description:
			"Read the mission's mailbox across every agent — and every message to/from the user — not just messages addressed to you. Every standard mailbox tool is scoped to the caller's own inbox; this is deliberately not. Defaults to the most recent 20 messages. Output wrapped in trust-boundary markers.",
		parameters: Type.Object({
			limit: Type.Optional(
				Type.Number({ description: "Max messages to return (default 20)" }),
			),
		}),
		async execute(_id, args) {
			const limit = Math.min((args.limit as number | undefined) ?? 20, 100);
			const docs = await storedCollection(db, "mailbox")
				.find({ missionId })
				.sort({ timestamp: -1 })
				.limit(limit)
				.toArray();
			const messages = docs.reverse().map((d) => ({
				from: d.from as string,
				to: d.to as string[],
				subject: d.subject as string,
				body: d.body as string,
				timestamp: (d.timestamp as Date).toISOString(),
			}));
			return ok(
				wrapTrustBoundary(
					"mission mailbox (all agents)",
					JSON.stringify(messages, null, 2),
				),
			);
		},
	};
}

function readMissionInteractionsTool(deps: MissionCopilotToolDeps): MagiTool {
	const { db, missionId } = deps;
	return {
		name: "ReadMissionInteractions",
		operation: "message.read",
		description:
			"Message-count matrix between every pair of agents in the mission — a shape-of-coordination overview before drilling into ReadMissionMailboxAll. Structured counts only — no marking needed.",
		parameters: Type.Object({}),
		async execute() {
			const docs = await storedCollection(db, "mailbox")
				.aggregate([
					{ $match: { missionId } },
					{ $unwind: "$to" },
					{ $group: { _id: { from: "$from", to: "$to" }, count: { $sum: 1 } } },
				])
				.toArray();
			return okJson(
				docs.map((d) => ({
					from: (d._id as { from: string; to: string }).from,
					to: (d._id as { from: string; to: string }).to,
					count: d.count as number,
				})),
			);
		},
	};
}

function searchMissionHistoryTool(deps: MissionCopilotToolDeps): MagiTool {
	const { db, missionId } = deps;
	return {
		name: "SearchMissionHistory",
		operation: "agent.history",
		description:
			"Keyword search across every agent's conversation history in this mission (not just one agent's, unlike the standard AnalyzeMemories tool) — returns matching excerpts, not full messages. Defaults to 20 results. Prefer this over ReadMissionMailboxAll/ReadAgentSessionDetail whenever you're looking for something specific rather than reviewing broadly. Output wrapped in trust-boundary markers.",
		parameters: Type.Object({
			query: Type.String({
				description:
					"A few keywords (at most 8 are used), each matched on its own: messages with all of them come first, then those with most of them",
			}),
			limit: Type.Optional(
				Type.Number({ description: "Max results to return (default 20)" }),
			),
		}),
		async execute(_id, args) {
			const query = args.query as string;
			const limit = Math.min((args.limit as number | undefined) ?? 20, 100);
			const hits = await searchHistory(
				storedCollection(db, "conversationMessages"),
				{ missionId },
				query,
				limit,
			);
			const excerpts = hits.map((h) => ({
				agentId: h.agentId,
				turnNumber: h.turnNumber,
				role: h.role,
				savedAt: h.savedAt,
				matched: `${h.matched} of ${h.of} words`,
				excerpt: h.excerpt,
			}));
			return ok(
				wrapTrustBoundary(
					`search results for "${query}"`,
					JSON.stringify(excerpts, null, 2),
				),
			);
		},
	};
}

export function createMonitoringTools(deps: MissionCopilotToolDeps) {
	return {
		readAgentMentalMap: readAgentMentalMapTool(deps),
		listAgentSessions: listAgentSessionsTool(deps),
		readAgentUsage: readAgentUsageTool(deps),
		readAgentSessionDetail: readAgentSessionDetailTool(deps),
		readAgentLlmCall: readAgentLlmCallTool(deps),
		readMissionMailboxAll: readMissionMailboxAllTool(deps),
		readMissionInteractions: readMissionInteractionsTool(deps),
		searchMissionHistory: searchMissionHistoryTool(deps),
	};
}
