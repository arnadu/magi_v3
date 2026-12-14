/**
 * `@path` uploads from the operator's prompt: the file named is the file read,
 * never one a symbolic link leads to.
 */
import { execFileSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { expandAtPaths } from "../src/user-input.js";

let dir: string;
let workdir: string;
let secret: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "user-input-"));
	workdir = join(dir, "work");
	mkdirSync(workdir);
	secret = join(dir, "secret.env");
	writeFileSync(secret, "API_KEY=do-not-upload\n");
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Every file saved under uploads/, with its content. */
function uploaded(): string[] {
	const root = join(workdir, "uploads");
	if (!existsSync(root)) return [];
	return readdirSync(root, { recursive: true, withFileTypes: true })
		.filter((e) => e.isFile() && !e.name.endsWith(".json"))
		.map((e) => readFileSync(join(e.parentPath, e.name), "utf8"));
}

describe("@path uploads", () => {
	it("uploads a regular file the operator names", async () => {
		const report = join(dir, "report.txt");
		writeFileSync(report, "the report\n");
		const out = await expandAtPaths(`read @${report}`, workdir);
		expect(out).toMatch(/\[Uploaded: uploads\/.+ — report\.txt/);
		expect(uploaded()).toEqual(["the report\n"]);
	});

	it("refuses a symbolic link at the path, and uploads nothing", async () => {
		const planted = join(dir, "report.txt");
		symlinkSync(secret, planted);
		const out = await expandAtPaths(`read @${planted}`, workdir);
		expect(out).toContain("Upload refused");
		expect(out).toContain("symbolic link");
		expect(uploaded()).toEqual([]);
	});

	it("refuses a path through a linked folder, naming where it leads", async () => {
		const agentDir = join(dir, "shared");
		mkdirSync(agentDir);
		symlinkSync(dir, join(agentDir, "sub"));
		const out = await expandAtPaths(
			`read @${join(agentDir, "sub", "secret.env")}`,
			workdir,
		);
		expect(out).toContain("Upload refused");
		expect(out).toContain(secret);
		expect(uploaded()).toEqual([]);
	});

	it("refuses what is not a regular file, without waiting on it", async () => {
		const fifo = join(dir, "pipe");
		execFileSync("mkfifo", [fifo]);
		const out = await expandAtPaths(`read @${fifo}`, workdir);
		expect(out).toContain("not a regular file");
		expect(uploaded()).toEqual([]);
	});

	it("reports a missing file without failing the line", async () => {
		const out = await expandAtPaths(`read @${join(dir, "none.txt")}`, workdir);
		expect(out).toMatch(/^read \[Upload failed for ".*none\.txt": /);
	});
});
