import type { MissionStatusValue } from "./api/missions";
import { pendingStatus } from "./mission-status-action";

/**
 * Suspend/resume actions in flight on the missions list, per mission: two
 * missions acted on at once each keep their own state. An entry stays after
 * its request ends (`done`) until a refreshed list arrives, so the row's
 * button stays disabled and its badge never flashes back to the old status.
 */
export type ActionsInFlight = Readonly<
	Record<string, { shown: MissionStatusValue | null; done: boolean }>
>;

export function startAction(
	actions: ActionsInFlight,
	missionId: string,
	kind: "suspend" | "resume",
): ActionsInFlight {
	return {
		...actions,
		[missionId]: { shown: pendingStatus(kind), done: false },
	};
}

export function finishAction(
	actions: ActionsInFlight,
	missionId: string,
): ActionsInFlight {
	const entry = actions[missionId];
	return entry
		? { ...actions, [missionId]: { ...entry, done: true } }
		: actions;
}

/** A refreshed list arrived: the actions whose request ended give way to the server's status. */
export function settleActions(actions: ActionsInFlight): ActionsInFlight {
	const kept = Object.entries(actions).filter(([, a]) => !a.done);
	return kept.length === Object.keys(actions).length
		? actions
		: Object.fromEntries(kept);
}

export function rowState(
	actions: ActionsInFlight,
	missionId: string,
	serverStatus: MissionStatusValue,
): { shownStatus: MissionStatusValue; busy: boolean } {
	const entry = actions[missionId];
	return {
		shownStatus: entry?.shown ?? serverStatus,
		busy: entry !== undefined,
	};
}
