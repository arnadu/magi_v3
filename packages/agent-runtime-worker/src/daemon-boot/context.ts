import type { TeamConfig } from "@magi/agent-config";
import type { Model } from "@mariozechner/pi-ai";
import type { Db, MongoClient } from "mongodb";
import type { AgentSpendLimit } from "../agent-spend-limit.js";
import type { StatsCollector } from "../agent-stats.js";
import type { AnomalyRecorder } from "../anomaly.js";
import type { AppSupervisor } from "../app-supervisor.js";
import type { ConversationRepository } from "../conversation-repository.js";
import type { LlmCallLogRepository } from "../llm-call-log.js";
import type { MachineFirewall } from "../machine-firewall.js";
import type { MailboxRepository } from "../mailbox.js";
import type { MissionConfigRepository } from "../mission-config.js";
import type { MonitorServer } from "../monitor-server.js";
import type { ObjectivesRepository } from "../objectives/repository.js";
import type { PlatformTaskRunner } from "../platform-tasks.js";
import type { ToolApiServer } from "../tool-api-server.js";
import type { MagiTool } from "../tools.js";
import type { TurnRecords } from "../turn-records.js";
import type { UsageAccumulator } from "../usage.js";
import type { WorkspaceGit } from "../workspace-git.js";
import type { WorkspaceManager } from "../workspace-manager.js";

/**
 * The daemon's boot state. Each phase is typed via Pick<BootContext, ...> on
 * its input and output — an at-a-glance, enforced list of exactly what it
 * reads and produces. daemon.ts composes the phases in two stages
 * (bootDataLayer, then startServices) whose results run the mission.
 */
export interface BootContext {
	repoRoot: string;
	mongoUri: string;
	client: MongoClient;
	db: Db;
	missionId: string;
	mailboxRepo: MailboxRepository;
	conversationRepo: ConversationRepository;
	llmCallLog: LlmCallLogRepository;
	statsCollector: StatsCollector;
	turnRecords: TurnRecords;
	/** Each agent's lifetime cap over everything charged to it: turns, jobs, sub-agents (agent-spend-limit.ts). */
	spendLimit: AgentSpendLimit;
	missionConfigRepo: MissionConfigRepository;
	objectivesRepo: ObjectivesRepository;
	anomalyRecorder: AnomalyRecorder;
	workdir: string;
	teamDir: string;
	teamConfig: TeamConfig;
	/** True when the config was read from the mission's stored document (MISSION_ID), false for a local YAML file. */
	configStored: boolean;
	workspaceManager: WorkspaceManager;
	modelId: string;
	model: Model<string>;
	visionModel: Model<string>;
	ac: AbortController;
	signal: AbortSignal;
	pidFile: string;
	usageAccumulator: UsageAccumulator;
	/** Boot-time cap fallback; always set (mission config, MAX_COST_USD, or the default). */
	maxCostUsd: number;
	monitorPort: number;
	toolPort: number;
	sharedDir: string;
	workspaceGit: WorkspaceGit;
	monitor: MonitorServer;
	toolApiServer: ToolApiServer;
	stopJobRunner: () => void;
	/** The machine's firewall, set at boot; apps need it on. */
	firewall: MachineFirewall;
	/** The interactive-apps supervisor (ADR-0037). */
	apps: AppSupervisor;
	/** Ends the apps' timers and stops every app. */
	stopApps: () => Promise<void>;
	/** The mission's platform tasks as stored (validated by the runner). */
	platformTasksRaw: unknown;
	/** Agents that may read the repository's security alerts (admin-set; empty for most missions). */
	securityAlertsAgents: readonly string[];
	/** The platform tasks' runner (mission.platform-task). */
	platformTasks: PlatformTaskRunner;
	waitForMail: () => Promise<void>;
	missionCopilotTools: MagiTool[] | undefined;
}
