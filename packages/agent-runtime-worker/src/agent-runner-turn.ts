/**
 * The stateful phases of one agent turn, called in order by `runAgent`
 * (agent-runner.ts): prepare (history, reflection, mental map, turn number),
 * assemble tools, build the loop hooks, run the loop with the
 * conversation-recovery retry. What they share lives in one `TurnState`
 * object, so each closure reads the current value instead of a captured copy.
 */

import {
	type AgentConfig,
	DEFAULT_IMAGE_AGENT_MODEL_ID,
	type SubAgentStart,
} from "@magi/agent-config";
import type { AssistantMessage, Message } from "@mariozechner/pi-ai";
import {
	type AgentRunContext,
	forceCompactSession,
	isConversationStructureError,
} from "./agent-runner.js";
import type { createLlmCallHook } from "./agent-runner-llm-log.js";
import {
	createLimitEnforcer,
	syncObjectivesSection,
} from "./agent-runner-phases.js";
import { workOrderEnv } from "./agent-runner-work-orders.js";
import type { StoredMessage } from "./conversation-repository.js";
import { tryCreateCreateImageTool } from "./images/create-image-tool.js";
import {
	eventCostUsd,
	type LlmCallEvent,
	type LlmCallMeter,
} from "./llm-meter.js";
import { type InnerLoopConfig, runInnerLoop } from "./loop.js";
import { createMailboxTools } from "./mailbox.js";
import { createMentalMapTools, initMentalMap } from "./mental-map.js";
import { syncFileRegions } from "./mental-map-regions.js";
import { resolveModel } from "./models.js";
import { createObjectivesTools } from "./objectives/tools.js";
import {
	convertToLlm,
	loadRepairedHistory,
	reflectGuarded,
	reflectSession,
	shouldReflect,
} from "./reflection.js";
import { REPEATED_FAILURE_THRESHOLD } from "./repeated-tool-failure.js";
import { createAnalyzeMemoriesTool } from "./tools/analyze-memories.js";
import { tryCreateBrowseWebTool } from "./tools/browse-web.js";
import { createFetchUrlTool } from "./tools/fetch-url.js";
import { createInspectImageTool } from "./tools/inspect-image.js";
import { createInvestigateTool } from "./tools/investigate.js";
import { createResearchTool } from "./tools/research.js";
import { tryCreateSearchWebTool } from "./tools/search-web.js";
import type { SubAgentHooks } from "./tools/sub-agent-hooks.js";
import type { AclPolicy, MagiTool } from "./tools.js";
import { createFileTools } from "./tools.js";

/** Input token limit used when the model does not declare its context window. */
const CTX_LIMIT = 200_000;

/**
 * The mental map to store with the next message: the current one if it differs from the last
 * stored copy (which it then becomes), otherwise nothing.
 */
export function takeChangedMentalMap(
	state: Pick<TurnState, "mentalMapHtml" | "lastStoredMentalMap">,
): string | undefined {
	if (state.mentalMapHtml === state.lastStoredMentalMap) return undefined;
	state.lastStoredMentalMap = state.mentalMapHtml;
	return state.mentalMapHtml;
}

/** The values several phases and closures of one turn read and write. */
export interface TurnState {
	mentalMapHtml: string;
	/**
	 * The mental map as last stored with an assistant message, or null when none is stored yet.
	 * A message carries the map only when it differs from this, so a call's map is the nearest
	 * copy at or before it, and the copies are not repeated on every message.
	 */
	lastStoredMentalMap: string | null;
	/** Conversation turn, reserved at dispatch. */
	turnNumber: number;
	/** Which LLM call of the turn we are on: -1 before the first, then 0, 1, 2… */
	callSeq: number;
	postedToSupervisor: boolean;
	/** The last non-empty text reply, for the supervisor fallback. */
	lastAssistantText: string;
}

type MakeOnLlmCall = ReturnType<typeof createLlmCallHook>;
type OnLlmCall = (event: LlmCallEvent) => Promise<void>;

export interface PreparedTurn {
	/** The live history as loaded (after reflection, if it ran). */
	history: StoredMessage[];
	previousMessages: Message[];
	reflectionTriggered: boolean;
}

/**
 * The turn's state: its mental map as last stored and the turn number
 * reserved at dispatch (turn-records.ts).
 */
