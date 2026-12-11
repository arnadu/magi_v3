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
 *
 * A drop directory carries no access list. It is made inside `shared/`, whose
 * default list gives the team's group read and write, and a request file would
 * inherit that: another agent could then rewrite a teammate's request, which
 * the daemon runs as the file's owner. Without a list, a request file
 * gets only the mode its author gives it.
 */
import { execFileSync } from "node:child_process";
import {
	chmodSync,
	closeSync,
	constants as fsc,
	lstatSync,
	mkdirSync,
	openSync,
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
	/** Removes every access list, default included, from the open directory. */
	clearAccessLists?: (fd: number) => void;
}

export type DropDirResult = "ready" | "reclaimed" | "failed";

/** Failures already logged, by directory: a tick that fails again stays quiet. */
const reported = new Set<string>();

/**
 * Directories whose lists this process has cleared. Only the daemon owns a
 * drop directory, and only an owner can set its list, so once is enough until
 * the directory is made again.
 */
const cleared = new Set<string>();

function setfaclRemoveAll(fd: number): void {
	execFileSync("setfacl", ["-b", `/proc/${process.pid}/fd/${fd}`], {
		stdio: "ignore",
		timeout: 15_000,
		env: { PATH: "/usr/sbin:/usr/bin:/sbin:/bin" },
	});
}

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
 * Opened without following a link. A directory an agent swapped in is its own,
 * and only an owner may change a list, so clearing one fails rather than
 * touching it.
 */
function clearLists(dir: string, clear: (fd: number) => void): void {
	const fd = openSync(dir, fsc.O_RDONLY | fsc.O_DIRECTORY | fsc.O_NOFOLLOW);
	try {
		clear(fd);
	} finally {
		closeSync(fd);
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
		cleared.delete(dir);
	}
	// A failure here still leaves the directory usable below; it is retried on
	// the next call and reported once.
	let listsFailed = false;
	if (!cleared.has(dir)) {
		try {
			clearLists(dir, deps.clearAccessLists ?? setfaclRemoveAll);
			cleared.add(dir);
		} catch (e) {
			listsFailed = true;
			report(
				dir,
				`[${label}] Could not remove the access lists of ${dir}: ${(e as Error).message}; requests written there may be writable by other agents (F-088)`,
				log,
			);
		}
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
	if (listsFailed) return "failed";
	reported.delete(dir);
	return result;
}
