#!/usr/bin/env node
/**
 * The code reviewer's known-answer benchmark (code-review-pipeline.md, "Measuring it before it
 * goes live"): the real chain — produce_pieces.py, review.py, the Investigate tool, a real model —
 * over bugs this repository fixed (cases-code.json), scored by code.
 *
 *   node scripts/magi-dev-bench/bench-code.mjs [--model z-ai/glm-5.2] [--max-usd 5] [--only <id>]
 *                                              [--no-negatives] [--out <dir>]
 *
 * Per case, the commit that introduced the bug is reviewed as a range (the producer, then the
 * pipeline on the one piece that held it). Found: a lead (`finding` or `disputed`) with a defect
 * under one of the case's criteria citing the bug's lines (within 3). Then the same piece after
 * the fix: a lead there under the same criteria is a false alarm. A `rejected` answer is one whose
 * citations code could not find: the resume condition allows none. Two cases sharing a range and
 * piece share one investigation. Needs a build (npm run build), Docker, and a model key in .env.
 * Writes <out>/report.json; prints a score table.
 */
import { execFile, execFileSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
	arg,
	buildShellImage,
	HERE,
	loadKeys,
	makeReference,
	ROOT,
	startToolApi,
	W,
} from "./bench-lib.mjs";

const SKILL = join(ROOT, "config", "teams", "magi-dev", "skills", "code-queue");
const REVIEW = join(ROOT, "packages", "skills", "review-pipeline", "scripts");
const UNITS = `node ${join(ROOT, "packages", "agent-runtime-worker", "scripts", "review-units.mjs")}`;
const NEAR = 3;

/** Review one piece of one commit's range; returns its ledger line and stored verdict. */
async function reviewPiece(api, refRoot, out, name, rev, piece) {
	const commit = makeReference(refRoot, name, rev);
	const work = join(out, name);
	mkdirSync(work, { recursive: true });
	execFileSync("python3", [
		join(SKILL, "scripts", "produce_pieces.py"),
		"--reference",
		name,
		"--reference-root",
		refRoot,
		"--state",
		join(work, "producer"),
		"--out",
		join(work, "all.jsonl"),
		"--since",
		`${commit}^`,
		"--units-cmd",
		UNITS,
		"--wait-seconds",
		"0",
	]);
	const lines = readFileSync(join(work, "all.jsonl"), "utf8")
		.split("\n")
		.filter((l) => l && JSON.parse(l).id === piece);
	if (lines.length !== 1)
		return { status: "no-piece", reason: `the producer made no ${piece}` };
	writeFileSync(join(work, "items.jsonl"), `${lines[0]}\n`);
	const started = Date.now();
	const before = { ...api.meter };
	await promisify(execFile)(
		"python3",
		[
			join(REVIEW, "review.py"),
			"--items",
			join(work, "items.jsonl"),
			"--kinds",
			join(SKILL, "kinds"),
			"--state",
			join(work, "state"),
			"--reference",
			name,
			"--reference-root",
			refRoot,
			"--max-calls",
			"2",
		],
		{
			env: {
				...process.env,
				MAGI_TOOL_URL: api.url,
				MAGI_TOOL_TOKEN: api.token,
			},
			encoding: "utf8",
			maxBuffer: 1 << 24,
		},
	);
	const ledger = readFileSync(join(work, "state", "ledger.jsonl"), "utf8")
		.trim()
		.split("\n")
		.map((l) => JSON.parse(l));
	const verdicts = JSON.parse(
		readFileSync(join(work, "state", "verdicts.json"), "utf8"),
	);
	return {
		status: ledger[0]?.status ?? "none",
		reason: ledger[0]?.reason,
		problems: ledger[0]?.problems ?? [],
		answer: verdicts[piece]?.answer ?? null,
		usd: Number((api.meter.spent - before.spent).toFixed(4)),
		calls: api.meter.calls - before.calls,
		seconds: Math.round((Date.now() - started) / 1000),
	};
}

/** The answer's defects under `criteria`, each with whether it cites one of `places`. */
function defectsUnder(answer, criteria, places) {
	const top = answer?.evidence ?? [];
	return (answer?.criteria ?? [])
		.filter((c) => c.answer === "defect" && criteria.includes(c.criterion))
		.map((c) => {
			const cited = [...(c.evidence ?? []), ...top];
			const at = cited.some((e) =>
				places.some(
					(p) =>
						e.file === p.file &&
						e.line >= p.lines[0] - NEAR &&
						e.line <= p.lines[1] + NEAR,
				),
			);
			return { criterion: c.criterion, claim: c.claim, at };
		});
}

const isLead = (r) => r.status === "finding" || r.status === "disputed";
const allDefects = (answer) =>
	(answer?.criteria ?? [])
		.filter((c) => c.answer === "defect")
		.map((c) => c.criterion);

