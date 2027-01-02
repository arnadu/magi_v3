import {
	existsSync,
	mkdirSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { EntryTag } from "@magi/agent-config";
import { type TSchema, Type } from "@sinclair/typebox";
import { execa } from "execa";
import type { SubAgentStep } from "./conversation-repository.js";

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

export interface ToolResult {
	content: Array<{ type: "text"; text: string }>;
	isError?: boolean;
}

export interface MagiTool {
	name: string;
	/** The operation this tool serves, or its entry class (ADR-0036). */
	operation: EntryTag;
	description: string;
	/** TypeBox TSchema — passed to pi-ai as the tool's parameter schema. */
	parameters: TSchema;
	execute(
		toolCallId: string,
		args: Record<string, unknown>,
		signal?: AbortSignal,
	): Promise<ToolResult>;
	/**
	 * How long this call may run, when it can need more than the loop's
	 * default tool timeout (Bash takes its own `timeout` argument, up to 10
	 * minutes). The loop waits for the larger of the two, then aborts the
	 * call's signal.
	 */
	maxRuntimeMs?(args: Record<string, unknown>): number;
	/**
	 * A sub-agent tool carries on from its stored steps after its turn or job
	 * was interrupted (ADR-0047 §4), called with the interrupted call's args.
	 */
	continueFrom?(
		toolCallId: string,
		args: Record<string, unknown>,
		steps: SubAgentStep[],
		signal?: AbortSignal,
	): Promise<ToolResult>;
}

// ---------------------------------------------------------------------------
// IPC types (orchestrator ↔ tool-executor child process)
// ---------------------------------------------------------------------------

export interface ToolRequest {
	tool: "Bash" | "WriteFile" | "EditFile";
	args: Record<string, unknown>;
	workdir: string;
	permittedPaths: string[];
	/** Agent identity — always set; used for PolicyViolationError attribution. */
	agentId: string;
	/**
	 * Execution timeout in milliseconds, computed by the orchestrator.
	 * For Bash: passed to spawnSync as the process timeout.
	 * For WriteFile/EditFile: bounds the overall child process lifetime via execa.
	 * Always required — no silent fallback in the child.
	 */
	timeoutMs: number;
	/** Shared mission directory — exposed as SHARED_DIR in the child process. */
	sharedDir?: string;
}

export interface ToolResponse {
	ok: boolean;
	text: string;
}

// ---------------------------------------------------------------------------
// ACL enforcement
// ---------------------------------------------------------------------------

/**
 * Thrown (then caught and returned as an error ToolResult) when an agent
 * attempts to access a path outside its permitted set.
 * Distinct from OS errors so callers can detect it by name.
 */
export class PolicyViolationError extends Error {
	constructor(
		public readonly path: string,
		public readonly action: string,
		public readonly agentId: string,
	) {
		super(
			`PolicyViolationError: "${action}" denied on "${path}" for agent "${agentId}"`,
		);
		this.name = "PolicyViolationError";
	}
}

/**
 * When provided to createFileTools, path operations are checked against
 * permittedPaths before execution.
 */
export interface AclPolicy {
	agentId: string;
	/**
	 * Absolute paths the agent may access. Any path not under one of these
	 * is denied with PolicyViolationError.
	 */
	permittedPaths: string[];
	/**
	 * The Linux OS user these tools execute as.
	 *
	 * Every shell tool call (Bash / WriteFile / EditFile) is executed in a
	 * clean child process running as this OS user via `sudo -u <linuxUser>`.
	 * The child receives no secrets in its environment.
	 *
	 * Must be a pool user provisioned by setup-dev.sh (e.g. "magi-w1").
	 * Required — absence is a type error.
	 */
	linuxUser: string;
	/** Shared mission directory — injected as SHARED_DIR in shell tool subprocesses. */
	sharedDir?: string;
}

function isPermitted(target: string, permittedPaths: string[]): boolean {
	// Normalize both sides with resolve() so that paths containing ".." or
	// redundant separators cannot bypass the check (e.g. workdir/../other-agent).
	const normalizedTarget = resolve(target);
	return permittedPaths.some((p) => {
		const normalizedP = resolve(p);
		return (
			normalizedTarget === normalizedP ||
			normalizedTarget.startsWith(normalizedP + sep)
		);
	});
}

function checkPath(
	target: string,
	action: string,
	permittedPaths: string[],
	agentId: string,
): void {
	if (!isPermitted(target, permittedPaths)) {
		throw new PolicyViolationError(target, action, agentId);
	}
	// Also verify the real path (symlinks resolved) so a symlink inside
	// permittedPaths pointing outside cannot bypass the check (F-003).
	let realTarget: string;
	try {
		realTarget = realpathSync(target);
	} catch {
		// File does not yet exist — check the parent directory instead.
		realTarget = realpathSync(dirname(target));
	}
	if (!isPermitted(realTarget, permittedPaths)) {
		throw new PolicyViolationError(realTarget, action, agentId);
	}
}

// ---------------------------------------------------------------------------
// Output helpers
// ---------------------------------------------------------------------------

const MAX_LINES = 500;
const MAX_CHARS = 20_000;

/**
 * Cap any tool result to a bounded size before it enters an agent's context —
 * 500 lines or 20,000 chars, whichever hits first. Deliberately the same
 * budget for every tool regardless of purpose (a "diagnostic" tool doesn't get
 * a bigger allowance): the point is that no single tool result should be able
 * to dominate a turn. Exported so every tool-providing file's own ok()/err()
 * can route through this one implementation instead of each reinventing (or
 * omitting) truncation independently — see the tool-output size audit that
 * found most files had done exactly that.
 */
export function truncate(text: string): string {
	// Both caps apply: a few very long lines used to pass the line cap and
	// skip the character cap entirely (audit T2).
	const lines = text.split("\n");
	let out = text;
	let note = "";
	if (lines.length > MAX_LINES) {
		out = lines.slice(0, MAX_LINES).join("\n");
		note = `\n[Output truncated: ${lines.length} lines total, showing first ${MAX_LINES}]`;
	}
	if (out.length > MAX_CHARS) {
		out = out.slice(0, MAX_CHARS);
		note = `\n[Output truncated at ${MAX_CHARS} chars${lines.length > MAX_LINES ? `; ${lines.length} lines total` : ""}]`;
	}
	return out + note;
}

function ok(text: string): ToolResult {
	return { content: [{ type: "text", text: truncate(text) }] };
}

function err(text: string): ToolResult {
	return { content: [{ type: "text", text: truncate(text) }], isError: true };
}

// ---------------------------------------------------------------------------
// Pure exec functions — no side effects beyond file I/O.
// Called from tool-executor.ts (isolated child process).
// ---------------------------------------------------------------------------

export async function execBash(
	command: string,
	cwd: string,
	timeoutMs: number,
	ctx?: { agentId?: string; sharedDir?: string },
): Promise<ToolResult> {
	// sudo's env_reset strips the env passed to the sudo process, so skill scripts
	// (e.g. submit-job.sh, schedule.sh) cannot see AGENT_ID/SHARED_DIR
	// unless we re-inject them here from the authoritative request fields. The
	// inherited process.env is already secret-free (the sudo child only has PATH/
	// HOME/USER), so spreading it is safe.
	const env: NodeJS.ProcessEnv = {
		...process.env,
		WORKDIR: cwd,
		...(ctx?.agentId ? { AGENT_ID: ctx.agentId } : {}),
		...(ctx?.sharedDir ? { SHARED_DIR: ctx.sharedDir } : {}),
	};
	// detached: true creates a new process group so that a manual SIGKILL also
	// kills any background children spawned with & (F-011).
	const child = execa("bash", ["-c", command], {
		cwd,
		encoding: "utf8",
		maxBuffer: 10 * 1024 * 1024,
		detached: true,
		env,
	});

	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		if (child.pid !== undefined) {
			try {
				process.kill(-child.pid, "SIGKILL");
			} catch {
				// Process may have already exited.
			}
		}
	}, timeoutMs);

	try {
		const result = await child;
		const output = [result.stdout, result.stderr].filter(Boolean).join("");
		if (result.exitCode !== 0) {
			return err(output || `Exited with code ${result.exitCode}`);
		}
		return ok(output || "(no output)");
	} catch (e) {
		const exErr = e as {
			stdout?: string;
			stderr?: string;
			exitCode?: number;
			signal?: string;
		};
		const output = [exErr.stdout, exErr.stderr].filter(Boolean).join("");
		if (timedOut) {
			return err(
				`Bash: killed after ${timeoutMs}ms timeout${output ? `\n${output}` : ""}`,
			);
		}
		if (exErr.exitCode !== undefined && exErr.exitCode !== 0) {
			return err(output || `Exited with code ${exErr.exitCode}`);
		}
		if (exErr.signal) {
			return err(
				`Bash: killed by signal ${exErr.signal}${output ? `\n${output}` : ""}`,
			);
		}
		return err(`Bash: ${(e as Error).message}`);
	} finally {
		clearTimeout(timer);
	}
}

