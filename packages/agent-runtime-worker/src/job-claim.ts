/**
 * Reading and claiming the specs the job runner may start: agent-submitted
 * ones from `shared/jobs/pending` (attributed to the file's owner) and
 * daemon-authored ones from the private queue. A spec is checked where it
 * was submitted and moved into the private running set only when it is
 * about to start, so a job that may not start yet (its agent is over its
 * spend cap) stays queued.
 */

import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { JOB_ID_RE, type JobSpec } from "./job-recovery.js";
import type { JobDirs, JobRunnerDeps } from "./job-runner.js";
import { removeIfExists } from "./remove-if-exists.js";
import { ownerOfRequestFile } from "./safe-owned-file.js";
import { readInside, writeFileInside } from "./safe-path.js";

const MAX_SPEC_BYTES = 64 * 1024;

/** What attributing and refusing a submitted spec needs from the runner's dependencies. */
export type ClaimDeps = Pick<
	JobRunnerDeps,
	"uidToAgentId" | "daemonUid" | "ownerUidOf" | "onRejected"
>;

export type Claimed = {
	spec: JobSpec;
	source: "pending" | "queue";
	runningPath: string;
};

/** A spec read and checked, still where it was submitted; `claim` moves it into the private running set. */
export type Found = {
	spec: JobSpec;
	claim: () => Claimed | null;
};

/**
 * Validate one agent-submitted spec: ownership → agentId, name → id. Returns
 * null (and reports) when anything about it cannot be trusted; such a file is
 * removed so a bad spec cannot be retried forever. A valid one stays in
 * pending/ until `claim` moves it into the private running set.
 */
export function findPending(
	file: string,
	deps: ClaimDeps,
	dirs: JobDirs,
): Found | null {
	const reject = (reason: string): null => {
		(
			deps.onRejected ??
			((f, r) => console.error(`[daemon:jobs] Refused ${f}: ${r}`))
		)(file, reason);
		removeIfExists(
			join(dirs.pending, file),
			"the refused spec stays in pending and is refused again next tick",
		);
		return null;
	};
	const stem = file.replace(/\.json$/, "");
	if (!JOB_ID_RE.test(stem)) return reject("file name is not a job id");
	const path = join(dirs.pending, file);
	const owned = ownerOfRequestFile(path, MAX_SPEC_BYTES, deps);
	if (owned.kind === "gone") return null;
	if (owned.kind === "refused") return reject(owned.reason);
	const owner = owned.owner;

	let spec: JobSpec;
	try {
		spec = JSON.parse(
			readInside(dirs.pending, file, {
				maxBytes: MAX_SPEC_BYTES,
			}).bytes.toString("utf8"),
		);
	} catch (e) {
		return reject(`unreadable or malformed: ${(e as Error).message}`);
	}
	if (spec.id !== stem)
		return reject(`spec.id "${spec.id}" does not match the file name`);
	if (spec.agentId !== owner) {
		return reject(
			`spec.agentId "${spec.agentId}" but the file is owned by "${owner}" — jobs run as their submitter`,
		);
	}
	if (!Array.isArray(spec.args) || typeof spec.scriptPath !== "string")
		return reject("spec shape");
	const claim = (): Claimed | null => {
		try {
			writeFileInside(
				dirs.privateRoot,
				`running/${file}`,
				JSON.stringify(spec, null, 2),
				{ exclusive: true },
			);
			unlinkSync(path);
		} catch (e) {
			return reject(`could not claim: ${(e as Error).message}`);
		}
		return { spec, source: "pending", runningPath: join(dirs.running, file) };
	};
	return { spec, claim };
}

/** One daemon-authored spec in the private queue (trusted as written, id still checked). */
export function findQueued(file: string, dirs: JobDirs): Found | null {
	const stem = file.replace(/\.json$/, "");
	if (!JOB_ID_RE.test(stem)) return null;
	let spec: JobSpec;
	try {
		spec = JSON.parse(readFileSync(join(dirs.queue, file), "utf8")) as JobSpec;
	} catch {
		return null;
	}
	if (spec.id !== stem) return null;
	const claim = (): Claimed | null => {
		const runningPath = join(dirs.running, file);
		try {
			writeFileSync(runningPath, JSON.stringify(spec, null, 2), {
				flag: "wx",
			});
			unlinkSync(join(dirs.queue, file));
		} catch {
			return null;
		}
		return { spec, source: "queue", runningPath };
	};
	return { spec, claim };
}

/** Jobs held for their agent's spend cap, by id: each is reported once, not every tick. */
const held = new Set<string>();

export function hold(spec: JobSpec, reason: string): void {
	if (held.has(spec.id)) return;
	held.add(spec.id);
	console.warn(
		`[daemon:jobs] Holding job ${spec.id} of ${spec.agentId}: ${reason}. It stays queued and starts on the first tick after the cap is raised`,
	);
}

/** The job is starting: a later hold of the same id is reported again. */
export function released(jobId: string): void {
	held.delete(jobId);
}
