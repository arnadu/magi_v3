import { describe, expect, it } from "vitest";
import {
	isFound,
	scoreDefects,
} from "../../../scripts/magi-dev-bench/bench-score.mjs";

// The pid-held-by-thread case, and claims the 2026-12-01 runs made on its piece.
const FILE = "packages/agent-runtime-worker/src/daemon-boot/pid-lock.ts";
const FOUND = {
	places: [
		{ file: FILE, lines: [26, 26] },
		{ file: FILE, lines: [32, 32] },
	],
	mustSay: ["thread", "tgid"],
};
const EPERM = {
	kind: "correctness",
	claim:
		"process.kill(pid, 0) catch at line 27 conflates ESRCH with EPERM, returning false for a live daemon.",
	evidence: [{ file: FILE, line: 27, quote: "} catch {" }],
};
const THREAD = {
	kind: "correctness",
	claim:
		"pidHoldsDaemon returns true for a thread ID, causing lockPidFile to refuse to start.",
	evidence: [{ file: FILE, line: 32, quote: "return readCmdline(pid)" }],
};
const ELSEWHERE = {
	kind: "tests",
	claim: "No test would catch the thread-ID misidentification bug.",
	evidence: [{ file: "x.test.ts", line: 4, quote: "it(" }],
};

describe("the code benchmark's scorer", () => {
	it("does not count another defect on the bug's lines", () => {
		const answer = { defects: [EPERM] };
		expect(scoreDefects(answer, FOUND)).toEqual([
			expect.objectContaining({ at: true, names: false, isTheBug: false }),
		]);
		expect(isFound("finding", answer, FOUND)).toBe(false);
	});

	it("counts a defect that cites the bug's lines and names it", () => {
		expect(isFound("finding", { defects: [EPERM, THREAD] }, FOUND)).toBe(true);
		expect(isFound("disputed", { defects: [THREAD] }, FOUND)).toBe(true);
	});

	it("does not credit a defect with lines another defect cited", () => {
		// The answer's top-level evidence gathers every defect's lines; only a defect's own count.
		const answer = {
			defects: [ELSEWHERE, EPERM],
			evidence: [...ELSEWHERE.evidence, ...EPERM.evidence],
		};
		expect(isFound("finding", answer, FOUND)).toBe(false);
	});

	it("counts only a stored lead", () => {
		expect(isFound("negative", { defects: [THREAD] }, FOUND)).toBe(false);
		expect(isFound("rejected", { defects: [THREAD] }, FOUND)).toBe(false);
	});
});