export async function openTurnState(
	ctx: AgentRunContext,
	agent: AgentConfig,
	missionId: string,
	turnNumber: number,
): Promise<TurnState> {
	const { workdir, sharedDir } = ctx.identity;
	const storedMap = await ctx.conversationRepo.loadMostRecentMentalMap(
		agent.id,
		missionId,
	);
	return {
		mentalMapHtml: storedMap ?? initMentalMap(agent, sharedDir, workdir),
		lastStoredMentalMap: storedMap,
		turnNumber,
		callSeq: -1,
		postedToSupervisor: false,
		lastAssistantText: "",
	};
}

/**
 * Load the conversation (every call left without a result is given a lost
 * one), reflect on the previous session if it is due (never on a first
 * wakeup) and sync the daemon-managed objectives section into the mental
 * map.
 */
export async function prepareTurn(
	ctx: AgentRunContext,
	agent: AgentConfig,
	missionId: string,
	state: TurnState,
	makeOnLlmCall: MakeOnLlmCall,
): Promise<PreparedTurn> {
	const agentId = agent.id;
	const { turnNumber } = state;
	const { sharedDir } = ctx.identity;
	let history = await loadRepairedHistory(
		ctx.conversationRepo,
		agentId,
		missionId,
	);
	// The previous session's raw messages; compaction happens only through the
	// repository's compact() inside reflection.
	const nonSummaryHistory = history.filter(
		(sm) => sm.message.role !== "summary",
	);
	const sessionMessages = nonSummaryHistory.map((sm) => sm.message as Message);
	const setMentalMap = (html: string) => {
		state.mentalMapHtml = html;
		ctx.onMentalMapUpdate?.(agentId, html);
	};

	const reflectionTriggered =
		sessionMessages.length > 0 &&
		(await shouldReflect({
			peakInputTokens: peakContextTokens(sessionMessages),
			contextWindow: ctx.model.contextWindow || CTX_LIMIT,
			zeroOutputStreak:
				(
					await ctx.statsCollector?.readLifetime(missionId, agentId)
				)?.consecutiveZeroOutputTurns ?? 0,
		}));
	if (reflectionTriggered) {
		await reflectGuarded(ctx, agentId, missionId, async () => {
			history = await reflectSession(ctx, agentId, missionId, {
				sessionMessages,
				history,
				turnNumber,
				getMentalMap: () => state.mentalMapHtml,
				setMentalMap,
				makeOnLlmCall,
			});
		});
	}

	const synced = await syncObjectivesSection(
		ctx,
		missionId,
		agentId,
		state.turnNumber,
		state.mentalMapHtml,
	);
	if (synced !== null) setMentalMap(synced);
	const filled = syncFileRegions(
		agent,
		missionId,
		sharedDir,
		state.mentalMapHtml,
	);
	if (filled !== null) setMentalMap(filled);

	return {
		history,
		previousMessages: convertToLlm(history),
		reflectionTriggered,
	};
}

/**
 * Peak total context across the session's LLM calls. Must include cacheRead
 * and cacheWrite: with a warm prompt cache (the frequently-running copilot)
 * fresh `input` is about 1 token and the context lives in `cacheRead`, so
 * counting only `input` would keep reflection from ever firing.
 */
function peakContextTokens(sessionMessages: Message[]): number {
	return sessionMessages
		.filter((m): m is AssistantMessage => m.role === "assistant")
		.reduce((max, m) => {
			const u = m.usage as
				| { input?: number; cacheRead?: number; cacheWrite?: number }
				| undefined;
			const total =
				(u?.input ?? 0) + (u?.cacheRead ?? 0) + (u?.cacheWrite ?? 0);
			return Math.max(max, total);
		}, 0);
}

export interface TurnHooks {
	onMessage: NonNullable<InnerLoopConfig["onMessage"]>;
	onToolResult: InnerLoopConfig["onToolResult"];
	/** The loop's onLlmCall for a given turn: audit log + stats, then a limit check. */
	onLlmCallFor: (turnNumber: number) => OnLlmCall | undefined;
	/** Tool-side LLM calls (vision, OCR, Research) count against the active turn. */
	meter: LlmCallMeter;
	/** The spend-cap pause, checked before each LLM call of the turn and its sub-loops. */
	beforeLlmCall?: () => Promise<void>;
}

