/**
 * The team's access to the mission's shared folder, put right at every boot
 * through the root-owned `magi-admin` helper and one sudo rule (ADR-0044).
 *
 * Only a file's owner or root can change its access list, so folders an agent
 * made before the grant by group existed, or before another agent joined,
 * cannot be fixed by the daemon itself. `convert` gives the team's group
 * access to them, and closes request files in the drop folders to everyone
 * but their author. Locally (no `FLY_APP_NAME`) there is no helper.
 *
 * `convert` runs once per mission; a record in the daemon's own folder (which
 * agents cannot write) says it ran. Afterwards the group's default entry gives
 * it what is made, and each boot only runs `report`: access an owner withdrew
 * is not given back without the operator (ADR-0044, the `restore` repair).
 *
 * The boot does not wait for it: a mission keeps working, and what the helper
 * could not do, or a failure, is an anomaly for the operator.
 */

import { execFile } from "node:child_process";
import { existsSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { MissionAnomaly } from "@magi/agent-config";

export const MAGI_ADMIN = "/usr/local/sbin/magi-admin";
/** A walk of a large shared folder; the helper stops itself at 500,000 entries. */
const HELPER_TIMEOUT_MS = 10 * 60_000;

export interface ConvertResult {
	directories: number;
	files: number;
	granted: number;
	requestsClosed: number;
	skipped: number;
	problems: Array<{ path: string; problem: string }>;
}

/** Runs `magi-admin <verb> <missionId>` through sudo; rejects with its stderr. */
export type RunMagiAdmin = (
	verb: "convert" | "report",
	missionId: string,
) => Promise<ConvertResult>;

export const runMagiAdmin: RunMagiAdmin = (verb, missionId) =>
	new Promise((resolve, reject) => {
		execFile(
			"sudo",
			["-n", MAGI_ADMIN, verb, missionId],
			{
				timeout: HELPER_TIMEOUT_MS,
				maxBuffer: 4 * 1024 * 1024,
				env: { PATH: "/usr/sbin:/usr/bin:/sbin:/bin" },
			},
			(err, stdout, stderr) => {
				if (err) {
					reject(new Error(stderr.trim() || err.message));
					return;
				}
				try {
					resolve(JSON.parse(stdout) as ConvertResult);
				} catch {
					reject(new Error(`unreadable output: ${stdout.slice(0, 200)}`));
				}
			},
		);
	});

export interface SharedAccessDeps {
	missionId: string;
	/** The daemon's own folder (`AGENT_WORKDIR`), where the conversion is recorded. */
	daemonDir: string;
	/** True on a Fly machine (`FLY_APP_NAME` set), where the helper exists. */
	onFly: boolean;
	anomalyRecorder: {
		record(anomaly: Omit<MissionAnomaly, "createdAt">): Promise<void>;
	};
	run?: RunMagiAdmin;
}

const LISTED_PROBLEMS = 10;

export function conversionRecord(daemonDir: string, missionId: string): string {
	return join(daemonDir, `.shared-access-${missionId}.json`);
}

function recordConversion(path: string, result: ConvertResult): void {
	const tmp = `${path}.tmp`;
	const { problems: _, ...counts } = result;
	writeFileSync(
		tmp,
		`${JSON.stringify({ convertedAt: new Date().toISOString(), ...counts })}\n`,
	);
	renameSync(tmp, path);
}

export async function convertSharedAccess(
	deps: SharedAccessDeps,
): Promise<ConvertResult | null> {
	if (!deps.onFly) return null;
	const run = deps.run ?? runMagiAdmin;
	const record = conversionRecord(deps.daemonDir, deps.missionId);
	const verb = existsSync(record) ? "report" : "convert";
	let result: ConvertResult;
	try {
		result = await run(verb, deps.missionId);
	} catch (e) {
		const reason = (e as Error).message;
		console.error(
			`[shared-access] magi-admin ${verb} failed { missionId: "${deps.missionId}", error: "${reason}" }: folders made before an agent joined may stay out of its reach, and older requests may still be writable by other agents`,
		);
		await deps.anomalyRecorder.record({
			missionId: deps.missionId,
			category: "shared-access",
			severity: "hard",
			message:
				verb === "convert"
					? `The team's access to the shared folder could not be put right at boot (${reason}). An agent may be unable to write folders made before it joined, and requests left in jobs/pending, schedules or apps/requests before this boot may still be changeable by other agents. The next boot tries again.`
					: `The check of the team's access to the shared folder failed at boot (${reason}); nothing was changed.`,
		});
		return null;
	}
	if (verb === "convert") {
		try {
			recordConversion(record, result);
		} catch (e) {
			console.error(
				`[shared-access] could not record the conversion at ${record}: ${(e as Error).message}; the next boot converts again`,
			);
		}
	}
	console.log(
		`[shared-access] ${verb}: ${result.directories} folders and ${result.files} files checked; ${result.granted} given to the team, ${result.requestsClosed} requests closed to other agents, ${result.problems.length} problems`,
	);
	if (result.problems.length > 0) {
		const listed = result.problems
			.slice(0, LISTED_PROBLEMS)
			.map((p) => `${p.path}: ${p.problem}`)
			.join("; ");
		const more =
			result.problems.length > LISTED_PROBLEMS
				? ` (and ${result.problems.length - LISTED_PROBLEMS} more)`
				: "";
		await deps.anomalyRecorder.record({
			missionId: deps.missionId,
			category: "shared-access",
			severity: "soft",
			message:
				verb === "convert"
					? `The shared folder has entries the team's access was not given to, because they are links, hard links or not ordinary files: ${listed}${more}.`
					: `Entries in the shared folder the team's group cannot reach, or requests other agents can change (an owner changed their access; nothing was changed): ${listed}${more}.`,
		});
	}
	return result;
}
