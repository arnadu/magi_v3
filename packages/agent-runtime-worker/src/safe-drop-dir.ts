/**
 * Drop directories: the folders under `shared/` where agents leave requests for
 * the daemon (`jobs/pending`, `schedules`, `apps/requests`). Each is owned by the
 * daemon and world-writable with the sticky bit, like /tmp: any agent can add a
 * file, only its owner (or the daemon) can remove it, and the daemon reads the
 * author from the file's owner.
 *
 * Only a directory's owner can change its mode, so a drop directory an agent
 * created first stays as that agent made it: other agents cannot write to it,
 * and an agent whose group matches the directory's group gets the group's bits,
 * not the world's. Such a directory is reclaimed: renamed aside, made again by
 * the daemon (so it carries the daemon's group), its entries moved back by
 * rename, which keeps each file's owner, and the old one removed.
 */
import {
	chmodSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	renameSync,
	rmdirSync,
} from "node:fs";
import { join } from "node:path";

const DROP_MODE = 0o1777;

export interface DropDirDeps {
	/** The daemon's uid: the owner a drop directory must have. */
	uid?: number;
	now?: () => number;
	log?: (message: string) => void;
}

export type DropDirResult = "ready" | "reclaimed" | "failed";

/** Failures already logged, by directory: a tick that fails again stays quiet. */
const reported = new Set<string>();

function report(
	dir: string,
	message: string,
	log: (m: string) => void,
): DropDirResult {
	if (!reported.has(dir)) {
		reported.add(dir);
		log(message);
	}
	return "failed";
}

function moveEntries(from: string, to: string): void {
	for (const name of readdirSync(from)) {
		renameSync(join(from, name), join(to, name));
	}
}

/**
 * Makes `dir` a drop directory: present, a real directory owned by the daemon,
 * mode 1777. Returns "reclaimed" when it had to take the directory over from
 * another owner, "failed" (logged once per directory) when it could not.
 */
export function ensureDropDir(
	dir: string,
	label: string,
	deps: DropDirDeps = {},
): DropDirResult {
	const uid = deps.uid ?? process.getuid?.() ?? -1;
	const log = deps.log ?? ((m: string) => console.error(m));
	mkdirSync(dir, { recursive: true });
	const st = lstatSync(dir);
	if (!st.isDirectory()) {
		return report(
			dir,
			`[${label}] ${dir} is not a directory (a link or a file); agents cannot submit here until it is removed`,
			log,
		);
	}
	let result: DropDirResult = "ready";
	if (st.uid !== uid) {
		const aside = `${dir}.reclaim-${(deps.now ?? Date.now)()}`;
		try {
			renameSync(dir, aside);
			mkdirSync(dir);
			moveEntries(aside, dir);
			// An entry an agent wrote while this ran is moved by a second pass.
			moveEntries(aside, dir);
			rmdirSync(aside);
		} catch (e) {
			return report(
				dir,
				`[${label}] Could not reclaim ${dir} from owner uid ${st.uid}: ${(e as Error).message}; agents other than its owner cannot submit here (${aside} may hold entries)`,
				log,
			);
		}
		log(
			`[${label}] Reclaimed ${dir} from owner uid ${st.uid}: recreated by the daemon, entries kept with their owners`,
		);
		result = "reclaimed";
	}
	if ((lstatSync(dir).mode & 0o7777) !== DROP_MODE) {
		try {
			chmodSync(dir, DROP_MODE);
		} catch (e) {
			return report(
				dir,
				`[${label}] Could not make ${dir} writable for agents: ${(e as Error).message}`,
				log,
			);
		}
	}
	reported.delete(dir);
	return result;
}
