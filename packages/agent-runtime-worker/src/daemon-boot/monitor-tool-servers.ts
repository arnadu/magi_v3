import { join } from "node:path";
import { storedCollection } from "@magi/agent-config";
import { ObjectId } from "mongodb";
import { agentSwitchFor } from "../agent-switch.js";
import { createLogOnlyMeter } from "../llm-meter.js";
import { MonitorServer } from "../monitor-server.js";
import { ToolApiServer, type ToolApiSpend } from "../tool-api-server.js";
import { WorkspaceGit } from "../workspace-git.js";
import type { BootContext } from "./context.js";
import {
	type CapCheckState,
	enforceMissionCap,
} from "./orchestration-callbacks.js";

/**
 * Validate MONITOR_PORT/TOOL_PORT (bare process.exit(1) on an invalid value
 * — never needs to unwind through main()'s scope), derive the active-agent
 * roster and sharedDir, and start the SSE dashboard MonitorServer.
 *
 * ToolApiServer construction/listen is a separate phase (same file) despite
 * sitting right next to this in the original code — split for size/fan-in,
 * per the plan; toolPort is validated here since it's the same trivial
 * pattern as monitorPort and both need validating before either server
 * starts.
 */
export async function startMonitorServer(
	ctx: Pick<
		BootContext,
		| "db"
		| "missionId"
		| "teamConfig"
		| "modelId"
		| "usageAccumulator"
		| "statsCollector"
		| "missionConfigRepo"
		| "configStored"
		| "mailboxRepo"
		| "ac"
		| "workdir"
		| "visionModel"
		| "llmCallLog"
	>,
): Promise<
	Pick<
		BootContext,
		"monitorPort" | "toolPort" | "sharedDir" | "workspaceGit" | "monitor"
	>
> {
	const monitorPort = Number.parseInt(process.env.MONITOR_PORT ?? "4000", 10);
	if (!Number.isFinite(monitorPort) || monitorPort < 1 || monitorPort > 65535) {
		console.error(
			`Error: MONITOR_PORT must be 1–65535, got: ${process.env.MONITOR_PORT}`,
		);
		process.exit(1);
	}

	const toolPort = Number.parseInt(process.env.TOOL_PORT ?? "4001", 10);
	if (!Number.isFinite(toolPort) || toolPort < 1 || toolPort > 65535) {
		console.error(
			`Error: TOOL_PORT must be 1–65535, got: ${process.env.TOOL_PORT}`,
		);
		process.exit(1);
	}

	// Every agent, switched on or off: a paused agent stays on the roster so it can be resumed.
	const agents = ctx.teamConfig.agents.map((a) => ({
		id: a.id,
		name: a.name ?? a.id,
		role: a.role ?? a.id,
	}));
	const sharedDir = join(ctx.workdir, "missions", ctx.missionId, "shared");
	// Shared between the orchestrator (agent turn-end commits) and MonitorServer
	// (operator file-edit commits) — one serialized queue, so the two can never
	// race each other on the git index lock.
	const workspaceGit = new WorkspaceGit(sharedDir);
	const monitor = new MonitorServer(
		ctx.db,
		ctx.missionId,
		ctx.teamConfig.mission.name,
		ctx.modelId,
		ctx.usageAccumulator,
		ctx.statsCollector,
		ctx.missionConfigRepo,
		ctx.mailboxRepo,
		agents,
		() => ctx.ac.abort(),
		new Date(),
		ctx.workdir,
		sharedDir,
		async (id) => {
			// missionId-scoped: without it, any valid ObjectId (guessed or
			// leaked from another mission) could cancel a different mission's
			// scheduled message — the same missing-scope bug class Track 1
			// fixed for the control-plane copilot's B1 tools, found here too.
			// A cancel, not a delete: a file-backed schedule's document is what
			// stops ingest re-importing it from shared/schedules/ (SCH-1).
			await storedCollection(ctx.db, "scheduledMessages").updateOne(
				{ _id: new ObjectId(id), missionId: ctx.missionId },
				{
					$set: {
						status: "cancelled",
						cancelledAt: new Date(),
						cancelledBy: "operator",
					},
					$unset: { pendingFire: "", claimedAt: "" },
				},
			);
		},
		workspaceGit,
	);
	// Vision model for the upload pipeline's image captioning (Sprint 25).
	monitor.agentSwitch = agentSwitchFor(
		ctx.teamConfig,
		ctx.configStored
			? { repo: ctx.missionConfigRepo, missionId: ctx.missionId }
			: null,
	);
	monitor.visionModel = ctx.visionModel;
	monitor.llmMeter = createLogOnlyMeter(
		ctx.llmCallLog,
		ctx.missionId,
		"operator-upload",
		ctx.visionModel,
	);
	await monitor.start(monitorPort);
	process.stdout.write(
		`[daemon] Monitor server listening on port ${monitorPort}\n`,
	);

	return { monitorPort, toolPort, sharedDir, workspaceGit, monitor };
}