/** Once per run of identical failures: at the threshold, not at every repeat after it. */
async function recordRepeatedFailure(
	ctx: AgentRunContext,
	missionId: string,
	agentId: string,
	state: TurnState,
	event: { toolName: string; repeatedFailures: number },
): Promise<void> {
	await ctx.anomalyRecorder
		?.record({
			missionId,
			agentId,
			turnNumber: state.turnNumber,
			category: "tool-repeated-failure",
			severity: "soft",
			message: `Agent "${agentId}" called ${event.toolName} ${event.repeatedFailures} times in a row and got the same error each time. It may be misreading the error; its transcript shows the calls.`,
		})
		.catch((e: Error) =>
			console.error(
				`[runAgent] Failed to record tool-repeated-failure { missionId: "${missionId}", agentId: "${agentId}", tool: "${event.toolName}", error: "${e.message}" } — the operator will not see this alert`,
			),
		);
}

/**
 * The loop callbacks: persist every message as it arrives (assistant
 * messages with the mental-map snapshot and the call id), feed tool results
 * to the stats collector, and re-check limits after every LLM call and tool
 * result (live config, ADR-0018).
 */
export function createTurnHooks(
	ctx: AgentRunContext,
	agent: AgentConfig,
	missionId: string,
	state: TurnState,
	makeOnLlmCall: MakeOnLlmCall,
	signal?: AbortSignal,
): TurnHooks {
	const agentId = agent.id;
	const onMessage: TurnHooks["onMessage"] = async (msg, allMessages, meta) => {
		if (msg.role === "assistant") {
			state.callSeq++;
			const textContent = msg.content.find((b) => b.type === "text");
			if (textContent && "text" in textContent && textContent.text.trim()) {
				state.lastAssistantText = textContent.text.trim();
			}
			const mentalMapHtml = takeChangedMentalMap(state);
			await ctx.conversationRepo.append(agentId, missionId, [
				{
					turnNumber: state.turnNumber,
					callSeq: state.callSeq,
					...(meta?.callId ? { callId: meta.callId } : {}),
					...(mentalMapHtml !== undefined ? { mentalMapHtml } : {}),
					message: msg,
				},
			]);
		} else {
			// A mental-map tool's edit is stored with its result, not with the
			// next answer: a crash in between must not lose it (ADR-0047).
			const mentalMapHtml =
				msg.role === "toolResult" ? takeChangedMentalMap(state) : undefined;
			await ctx.conversationRepo.append(agentId, missionId, [
				{
					turnNumber: state.turnNumber,
					callSeq: state.callSeq,
					...(mentalMapHtml !== undefined ? { mentalMapHtml } : {}),
					message: msg,
				},
			]);
		}
		await ctx.onMessage?.(msg, allMessages);
	};

	const enforceLimits = createLimitEnforcer(
		ctx,
		agent,
		missionId,
		() => state.turnNumber,
	);
	// Undefined with neither a stats collector nor an anomaly recorder
	// (enforceLimits is only ever wired alongside a stats collector).
	const onToolResult: TurnHooks["onToolResult"] =
		ctx.statsCollector || ctx.anomalyRecorder
			? async (event) => {
					if (event.repeatedFailures === REPEATED_FAILURE_THRESHOLD) {
						await recordRepeatedFailure(ctx, missionId, agentId, state, event);
					}
					await ctx.statsCollector?.recordToolResult(agentId, event);
					await enforceLimits?.();
				}
			: undefined;

	const onLlmCallFor = (turnNumber: number): OnLlmCall | undefined => {
		const base = makeOnLlmCall(turnNumber, false);
		if (!base && !enforceLimits) return undefined;
		return async (event) => {
			if (base) await base(event);
			await enforceLimits?.();
		};
	};
	const meter: LlmCallMeter = async (event) => {
		await onLlmCallFor(state.turnNumber)?.(event);
	};
	const beforeLlmCall = ctx.budget
		? budgetGate(ctx.budget, agentId, signal)
		: undefined;
	return { onMessage, onToolResult, onLlmCallFor, meter, beforeLlmCall };
}

