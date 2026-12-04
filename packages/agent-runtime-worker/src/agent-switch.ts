/**
 * Whether an agent is switched on: the one switch behind pausing an agent and an agent's
 * `active: false` in its mission's config (operations agent.pause and agent.resume). A pause
 * is `active: false`, so it holds across any restart of the mission (agent.pause-holds), and
 * a config save that switches an agent off takes effect at the next dispatch, not the next boot.
 */
import type { TeamConfig } from "@magi/agent-config";
import type { MissionConfigRepository } from "./mission-config.js";

export interface AgentSwitch {
	/**
	 * The agents switched off, read fresh: never dispatched until switched on. `known` is the
	 * stored config a caller has just read, so it is not read twice (the in-memory switch
	 * ignores it). Never rejects: an unreadable config falls back to the switches read at boot.
	 */
	inactive(known?: TeamConfig | null): Promise<ReadonlySet<string>>;
	/** Switch an agent on or off; `by` is recorded with the config revision. */
	set(agentId: string, active: boolean, by: string): Promise<void>;
}

const offIn = (config: TeamConfig): Set<string> =>
	new Set(config.agents.filter((a) => a.active === false).map((a) => a.id));

/** A mission provisioned by the control plane: the switch is its stored config. */
export function storedAgentSwitch(
	repo: MissionConfigRepository,
	missionId: string,
	boot: TeamConfig,
): AgentSwitch {
	return {
		async inactive(known) {
			let config = known ?? null;
			if (!config) {
				try {
					config = await repo.readTeamConfig(missionId);
				} catch (e) {
					console.error(
						`[agent-switch] could not read the stored config { missionId: ${missionId}, error: "${(e as Error).message}" } — using the switches read at boot until the next read`,
					);
					return offIn(boot);
				}
			}
			if (config) return offIn(config);
			// readTeamConfig has logged why; dispatch goes on with the roster read at boot.
			console.error(
				`[agent-switch] stored config unreadable { missionId: ${missionId} } — using the switches read at boot; a pause or resume since then is not seen until it reads again`,
			);
			return offIn(boot);
		},
		set: (agentId, active, by) =>
			repo.writeAgentActive(missionId, agentId, active, by),
	};
}

/**
 * A local daemon booted from a YAML file, with no stored config: the switch lives in memory
 * and a pause lasts until the daemon stops. `roster` is every agent's id, `off` those
 * switched off at the start.
 */
export function inMemoryAgentSwitch(
	roster: readonly string[],
	off: Iterable<string> = [],
): AgentSwitch {
	const switchedOff = new Set(off);
	return {
		inactive: async () => new Set(switchedOff),
		async set(agentId, active) {
			if (!roster.includes(agentId)) {
				throw new Error(`No agent ${agentId} on the roster`);
			}
			if (active) switchedOff.delete(agentId);
			else switchedOff.add(agentId);
		},
	};
}

/** The switch for a daemon: its stored config when it has one, else memory. */
export function agentSwitchFor(
	config: TeamConfig,
	stored: { repo: MissionConfigRepository; missionId: string } | null,
): AgentSwitch {
	return stored
		? storedAgentSwitch(stored.repo, stored.missionId, config)
		: inMemoryAgentSwitch(
				config.agents.map((a) => a.id),
				offIn(config),
			);
}
