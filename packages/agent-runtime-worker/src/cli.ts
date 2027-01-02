#!/usr/bin/env node

/**
 * Single-run CLI for MAGI V3 agent teams.
 *
 * Runs one orchestration cycle and exits when the inbox is empty.
 * Use daemon.ts for persistent missions. Use cli:post / cli:tail for
 * operator interaction with a running daemon.
 *
 *   TEAM_CONFIG=<path-to-yaml> node dist/cli.js "<initial-task>" [--step]
 *
 * Environment variables:
 *   ANTHROPIC_API_KEY  required
 *   MONGODB_URI        required
 *   TEAM_CONFIG        required — path to team config YAML
 *   MODEL              optional — model id (default: claude-sonnet-4-6)
 *   AGENT_WORKDIR      optional — working directory for file tools (default: cwd)
 *
 * Flags:
 *   --step             pause after each agent run
 */

import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	DEFAULT_MODEL_ID,
	DEFAULT_VISION_MODEL_ID,
	loadTeamConfig,
} from "@magi/agent-config";
import { config as dotenvConfig } from "dotenv";
import { createMongoTurnRecords } from "./turn-records.js";

// Load .env from the repo root (two levels up from packages/agent-runtime-worker/).
dotenvConfig({
	path: join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", ".env"),
	quiet: true,
});

import type {
	AssistantMessage,
	Message,
	ToolResultMessage,
} from "@mariozechner/pi-ai";
import {
	createMongoAgentStatsRepository,
	StatsCollector,
} from "./agent-stats.js";
import { resolveCliSpendCap, stopWhenCapReached } from "./cli-cap.js";
import { createMongoConversationRepository } from "./conversation-repository.js";
import { exitOnFatal } from "./exit-on-fatal.js";
import { createMongoLlmCallLogRepository } from "./llm-call-log.js";
import { createMongoMailboxRepository } from "./mailbox.js";
import { resolveModel } from "./models.js";
import { connectMongo } from "./mongo.js";
import { enrichModelPricing } from "./openrouter-pricing.js";
import { runOrchestrationLoop } from "./orchestrator.js";
import { expandAtPaths } from "./user-input.js";
import { WorkspaceManager } from "./workspace-manager.js";

// ---------------------------------------------------------------------------
// Verbose message logging
// ---------------------------------------------------------------------------

