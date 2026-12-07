/**
 * What Software Factory's two benchmarks share (bench.mjs for alert triage, bench-code.mjs for code
 * review): model keys from .env, a reference copy laid out as the git-mirror platform task lays
 * it out, the investigator's shell in a container with no network, and a stand-in Tool API that
 * runs the real Investigate tool and meters every call against a budget.
 */
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
	appendFileSync,
	mkdirSync,
	readFileSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(HERE, "..", "..");
export const W = join(ROOT, "packages", "agent-runtime-worker", "dist");
export const IMAGE = "magi-bench-shell";

export function arg(name, fallback) {
	const i = process.argv.indexOf(`--${name}`);
	return i >= 0 ? process.argv[i + 1] : fallback;
}

/** Model keys from .env, without printing them. */
export function loadKeys() {
	const env = readFileSync(join(ROOT, ".env"), "utf8");
	for (const name of ["OPENROUTER_API_KEY", "ANTHROPIC_API_KEY"]) {
		const m = env.match(new RegExp(`^${name}=(.*)$`, "m"));
		if (m && !process.env[name])
			// The value is the first token: a line may carry a trailing comment.
			process.env[name] = m[1]
				.trim()
				.split(/\s+/)[0]
				.replace(/^["']|["']$/g, "");
	}
}

export function git(...args) {
	return execFileSync("git", args, {
		cwd: ROOT,
		encoding: "utf8",
		maxBuffer: 1 << 28,
	}).trim();
}

/**
 * A reference copy of the repository at `rev`, as git-mirror lays it out. Its mirror holds only
 * the history up to `rev`, as a live mirror would on that day: a clone of this repository would
 * also hold the commits that later fixed the case.
 */
export function makeReference(refRoot, name, rev) {
	const commit = git("rev-parse", `${rev}^{commit}`);
	const d = join(refRoot, name);
	const mirror = join(d, "mirror.git");
	mkdirSync(join(d, "snapshots", commit), { recursive: true });
	execFileSync("git", ["init", "--quiet", "--bare", mirror]);
	execFileSync("git", [
		"-C",
		mirror,
		"fetch",
		"--quiet",
		"--no-tags",
		ROOT,
		`${commit}:refs/heads/main`,
	]);
	execFileSync("git", [
		"-C",
		mirror,
		"symbolic-ref",
		"HEAD",
		"refs/heads/main",
	]);
	execFileSync("bash", [
		"-c",
		`git -C "${ROOT}" archive --format=tar ${commit} | tar -x -C "${join(d, "snapshots", commit)}"`,
	]);
	symlinkSync(join("snapshots", commit), join(d, "current"));
	writeFileSync(
		join(d, "status.json"),
		JSON.stringify({ kind: "git-mirror", commit }),
	);
	execFileSync("chmod", ["-R", "a+rX", d]);
	return commit;
}

export function buildShellImage() {
	execFileSync(
		"docker",
		["build", "-q", "-t", IMAGE, "-f", join(HERE, "Dockerfile.shell"), HERE],
		{ stdio: "ignore" },
	);
}

/** The investigator's shell: one container per command, no network, the copies read-only. */
function containerShell(refRoot, name, Type) {
	return {
		name: "Bash",
		operation: "agent.shell",
		description: "Execute a bash command. Returns combined stdout and stderr.",
		parameters: Type.Object({
			command: Type.String(),
			timeout: Type.Optional(Type.Number()),
		}),
		execute: (_id, args) =>
			new Promise((resolve) => {
				const p = spawn("docker", [
					"run",
					"--rm",
					"--network",
					"none",
					"--read-only",
					"--tmpfs",
					"/tmp",
					"-v",
					`${refRoot}:/var/lib/magi/reference:ro`,
					"-w",
					`/var/lib/magi/reference/${name}/current`,
					IMAGE,
					"bash",
					"-c",
					String(args.command),
				]);
				let out = "";
				const take = (b) => {
					if (out.length < 40_000) out += b.toString();
				};
				p.stdout.on("data", take);
				p.stderr.on("data", take);
				const timer = setTimeout(() => p.kill("SIGKILL"), 60_000);
				p.on("close", (code) => {
					clearTimeout(timer);
					resolve({
						content: [
							{ type: "text", text: out.slice(0, 40_000) || `(exit ${code})` },
						],
						isError: code !== 0,
					});
				});
			}),
	};
}

/**
 * The stand-in Tool API: `POST /tools/investigate` runs the real tool with `modelId`, its shell in
 * the container, every message appended to <out>/transcripts/<reference>.jsonl. Refuses once
 * `maxUsd` is spent. Returns { url, token, meter: { spent, calls }, close }.
 */
export async function startToolApi({
	modelId,
	maxUsd,
	out,
	refRoot,
	skillDir,
}) {
	const { resolveModel } = await import(join(W, "models.js"));
	const { createInvestigateTool } = await import(
		join(W, "tools", "investigate.js")
	);
	const { eventCostUsd } = await import(join(W, "llm-meter.js"));
	const { Type } = await import("@sinclair/typebox");
	const model = resolveModel(modelId);
	mkdirSync(join(out, "transcripts"), { recursive: true });
	const meter = { spent: 0, calls: 0 };
	const token = randomUUID();
	const server = createServer((req, res) => {
		let body = "";
		req.on("data", (c) => {
			body += c;
		});
		req.on("end", async () => {
			const send = (status, v) =>
				res
					.writeHead(status, { "Content-Type": "application/json" })
					.end(JSON.stringify(v));
			if (
				req.headers.authorization !== `Bearer ${token}` ||
				req.url !== "/tools/investigate"
			)
				return send(404, { error: "not found" });
			if (meter.spent >= maxUsd)
				return send(200, { error: `benchmark budget of $${maxUsd} reached` });
			const args = JSON.parse(body);
			const tool = createInvestigateTool(
				model,
				{ agentId: "bench", linuxUser: "bench", permittedPaths: [skillDir] },
				{
					workdir: skillDir,
					shell: containerShell(refRoot, args.reference, Type),
					hooks: {
						// Every message of every investigation, for reading what went wrong.
						onMessage: async (_id, msg) => {
							appendFileSync(
								join(out, "transcripts", `${args.reference}.jsonl`),
								`${JSON.stringify({ call: meter.calls, role: msg.role, stopReason: msg.stopReason, error: msg.errorMessage, content: msg.content })}\n`,
							);
						},
						onLlmCall: async (e) => {
							meter.spent += eventCostUsd(e, model);
						},
						beforeLlmCall: async () => {},
						costOf: (e) => eventCostUsd(e, model),
					},
				},
			);
			meter.calls++;
			try {
				const r = await tool.execute(`bench-${meter.calls}`, args);
				const text = r.content.map((c) => c.text).join("");
				send(
					200,
					r.isError ? { error: text } : { result: { content: r.content } },
				);
			} catch (e) {
				send(500, { error: String(e) });
			}
		});
	});
	await new Promise((r) => server.listen(0, "127.0.0.1", r));
	return {
		url: `http://127.0.0.1:${server.address().port}`,
		token,
		meter,
		close: () => server.close(),
	};
}
