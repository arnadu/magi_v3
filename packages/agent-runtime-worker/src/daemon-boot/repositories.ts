import { type AgentSpendLimit, agentSpendLimit } from "../agent-spend-limit.js";
import {
	createMongoAgentStatsRepository,
	StatsCollector,
} from "../agent-stats.js";
import { createMongoConversationRepository } from "../conversation-repository.js";
import { createMongoLlmCallLogRepository } from "../llm-call-log.js";
import { createMongoMailboxRepository } from "../mailbox.js";
import { createMongoMissionConfigRepository } from "../mission-config.js";
import { createMongoObjectivesRepository } from "../objectives/repository.js";
import { createMongoTurnRecords } from "../turn-records.js";
import type { BootContext } from "./context.js";

export function constructRepositories(
	ctx: Pick<BootContext, "db" | "missionId">,
): Pick<
	BootContext,
	| "mailboxRepo"
	| "conversationRepo"
	| "llmCallLog"
	| "statsCollector"
	| "turnRecords"
	| "missionConfigRepo"
	| "objectivesRepo"
> {
	return {
		mailboxRepo: createMongoMailboxRepository(ctx.db, ctx.missionId),
		conversationRepo: createMongoConversationRepository(ctx.db),
		llmCallLog: createMongoLlmCallLogRepository(ctx.db),
		statsCollector: new StatsCollector(createMongoAgentStatsRepository(ctx.db)),
		turnRecords: createMongoTurnRecords(ctx.db, ctx.missionId),
		missionConfigRepo: createMongoMissionConfigRepository(ctx.db),
		objectivesRepo: createMongoObjectivesRepository(ctx.db),
	};
}

/** Each agent's lifetime cap over everything charged to it, read from the stored config when the mission keeps one. */
export function spendLimitFor(
	ctx: Pick<
		BootContext,
		"missionId" | "teamConfig" | "missionConfigRepo" | "statsCollector"
	> & { missionIdEnv: string | undefined },
): AgentSpendLimit {
	return agentSpendLimit({
		missionId: ctx.missionId,
		bootConfig: ctx.teamConfig,
		readConfig: async () =>
			ctx.missionIdEnv
				? ctx.missionConfigRepo.readTeamConfig(ctx.missionId)
				: null,
		readSnapshot: () => ctx.statsCollector.readMissionSnapshot(ctx.missionId),
	});
}
