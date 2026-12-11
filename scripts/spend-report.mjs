#!/usr/bin/env node
/**
 * Where a mission's LLM spend goes: a self-contained HTML dashboard, drillable from the mission
 * to an agent, to a turn or a background-job run, to a single call.
 *
 *   node scripts/spend-report.mjs --mission magi-dev-1 [--days 14] [--out <dir>]
 *
 * Read-only. Reads MONGODB_URI from the environment, else from the repository's .env. Writes
 * <out>/<mission>/<date>.html (default out: analysis/spend, git-ignored) and a snapshot of
 * the day's job investigations next to it: the call log keeps call bodies for one day only,
 * and the bodies are what tells one investigation inside a job run from the next, so a daily
 * run keeps that detail and later reports read it back from the snapshots.
 *
 * Sources: llmCallLog (every call: agent, turn number — 0 for a background job's calls —,
 * reflection flag, model, tokens, cost), agentTurnStats (per turn: calls, peak context, tools,
 * duration), scheduled_messages (the job schedules, to name a run).
 */
import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(
	join(ROOT, "packages/agent-runtime-worker/package.json"),
);
const { MongoClient } = require("mongodb");

/** Calls of one agent's jobs more than this far apart belong to different runs. */
const RUN_GAP_MS = 15 * 60 * 1000;

function args() {
	const a = process.argv.slice(2);
	const get = (name, dflt) => {
		const i = a.indexOf(`--${name}`);
		return i >= 0 && a[i + 1] ? a[i + 1] : dflt;
	};
	const mission = get("mission");
	if (!mission || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(mission)) {
		console.error(
			"Usage: node scripts/spend-report.mjs --mission <mission-id> [--days 14] [--out <dir>]",
		);
		process.exit(2);
	}
	const days = Number(get("days", "14"));
	if (!Number.isInteger(days) || days < 1 || days > 90) {
		console.error(
			`--days must be an integer from 1 to 90 (the call log keeps 90 days); got ${get("days")}`,
		);
		process.exit(2);
	}
	return {
		mission,
		days,
		out: resolve(get("out", join(ROOT, "analysis/spend"))),
	};
}