/**
 * Park the turn while the mission's spend cap is reached (CST-2): before this
 * gate, the cap only stopped new dispatches and a running turn kept spending
 * until it ended, up to MAX_AGENT_RUN_SECONDS. Waiting here — between LLM
 * calls, never inside a tool call — the turn carries on when the cap is
 * raised. An abort (shutdown, the run's wall-clock limit) ends the wait; the
 * loop then sees the aborted signal and stops.
 */
function budgetGate(
	budget: NonNullable<AgentRunContext["budget"]>,
	agentId: string,
	signal: AbortSignal | undefined,
): () => Promise<void> {
	return async () => {
		if (!budget.isPaused() || signal?.aborted) return;
		console.warn(
			`[runAgent] ${agentId} paused before its next LLM call — mission spend cap reached; resumes when the cap is raised`,
		);
		await new Promise<void>((resolve) => {
			const onAbort = () => resolve();
			signal?.addEventListener("abort", onAbort, { once: true });
			void budget.wait().then(() => {
				signal?.removeEventListener("abort", onAbort);
				resolve();
			});
		});
	};
}

/**
 * The agent's tools for this turn: Tier A (file, mailbox, mental map, web,
 * research, memory, objectives) minus `disabledTools`, then the caller's
 * `additionalTools`, which are never filtered. The BrowseWeb handle is
 * returned so the caller closes its browser session when the turn ends.
 */
export function buildTurnTools(
	ctx: AgentRunContext,
	agent: AgentConfig,
	acl: AclPolicy,
	missionId: string,
	state: TurnState,
	hooks: Pick<TurnHooks, "meter" | "beforeLlmCall">,
): { tools: MagiTool[]; closeBrowser: () => Promise<void> } {
	const agentId = agent.id;
	const { workdir, sharedDir, linuxUser } = ctx.identity;
	const visionModel = ctx.visionModel ?? ctx.model;
	const supervisorId = agent.supervisor ?? "user";
	const searchWebTool = tryCreateSearchWebTool();
	// One browser session per turn, so every BrowseWeb call in the turn shares
	// cookies, auth and history.
	const browseWebHandle = tryCreateBrowseWebTool(
		visionModel,
		sharedDir,
		ctx.allowedHosts ?? [],
	);
	// Research's Bash sees only sharedDir: it can read artifacts and the
	// research index, never the agent's private workspace.
	const researchAcl: AclPolicy = {
		agentId,
		permittedPaths: [sharedDir],
		linuxUser,
	};
	const appendSubLoop = async (
		toolUseId: string,
		msg: Message,
		start?: SubAgentStart,
	) => {
		await ctx.conversationRepo.append(agentId, missionId, [
			{
				turnNumber: state.turnNumber,
				callSeq: state.callSeq,
				parentToolUseId: toolUseId,
				message: msg,
				...(start ? { subAgent: start } : {}),
			},
		]);
	};

	const subAgentHooks: SubAgentHooks = {
		onMessage: appendSubLoop,
		onLlmCall: hooks.meter,
		// No budget gate without a spend cap (a local run): nothing to wait for.
		beforeLlmCall: hooks.beforeLlmCall ?? (async () => {}),
		costOf: (event) => eventCostUsd(event, ctx.model),
	};

	const createImageTool = createImageToolFor(
		ctx,
		agentId,
		hooks,
		appendSubLoop,
	);
	const tierA = [
		...createFileTools(workdir, acl),
		...createMailboxTools(ctx.mailboxRepo, ctx.teamConfig, agentId, {
			onUserMessage: ctx.onUserMessage,
			onPost: (msg) => {
				if (msg.to.includes(supervisorId)) state.postedToSupervisor = true;
			},
		}),
		...createMentalMapTools(
			() => state.mentalMapHtml,
			(html) => {
				state.mentalMapHtml = html;
				ctx.onMentalMapUpdate?.(agentId, html);
			},
		),
		createFetchUrlTool(visionModel, sharedDir, ctx.allowedHosts ?? [], {
			meter: hooks.meter,
		}),
		createInspectImageTool(workdir, visionModel, [sharedDir], hooks.meter),
		createResearchTool(ctx.model, sharedDir, researchAcl, {
			hooks: subAgentHooks,
			visionModel,
			disabledTools: agent.disabledTools,
		}),
		createInvestigateTool(ctx.model, acl, {
			workdir,
			hooks: subAgentHooks,
		}),
		...(createImageTool ? [createImageTool] : []),
		createAnalyzeMemoriesTool({
			conversationRepo: ctx.conversationRepo,
			agentId,
			missionId,
		}),
		...(searchWebTool ? [searchWebTool] : []),
		...(browseWebHandle ? [browseWebHandle.tool] : []),
		...(ctx.objectivesRepo
			? createObjectivesTools(
					ctx.objectivesRepo,
					missionId,
					agentId,
					workOrderEnv(ctx.teamConfig.agents, workdir, sharedDir, acl),
				)
			: []),
	];
	const disabled = new Set(agent.disabledTools ?? []);
	return {
		tools: [
			...tierA.filter((t) => !disabled.has(t.name)),
			...(ctx.additionalTools ?? []),
		],
		closeBrowser: async () => {
			await browseWebHandle?.close();
		},
	};
}