export function execWriteFile(
	path: string,
	content: string,
	cwd: string,
	permittedPaths: string[],
	agentId: string,
): ToolResult {
	try {
		const target = resolve(cwd, path);
		checkPath(target, "write", permittedPaths, agentId);
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, content, "utf-8");
		return ok(`Wrote ${content.length} bytes to ${target}`);
	} catch (e) {
		if (e instanceof PolicyViolationError) return err(e.message);
		return err(`WriteFile: ${(e as Error).message}`);
	}
}

export function execEditFile(
	path: string,
	oldStr: string,
	newStr: string,
	replaceAll: boolean,
	cwd: string,
	permittedPaths: string[],
	agentId: string,
): ToolResult {
	try {
		const target = resolve(cwd, path);
		checkPath(target, "edit", permittedPaths, agentId);
		const content = readFileSync(target, "utf-8");
		if (!content.includes(oldStr)) {
			return err(`EditFile: old_string not found in ${target}`);
		}
		const count = replaceAll ? content.split(oldStr).length - 1 : 1;
		const updated = replaceAll
			? content.split(oldStr).join(newStr)
			: content.replace(oldStr, newStr);
		writeFileSync(target, updated, "utf-8");
		return ok(`Replaced ${count} occurrence(s) in ${target}`);
	} catch (e) {
		if (e instanceof PolicyViolationError) return err(e.message);
		return err(`EditFile: ${(e as Error).message}`);
	}
}

