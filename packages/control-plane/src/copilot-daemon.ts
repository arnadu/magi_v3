/**
 * Copilot daemon — persistent wakeup loop for the copilot agent.
 *
 * Watches the mailbox for messages addressed to the copilot, then delegates
 * each turn to the shared runAgent function — the same path as all
 * execution-plane agents. Category B elevated tools (MongoDB + Fly API access)
 * are injected via AgentRunContext.additionalTools; they run in-process rather
 * than through the sudo subprocess isolation used for Tier A tools.
 */

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
	entryTrigger,
	loadTeamConfig,
	type MailboxMessage,
	storedCollection,
	type TeamConfig,
} from "@magi/agent-config";
import {
	type AgentIdentity,
	createMongoAgentStatsRepository,
	createMongoConversationRepository,
	createMongoLlmCallLogRepository,
	createMongoMailboxRepository,
	createMongoTurnRecords,
	failedChainMessage,
	failureBackoffMs,
	type LlmCallLogRepository,
	nextTurn,
	resolveModel,
	StatsCollector,
	type TurnRecords,
} from "@magi/agent-runtime-worker";
import type { Collection, Db } from "mongodb";
import { checkCopilotSpendCap } from "./copilot-spend.js";
import type { PendingActionsStore } from "./copilot-tools.js";
import { createCopilotTools } from "./copilot-tools.js";
import { type CopilotTurnDeps, runCopilotTurn } from "./copilot-turn.js";
import { lifetimeUsage } from "./usage-queries.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const COPILOT_MISSION_ID = "copilot";

export const COPILOT_WORKDIR = "/home/magi-copilot/workdir";

/**
 * Upper bound on how long the watch loop waits on a single Change Stream
 * subscription before falling back to re-checking for unread mail directly.
 * A Change Stream can miss the one insert it's meant to catch (e.g. a message
 * posted in the narrow window before the stream is fully open server-side) —
 * without this, a missed event leaves the daemon waiting forever on an event
 * that already happened, i.e. silently unresponsive. See runWatchLoop.
 */
const POLL_FALLBACK_MS = 15_000;

/**
 * X-TENANT3 (2026-10-15 audit): each user's copilot gets its own subdirectory
 * of the volume-mounted workdir instead of all users sharing its root, so the
 * `GET /api/copilot/files` route can serve a caller only their own copilot's
 * files. Still one OS identity (`magi-copilot`) for every user: a copilot's
 * own Bash can read another user's subdirectory. Per-user OS identities are
 * the follow-up (Sprint 29 scope, TB-15).
 */
export function copilotWorkdirFor(missionId: string): string {
	if (!/^copilot-[A-Za-z0-9_-]+$/.test(missionId)) {
		throw new Error(`Not a copilot mission id: "${missionId}"`);
	}
	return join(COPILOT_WORKDIR, "users", missionId);
}

function copilotIdentityFor(missionId: string): AgentIdentity {
	const dir = copilotWorkdirFor(missionId);
	return { workdir: dir, sharedDir: dir, linuxUser: "magi-copilot" };
}

// ---------------------------------------------------------------------------
// Handle
// ---------------------------------------------------------------------------