/** CreateImage with the mission's image settings, when OpenRouter is configured. */
function createImageToolFor(
	ctx: AgentRunContext,
	agentId: string,
	hooks: Pick<TurnHooks, "meter" | "beforeLlmCall">,
	appendSubLoop: (toolUseId: string, msg: Message) => Promise<void>,
): MagiTool | undefined {
	const mission = ctx.teamConfig.mission;
	return tryCreateCreateImageTool({
		agentModel: resolveModel(
			mission.imageAgentModel ?? DEFAULT_IMAGE_AGENT_MODEL_ID,
		),
		workdir: ctx.identity.workdir,
		sharedDir: ctx.identity.sharedDir,
		agentId,
		...(mission.imageModels ? { allowedKinds: mission.imageModels } : {}),
		meter: hooks.meter,
		beforeLlmCall: hooks.beforeLlmCall,
		onSubLoopMessage: appendSubLoop,
	});
}

export interface LoopRun {
	/** The loop's messages (the supervisor fallback reads them). */
	messages: Message[];
	/** The last call was cut short by the loop's own per-call deadline. */
	lastCallAborted: boolean;
	/**
	 * The first call failed on the stored history's structure; the history was
	 * compacted, and the turn ends interrupted, to be continued (ADR-0047).
	 */
	historyUnreadable: boolean;
}

/**
 * The loop's own per-call deadline aborts through a signal derived from (not
 * identical to) the turn's, so `signal.aborted` alone would miss it.
 */
function endedByDeadline(messages: Message[]): boolean {
	const last = messages.at(-1);
	return last?.role === "assistant" && last.stopReason === "aborted";
}

/**
 * Run the inner loop. When the very first LLM call fails on the stored
 * history's structure (a tool_use/tool_result mismatch, same-role messages),
 * no tool has run, so the history itself is at fault: force-compact it and
 * end the turn as unreadable. Its continuation starts from the compacted
 * history, carrying the turn's mail again.
 */
export async function runWithRecovery(
	ctx: AgentRunContext,
	agentId: string,
	missionId: string,
	state: TurnState,
	loop: Omit<InnerLoopConfig, "previousMessages" | "onLlmCall">,
	previousMessages: Message[],
	onLlmCallFor: TurnHooks["onLlmCallFor"],
): Promise<LoopRun> {
	const result = await runInnerLoop({
		...loop,
		previousMessages,
		onLlmCall: onLlmCallFor(state.turnNumber),
	});
	// The LAST message, not the first assistant one: with real prior history
	// the first is an old success, and the check would never fire.
	// turnCount === 1 guarantees nothing follows the erroring message.
	const lastMsg = result.messages.at(-1);
	const latestAssistant = lastMsg?.role === "assistant" ? lastMsg : undefined;
	const historyUnreadable =
		result.turnCount === 1 &&
		latestAssistant !== undefined &&
		isConversationStructureError(latestAssistant) &&
		previousMessages.length > 0;
	if (historyUnreadable) {
		console.error(
			`[runAgent] ${agentId}: conversation structure error on first LLM call { missionId: "${missionId}", turn: ${state.turnNumber} } — history compacted; the turn ends interrupted and is continued`,
		);
		await forceCompactSession(
			agentId,
			missionId,
			state.turnNumber,
			ctx.conversationRepo,
		);
	}
	return {
		messages: result.messages,
		lastCallAborted: endedByDeadline(result.messages),
		historyUnreadable,
	};
}
