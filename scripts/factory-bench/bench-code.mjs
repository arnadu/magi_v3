#!/usr/bin/env node
/**
 * The code reviewer's known-answer benchmark (code-review-pipeline.md, "Measuring it before it
 * goes live"): the real chain — produce_pieces.py, review.py, the Investigate tool, a real model —
 * over bugs this repository fixed (cases-code.json), scored by code.
 *
 *   node scripts/factory-bench/bench-code.mjs [--model z-ai/glm-5.2] [--max-usd 5] [--only <id>]
 *                                              [--no-negatives] [--out <dir>]
 *                                              [--questions one|three]
 *
 * Per case, the commit that introduced the bug is reviewed as a range (the producer, then the
 * pipeline on the one piece that held it). Found: a lead (`finding` or `disputed`) with a defect
 * citing the bug's lines (within 3); its kind is recorded. Then the same piece after the fix: a
 * lead there with a defect of the case's kinds is a false alarm. A `rejected` answer is one whose
 * citations code could not find: the resume condition allows none. Two cases sharing a range and
 * piece share one investigation. --questions three asks the three concerns (intent,
 * maintainability, security) as separate investigations of the same piece (split-kinds.mjs); the
 * bug is found if any of them finds it. Needs a build (npm run build), Docker, and a model key in .env.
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
import { isFound, scoreDefects } from "./bench-score.mjs";
import { CONCERNS, writeSplitKinds } from "./split-kinds.mjs";

const SKILL = join(ROOT, "config", "teams", "software-factory", "skills", "code-queue");
const REVIEW = join(ROOT, "packages", "skills", "review-pipeline", "scripts");
const UNITS = `node ${join(ROOT, "packages", "agent-runtime-worker", "scripts", "review-units.mjs")}`;

/**
 * Review one piece of one commit's range, once per concern (`concerns` null: the one live
 * question); returns each investigation's ledger line and stored verdict, and the cost.
 */