// ---------------------------------------------------------------------------
// Isolated tool dispatch — always forks a clean child process as the agent's
// OS user. There is no in-process fallback: running shell tools in the
// orchestrator process would expose ANTHROPIC_API_KEY and other secrets to
// the LLM via printenv / /proc/self/environ.
// ---------------------------------------------------------------------------

/** Maximum Bash timeout the LLM may request (10 minutes). */
const MAX_BASH_TIMEOUT_MS = 600_000;

/** The Bash call's own timeout: its `timeout` argument in seconds (default 30), capped. */
function bashTimeoutMs(args: Record<string, unknown>): number {
	const raw = args.timeout as number | undefined;
	const seconds =
		Number.isFinite(raw) && (raw as number) > 0 ? (raw as number) : 30;
	return Math.min(seconds * 1_000, MAX_BASH_TIMEOUT_MS);
}

/**
 * Run a tool in a clean child process as `linuxUser` via sudo.
 * The child receives no secrets: only PATH and HOME are passed in env.
 * stdout carries the ToolResponse JSON; stderr is inherited for logging.
 */
async function runIsolatedToolCall(
	linuxUser: string,
	request: ToolRequest,
	signal?: AbortSignal,
): Promise<ToolResult> {
	// Resolve path to the compiled tool-executor.js.
	// import.meta.url points to dist/tools.js when compiled, but to src/tools.ts
	// when running under vitest (which executes TypeScript directly). In both
	// cases the compiled child entry point lives at dist/tool-executor.js.
	const __file = fileURLToPath(import.meta.url);
	const toolExecutor = __file.endsWith(".ts")
		? join(dirname(__file), "..", "dist", "tool-executor.js")
		: join(dirname(__file), "tool-executor.js");
	// Prefer the stable wrapper installed by setup-dev.sh.  The wrapper bakes
	// in the real node path at setup time, so the sudoers rule never needs to
	// change when Node is upgraded.  Fall back to process.execPath for
	// environments where setup-dev.sh has not been run (CI, non-Linux).
	const MAGI_NODE_WRAPPER = "/usr/local/bin/magi-node";
	const nodeExe = existsSync(MAGI_NODE_WRAPPER)
		? MAGI_NODE_WRAPPER
		: process.execPath;
	const { timeoutMs } = request;

	try {
		const { stdout } = await execa(
			"sudo",
			["-u", linuxUser, nodeExe, toolExecutor],
			{
				input: JSON.stringify(request),
				env: {
					PATH: process.env.PATH ?? "",
					HOME: `/home/${linuxUser}`,
					// Workspace context — convenient for skill scripts (submit-job.sh,
					// schedule-job.sh, etc.) that require SHARED_DIR and AGENT_ID.
					// These are not secrets and carry no credentials.
					AGENT_ID: request.agentId,
					WORKDIR: request.workdir,
					...(request.sharedDir ? { SHARED_DIR: request.sharedDir } : {}),
				},
				cancelSignal: signal,
				// Give the child 5 s beyond the tool timeout to flush and exit cleanly.
				timeout: timeoutMs + 5_000,
				forceKillAfterDelay: 3_000,
			},
		);
		const resp: ToolResponse = JSON.parse(stdout);
		return { content: [{ type: "text", text: resp.text }], isError: !resp.ok };
	} catch (e) {
		return err(`Isolated tool call failed: ${(e as Error).message}`);
	}
}

