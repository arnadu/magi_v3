/**
 * The lifecycle action a mission's status offers. A mission in `error` (a
 * failed resume or resize; its volume is intact) offers Resume: its own
 * error message says to resume it, and the resume route recovers a
 * destroyed machine. Mid-transition and destroyed missions offer nothing.
 */
export function statusAction(
	status: string | null | undefined,
): "suspend" | "resume" | null {
	if (status === "running") return "suspend";
	if (status === "suspended" || status === "error") return "resume";
	return null;
}

/**
 * The status to show while an action's request is in flight. A resume holds
 * its request until the machine is up, so without this the pill shows the
 * old status for that whole time and the click looks lost. A suspend returns
 * quickly and has no status of its own in between.
 */
export function pendingStatus(
	action: "suspend" | "resume",
): "provisioning" | null {
	return action === "resume" ? "provisioning" : null;
}

/**
 * How soon to re-read mission statuses. The server moves a mission out of
 * `provisioning` on its own (the resume finishing after the browser's request
 * gave up, a resume from a copilot), so a list or pill showing it is re-read
 * quickly until it settles; otherwise slowly, to catch changes made elsewhere.
 */
export function statusPollMs(statuses: readonly (string | null)[]): number {
	return statuses.includes("provisioning") ? 4_000 : 30_000;
}
