/**
 * The three-question variant of the changed-piece kind, for bench-code.mjs --questions three:
 * the same answer shape, asked once per concern (intent, maintainability, security), each with
 * the defect kinds of its concern only. Written into a folder of its own so review.py loads the
 * three kinds and nothing else. Measures whether focused questions find more than the one
 * combined question (the live job asks one).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const piece = "`{symbol}` in `{path}` ({change})";
export const CONCERNS = {
	intent: {
		question: `Does ${piece} do what MAGI expects of it? Hold it to the rules and invariants in the briefing and to what its commits meant it to do; other concerns are reviewed separately.`,
		kinds: ["intent", "correctness", "stored data", "tests"],
	},
	maintainability: {
		question: `Will ${piece} stay easy and safe to change, and does every way it can fail stay bounded and visible? Other concerns are reviewed separately.`,
		kinds: [
			"failure handling",
			"types",
			"operability",
			"growth",
			"tests",
			"debt accretion",
		],
	},
	security: {
		question: `Can a value an untrusted actor controls (an agent, a tenant, a web page, a model's answer) reach a use in ${piece} without the guard it needs? Other concerns are reviewed separately.`,
		kinds: ["security", "types", "failure handling"],
	},
};

/** Writes the three kinds into `dir` from the live descriptor in `kindsDir`; returns `dir`. */
export function writeSplitKinds(kindsDir, dir) {
	const base = JSON.parse(
		readFileSync(join(kindsDir, "changed-piece.json"), "utf8"),
	);
	mkdirSync(dir, { recursive: true });
	for (const [concern, { question, kinds }] of Object.entries(CONCERNS)) {
		const d = structuredClone(base);
		d.kind = `changed-piece-${concern}`;
		d.question = question;
		d.skill = join(kindsDir, base.skill);
		d.recheck_skill = join(kindsDir, base.recheck_skill);
		d.schema.properties.defects.items.properties.kind.enum = kinds;
		writeFileSync(join(dir, `${d.kind}.json`), JSON.stringify(d, null, 1));
	}
	return dir;
}