// ---------------------------------------------------------------------------
// Isolation startup check
// ---------------------------------------------------------------------------

/**
 * Startup invariant: verify that child processes cannot see orchestrator
 * secrets (ANTHROPIC_API_KEY, etc.).
 *
 * Forks a real child via the same runIsolatedToolCall path used at runtime
 * and checks that ANTHROPIC_API_KEY is absent from the child environment.
 *
 * Throws if:
 *   - sudo is misconfigured (pool user doesn't exist, sudoers missing)
 *   - ANTHROPIC_API_KEY is visible in the child environment
 *
 * Call once per mission after workspaceManager.provision().
 */
export async function verifyIsolation(
	linuxUser: string,
	workdir: string,
): Promise<void> {
	const result = await runIsolatedToolCall(linuxUser, {
		tool: "Bash",
		// Outputs single-char tokens for each leaked key; empty if env is clean.
		args: {
			// biome-ignore lint/suspicious/noTemplateCurlyInString: bash ${var:+word} expansion
			command: 'echo "${ANTHROPIC_API_KEY:+A} ${OPENROUTER_API_KEY:+O}"',
		},
		workdir,
		permittedPaths: [workdir],
		agentId: "_isolation-check",
		timeoutMs: 10_000,
	});

	if (result.isError) {
		throw new Error(
			`Isolation check failed — sudo or pool user "${linuxUser}" may not be configured.\n` +
				`${result.content[0].text}\n` +
				`Run scripts/setup-dev.sh to create pool users and configure sudoers.`,
		);
	}

	const output = result.content[0].text.trim();
	if (output.length > 0) {
		const keyNames: Record<string, string> = {
			A: "ANTHROPIC_API_KEY",
			O: "OPENROUTER_API_KEY",
		};
		const leaked = output
			.split(/\s+/)
			.filter(Boolean)
			.map((t) => keyNames[t] ?? t)
			.join(", ");
		throw new Error(
			`CRITICAL: secret containment broken — ${leaked} visible in the ` +
				`child process environment running as "${linuxUser}". ` +
				`Shell tools are not safe to run until this is fixed.`,
		);
	}
}

