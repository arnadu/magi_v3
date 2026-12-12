import { execFileSync } from "node:child_process";
import {
	chmodSync,
	linkSync,
	mkdirSync,
	mkdtempSync,
	renameSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
	othersWhoCanWrite,
	ownerOfRequestFile,
} from "../src/safe-owned-file.js";

const me = process.getuid?.() ?? 0;

describe("ownerOfRequestFile", () => {
	let dir: string;
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "owned-file-"));
	});
	const asAgent = { daemonUid: -1, uidToAgentId: new Map([[me, "analyst"]]) };

	it("names the agent that owns a plain file", () => {
		writeFileSync(join(dir, "a.json"), "{}");
		const r = ownerOfRequestFile(join(dir, "a.json"), 1000, asAgent);
		expect(r).toMatchObject({ kind: "owned", owner: "analyst" });
		expect(r.kind === "owned" && r.bytes.toString()).toBe("{}");
	});

	it.each([
		[
			"symlink",
			() => {
				writeFileSync(join(dir, "t.json"), "{}");
				symlinkSync(join(dir, "t.json"), join(dir, "x.json"));
			},
		],
		["not a regular file", () => mkdirSync(join(dir, "x.json"))],
		[
			"hard link",
			() => {
				writeFileSync(join(dir, "t.json"), "{}");
				linkSync(join(dir, "t.json"), join(dir, "x.json"));
			},
		],
		[
			"file too large",
			() => writeFileSync(join(dir, "x.json"), "x".repeat(2000)),
		],
	])("refuses a %s", (reason, make) => {
		make();
		expect(ownerOfRequestFile(join(dir, "x.json"), 1000, asAgent)).toEqual({
			kind: "refused",
			reason,
		});
	});

	it("refuses a file the daemon owns, and one no agent owns", () => {
		writeFileSync(join(dir, "a.json"), "{}");
		const path = join(dir, "a.json");
		expect(
			ownerOfRequestFile(path, 1000, { ...asAgent, daemonUid: me }),
		).toMatchObject({ kind: "refused", reason: /owned by the daemon/ });
		expect(
			ownerOfRequestFile(path, 1000, {
				daemonUid: -1,
				uidToAgentId: new Map(),
			}),
		).toMatchObject({
			kind: "refused",
			reason: /not an agent of this mission/,
		});
	});

	it("reports a file removed before the check as gone", () => {
		expect(ownerOfRequestFile(join(dir, "none.json"), 1000, asAgent)).toEqual({
			kind: "gone",
		});
	});

	it("refuses a request anyone else can write: world-write, or a named entry with write (F-088, CR-045)", () => {
		const path = join(dir, "a.json");
		writeFileSync(path, "{}");
		chmodSync(path, 0o646);
		expect(ownerOfRequestFile(path, 1000, asAgent)).toEqual({
			kind: "refused",
			reason: "writable by every user",
		});
		chmodSync(path, 0o644);
		const inherited =
			"user::rw-\nuser:1003:rw-\ngroup::r--\nmask::rw-\nother::r--\n";
		const r = ownerOfRequestFile(path, 1000, {
			...asAgent,
			accessListOf: () => inherited,
			groupMembersOf: () => new Set([me + 1]),
		});
		expect(r.kind).toBe("refused");
		expect(r.kind === "refused" && r.reason).toContain("user:1003");
	});

	it("refuses a request whose access list cannot be read", () => {
		writeFileSync(join(dir, "a.json"), "{}");
		const r = ownerOfRequestFile(join(dir, "a.json"), 1000, {
			...asAgent,
			accessListOf: () => {
				throw new Error("getfacl: not found");
			},
		});
		expect(r.kind).toBe("refused");
	});

	it("reads a real access list without following a link", () => {
		const path = join(dir, "a.json");
		writeFileSync(path, "{}");
		expect(ownerOfRequestFile(path, 1000, asAgent).kind).toBe("owned");
		let haveAcl = true;
		try {
			execFileSync("setfacl", ["-m", `u:${me + 1}:rw`, path], {
				stdio: "ignore",
			});
		} catch {
			haveAcl = false;
		}
		if (haveAcl)
			expect(ownerOfRequestFile(path, 1000, asAgent)).toMatchObject({
				kind: "refused",
			});
	});
});

describe("ownerOfRequestFile, the owning group", () => {
	let dir: string;
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "owned-group-"));
	});
	const base = { daemonUid: -1, uidToAgentId: new Map([[me, "analyst"]]) };
	const groupWrites = () => "user::rw-\ngroup::rw-\nother::---\n";

	it("accepts group write when the author is alone in the group", () => {
		writeFileSync(join(dir, "a.json"), "{}");
		const r = ownerOfRequestFile(join(dir, "a.json"), 1000, {
			...base,
			accessListOf: groupWrites,
			groupMembersOf: () => new Set([me]),
		});
		expect(r.kind).toBe("owned");
	});

	it("refuses group write when others are in the group (a shared group taken from a setgid folder)", () => {
		writeFileSync(join(dir, "a.json"), "{}");
		const r = ownerOfRequestFile(join(dir, "a.json"), 1000, {
			...base,
			accessListOf: groupWrites,
			groupMembersOf: () => new Set([me, me + 1]),
		});
		expect(r).toMatchObject({ kind: "refused", reason: /group::/ });
	});

	it("checks and reads the same open file: one swapped in after the open is not read", () => {
		const path = join(dir, "a.json");
		writeFileSync(path, '{"by":"author"}');
		const r = ownerOfRequestFile(path, 1000, {
			...base,
			accessListOf: () => {
				// Another file takes the name while the list is being read.
				renameSync(path, join(dir, "old.json"));
				writeFileSync(path, '{"by":"someone else"}');
				return "user::rw-\ngroup::r--\nother::r--\n";
			},
			groupMembersOf: () => new Set([me + 1]),
		});
		expect(r.kind === "owned" && r.bytes.toString()).toBe('{"by":"author"}');
	});

	it("refuses a FIFO without hanging", () => {
		const path = join(dir, "a.json");
		execFileSync("mkfifo", [path]);
		expect(ownerOfRequestFile(path, 1000, base)).toMatchObject({
			kind: "refused",
			reason: "not a regular file",
		});
	});
});

describe("othersWhoCanWrite", () => {
	it("counts the owning group only when it is not the author's own", () => {
		const list = "user::rw-\ngroup::rw-\nmask::rw-\nother::r--\n";
		expect(othersWhoCanWrite(list)).toEqual([]);
		expect(othersWhoCanWrite(list, 1500)).toEqual(["group::1500"]);
		expect(
			othersWhoCanWrite("user::rw-\ngroup::rw-\nmask::r--\nother::r--\n", 1500),
		).toEqual([]);
	});

	it("names the entries that can write after the mask, never owner, owning group or other", () => {
		expect(
			othersWhoCanWrite(
				"user::rw-\nuser:1003:rw-\ngroup::rw-\ngroup:1500:rwx\nmask::rwx\nother::r--\ndefault:user:1004:rwx\n",
			),
		).toEqual(["user:1003", "group:1500"]);
		expect(
			othersWhoCanWrite(
				"user::rw-\nuser:1003:rw-\t#effective:r--\ngroup::r--\nmask::r--\nother::r--\n",
			),
		).toEqual([]);
		expect(othersWhoCanWrite("user::rw-\ngroup::rw-\nother::r--\n")).toEqual(
			[],
		);
	});
});