async function main() {
	loadKeys();
	const modelId = arg("model", "z-ai/glm-5.2");
	const maxUsd = Number(arg("max-usd", "5"));
	const only = arg("only", null);
	const negatives = !process.argv.includes("--no-negatives");
	const out = arg("out", join(tmpdir(), `magi-bench-code-${Date.now()}`));
	buildShellImage();
	const { cases } = JSON.parse(
		readFileSync(join(HERE, "cases-code.json"), "utf8"),
	);
	const refRoot = join(out, "reference");
	rmSync(out, { recursive: true, force: true });
	mkdirSync(refRoot, { recursive: true });
	chmodSync(out, 0o755);
	const api = await startToolApi({
		modelId,
		maxUsd,
		out,
		refRoot,
		skillDir: SKILL,
	});
	const done = new Map();
	const once = async (name, rev, piece) => {
		const key = `${rev} ${piece}`;
		if (!done.has(key))
			done.set(key, await reviewPiece(api, refRoot, out, name, rev, piece));
		return done.get(key);
	};

	const results = [];
	for (const c of cases.filter((x) => !only || x.id === only)) {
		if (api.meter.spent >= maxUsd) {
			console.log(`[bench-code] budget of $${maxUsd} reached before ${c.id}`);
			break;
		}
		const places = [c.defect, ...(c.also ? [c.also] : [])];
		const pos = await once(`bc-${c.id}`, c.range, c.piece);
		const hits = defectsUnder(pos.answer, c.defect.criteria, places);
		const found = isLead(pos) && hits.some((h) => h.at);
		let neg = null;
		if (negatives && api.meter.spent < maxUsd) {
			const n = await once(`bc-${c.id}-fixed`, c.fixed, c.fixedPiece);
			const same = defectsUnder(n.answer, c.defect.criteria, []);
			neg = {
				status: n.status,
				falseAlarm: isLead(n) && same.length > 0,
				sameCriterion: same.map((s) => `${s.criterion}: ${s.claim ?? ""}`),
				otherDefects: allDefects(n.answer).filter(
					(x) => !c.defect.criteria.includes(x),
				),
				usd: n.usd,
				problems: n.problems,
			};
		}
		results.push({
			id: c.id,
			found,
			positive: {
				status: pos.status,
				verdict: pos.answer?.verdict ?? null,
				hits,
				otherDefects: allDefects(pos.answer).filter(
					(x) => !c.defect.criteria.includes(x),
				),
				usd: pos.usd,
				calls: pos.calls,
				seconds: pos.seconds,
				reason: pos.reason,
				problems: pos.problems,
			},
			negative: neg,
		});
		const r = results.at(-1);
		console.log(
			`[bench-code] ${c.id.padEnd(26)} ${found ? "FOUND" : "missed"} (${pos.status}, ${pos.answer?.verdict ?? "-"}; ` +
				`${hits.length ? hits.map((h) => `${h.criterion}${h.at ? "@lines" : ""}`).join(", ") : "no defect under its criteria"})` +
				(neg
					? `  fixed: ${neg.falseAlarm ? "FALSE ALARM" : "clean"} (${neg.status})`
					: "") +
				`  $${(pos.usd + (neg?.usd ?? 0)).toFixed(2)}`,
		);
	}
	api.close();
	const statuses = [...done.values()].map((r) => r.status);
	const report = {
		model: modelId,
		at: new Date().toISOString(),
		spentUsd: Number(api.meter.spent.toFixed(4)),
		investigations: api.meter.calls,
		score: {
			found: results.filter((r) => r.found).length,
			cases: results.length,
			falseAlarms: results.filter((r) => r.negative?.falseAlarm).length,
			negatives: results.filter((r) => r.negative).length,
			rejected: statuses.filter((s) => s === "rejected").length,
			errors: statuses.filter((s) =>
				["failed", "incomplete", "unresolved", "no-piece", "deferred"].includes(
					s,
				),
			).length,
		},
		results,
	};
	writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 1));
	const s = report.score;
	console.log(
		`[bench-code] ${modelId}: found ${s.found} of ${s.cases}; ${s.falseAlarms} false alarm(s) in ${s.negatives} fixed pieces; ` +
			`${s.rejected} answer(s) with citations code could not find; ${s.errors} error(s); ` +
			`$${report.spentUsd}, ${report.investigations} investigations. Report: ${join(out, "report.json")}`,
	);
}

if (!existsSync(join(W, "tools", "investigate.js"))) {
	console.error("[bench-code] build first: npm run build");
	process.exit(1);
}
main().catch((e) => {
	console.error(`[bench-code] failed: ${e.stack ?? e}`);
	process.exit(1);
});