// ---------------------------------------------------------------------------
// Tool factory
// ---------------------------------------------------------------------------

/**
 * Create the standard set of agent shell tools rooted at `cwd`.
 *
 * `acl` is required — every tool invocation must carry an explicit security
 * context. There is no default or fallback.
 *
 * Every shell tool call (Bash / WriteFile / EditFile) is executed in a clean
 * child process running as `acl.linuxUser` via `sudo -u <linuxUser>`. The
 * child receives no secrets in its environment. There is no in-process
 * fallback: running shell tools in the orchestrator process would expose
 * secrets to the LLM.
 *
 * Integration tests must use a real pool user (e.g. "magi-w1") provisioned
 * by setup-dev.sh. Tests that use `linuxUser: ${USER}` or similar are no
 * longer valid — update them to use pool users.
 */
/**
 * Create only the Bash tool for use by agentic sub-loops (e.g. Research) that
 * need read access to the shared directory but must not write mission files.
 */
export function createBashTool(cwd: string, acl: AclPolicy): MagiTool {
	return createFileTools(cwd, acl)[0] as MagiTool;
}

export function createFileTools(cwd: string, acl: AclPolicy): MagiTool[] {
	const { agentId, permittedPaths, linuxUser, sharedDir } = acl;

	// ── Bash ──────────────────────────────────────────────────────────────────

	const bash: MagiTool = {
		name: "Bash",
		operation: "agent.shell",
		description:
			"Execute a bash command in the agent working directory. Returns combined stdout and stderr. " +
			"Use for reading files (cat), listing dirs (ls), searching (grep/rg), running tests, compiling, etc.",
		parameters: Type.Object({
			command: Type.String({ description: "Bash command to execute" }),
			timeout: Type.Optional(
				Type.Number({
					description: "Timeout in seconds (default: 30, max: 600)",
				}),
			),
		}),
		// The executor's own timeout plus the 5 s flush and 3 s force-kill
		// margins runIsolatedToolCall gives the child.
		maxRuntimeMs: (args) => bashTimeoutMs(args) + 10_000,
		async execute(_id, args, signal) {
			const timeoutMs = bashTimeoutMs(args);
			return runIsolatedToolCall(
				linuxUser,
				{
					tool: "Bash",
					args,
					workdir: cwd,
					permittedPaths,
					agentId,
					timeoutMs,
					sharedDir,
				},
				signal,
			);
		},
	};

	// ── WriteFile ─────────────────────────────────────────────────────────────

	const writeFile: MagiTool = {
		name: "WriteFile",
		operation: "file.write",
		description:
			"Write content to a file, creating parent directories if needed. Overwrites existing content.",
		parameters: Type.Object({
			path: Type.String({ description: "Path to write to" }),
			content: Type.String({ description: "Content to write" }),
		}),
		async execute(_id, args, signal) {
			return runIsolatedToolCall(
				linuxUser,
				{
					tool: "WriteFile",
					args,
					workdir: cwd,
					permittedPaths,
					agentId,
					timeoutMs: 30_000,
				},
				signal,
			);
		},
	};

	// ── EditFile ──────────────────────────────────────────────────────────────

	const editFile: MagiTool = {
		name: "EditFile",
		operation: "file.write",
		description:
			"Replace the first occurrence of old_string with new_string in a file. " +
			"Set replace_all to true to replace every occurrence.",
		parameters: Type.Object({
			path: Type.String({ description: "Path to the file" }),
			old_string: Type.String({ description: "Exact text to find" }),
			new_string: Type.String({ description: "Replacement text" }),
			replace_all: Type.Optional(
				Type.Boolean({
					description: "Replace all occurrences (default: false)",
				}),
			),
		}),
		async execute(_id, args, signal) {
			return runIsolatedToolCall(
				linuxUser,
				{
					tool: "EditFile",
					args,
					workdir: cwd,
					permittedPaths,
					agentId,
					timeoutMs: 30_000,
				},
				signal,
			);
		},
	};

	return [bash, writeFile, editFile];
}
