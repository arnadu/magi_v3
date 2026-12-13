/**
 * The delivery pipeline's workflows hold what the catalog says of a
 * deployment (`docs/product/delivery.md`).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const WORKFLOWS = join(__dirname, "..", "..", "..", ".github", "workflows");

interface Job {
	needs?: string | string[];
	if?: string;
	uses?: string;
}
interface Workflow {
	jobs: Record<string, Job>;
}

const read = (name: string) => readFileSync(join(WORKFLOWS, name), "utf8");
const quality = parse(read("quality.yml")) as Workflow;

/** The jobs that deploy dev, and those that only prepare or publish (neither gates nor deploys). */
const DEPLOYS = ["deploy-control-plane", "build-execution-image"];
const NOT_GATES = new Set([
	"changes",
	"trace",
	"trace-publish",
	"control-image",
]);
const GATES = Object.keys(quality.jobs).filter(
	(j) => !DEPLOYS.includes(j) && !NOT_GATES.has(j),
);

const needsOf = (j: Job) =>
	j.needs === undefined ? [] : Array.isArray(j.needs) ? j.needs : [j.needs];

describe("delivery pipeline", () => {
	it("deployment.gates-first: each deploy job waits for every gate and runs only when each passed", () => {
		expect(GATES.length).toBeGreaterThan(0);
		for (const name of DEPLOYS) {
			const job = quality.jobs[name];
			expect(job, name).toBeDefined();
			const missing = GATES.filter((g) => !needsOf(job).includes(g));
			expect(missing, `${name} does not need`).toEqual([]);
			// Without always()/!cancelled() a failed need skips the job; with one, the job must test each gate's result.
			const condition = job.if ?? "";
			if (/always\(\)|cancelled\(\)/.test(condition)) {
				const unchecked = GATES.filter(
					(g) => !condition.includes(`needs.${g}.result == 'success'`),
				);
				expect(unchecked, `${name} runs without checking`).toEqual([]);
			}
		}
	});

	it("deployment.actions-pinned: every action and container is pinned by digest", () => {
		const unpinned: string[] = [];
		for (const file of readdirSync(WORKFLOWS).filter((f) => /\.ya?ml$/.test(f)))
			for (const m of read(file).matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)) {
				const ref = m[1];
				const pinned =
					ref.startsWith("./") ||
					/@[0-9a-f]{40}$/.test(ref) ||
					/^docker:\/\/[^@]+@sha256:[0-9a-f]{64}$/.test(ref);
				if (!pinned) unpinned.push(`${file}: ${ref}`);
			}
		expect(unpinned).toEqual([]);
	});
});