export interface CopilotDaemonHandle {
	stop(): void;
	/** Resolves when the watch loop has opened its first Change Stream and is ready to receive messages. */
	ready: Promise<void>;
	/**
	 * True while a turn (runAgent call) is actively in flight. stop() aborts
	 * immediately regardless — this is for callers (the /settings model-switch
	 * route) that want to know whether an abort would cut off in-progress work
	 * before deciding to call stop() at all. See copilot-router.ts's busy guard.
	 */
	isBusy(): boolean;
	/** True once the watch loop has crashed; the runtime replaces such a handle instead of treating the user's copilot as running (CW2). */
	isDead(): boolean;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Start the copilot wakeup loop. Returns a handle to stop it.
 *
 * @param db         Connected MongoDB database.
 * @param repoRoot   Absolute path to the repo root (for loading copilot.yaml).
 * @param modelId    Anthropic / OpenRouter model ID for the copilot's LLM calls.
 * @param pushEvent  Push an SSE event to all connected copilot chat clients.
 * @param pending    Shared store for proposed-but-unconfirmed actions.
 * @param missionId  Override for the copilot missionId (default: COPILOT_MISSION_ID).
 *                   Used in tests to isolate from concurrent production runs.
 */
export function startCopilotDaemon(
	db: Db,
	repoRoot: string,
	modelId: string,
	pushEvent: (type: string, data: unknown) => void,
	pending: PendingActionsStore,
	missionId?: string,
): CopilotDaemonHandle {
	const ac = new AbortController();
	const { signal } = ac;
	const resolvedMissionId = missionId ?? COPILOT_MISSION_ID;

	let resolveReady!: () => void;
	const ready = new Promise<void>((res) => {
		resolveReady = res;
	});

	const busyRef = { current: false };
	let dead = false;

	runWatchLoop(
		db,
		repoRoot,
		modelId,
		pushEvent,
		pending,
		signal,
		resolvedMissionId,
		resolveReady,
		busyRef,
	).catch((e) => {
		resolveReady(); // unblock waiters even on crash
		if (!signal.aborted) {
			dead = true;
			console.error(
				`[copilot-daemon] watch loop crashed: ${(e as Error).message} — the runtime starts a fresh daemon on the next wake`,
			);
		}
	});

	return {
		stop() {
			ac.abort();
		},
		ready,
		isDead: () => dead,
		isBusy() {
			return busyRef.current;
		},
	};
}

// ---------------------------------------------------------------------------
// Skill provisioning
// ---------------------------------------------------------------------------

function provisionCopilotSkills(repoRoot: string, userDir: string): void {
	// When a Fly persistent volume is mounted, the volume root is owned by the
	// process user (magi-operator, uid 999) with mode 0755 — not magi-copilot.
	// Set an ACL entry so the copilot agent subprocess (sudo -u magi-copilot) can
	// create files inside its own workdir. The ACL is stored on the volume and
	// survives restarts; the call is idempotent.
	try {
		execFileSync("setfacl", ["-m", `u:magi-copilot:rwx`, COPILOT_WORKDIR]);
		execFileSync("setfacl", [
			"-d",
			"-m",
			`u:magi-copilot:rwx`,
			COPILOT_WORKDIR,
		]);
	} catch (e) {
		console.warn(
			`[copilot-daemon] setfacl on workdir: ${(e as Error).message}`,
		);
	}

	const dest = join(userDir, "skills", "_platform");
	try {
		mkdirSync(dest, { recursive: true });

		// Team-specific copilot skills.
		const teamSrc = join(repoRoot, "config", "teams", "copilot", "skills");
		if (existsSync(teamSrc)) {
			cpSync(teamSrc, dest, { recursive: true });
		}

		// Platform skills whose SKILL.md the copilot should see via discoverSkills().
		// The copilot uses the built-in category-B tools for GitHub operations, but
		// provisioning the SKILL.md ensures the description appears in the system prompt.
		// `objectives` lets the copilot read the task/KPI script reference so it can
		// design objectives-driven templates (see magi-template-design).
		// `incident-triage` is shared with the mission copilot — this copilot only
		// receives hard-severity anomalies relayed from missions (ADR-0020), and
		// the skill's own "how an anomaly reaches you" section is written for both
		// audiences.
		const platformSkillsToCopy = [
			"github-issues",
			"objectives",
			"incident-triage",
			// Shared with the mission copilot: designing and revising agent teams.
			"agent-design",
		];
		for (const skill of platformSkillsToCopy) {
			const skillSrc = join(repoRoot, "packages", "skills", skill);
			if (existsSync(skillSrc)) {
				cpSync(skillSrc, join(dest, skill), { recursive: true });
			}
		}
	} catch (e) {
		console.warn(
			`[copilot-daemon] Failed to provision skills: ${(e as Error).message}`,
		);
	}
}

// ---------------------------------------------------------------------------
// Watch loop
// ---------------------------------------------------------------------------

async function runWatchLoop(
	db: Db,
	repoRoot: string,
	modelId: string,
	pushEvent: (type: string, data: unknown) => void,
	pending: PendingActionsStore,
	signal: AbortSignal,
	missionId: string,
	onReady: () => void,
	busyRef: { current: boolean },
): Promise<void> {
	const mailboxCol = storedCollection(db, "mailbox");
	const mailboxRepo = createMongoMailboxRepository(db, missionId);
	const conversationRepo = createMongoConversationRepository(db);
	const llmCallLog: LlmCallLogRepository = createMongoLlmCallLogRepository(db);
	// Gives the copilot the same agentTurnStats/missionStats visibility every
	// mission agent already has (Transcripts turn timeline, spend-cap reads) —
	// StatsCollector needs nothing beyond a Db handle, no `missions` collection
	// document required, so this is a drop-in addition with no special-casing.
	const statsCollector = new StatsCollector(
		createMongoAgentStatsRepository(db),
	);
	const turnRecords = createMongoTurnRecords(db, missionId);
	const model = resolveModel(modelId);

	let teamConfig: TeamConfig;
	try {
		// This file's own agent is legitimately named "copilot" — its own
		// identity, unrelated to the "mission-copilot" id ADR-0016 reserves for
		// the daemon-injected mission copilot, so no exemption is needed here.
		teamConfig = loadTeamConfig(
			join(repoRoot, "config", "teams", "copilot.yaml"),
		);
	} catch (e) {
		console.error(
			`[copilot-daemon] Failed to load copilot.yaml: ${(e as Error).message}`,
		);
		return;
	}

	// The copilot agent ID is defined by the team config (e.g. "copilot").
	// It is the `to` field value in mailbox messages, which is stable regardless
	// of which missionId is used for test isolation.
	const agentId = teamConfig.agents[0]?.id ?? "copilot";

	// Patch teamConfig.mission.id so runAgent uses the resolved missionId
	// (which may be overridden for test isolation).
	const effectiveTeamConfig =
		missionId !== teamConfig.mission.id
			? { ...teamConfig, mission: { ...teamConfig.mission, id: missionId } }
			: teamConfig;

	const identity = copilotIdentityFor(missionId);
	provisionCopilotSkills(repoRoot, identity.workdir);

	console.log("[copilot-daemon] Ready — watching for operator messages");

	const userId = missionId.startsWith("copilot-")
		? missionId.slice("copilot-".length)
		: missionId;
	const turnDeps: CopilotTurnDeps = {
		db,
		missionId,
		userId,
		agentId,
		pushEvent,
		ctx: {
			model,
			teamConfig: effectiveTeamConfig,
			mailboxRepo,
			conversationRepo,
			llmCallLog,
			statsCollector,
			identity,
			onUserMessage: (msg) => pushEvent("copilot-msg", msg),
			onMentalMapUpdate: (_agentId, html) =>
				pushEvent("copilot-mental-map", html),
			additionalTools: createCopilotTools(db, pushEvent, pending, userId),
		},
	};

	// A turn left running by a process that is gone is interrupted, to be
	// continued (ADR-0047): one control plane machine runs this loop.
	await statsCollector
		.closeCrashed(missionId)
		.catch((e: unknown) =>
			console.error(
				`[copilot-daemon] closing crashed turns failed { missionId: "${missionId}", error: "${(e as Error).message}" } — they stay running and are not continued until the next start`,
			),
		);

	let readySignaled = false;
	const step: TurnStep = {
		db,
		missionId,
		agentId,
		mailboxRepo,
		turnRecords,
		turnDeps,
		pushEvent,
		signal,
		busyRef,
		failedTurns: 0,
	};

	while (!signal.aborted) {
		// Drain any messages that arrived while the previous turn was running,
		// and continue an interrupted turn before anything else.
		const hasWork =
			(await mailboxRepo.hasUnread(agentId).catch(() => false)) ||
			(await turnRecords.interrupted(agentId).catch(() => null)) !== null;
		if (hasWork && !readySignaled) {
			readySignaled = true;
			onReady();
		}
		if (!hasWork) {
			// Fire onReady once the Change Stream is open so callers know it is
			// safe to post messages without missing the insert event.
			const notifyOnce = readySignaled
				? undefined
				: () => {
						readySignaled = true;
						console.log("[copilot-daemon] stream open, signaling ready");
						onReady();
					};
			// Bound the wait: derive a per-iteration signal that aborts on either
			// real shutdown or the poll-fallback timer. waitForMailboxInsert
			// resolves (not rejects) on abort either way, closing its stream; the
			// listUnread() call below then re-checks for real, catching anything
			// the stream missed.
			const iterAc = new AbortController();
			const forwardAbort = () => iterAc.abort();
			signal.addEventListener("abort", forwardAbort, { once: true });
			const pollTimer = setTimeout(() => iterAc.abort(), POLL_FALLBACK_MS);
			try {
				await waitForMailboxInsert(
					mailboxCol,
					missionId,
					iterAc.signal,
					notifyOnce,
				);
			} catch (e) {
				if (signal.aborted) break;
				const backoffMs = 2_000;
				console.error(
					`[copilot-daemon] Change Stream error: ${(e as Error).message}. Retrying in ${backoffMs}ms`,
				);
				await sleepMs(backoffMs, signal);
				continue;
			} finally {
				clearTimeout(pollTimer);
				signal.removeEventListener("abort", forwardAbort);
			}
		}

		if (signal.aborted) break;

		await takeTurn(step);
	}
}

export interface TurnStep {
	db: Db;
	missionId: string;
	agentId: string;
	mailboxRepo: ReturnType<typeof createMongoMailboxRepository>;
	turnRecords: TurnRecords;
	turnDeps: CopilotTurnDeps;
	pushEvent: (type: string, data: unknown) => void;
	signal: AbortSignal;
	busyRef: { current: boolean };
	/** Turns in a row that threw or ended interrupted: the back-off grows with it. */
	failedTurns: number;
}

/**
 * One copilot turn: the spend cap, then the next turn (a continuation first,
 * ADR-0047), run, and a back-off when it failed or ended interrupted.
 */
export async function takeTurn(s: TurnStep): Promise<void> {
	const { db, missionId, agentId, mailboxRepo, turnRecords, pushEvent } = s;
	const capStop = await copilotCapReached(db, missionId);
	if (capStop) {
		const over = await mailboxRepo.listUnread(agentId).catch(() => []);
		// Only an interrupted turn waits: it is continued once under the cap.
		if (over.length === 0) return sleepMs(POLL_FALLBACK_MS, s.signal);
		pushEvent("copilot-error", { errorMessage: capStop });
		await markCapRead(mailboxRepo, agentId, over);
		return;
	}
	// The turn record and its mail's read marks are one write (ADR-0047).
	const turn = await nextTurn(turnRecords, agentId, (failed) => {
		const errorMessage = failedChainMessage(agentId, failed);
		console.error(`[copilot-daemon] ${errorMessage}`);
		pushEvent("copilot-error", { errorMessage });
	}).catch((e: unknown) => {
		console.error(
			`[copilot-daemon] dispatch failed { missionId: "${missionId}", error: "${(e as Error).message}" } — the mail stays unread and is retried at the next wakeup`,
		);
		return null;
	});
	if (!turn) return;
	s.busyRef.current = true;
	try {
		await runCopilotTurn(s.turnDeps, turn, s.signal);
		// A turn that ended interrupted (a model error, say) is continued next,
		// after the same back-off as a failure.
		const left = await turnRecords.interrupted(agentId).catch(() => null);
		if (left === null) s.failedTurns = 0;
		else if (!s.signal.aborted) {
			s.failedTurns++;
			await afterFailedTurn(
				s.failedTurns,
				new Error(`turn ${left} was interrupted; it is continued`),
				pushEvent,
				s.signal,
			);
		}
	} catch (e) {
		if (!s.signal.aborted) {
			s.failedTurns++;
			await afterFailedTurn(s.failedTurns, e, pushEvent, s.signal);
		}
	} finally {
		s.busyRef.current = false;
		// Push updated usage totals so the UI cost indicator stays current.
		const usage = await lifetimeUsage(db, missionId).catch((e: unknown) => {
			console.error(
				`[copilot-daemon] usage totals failed { missionId: "${missionId}", error: "${(e as Error).message}" } — the cockpit cost indicator is not refreshed`,
			);
			return null;
		});
		if (usage) pushEvent("copilot-usage", usage);
	}
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function waitForMailboxInsert(
	mailboxCol: Collection<MailboxMessage>,
	missionId: string,
	signal: AbortSignal,
	onStreamOpen?: () => void,
): Promise<void> {
	return new Promise<void>((resolve, reject) => {
		const stream = mailboxCol.watch(
			[
				{
					$match: {
						operationType: "insert",
						"fullDocument.missionId": missionId,
					},
				},
			],
			{ fullDocument: "updateLookup" },
		);
		// Tells callers that watch() has been *called*; the stream may not yet be
		// open server-side, so an insert landing in that window is only caught by
		// the next poll-fallback iteration (audit CD2).
		onStreamOpen?.();
		const onAbort = () => {
			stream.close().catch(() => {});
			resolve();
		};
		signal.addEventListener("abort", onAbort, { once: true });
		stream.once(
			"change",
			entryTrigger("agent.dispatch", () => {
				signal.removeEventListener("abort", onAbort);
				stream.close().catch(() => {});
				resolve();
			}),
		);
		stream.once("error", (err: Error) => {
			signal.removeEventListener("abort", onAbort);
			reject(err);
		});
	});
}

/**
 * COPCAP1: the copilot spend cap (users.copilotSpendCapUsd) used to be
 * checked only on POST /message; relays, reports and scheduled wakeups kept
 * spending past it. Over the cap the batch is dropped (marked read so it does
 * not loop) and the UI told. Returns the message to show, or null.
 */
async function copilotCapReached(
	db: Db,
	missionId: string,
): Promise<string | null> {
	const uid = missionId.startsWith("copilot-")
		? missionId.slice("copilot-".length)
		: missionId;
	// Fails open, as before: a lookup failure must not silence the copilot.
	return checkCopilotSpendCap(db, uid).catch((e: unknown) => {
		console.error(
			`[copilot-daemon] spend-cap check failed { missionId: "${missionId}", error: "${(e as Error).message}" } — the turn runs unchecked`,
		);
		return null;
	});
}

/** Log, tell the UI and back off (turnFailureBackoffMs) before the next attempt. */
async function afterFailedTurn(
	failedTurns: number,
	error: unknown,
	pushEvent: (type: string, data: unknown) => void,
	signal: AbortSignal,
): Promise<void> {
	const errorMessage = error instanceof Error ? error.message : String(error);
	const backoffMs = turnFailureBackoffMs(failedTurns, errorMessage);
	console.error(
		`[copilot-daemon] Turn error (attempt ${failedTurns}): ${errorMessage} — retrying in ${Math.round(backoffMs / 1000)} s`,
	);
	pushEvent("copilot-error", { errorMessage });
	await sleepMs(backoffMs, signal);
}

/** Over the spend cap the batch is dropped, marked read so it does not loop (COPCAP1). */
async function markCapRead(
	mailboxRepo: { markRead: (ids: string[], agentId: string) => Promise<void> },
	agentId: string,
	messages: Array<{ id: string }>,
): Promise<void> {
	await mailboxRepo
		.markRead(
			messages.map((m) => m.id),
			agentId,
		)
		.catch((err: Error) =>
			console.error(
				`[copilot-daemon] failed to mark ${messages.length} message(s) over the spend cap read: ${err.message} — they are dropped again at the next wakeup`,
			),
		);
}

/**
 * How long to wait before retrying a failed copilot turn: exponential from
 * 30 s to 5 min, or the provider's own `Retry-After` when the error carries
 * one — a tight retry loop once produced 42 failed turns in 40 s (2026-09-21).
 */
export function turnFailureBackoffMs(
	failedTurns: number,
	errorMessage: string,
): number {
	return failureBackoffMs(failedTurns, errorMessage);
}

async function sleepMs(ms: number, signal: AbortSignal): Promise<void> {
	await new Promise<void>((resolve) => {
		const timer = setTimeout(resolve, ms);
		signal.addEventListener("abort", () => {
			clearTimeout(timer);
			resolve();
		});
	});
}
