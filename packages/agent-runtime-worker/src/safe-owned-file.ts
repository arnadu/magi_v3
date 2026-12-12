/**
 * Who wrote a request file an agent dropped into a shared directory (jobs,
 * schedules, apps; ADR-0033), and what it says. The daemon runs a request as
 * its file's owner, so the file is refused when that owner cannot be trusted
 * to be its only author: a symlink, anything but a regular file, a hard link
 * (another agent's file under a new name), a file owned by the daemon
 * (renamed or planted), an owner who is not an agent of this mission, or a
 * file anyone else can write. Others can write it through a world-write bit,
 * a named access-list entry, or the owning group when anyone but the author
 * is in it: a file takes its group, mode and list from the folder it was
 * created in, and an agent can put a folder of its own in a drop folder's
 * place (its parent is the team's), so where the file sits proves nothing.
 *
 * The file is opened once, without following a link, and every check and the
 * read are made on that open file, so the file checked is the file read.
 */

import { execFileSync } from "node:child_process";
import {
	closeSync,
	constants as fsc,
	fstatSync,
	openSync,
	readFileSync,
	readSync,
} from "node:fs";

export interface OwnerCheckDeps {
	/** The daemon's own uid: a file it owns was not written by an agent. */
	daemonUid: number;
	/** Each agent's OS uid → its agent id (`buildUidToAgentId`). */
	uidToAgentId: ReadonlyMap<number, string>;
	/** Test seam: the owner uid of a path, instead of the open file's. */
	ownerUidOf?: (path: string) => number;
	/** Test seam: the access list as `getfacl -n --omit-header` prints it. */
	accessListOf?: (fd: number) => string;
	/** Test seam: the uids in a group (primary or listed), instead of `/etc/passwd` and `/etc/group`'s. */
	groupMembersOf?: (gid: number) => ReadonlySet<number>;
}

export type OwnedFile =
	| { kind: "owned"; owner: string; bytes: Buffer }
	/** Removed between the directory listing and the check. */
	| { kind: "gone" }
	| { kind: "refused"; reason: string };

export function ownerOfRequestFile(
	path: string,
	maxBytes: number,
	deps: OwnerCheckDeps,
): OwnedFile {
	let fd: number;
	try {
		// Non-blocking, so a FIFO planted under the name cannot hang the open.
		fd = openSync(path, fsc.O_RDONLY | fsc.O_NOFOLLOW | fsc.O_NONBLOCK);
	} catch (e) {
		const code = (e as NodeJS.ErrnoException).code;
		if (code === "ENOENT") return { kind: "gone" };
		if (code === "ELOOP") return { kind: "refused", reason: "symlink" };
		return { kind: "refused", reason: `cannot be opened: ${code}` };
	}
	try {
		return check(fd, path, maxBytes, deps);
	} finally {
		closeSync(fd);
	}
}

function check(
	fd: number,
	path: string,
	maxBytes: number,
	deps: OwnerCheckDeps,
): OwnedFile {
	const refused = (reason: string): OwnedFile => ({ kind: "refused", reason });
	const st = fstatSync(fd);
	if (!st.isFile()) return refused("not a regular file");
	if (st.nlink > 1) return refused("hard link");
	if (st.size > maxBytes) return refused("file too large");
	const uid = deps.ownerUidOf ? deps.ownerUidOf(path) : st.uid;
	if (uid === deps.daemonUid)
		return refused(
			"owned by the daemon (renamed or planted, not written by an agent)",
		);
	const owner = deps.uidToAgentId.get(uid);
	if (!owner)
		return refused(`owner uid ${uid} is not an agent of this mission`);
	if (st.mode & 0o002) return refused("writable by every user");
	let list: string;
	try {
		list = (deps.accessListOf ?? accessListOf)(fd);
	} catch (e) {
		return refused(`its access list cannot be read: ${(e as Error).message}`);
	}
	const members = (deps.groupMembersOf ?? groupMembersOf)(st.gid);
	const groupIsAuthorsAlone = [...members].every((m) => m === uid);
	const writers = othersWhoCanWrite(
		list,
		groupIsAuthorsAlone ? undefined : st.gid,
	);
	if (writers.length > 0)
		return refused(
			`writable by others than its owner (${writers.join(", ")}); only its author may be able to change a request`,
		);
	const bytes = Buffer.alloc(st.size);
	let off = 0;
	while (off < st.size) {
		const n = readSync(fd, bytes, off, st.size - off, off);
		if (n === 0) break;
		off += n;
	}
	return { kind: "owned", owner, bytes: bytes.subarray(0, off) };
}

/**
 * Entries of a `getfacl -n` listing, other than the owner, that can write
 * after the mask: named ones (`user:1003`, `group:1500`), and the owning group
 * (`group::<gid>`) when `sharedGid` is given because that group is not the
 * author's own.
 */
export function othersWhoCanWrite(
	getfaclOutput: string,
	sharedGid?: number,
): string[] {
	const lines = getfaclOutput
		.split("\n")
		.map((l) => l.split("#")[0].trim())
		.filter((l) => l && !l.startsWith("default:"));
	const mask = lines.find((l) => l.startsWith("mask::"));
	const maskWrites =
		mask === undefined || mask.slice("mask::".length)[1] === "w";
	const out: string[] = [];
	for (const l of lines) {
		const m = l.match(/^(user|group|other):([^:]*):([rwx-]{3})$/);
		if (!m || m[3][1] !== "w") continue;
		const [, tag, qualifier] = m;
		if (tag === "other") out.push("other");
		else if (qualifier !== "") {
			if (maskWrites) out.push(`${tag}:${qualifier}`);
		} else if (tag === "group" && sharedGid !== undefined && maskWrites)
			out.push(`group::${sharedGid}`);
	}
	return out;
}

/** The open file's list, through its descriptor. */
function accessListOf(fd: number): string {
	return execFileSync(
		"getfacl",
		["-n", "-p", "--omit-header", `/proc/${process.pid}/fd/${fd}`],
		{
			env: { PATH: "/usr/bin:/bin" },
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
			timeout: 5000,
		},
	);
}

/**
 * Every uid whose primary group is `gid` or who is listed in it. Read fresh:
 * agent users and their groups are created at boot.
 */
function groupMembersOf(gid: number): ReadonlySet<number> {
	const uidOfName = new Map<string, number>();
	const members = new Set<number>();
	for (const line of readFileSync("/etc/passwd", "utf8").split("\n")) {
		const f = line.split(":");
		if (f.length < 4) continue;
		uidOfName.set(f[0], Number(f[2]));
		if (Number(f[3]) === gid) members.add(Number(f[2]));
	}
	for (const line of readFileSync("/etc/group", "utf8").split("\n")) {
		const f = line.split(":");
		if (f.length < 4 || Number(f[2]) !== gid) continue;
		for (const name of f[3].split(",").filter(Boolean)) {
			// A listed name with no passwd entry is someone we cannot rule out.
			members.add(uidOfName.get(name) ?? -1);
		}
	}
	return members;
}