async function reviewPiece(
	api,
	refRoot,
	out,
	name,
	rev,
	piece,
	kindsDir,
	concerns,
) {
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
		return {
			subs: [
				{
					concern: "all",
					status: "no-piece",
					reason: `the producer made no ${piece}`,
					problems: [],
					answer: null,
				},
			],
			usd: 0,
			calls: 0,
			seconds: 0,
		};
	const item = JSON.parse(lines[0]);
	const items = concerns
		? concerns.map((c) => ({
				...item,
				id: `${piece}@${c}`,
				kind: `changed-piece-${c}`,
			}))
		: [item];
	writeFileSync(
		join(work, "items.jsonl"),
		items.map((i) => `${JSON.stringify(i)}\n`).join(""),
	);
	const started = Date.now();
	const before = { ...api.meter };
	await promisify(execFile)(
		"python3",
		[
			join(REVIEW, "review.py"),
			"--items",
			join(work, "items.jsonl"),
			"--kinds",
			kindsDir,
			"--state",
			join(work, "state"),
			"--reference",
			name,
			"--reference-root",
			refRoot,
			"--max-calls",
			String(2 * items.length),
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
	const byId = new Map(ledger.map((l) => [l.item, l]));
	return {
		subs: items.map((i) => ({
			concern: concerns ? i.id.split("@")[1] : "all",
			status: byId.get(i.id)?.status ?? "none",
			reason: byId.get(i.id)?.reason,
			problems: byId.get(i.id)?.problems ?? [],
			answer: verdicts[i.id]?.answer ?? null,
		})),
		usd: Number((api.meter.spent - before.spent).toFixed(4)),
		calls: api.meter.calls - before.calls,
		seconds: Math.round((Date.now() - started) / 1000),
	};
}

async function main() {
	loadKeys();
	const modelId = arg("model", "z-ai/glm-5.2");
	const maxUsd = Number(arg("max-usd", "5"));
	const only = arg("only", null);
	const negatives = !process.argv.includes("--no-negatives");
	const questions = arg("questions", "one");
	if (!["one", "three"].includes(questions))
		throw new Error(`--questions is one or three, not ${questions}`);
	// Kept in the repository (gitignored), not a temporary folder: the transcripts are what a
	// score has to be checked against, and a temporary folder is cleared without notice.
	const stamp = new Date().toISOString().replace(/[:.]/g, "-");
	const out = arg("out", join(ROOT, ".bench", `code-${questions}-${stamp}`));
	buildShellImage();
	const { cases } = JSON.parse(
		readFileSync(join(HERE, "cases-code.json"), "utf8"),
	);
	const refRoot = join(out, "reference");
	rmSync(out, { recursive: true, force: true });
	mkdirSync(refRoot, { recursive: true });
	chmodSync(out, 0o755);
	const concerns = questions === "three" ? Object.keys(CONCERNS) : null;
	const kindsDir = concerns
		? writeSplitKinds(join(SKILL, "kinds"), join(out, "kinds"))
		: join(SKILL, "kinds");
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
			done.set(
				key,
				await reviewPiece(
					api,
					refRoot,
					out,
					name,
					rev,
					piece,
					kindsDir,
					concerns,
				),
			);
		return done.get(key);
	};

	const results = [];
	for (const c of cases.filter((x) => !only || x.id === only)) {
		if (api.meter.spent >= maxUsd) {
			console.log(`[bench-code] budget of $${maxUsd} reached before ${c.id}`);
			break;
		}
		const pos = await once(`bc-${c.id}`, c.range, c.piece);
		const subs = pos.subs.map((s) => ({
			concern: s.concern,
			status: s.status,
			verdict: s.answer?.verdict ?? null,
			found: isFound(s.status, s.answer, c.found),
			defects: scoreDefects(s.answer, c.found),
			reason: s.reason,
			problems: s.problems,
		}));
		const found = subs.some((s) => s.found);
		let neg = null;
		if (negatives && api.meter.spent < maxUsd) {
			const n = await once(`bc-${c.id}-fixed`, c.fixed, c.fixedPiece);
			// Not scored: a defect on the fixed code is as often new and real as a false alarm.
			neg = {
				statuses: n.subs.map((s) => `${s.concern}: ${s.status}`),
				defects: n.subs.flatMap((s) =>
					(s.answer?.defects ?? []).map(
						(d) => `${s.concern}/${d.kind}: ${d.claim ?? ""}`,
					),
				),
				usd: n.usd,
			};
		}
		results.push({
			id: c.id,
			found,
			positive: {
				investigations: subs,
				usd: pos.usd,
				calls: pos.calls,
				seconds: pos.seconds,
			},
			negative: neg,
		});
		const line = subs
			.map(
				(s) =>
					`${concerns ? `${s.concern}: ` : ""}${s.status}, ${s.verdict ?? "-"}; ` +
					(s.defects.length
						? s.defects
								.map(
									(d) =>
										`${d.kind}${d.isTheBug ? " = the bug" : d.at ? " (its lines, another defect)" : ""}`,
								)
								.join(", ")
						: "no defect"),
			)
			.join(" | ");
		console.log(
			`[bench-code] ${c.id.padEnd(26)} ${found ? "FOUND" : "missed"} (${line})` +
				(neg ? `  fixed: ${neg.defects.length} defect(s) to read` : "") +
				`  $${(pos.usd + (neg?.usd ?? 0)).toFixed(2)}`,
		);
	}
	api.close();
	const statuses = [...done.values()].flatMap((r) =>
		r.subs.map((s) => s.status),
	);
	const report = {
		model: modelId,
		questions,
		at: new Date().toISOString(),
		spentUsd: Number(api.meter.spent.toFixed(4)),
		investigations: api.meter.calls,
		score: {
			found: results.filter((r) => r.found).length,
			cases: results.length,
			defectsOnBugPieces: results.reduce(
				(n, r) =>
					n +
					r.positive.investigations.reduce((m, s) => m + s.defects.length, 0),
				0,
			),
			defectsOnFixedVersions: results.reduce(
				(n, r) => n + (r.negative?.defects.length ?? 0),
				0,
			),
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
		`[bench-code] ${modelId}, ${questions} question(s): found ${s.found} of ${s.cases}; ` +
			`${s.defectsOnBugPieces} defect(s) reported on the bug pieces; ` +
			`${s.defectsOnFixedVersions} defect(s) on fixed versions to read; ` +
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
