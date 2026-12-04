import type { TeamConfig } from "@magi/agent-config";
import { resolveLiveLimits } from "./agent-runner.js";
import { buildRules, type LimitConfig } from "./limits.js";

/**
 * One limit per agent: everything done on its behalf (its turns, its
 * background jobs and their sub-agents) is charged to its lifetime cost, and
 * all of it stops while that cost is over the agent's `maxLifetimeCostUsd`.
 * The dispatcher starts no turn for it, the job runner starts no job, and the
 * Tool API refuses its jobs' model calls; raising the cap resumes everything.
 */
export interface AgentSpendLimit {
	/** The agents over their cap, each with the reason; read fresh on every call. */
	overLimit(): Promise<ReadonlyMap<string, string>>;
	/** Why an activity charged to `agentId` may not start or spend now, or null. */
	refusal(agentId: string): Promise<string | null>;
}

export interface AgentSpendLimitDeps {
	missionId: string;
	/** The config the daemon booted with: the limits used when the stored one cannot be read. */
	bootConfig: TeamConfig;
	/** The stored config, read fresh (null when the mission keeps none, e.g. a local YAML daemon). */
	readConfig: () => Promise<TeamConfig | null>;
	/** Every agent's persisted lifetime cost plus its running turn's cost so far, read fresh. */
	readSnapshot: () => Promise<
		ReadonlyArray<{
			agentId: string;
			lifetimeCostUsd: number;
			turnCostUsd: number;
		}>
	>;
}

/** The lifetime cap in `limits`, when one is set (the same rule a turn is checked against). */
export function lifetimeCapUsd(limits: LimitConfig): number | undefined {
	return buildRules(limits).find((r) => r.metric === "lifetimeCostUsd")
		?.threshold;
}

export function agentSpendLimit(deps: AgentSpendLimitDeps): AgentSpendLimit {
	const overLimit = async (): Promise<ReadonlyMap<string, string>> => {
		// As the turn's own check: an unreadable stored config falls back to the
		// boot-time limits, and an unreadable cost lets activity go on (logged) —
		// the in-turn hard limit still stops a turn at its first call.
		let live: TeamConfig | null = null;
		try {
			live = await deps.readConfig();
		} catch (e) {
			console.error(
				`[spend-limit] could not read the stored config { missionId: "${deps.missionId}", error: "${(e as Error).message}" } — the boot-time limits apply`,
			);
		}
		let snapshot: Awaited<ReturnType<AgentSpendLimitDeps["readSnapshot"]>>;
		try {
			snapshot = await deps.readSnapshot();
		} catch (e) {
			console.error(
				`[spend-limit] could not read the agents' costs { missionId: "${deps.missionId}", error: "${(e as Error).message}" } — no agent is held for its cap until the next read`,
			);
			return new Map();
		}
		const over = new Map<string, string>();
		for (const { agentId, lifetimeCostUsd, turnCostUsd } of snapshot) {
			const boot =
				deps.bootConfig.agents.find((a) => a.id === agentId)?.limits ?? {};
			const cap = lifetimeCapUsd(resolveLiveLimits(live, agentId, boot));
			const spent = lifetimeCostUsd + turnCostUsd;
			if (cap !== undefined && spent > cap) {
				over.set(
					agentId,
					`agent ${agentId} has spent $${spent.toFixed(2)} of its $${cap} lifetime cap; everything charged to it stops until the cap is raised`,
				);
			}
		}
		return over;
	};
	return {
		overLimit,
		refusal: async (agentId) => (await overLimit()).get(agentId) ?? null,
	};
}

/**
 * The agents the dispatcher holds: switched off by a pause, or over their
 * lifetime cap. Both read fresh, once per call.
 */
export function heldAgents(
	agentSwitch: { inactive(): Promise<ReadonlySet<string>> },
	limit: AgentSpendLimit,
): () => Promise<ReadonlySet<string>> {
	return async () => {
		const [off, over] = await Promise.all([
			agentSwitch.inactive(),
			limit.overLimit(),
		]);
		return new Set([...off, ...over.keys()]);
	};
}
