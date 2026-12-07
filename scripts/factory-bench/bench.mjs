#!/usr/bin/env node
/**
 * Software Factory's known-answer benchmark (security assurance plan, step 6d): the real review chain —
 * produce_items.py, review.py, the Investigate tool, a real model — run over cases whose answer is
 * known (scripts/factory-bench/cases.json), scored by code.
 *
 *   node scripts/factory-bench/bench.mjs [--model z-ai/glm-5.2] [--max-usd 5] [--only <id>] [--out <dir>]
 *
 * Per case: a reference copy at the case's commit, laid out as the git-mirror platform task lays
 * it out; the producer turns the case's alerts and guards into items; the pipeline runs them,
 * calling `investigate` on a local stand-in for the Tool API, which runs the real tool with the
 * model and meters every call against --max-usd. The investigator's shell runs in a container
 * with no network and the code mounted read-only (`magi-bench-shell`, built from
 * Dockerfile.shell): model-written commands never touch this machine.
 *
 * Needs a build (npm run build), Docker, and OPENROUTER_API_KEY (or ANTHROPIC_API_KEY) in .env.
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
	loadKeys,
	makeReference,
	ROOT,
	startToolApi,
	W,
} from "./bench-lib.mjs";

const SKILL = join(
	ROOT,
	"config",
	"teams",
	"software-factory",
	"skills",
	"alert-triage",
);
const HERE = join(ROOT, "scripts", "factory-bench");

async function main() {
	loadKeys();
	const modelId = arg("model", "z-ai/glm-5.2");
	const maxUsd = Number(arg("max-usd", "5"));
	const only = arg("only", null);
	const out = arg("out", join(tmpdir(), `magi-bench-${Date.now()}`));
	buildShellImage();
	const { cases } = JSON.parse(readFileSync(join(HERE, "cases.json"), "utf8"));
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
	const { url, token, meter } = api;

	const results = [];
	for (const c of cases.filter((x) => !only || x.id === only)) {
		const name = `bench-${c.id}`;
		const before = { spent: meter.spent, calls: meter.calls };
		const commit = makeReference(refRoot, name, c.commit);
		const work = join(out, c.id);
		mkdirSync(work, { recursive: true });
		writeFileSync(
			join(work, "alerts.json"),
			JSON.stringify({ alerts: c.alerts }),
		);
		writeFileSync(
			join(work, "guards.json"),
			JSON.stringify({ guards: c.guards }),
		);
		execFileSync("python3", [
			join(SKILL, "scripts", "produce_items.py"),
			"--reference",
			name,
			"--reference-root",
			refRoot,
			"--alerts",
			join(work, "alerts.json"),
			"--guards",
			join(work, "guards.json"),
			"--out",
			join(work, "items.jsonl"),
		]);
		const env = { ...process.env, MAGI_TOOL_URL: url, MAGI_TOOL_TOKEN: token };
		const started = Date.now();
		// Asynchronous: the stand-in Tool API in this process must keep answering while it runs.
		const { stdout } = await promisify(execFile)(
			"python3",
			[
				join(
					ROOT,
					"packages",
					"skills",
					"review-pipeline",
					"scripts",
					"review.py",
				),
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
				"12",
			],
			{ env, encoding: "utf8", maxBuffer: 1 << 24 },
		);
		const summary = JSON.parse(stdout.trim().split("\n").pop());
		const ledger = readFileSync(join(work, "state", "ledger.jsonl"), "utf8")
			.trim()
			.split("\n")
			.map((l) => JSON.parse(l));
		const status = ledger[0]?.status ?? "none";
		const got =
			status === "finding"
				? "finding"
				: ["failed", "deferred"].includes(status)
					? "error"
					: "none";
		const verdicts = JSON.parse(
			readFileSync(join(work, "state", "verdicts.json"), "utf8"),
		);
		const first = Object.values(verdicts)[0]?.answer ?? null;
		results.push({
			id: c.id,
			commit: commit.slice(0, 10),
			expected: c.expected,
			got,
			status,
			reason: ledger[0]?.reason,
			problems: ledger[0]?.problems ?? [],
			verdict: first?.verdict ?? null,
			calls: meter.calls - before.calls,
			usd: Number((meter.spent - before.spent).toFixed(4)),
			seconds: Math.round((Date.now() - started) / 1000),
			correct: got === c.expected,
			summary,
		});
		const r = results.at(-1);
		console.log(
			`[bench] ${r.id.padEnd(22)} expected ${r.expected.padEnd(7)} got ${r.got.padEnd(7)} (${r.status}, verdict ${r.verdict}) ${r.correct ? "✓" : "✗"}  ${r.calls} calls  $${r.usd}  ${r.seconds}s`,
		);
		if (meter.spent >= maxUsd) {
			console.log(
				`[bench] stopped: $${meter.spent.toFixed(2)} spent, budget $${maxUsd}`,
			);
			break;
		}
	}
	api.close();
	const tp = results.filter(
		(r) => r.expected === "finding" && r.got === "finding",
	).length;
	const fn = results.filter(
		(r) => r.expected === "finding" && r.got !== "finding",
	).length;
	const fp = results.filter(
		(r) => r.expected === "none" && r.got === "finding",
	).length;
	const tn = results.filter(
		(r) => r.expected === "none" && r.got === "none",
	).length;
	const report = {
		model: modelId,
		at: new Date().toISOString(),
		spentUsd: Number(meter.spent.toFixed(4)),
		calls: meter.calls,
		score: {
			tp,
			fn,
			fp,
			tn,
			errors: results.filter((r) => r.got === "error").length,
		},
		results,
	};
	writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 1));
	console.log(
		`[bench] ${modelId}: found ${tp} of ${tp + fn} known findings, ${fp} false alarm(s) in ${fp + tn} clean cases; $${meter.spent.toFixed(2)}, ${meter.calls} investigations. Report: ${join(out, "report.json")}`,
	);
}

if (!existsSync(join(W, "tools", "investigate.js"))) {
	console.error("[bench] build first: npm run build");
	process.exit(1);
}
main().catch((e) => {
	console.error(`[bench] failed: ${e.stack ?? e}`);
	process.exit(1);
});