/**
 * Tool API server — exposes LLM tools to background job scripts. Split from
 * startMonitorServer() above per the plan, given this area's size/fan-in;
 * independent of it at runtime (toolPort is already validated there).
 *
 * A job's LLM calls are logged under its agent, charged to that agent's
 * lifetime cost and followed by the same mission-cap check an agent's call
 * gets; while the cap has the mission paused, LLM-backed tools are refused
 * (CST-1). A job's sub-agent stores each of its steps under the job's agent.
 */
export function startToolApiServer(
	ctx: Pick<
		BootContext,
		| "model"
		| "visionModel"
		| "sharedDir"
		| "mailboxRepo"
		| "teamConfig"
		| "toolPort"
		| "securityAlertsAgents"
		| "llmCallLog"
		| "monitor"
		| "statsCollector"
		| "missionId"
		| "missionConfigRepo"
		| "maxCostUsd"
		| "anomalyRecorder"
		| "conversationRepo"
		| "spendLimit"
	>,
): Pick<BootContext, "toolApiServer"> {
	const toolApiServer = new ToolApiServer(
		ctx.model,
		ctx.visionModel,
		ctx.sharedDir,
		ctx.mailboxRepo,
		ctx.teamConfig,
		createJobSpend(ctx),
		{
			agents: ctx.securityAlertsAgents,
			client: {
				controlPlaneUrl: process.env.CONTROL_PLANE_URL ?? "",
				monitorToken: process.env.MONITOR_TOKEN ?? "",
				missionId: ctx.missionId,
			},
		},
	);
	toolApiServer.listen(ctx.toolPort);
	return { toolApiServer };
}

/**
 * How a background job's LLM calls are charged and gated: logged under the
 * job's agent, added to that agent's lifetime cost, then the mission-cap
 * check every agent call gets — so jobs alone can trip the pause. A job's
 * calls are refused while the mission is paused or its agent is over its own
 * lifetime cap (agent-spend-limit.ts).
 */
export function createJobSpend(
	ctx: Pick<
		BootContext,
		| "llmCallLog"
		| "monitor"
		| "statsCollector"
		| "missionId"
		| "missionConfigRepo"
		| "maxCostUsd"
		| "anomalyRecorder"
		| "mailboxRepo"
		| "model"
		| "conversationRepo"
		| "spendLimit"
	>,
): ToolApiSpend {
	const capState: CapCheckState = { alertedAt: 0, consecutiveFailures: 0 };
	return {
		meterFor: (agentId) =>
			createLogOnlyMeter(
				ctx.llmCallLog,
				ctx.missionId,
				agentId,
				ctx.model,
				async (costUsd) => {
					await ctx.statsCollector.recordOutOfTurnCost(
						ctx.missionId,
						agentId,
						costUsd,
						"background job",
					);
					await enforceMissionCap(ctx, capState);
				},
			),
		refusal: async (agentId) =>
			ctx.monitor.isBudgetPaused()
				? "the mission's spend cap is reached and the mission is paused"
				: ctx.spendLimit.refusal(agentId),
		// Turn 0 is outside any turn, as the meter logs these calls; parentToolUseId
		// keeps the steps out of the agent's own history, as a turn's sub-agent steps.
		recordStep: (agentId, jobId, toolUseId, message, start) =>
			ctx.conversationRepo.append(agentId, ctx.missionId, [
				{
					turnNumber: 0,
					parentToolUseId: toolUseId,
					jobId,
					message,
					...(start ? { subAgent: start } : {}),
				},
			]),
		loadSteps: (agentId, jobId, toolUseId) =>
			ctx.conversationRepo.loadSubAgentSteps(
				agentId,
				ctx.missionId,
				toolUseId,
				jobId,
			),
	};
}
