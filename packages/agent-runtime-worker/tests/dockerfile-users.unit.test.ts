/**
 * Who the mission image puts in magi-shared, and which uids its user helper
 * accepts (ADR-0044). Every member of magi-shared is a sudo target of the
 * daemon and gets the shared folder, so the image adds only the mission
 * copilot; agent users, the developer pool's included, are created at boot
 * for the agents a mission actually has.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const dockerfile = readFileSync(
	fileURLToPath(new URL("../Dockerfile", import.meta.url)),
	"utf8",
).replace(/\\\n/g, " ");

describe("the mission image's users", () => {
	it("puts no account but mission-copilot in magi-shared", () => {
		const members = [
			...dockerfile.matchAll(
				/useradd\b[^\n]*?-G\s+magi-shared\b[^\n]*?\s([a-z][\w-]*)\s*(?:;|&&|\n|$)/g,
			),
		].map((m) => m[1]);
		const usermods = [
			...dockerfile.matchAll(
				/(usermod|gpasswd|adduser)\b[^\n]*magi-shared[^\n]*/g,
			),
		];
		expect(members).toEqual(["mission-copilot"]);
		expect(usermods.map((m) => m[0])).toEqual([]);
	});

	it("creates no developer pool user", () => {
		expect(dockerfile).not.toMatch(/useradd[^\n]*magi-w/);
	});

	it("lets only the daemon run magi-admin, as root", () => {
		const rules = dockerfile.match(
			/[^"\n]*magi-admin[^"\n]*(?=" >> \/etc\/sudoers\.d\/magi)/g,
		);
		expect(rules).toEqual([
			"magi-operator ALL=(root) NOPASSWD: /usr/local/sbin/magi-admin",
		]);
	});
});

describe("magi-create-user's uid range", () => {
	// The helper is written by a printf in the Dockerfile; rebuild it, and
	// run only its argument check (the lines before any id/useradd call).
	const lines = [
		...dockerfile.matchAll(
			/RUN printf '%s\\n' (.*?) > \/usr\/local\/bin\/magi-create-user/gs,
		),
	][0]?.[1];
	const script = (
		lines ? [...lines.matchAll(/'((?:[^']|'"'"')*)'/g)].map((m) => m[1]) : []
	)
		.join("\n")
		.split("\nif id ")[0];
	const file = join(mkdtempSync(join(tmpdir(), "create-user-")), "check.sh");
	writeFileSync(file, `${script}\necho ok\n`);
	const check = (uid: string) => {
		try {
			return execFileSync("bash", [file, "agent", uid], {
				stdio: ["ignore", "pipe", "pipe"],
			})
				.toString()
				.trim();
		} catch (e) {
			return (e as { stderr: Buffer }).stderr.toString().trim();
		}
	};

	it("accepts the agent range and the developer pool's uids", () => {
		for (const uid of ["1001", "59999", "60001", "60010"]) {
			expect(check(uid), uid).toBe("ok");
		}
	});

	it("refuses system uids, the image's own users and anything malformed", () => {
		for (const uid of [
			"0",
			"999",
			"1000",
			"60000",
			"60011",
			"60100",
			"65534",
			"1e3",
			"-1",
		]) {
			expect(check(uid), uid).toContain("uid must be");
		}
	});
});