function logMessage(msg: Message, agentId?: string): void {
	if (msg.role === "user") return;
	const indent = agentId ? "  " : "";
	const speaker = agentId ?? "assistant";
	if (msg.role === "assistant") {
		for (const block of (msg as AssistantMessage).content) {
			if (block.type === "text" && block.text.trim()) {
				console.log(`${indent}[${speaker}] ${block.text.trim()}`);
			} else if (block.type === "toolCall") {
				const args = JSON.stringify(block.arguments);
				const preview = args.length > 120 ? `${args.slice(0, 120)}…` : args;
				console.log(`${indent}[${speaker}] → ${block.name}(${preview})`);
			}
		}
	} else {
		const tr = msg as ToolResultMessage;
		const text = tr.content
			.filter((b) => b.type === "text")
			.map((b) => b.text)
			.join("")
			.trim();
		const preview = text.length > 200 ? `${text.slice(0, 200)}…` : text;
		console.log(`${indent}[${speaker}] ← ${tr.toolName}: ${preview}`);
	}
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getModel(teamConfig: {
	mission: { model?: string; visionModel?: string };
}) {
	const modelId =
		teamConfig.mission.model ?? process.env.MODEL ?? DEFAULT_MODEL_ID;
	const visionModelId =
		teamConfig.mission.visionModel ??
		process.env.VISION_MODEL ??
		DEFAULT_VISION_MODEL_ID;
	return {
		modelId,
		model: resolveModel(modelId),
		visionModel: resolveModel(visionModelId),
	};
}

function makeAbortController(): AbortController {
	const ac = new AbortController();
	process.on("SIGINT", () => {
		console.log("\n[cli] Interrupted — exiting...");
		ac.abort();
		process.exit(130);
	});
	return ac;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/** Positional args and flags; exits on an unknown flag (CLI3: a mistyped --setp used to run without it). */
function parseCliArgs(rawArgs: string[]): {
	args: string[];
	flags: Set<string>;
} {
	const args = rawArgs.filter((a) => !a.startsWith("--"));
	const flags = new Set(rawArgs.filter((a) => a.startsWith("--")));
	const unknownFlags = [...flags].filter(
		(f) => !["--help", "--step"].includes(f),
	);
	if (unknownFlags.length > 0) {
		console.error(
			`Unknown flag(s): ${unknownFlags.join(", ")} — accepted: --step, --help`,
		);
		process.exit(1);
	}
	return { args, flags };
}

async function main(): Promise<void> {
	const { args, flags } = parseCliArgs(process.argv.slice(2));

	const teamConfigPath = process.env.TEAM_CONFIG;
	const mongoUri = process.env.MONGODB_URI;

	if (args.length === 0 || flags.has("--help") || !teamConfigPath) {
		console.error(
			"Usage: TEAM_CONFIG=<yaml> MONGODB_URI=<uri> cli <task> [--step]\n\n" +
				"Env vars: ANTHROPIC_API_KEY (required), MONGODB_URI (required), " +
				"TEAM_CONFIG (required), MODEL, AGENT_WORKDIR",
		);
		process.exit(1);
	}

	if (!process.env.ANTHROPIC_API_KEY) {
		console.error("Error: ANTHROPIC_API_KEY environment variable is required");
		process.exit(1);
	}

	if (!mongoUri) {
		console.error("Error: MONGODB_URI environment variable is required");
		process.exit(1);
	}

	const teamConfig = loadTeamConfig(teamConfigPath);
	const { modelId, model, visionModel } = getModel(teamConfig);
	// Overwrite OpenRouter models' static cost with live list pricing (no-op for
	// first-party Anthropic models). See issue #10.
	await Promise.all([
		enrichModelPricing(model),
		enrichModelPricing(visionModel),
	]);
	const workdir = process.env.AGENT_WORKDIR ?? process.cwd();

	// Team skills live beside the YAML: config/teams/<name>/skills/
	const teamSkillsPath = join(
		dirname(teamConfigPath),
		basename(teamConfigPath, ".yaml"),
		"skills",
	);
	const workspaceManager = new WorkspaceManager({
		layout: {
			homeBase: join(workdir, "home"),
			missionsBase: join(workdir, "missions"),
		},
		teamSkillsPath,
	});

	const { client, db } = await connectMongo(mongoUri);
	const mailboxRepo = createMongoMailboxRepository(db, teamConfig.mission.id);
	const turnRecords = createMongoTurnRecords(db, teamConfig.mission.id);
	const conversationRepo = createMongoConversationRepository(db);
	const statsCollector = new StatsCollector(
		createMongoAgentStatsRepository(db),
	);
	const llmCallLog = createMongoLlmCallLogRepository(db);
	const maxCostUsd = resolveCliSpendCap(teamConfig.mission.maxCostUsd);

	const leadAgent = teamConfig.agents[0];
	if (!leadAgent) throw new Error("Team config has no agents");

	console.log(
		`Mission:  ${teamConfig.mission.name} (${teamConfig.mission.id})`,
	);
	console.log(`Model:    ${modelId}`);
	console.log(`Workdir:  ${workdir}`);
	console.log(
		`Agents:   ${teamConfig.agents.map((a) => a.name ?? a.id).join(", ")}`,
	);
	console.log(`Step:     ${flags.has("--step")}`);
	console.log(`Task:     ${args[0]}`);
	console.log(`\n--- Starting mission ---\n`);

	// Expand any @path tokens in the initial task before posting.
	const initialBody = await expandAtPaths(args[0], workdir);

	await mailboxRepo.post({
		missionId: teamConfig.mission.id,
		from: "user",
		to: [leadAgent.id],
		subject: "Initial task",
		body: initialBody,
	});

	const ac = makeAbortController();

	try {
		await runOrchestrationLoop(
			{
				teamConfig,
				mailboxRepo,
				turnRecords,
				conversationRepo,
				statsCollector,
				llmCallLog,
				model,
				visionModel,
				workdir,
				workspaceManager,
				step: flags.has("--step"),
				onAgentMessage: (agentId, msg) => {
					logMessage(msg, agentId);
					if (msg.role === "assistant") {
						void stopWhenCapReached(
							statsCollector,
							teamConfig.mission.id,
							maxCostUsd,
							ac,
						);
					}
				},
				teardownOnExit: true,
			},
			ac.signal,
		);
	} finally {
		await client.close();
	}
}

main().catch(exitOnFatal("cli"));
