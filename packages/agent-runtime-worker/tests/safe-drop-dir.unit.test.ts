import { execFileSync } from "node:child_process";
import {
	chmodSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readlinkSync,
	renameSync,
	rmdirSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { ensureDropDir } from "../src/safe-drop-dir.js";

const me = process.getuid?.() ?? 0;
const mode = (p: string) => lstatSync(p).mode & 0o7777;

describe("drop directories", () => {
	let root: string;
	let logs: string[];
	let clears: number;
	const log = (m: string) => logs.push(m);
	const clearAccessLists = () => {
		clears++;
	};

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "drop-dir-"));
		logs = [];
		clears = 0;
	});

	it("removes the directory's access lists on every call: one made again under the same name, removed or renamed away, is cleared too (F-088, CR-045)", () => {
		const dir = join(root, "schedules");
		ensureDropDir(dir, "t", { uid: me, log, clearAccessLists });
		expect(clears).toBe(1);
		rmdirSync(dir);
		ensureDropDir(dir, "t", { uid: me, log, clearAccessLists });
		expect(clears).toBe(2);
		renameSync(dir, join(root, "elsewhere"));
		ensureDropDir(dir, "t", { uid: me, log, clearAccessLists });
		expect(clears).toBe(3);
		ensureDropDir(dir, "t", {
			uid: me + 1,
			log,
			now: () => 7,
			clearAccessLists,
		});
		expect(clears).toBe(4);
	});

	it("still makes the directory usable when its lists cannot be removed, and says so once", () => {
		const dir = join(root, "apps", "requests");
		const failing = () => {
			throw new Error("setfacl: Operation not permitted");
		};
		const deps = { uid: me, log, clearAccessLists: failing };
		expect(ensureDropDir(dir, "t", deps)).toBe("failed");
		expect(ensureDropDir(dir, "t", deps)).toBe("failed");
		expect(mode(dir)).toBe(0o1777);
		expect(logs).toHaveLength(1);
		expect(logs[0]).toContain("are refused when read");
	});

	const hasSetfacl = (() => {
		try {
			execFileSync("setfacl", ["--version"], { stdio: "ignore" });
			return true;
		} catch {
			return false;
		}
	})();

	it.skipIf(!hasSetfacl)(
		"leaves no default list for a request file to inherit",
		() => {
			const dir = join(root, "jobs", "pending");
			mkdirSync(dir, { recursive: true });
			execFileSync("setfacl", [
				"-m",
				`d:u:${me}:rwx,d:g:${process.getgid?.()}:rwx`,
				dir,
			]);
			expect(ensureDropDir(dir, "t", { uid: me, log })).toBe("ready");
			expect(
				execFileSync("getfacl", ["-p", "-d", dir]).toString(),
			).not.toContain("default:");
			expect(mode(dir)).toBe(0o1777);
		},
	);

	it("creates a missing one world-writable with the sticky bit", () => {
		const dir = join(root, "jobs", "pending");
		expect(ensureDropDir(dir, "t", { uid: me, log, clearAccessLists })).toBe(
			"ready",
		);
		expect(mode(dir)).toBe(0o1777);
		expect(logs).toEqual([]);
	});

	it("sets the mode on one the daemon owns with another mode", () => {
		const dir = join(root, "schedules");
		mkdirSync(dir, { mode: 0o755 });
		chmodSync(dir, 0o755);
		expect(ensureDropDir(dir, "t", { uid: me, log, clearAccessLists })).toBe(
			"ready",
		);
		expect(mode(dir)).toBe(0o1777);
	});

	it("reclaims one another user owns, keeping every entry and never following a link", () => {
		const dir = join(root, "schedules");
		mkdirSync(join(dir, "sub"), { recursive: true });
		writeFileSync(join(dir, "daily.json"), "{}");
		symlinkSync("/etc/passwd", join(dir, "planted.json"));
		chmodSync(dir, 0o775);
		// The directory belongs to `me`; telling the helper the daemon is someone
		// else makes it the foreign-owned case the helper must reclaim.
		expect(
			ensureDropDir(dir, "t", {
				uid: me + 1,
				log,
				now: () => 42,
				clearAccessLists,
			}),
		).toBe("reclaimed");
		expect(readdirSync(dir).sort()).toEqual([
			"daily.json",
			"planted.json",
			"sub",
		]);
		expect(readlinkSync(join(dir, "planted.json"))).toBe("/etc/passwd");
		expect(readdirSync(root)).toEqual(["schedules"]);
		expect(mode(dir)).toBe(0o1777);
		expect(logs).toEqual([
			expect.stringContaining(`Reclaimed ${dir} from owner uid ${me}`),
		]);
	});

	it("refuses a link in its place, and says so once", () => {
		const target = join(root, "elsewhere");
		mkdirSync(target, { mode: 0o700 });
		chmodSync(target, 0o700);
		const dir = join(root, "pending");
		symlinkSync(target, dir);
		expect(ensureDropDir(dir, "t", { uid: me, log, clearAccessLists })).toBe(
			"failed",
		);
		expect(ensureDropDir(dir, "t", { uid: me, log, clearAccessLists })).toBe(
			"failed",
		);
		expect(mode(target)).toBe(0o700);
		expect(logs).toHaveLength(1);
		expect(logs[0]).toContain("is not a directory");
	});

	it.skipIf(me === 0)(
		"reports a directory it cannot reclaim once, not every tick",
		() => {
			const parent = join(root, "jobs");
			const dir = join(parent, "pending");
			mkdirSync(dir, { recursive: true });
			chmodSync(parent, 0o555);
			try {
				for (let i = 0; i < 3; i++) {
					expect(
						ensureDropDir(dir, "t", { uid: me + 1, log, clearAccessLists }),
					).toBe("failed");
				}
			} finally {
				chmodSync(parent, 0o755);
			}
			expect(logs).toHaveLength(1);
			expect(logs[0]).toContain("Could not reclaim");
		},
	);
});