function mongoUri() {
	if (process.env.MONGODB_URI) return process.env.MONGODB_URI;
	const envFile = join(ROOT, ".env");
	if (existsSync(envFile)) {
		const m = readFileSync(envFile, "utf8").match(/^MONGODB_URI=(.*)$/m);
		if (m) return m[1].trim().replace(/^["']|["']$/g, "");
	}
	console.error(
		"MONGODB_URI is not set and not found in .env — nothing to read.",
	);
	process.exit(2);
}

const short = (s) => createHash("sha256").update(s).digest("hex").slice(0, 12);

/** The line that names what an investigation was asked, else the start of its first message. */
function question(text) {
	const m = text.match(/## Question\s*\n+([^\n]+)/);
	return (m ? m[1] : text).replace(/\s+/g, " ").trim().slice(0, 220);
}

function firstText(msg) {
	if (!msg) return "";
	if (typeof msg.content === "string") return msg.content;
	if (Array.isArray(msg.content))
		return msg.content
			.filter((b) => b?.type === "text")
			.map((b) => b.text)
			.join("\n");
	return "";
}

/** Minute of an hourly-style cron ("20 * * * *" → 20), or null. */
function cronMinute(cron) {
	const m = /^(\d{1,2})\s/.exec(cron ?? "");
	return m ? Number(m[1]) : null;
}

async function collect(db, mission, since) {
	const calls = await db
		.collection("llmCallLog")
		.aggregate([
			{ $match: { missionId: mission, savedAt: { $gte: since } } },
			{ $sort: { savedAt: 1 } },
			{
				$project: {
					_id: 0,
					agentId: 1,
					turnNumber: 1,
					isReflection: 1,
					savedAt: 1,
					model: 1,
					costEstimated: 1,
					usage: 1,
					sys: {
						$substrCP: [{ $ifNull: ["$input.systemPrompt", ""] }, 0, 400],
					},
					first: { $arrayElemAt: [{ $ifNull: ["$input.messages", []] }, 0] },
				},
			},
		])
		.toArray();
	const turns = await db
		.collection("agentTurnStats")
		.find({ missionId: mission, startedAt: { $gte: since } })
		.project({
			_id: 0,
			agentId: 1,
			turnNumber: 1,
			startedAt: 1,
			durationSeconds: 1,
			llmCallCount: 1,
			peakContextTokens: 1,
			toolCalls: 1,
			toolErrors: 1,
			status: 1,
			costUsd: 1,
		})
		.toArray();
	const schedules = await db
		.collection("scheduled_messages")
		.find({ missionId: mission, kind: "job", status: "pending" })
		.project({ _id: 0, label: 1, createdBy: 1, cron: 1 })
		.toArray();
	return { calls, turns, schedules };
}

function runLabel(agent, start, schedules) {
	const mine = schedules.filter((s) => s.createdBy === agent);
	if (mine.length === 1) return mine[0].label;
	const minute = new Date(start).getUTCMinutes();
	let best = null;
	for (const s of mine) {
		const cm = cronMinute(s.cron);
		if (cm === null) continue;
		const d = Math.min(Math.abs(cm - minute), 60 - Math.abs(cm - minute));
		if (d <= 5 && (!best || d < best.d)) best = { d, label: s.label };
	}
	return best ? best.label : "job";
}

function build({ calls, turns, schedules }, snapshotDir) {
	const agents = [...new Set(calls.map((c) => c.agentId))].sort();
	const models = [...new Set(calls.map((c) => c.model))].sort();
	const rows = [];
	const runs = [];
	const lastJobCall = new Map();
	const invKeys = new Map();
	for (const c of calls) {
		const u = c.usage ?? {};
		const kind = c.isReflection
			? "reflection"
			: c.turnNumber === 0
				? "job"
				: "turn";
		const t = new Date(c.savedAt).getTime();
		let run = -1;
		let inv = -1;
		if (kind === "job") {
			const prev = lastJobCall.get(c.agentId);
			if (!prev || t - prev.t > RUN_GAP_MS) {
				runs.push({
					agent: agents.indexOf(c.agentId),
					start: t,
					end: t,
					label: runLabel(c.agentId, t, schedules),
					invs: [],
				});
				lastJobCall.set(c.agentId, { t, run: runs.length - 1 });
			} else lastJobCall.set(c.agentId, { t, run: prev.run });
			run = lastJobCall.get(c.agentId).run;
			runs[run].end = t;
			const text = firstText(c.first);
			if (text || c.sys) {
				const key = `${run}:${short(c.sys + text)}`;
				if (!invKeys.has(key)) {
					invKeys.set(key, runs[run].invs.length);
					runs[run].invs.push({ q: question(text || c.sys) });
				}
				inv = invKeys.get(key);
			}
		}
		rows.push([
			t,
			agents.indexOf(c.agentId),
			kind,
			c.turnNumber,
			models.indexOf(c.model),
			u.inputTokens ?? 0,
			u.cacheReadTokens ?? 0,
			u.cacheWriteTokens ?? 0,
			u.outputTokens ?? 0,
			u.cost?.totalCostUsd ?? 0,
			run,
			inv,
			c.costEstimated ? 1 : 0,
		]);
	}
	for (const r of runs)
		r.id = `${agents[r.agent]}@${new Date(r.start).toISOString()}`;

	// Keep today's investigation detail; restore it for runs whose bodies have expired.
	const snap = {};
	for (const r of runs) if (r.invs.length) snap[r.id] = r.invs;
	const known = {};
	if (existsSync(snapshotDir))
		for (const f of readdirSync(snapshotDir)
			.filter((n) => n.startsWith("investigations-"))
			.sort())
			Object.assign(
				known,
				JSON.parse(readFileSync(join(snapshotDir, f), "utf8")),
			);
	for (const r of runs)
		if (!r.invs.length && known[r.id])
			r.invs = known[r.id].map((x) => ({ ...x, restored: true }));

	const turnRows = turns.map((t) => ({
		agent: agents.indexOf(t.agentId),
		turn: t.turnNumber,
		start: new Date(t.startedAt).getTime(),
		secs: t.durationSeconds ?? null,
		calls: t.llmCallCount ?? 0,
		peak: t.peakContextTokens ?? 0,
		tools: t.toolCalls ?? {},
		errors: Object.values(t.toolErrors ?? {}).reduce((a, b) => a + b, 0),
		status: t.status ?? "",
	}));
	return { data: { agents, models, rows, runs, turns: turnRows }, snap };
}

function page(mission, days, data) {
	const json = JSON.stringify(data).replace(/</g, "\\u003c");
	const tpl = readFileSync(join(ROOT, "scripts/spend-report.html"), "utf8");
	return tpl
		.replace("/*DATA*/null", json)
		.replaceAll("{{MISSION}}", mission)
		.replaceAll("{{DAYS}}", String(days))
		.replaceAll(
			"{{GENERATED}}",
			new Date().toISOString().slice(0, 16).replace("T", " "),
		);
}

async function main() {
	const { mission, days, out } = args();
	const since = new Date(Date.now() - days * 86400e3);
	const client = new MongoClient(mongoUri());
	await client.connect();
	let raw;
	try {
		raw = await collect(client.db(), mission, since);
	} finally {
		await client.close();
	}
	if (!raw.calls.length) {
		console.error(
			`No LLM calls recorded for mission ${mission} in the last ${days} days — nothing to report.`,
		);
		process.exit(1);
	}
	const dir = join(out, mission);
	mkdirSync(dir, { recursive: true });
	const { data, snap } = build(raw, dir);
	const date = new Date().toISOString().slice(0, 10);
	if (Object.keys(snap).length)
		writeFileSync(
			join(dir, `investigations-${date}.json`),
			JSON.stringify(snap),
		);
	const file = join(dir, `${date}.html`);
	writeFileSync(file, page(mission, days, data));
	const total = data.rows.reduce((s, r) => s + r[9], 0);
	console.log(
		`${mission}: ${data.rows.length} calls, $${total.toFixed(2)} over ${days} days → ${file}`,
	);
}

main().catch((e) => {
	console.error(`spend-report failed: ${e?.message ?? e} — no report written`);
	process.exit(1);
});
