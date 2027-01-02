/**
 * Concurrent dispatcher unit tests.
 *
 * No MongoDB, no LLM, no filesystem. runAgent is replaced with a controlled
 * async function; all repos are in-memory mocks.
 * Target runtime: < 3 seconds total.
 */

import type { AgentConfig, TeamConfig } from "@magi/agent-config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnomalyRecorder } from "../src/anomaly.js";
import type { MailboxMessage } from "../src/mailbox.js";
import { MISSION_COPILOT_AGENT_ID } from "../src/mission-copilot.js";
import type { OrchestratorConfig } from "../src/orchestrator.js";
import type { MagiTool } from "../src/tools.js";

// ---------------------------------------------------------------------------
// Module mocks — hoisted by Vitest
// ---------------------------------------------------------------------------

vi.mock("../src/agent-runner.js", () => ({
	runAgent: vi.fn(),
}));

vi.mock("../src/tools.js", () => ({
	verifyIsolation: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../src/user-input.js", () => ({
	processUserInput: vi.fn(async (line: string) => line),
}));

// Import after mocks are registered.
import { runAgent } from "../src/agent-runner.js";
import { runOrchestrationLoop } from "../src/orchestrator.js";

const mockRunAgent = runAgent as ReturnType<typeof vi.fn>;

// ---------------------------------------------------------------------------
// Test infrastructure
// ---------------------------------------------------------------------------

/** Build a TeamConfig with the given agent IDs (all reporting to "user"). */
function makeTeamConfig(agentIds: string[]): TeamConfig {
	return {
		mission: { id: "test-mission", name: "Test Mission" },
		agents: agentIds.map(
			(id) =>
				({
					id,
					name: id,
					supervisor: "user",
					linuxUser: `w-${id}`,
					systemPrompt: "test",
					initialMentalMap: "",
				}) as AgentConfig,
		),
	};
}

/** Controllable in-memory mailbox. */
function makeMockMailbox(initialMail: Record<string, string[]> = {}) {
	// Map agentId → [{id, subject}] queue (unread messages).
	const queues = new Map<string, Array<{ id: string; subject: string }>>();
	for (const [agentId, subjects] of Object.entries(initialMail)) {
		queues.set(
			agentId,
			subjects.map((s, i) => ({ id: `${agentId}-init-${i}`, subject: s })),
		);
	}

	let msgCounter = 0;

	const repo = {
		hasUnread: vi.fn(
			async (agentId: string) => (queues.get(agentId)?.length ?? 0) > 0,
		),
		listUnread: vi.fn(async (agentId: string) => {
			const msgs = queues.get(agentId) ?? [];
			return msgs.map(
				(m) =>
					({
						id: m.id,
						missionId: "test-mission",
						from: "user",
						to: [agentId],
						subject: m.subject,
						body: m.subject,
						timestamp: new Date(),
						read: false,
					}) as MailboxMessage,
			);
		}),
		markRead: vi.fn(async (ids: string[]) => {
			const idSet = new Set(ids);
			for (const [agentId, msgs] of queues.entries()) {
				queues.set(
					agentId,
					msgs.filter((m) => !idSet.has(m.id)),
				);
			}
		}),
		post: vi.fn(async () => {}),
	};

	/** Add a new unread message to an agent's queue. */
	function addMail(agentId: string, subject = "task") {
		const id = `${agentId}-dyn-${msgCounter++}`;
		const existing = queues.get(agentId) ?? [];
		queues.set(agentId, [...existing, { id, subject }]);
	}

	return { repo, addMail };
}

/** Mock AnomalyRecorder — records() is a plain vi.fn() spy. */
function makeMockAnomalyRecorder(): AnomalyRecorder & {
	record: ReturnType<typeof vi.fn>;
} {
	return { record: vi.fn(async () => {}) };
}

/** Minimal workspace manager stub. */
function makeMockWorkspace(_teamConfig: TeamConfig) {
	return {
		provision: vi.fn(
			(
				_missionId: string,
				agents: Array<{ id: string; linuxUser: string }>,
			) => {
				const map = new Map<
					string,
					{
						agentId: string;
						linuxUser: string;
						workdir: string;
						sharedDir: string;
					}
				>();
				for (const a of agents) {
					map.set(a.id, {
						agentId: a.id,
						linuxUser: a.linuxUser,
						workdir: `/tmp/mock/${a.id}`,
						sharedDir: "/tmp/mock/shared",
					});
				}
				return map;
			},
		),
		teardown: vi.fn(),
	};
}

/**
 * Build a mock runAgent that takes `durationMs` to complete.
 * Responds to AbortSignal by rejecting early.
 */
function makeMockRunner(opts: {
	durationMs: number;
	onStart?: (agentId: string) => void;
	onAbort?: (agentId: string) => void;
	afterStart?: (agentId: string) => void;
}) {
	return async (
		agentId: string,
		_msgs: unknown,
		_ctx: unknown,
		signal?: AbortSignal,
	): Promise<void> => {
		opts.onStart?.(agentId);
		await new Promise<void>((resolve, reject) => {
			const t = setTimeout(() => resolve(), opts.durationMs);
			signal?.addEventListener(
				"abort",
				() => {
					clearTimeout(t);
					opts.onAbort?.(agentId);
					reject(new DOMException("Aborted", "AbortError"));
				},
				{ once: true },
			);
		});
		opts.afterStart?.(agentId);
	};
}

/**
 * Turn records over the mock mailbox: a dispatch takes the agent's unread mail
 * and marks it read, as the real one does in a transaction.
 */
function mailboxTurnRecords(
	mailboxRepo: ReturnType<typeof makeMockMailbox>["repo"],
): OrchestratorConfig["turnRecords"] {
	let turnNumber = 0;
	return {
		dispatch: vi.fn(async (agentId: string) => {
			const mail = await mailboxRepo.listUnread(agentId);
			if (mail.length === 0) return null;
			await mailboxRepo.markRead(
				mail.map((m) => m.id),
				agentId,
			);
			turnNumber++;
			return { turnNumber, mail };
		}),
		interrupted: vi.fn(async () => null),
		continueTurn: vi.fn(async () => null),
	};
}

/** Minimal OrchestratorConfig (no daemon, no step, no TTY). */
function buildConfig(
	teamConfig: TeamConfig,
	mailboxRepo: ReturnType<typeof makeMockMailbox>["repo"],
	overrides: Partial<OrchestratorConfig> = {},
): OrchestratorConfig {
	const workspace = makeMockWorkspace(teamConfig);
	return {
		teamConfig,
		mailboxRepo,
		turnRecords: mailboxTurnRecords(mailboxRepo),
		conversationRepo: {
			load: vi.fn(async () => []),
			append: vi.fn(async () => {}),
			compact: vi.fn(async () => {}),
			deleteAll: vi.fn(async () => {}),
		},
		model: {} as OrchestratorConfig["model"],
		workdir: "/tmp/mock",
		workspaceManager:
			workspace as unknown as OrchestratorConfig["workspaceManager"],
		teardownOnExit: false,
		...overrides,
	};
}

beforeEach(() => {
	mockRunAgent.mockReset();
});

// ---------------------------------------------------------------------------
// TC-1: Two agents run concurrently
// ---------------------------------------------------------------------------

describe("TC-1: two agents run concurrently", () => {
	it("dispatches both agents without waiting for the first to finish", async () => {
		const tc = makeTeamConfig(["agent-a", "agent-b"]);
		const { repo } = makeMockMailbox({
			"agent-a": ["task-a"],
			"agent-b": ["task-b"],
		});

		const startTimes: Record<string, number> = {};
		const t0 = Date.now();

		let active = 0;
		let maxActive = 0;
		const run = makeMockRunner({
			durationMs: 100,
			onStart: (id) => {
				startTimes[id] = Date.now() - t0;
				active++;
				maxActive = Math.max(maxActive, active);
			},
		});
		mockRunAgent.mockImplementation(async (...args: Parameters<typeof run>) => {
			try {
				await run(...args);
			} finally {
				active--;
			}
		});

		await runOrchestrationLoop(buildConfig(tc, repo));

		// Both agents must have started — they had different start times
		expect(startTimes["agent-a"]).toBeDefined();
		expect(startTimes["agent-b"]).toBeDefined();

		// Both start within 20 ms of each other (not 100 ms apart)
		const gap = Math.abs(startTimes["agent-a"] - startTimes["agent-b"]);
		expect(gap).toBeLessThan(30);

		// Both runs were in flight at the same moment. (A bound on the total
		// time measured the machine's load more than the loop, and flaked.)
		expect(maxActive).toBe(2);
	});
});

// ---------------------------------------------------------------------------
// TC-2: Mail arriving mid-run triggers a second dispatch after completion
// ---------------------------------------------------------------------------

describe("TC-2: mid-run mail triggers second dispatch on completion", () => {
	it("runs agent-a exactly twice; second run starts after first completes", async () => {
		const tc = makeTeamConfig(["agent-a"]);
		const { repo, addMail } = makeMockMailbox({ "agent-a": ["first-task"] });

		const runCount: Record<string, number> = { "agent-a": 0 };
		const runStartTimes: number[] = [];
		const runEndTimes: number[] = [];
		const t0 = Date.now();

		mockRunAgent.mockImplementation(async (agentId, _msgs, _ctx, signal) => {
			runCount[agentId]++;
			runStartTimes.push(Date.now() - t0);

			// Add mail after 40 ms on the first run to simulate mid-run arrival.
			if (runCount[agentId] === 1) {
				await new Promise<void>((resolve, reject) => {
					const t = setTimeout(() => {
						addMail("agent-a", "second-task");
						resolve();
					}, 40);
					signal?.addEventListener(
						"abort",
						() => {
							clearTimeout(t);
							reject(new DOMException("Aborted", "AbortError"));
						},
						{ once: true },
					);
				});
				// Complete after 80 ms total
				await new Promise<void>((r) => setTimeout(r, 40));
			} else {
				await new Promise<void>((r) => setTimeout(r, 20));
			}
			runEndTimes.push(Date.now() - t0);
		});

		await runOrchestrationLoop(buildConfig(tc, repo));

		// agent-a must run exactly twice
		expect(runCount["agent-a"]).toBe(2);

		// Second run must start after first ends
		expect(runStartTimes[1]).toBeGreaterThanOrEqual(runEndTimes[0]);
	});
});

// ---------------------------------------------------------------------------
// TC-3: Parent signal abort propagates to all running agents
// ---------------------------------------------------------------------------

describe("TC-3: parent abort propagates to running agents", () => {
	it("aborts all running agents and the loop resolves", async () => {
		const tc = makeTeamConfig(["agent-a", "agent-b"]);
		const { repo } = makeMockMailbox({
			"agent-a": ["task-a"],
			"agent-b": ["task-b"],
		});

		const abortTimes: Record<string, number> = {};
		const t0 = Date.now();

		const ac = new AbortController();

		mockRunAgent.mockImplementation(
			makeMockRunner({
				durationMs: 200,
				onAbort: (id) => {
					abortTimes[id] = Date.now() - t0;
				},
			}),
		);

		// Abort after 40 ms while both agents are running
		setTimeout(() => ac.abort(), 40);

		const started = Date.now();
		await runOrchestrationLoop(buildConfig(tc, repo), ac.signal);
		const elapsed = Date.now() - started;

		// Both agents must have been aborted
		expect(abortTimes["agent-a"]).toBeDefined();
		expect(abortTimes["agent-b"]).toBeDefined();

		// Both aborted within 20 ms of ac.abort() (at ~40 ms)
		expect(abortTimes["agent-a"]).toBeLessThan(80);
		expect(abortTimes["agent-b"]).toBeLessThan(80);

		// Loop must not hang — total elapsed well under 200 ms
		expect(elapsed).toBeLessThan(120);
	});
});

// ---------------------------------------------------------------------------
// TC-4: Step mode serialises dispatch
// ---------------------------------------------------------------------------

describe("TC-4: waitForStep serialises dispatch", () => {
	it("dispatches agents one at a time; second waits for step permit", async () => {
		const tc = makeTeamConfig(["agent-a", "agent-b"]);
		const { repo } = makeMockMailbox({
			"agent-a": ["task-a"],
			"agent-b": ["task-b"],
		});

		const startOrder: string[] = [];
		let stepCallCount = 0;

		// First step resolves immediately; second step delays 60 ms
		const waitForStep = vi.fn(async () => {
			const n = ++stepCallCount;
			if (n === 2) await new Promise<void>((r) => setTimeout(r, 60));
		});

		mockRunAgent.mockImplementation(async (agentId) => {
			startOrder.push(agentId);
			await new Promise<void>((r) => setTimeout(r, 10));
		});

		await runOrchestrationLoop(buildConfig(tc, repo, { waitForStep }));

		// Both step permits must have been requested
		expect(waitForStep).toHaveBeenCalledTimes(2);

		// agent-a dispatched before agent-b
		expect(startOrder[0]).toBe("agent-a");
		expect(startOrder[1]).toBe("agent-b");
	});
});

// ---------------------------------------------------------------------------
// TC-5: onIdle fires when no mail and no running agents
// ---------------------------------------------------------------------------

describe("TC-5: onIdle fires after all agents complete", () => {
	it("calls onIdle exactly once after agent-a finishes; not during its run", async () => {
		const tc = makeTeamConfig(["agent-a", "agent-b"]);
		const { repo } = makeMockMailbox({ "agent-a": ["task-a"] });
		// agent-b has no mail

		let idleCount = 0;
		let agentARunning = false;
		let idleFiredWhileRunning = false;

		const onIdle = () => {
			idleCount++;
			if (agentARunning) idleFiredWhileRunning = true;
		};

		mockRunAgent.mockImplementation(async (_agentId) => {
			agentARunning = true;
			await new Promise<void>((r) => setTimeout(r, 20));
			agentARunning = false;
		});

		await runOrchestrationLoop(buildConfig(tc, repo, { onIdle }));

		// onIdle must fire at least once
		expect(idleCount).toBeGreaterThanOrEqual(1);

		// onIdle must not have fired while agent-a was running
		expect(idleFiredWhileRunning).toBe(false);
	});
});

// ---------------------------------------------------------------------------
// TC-6: maxRuns cap stops further dispatch
// ---------------------------------------------------------------------------

describe("TC-6: maxRuns cap stops further dispatch", () => {
	it("dispatches exactly maxRuns agents; third agent never starts", async () => {
		const tc = makeTeamConfig(["agent-a", "agent-b", "agent-c"]);
		const { repo } = makeMockMailbox({
			"agent-a": ["task-a"],
			"agent-b": ["task-b"],
			"agent-c": ["task-c"],
		});

		const started: string[] = [];
		const onAgentStart = vi.fn((id: string) => started.push(id));

		mockRunAgent.mockImplementation(async (_agentId) => {
			await new Promise<void>((r) => setTimeout(r, 10));
		});

		await runOrchestrationLoop(
			buildConfig(tc, repo, { maxRuns: 2, onAgentStart }),
		);

		// Exactly 2 dispatches
		expect(started.length).toBe(2);

		// agent-c never started
		expect(started).not.toContain("agent-c");
	});
});

// ---------------------------------------------------------------------------
// TC-7: Paused agent is skipped
// ---------------------------------------------------------------------------

describe("TC-7: an agent switched off (paused) is skipped", () => {
	it("dispatches only agent-b when agent-a is paused", async () => {
		const tc = makeTeamConfig(["agent-a", "agent-b"]);
		const { repo } = makeMockMailbox({
			"agent-a": ["task-a"],
			"agent-b": ["task-b"],
		});

		const started: string[] = [];
		const onAgentStart = vi.fn((id: string) => started.push(id));

		mockRunAgent.mockImplementation(async () => {
			await new Promise<void>((r) => setTimeout(r, 10));
		});

		await runOrchestrationLoop(
			buildConfig(tc, repo, {
				onAgentStart,
				inactiveAgents: async () => new Set(["agent-a"]),
			}),
		);

		// Only agent-b was dispatched
		expect(started).toEqual(["agent-b"]);
		expect(started).not.toContain("agent-a");
	});
});

// ---------------------------------------------------------------------------
// TC-8: getAdditionalTools (ADR-0016 mission copilot)
// ---------------------------------------------------------------------------

describe("TC-8: getAdditionalTools", () => {
	it("attaches the result only to the matching agent's dispatch", async () => {
		const tc = makeTeamConfig(["lead", MISSION_COPILOT_AGENT_ID]);
		const { repo } = makeMockMailbox({
			lead: ["task-lead"],
			[MISSION_COPILOT_AGENT_ID]: ["task-copilot"],
		});

		const marker = [{ name: "MarkerTool" }] as unknown as MagiTool[];

		mockRunAgent.mockResolvedValue(undefined);

		await runOrchestrationLoop(
			buildConfig(tc, repo, {
				getAdditionalTools: (agentId) =>
					agentId === MISSION_COPILOT_AGENT_ID ? marker : undefined,
			}),
		);

		const callFor = (agentId: string) =>
			mockRunAgent.mock.calls.find((c) => c[0] === agentId);

		const leadCtx = callFor("lead")?.[2] as
			| { additionalTools?: unknown }
			| undefined;
		const copilotCtx = callFor(MISSION_COPILOT_AGENT_ID)?.[2] as
			| { additionalTools?: unknown }
			| undefined;

		expect(leadCtx?.additionalTools).toBeUndefined();
		expect(copilotCtx?.additionalTools).toEqual(marker);
	});

	it("does not grant elevated tools to an agent that merely mimics the copilot's config — only the literal reserved id ever qualifies", async () => {
		// Regression test for the ADR-0016 invariant: elevated-tool grant must
		// be keyed on the literal agent id, never on anything config-controlled
		// (name, systemPrompt, etc.) — otherwise a compromised copilot could
		// escalate a second agent via SaveMissionConfig by mimicking its shape.
		const tc: TeamConfig = {
			mission: { id: "test-mission", name: "Test Mission" },
			agents: [
				{
					id: "impostor",
					name: "Copilot", // same display name — must not matter
					role: "lead", // same role label — must not matter
					supervisor: "user",
					linuxUser: "w-impostor",
					systemPrompt: "You are this team's lead with elevated tools.",
					initialMentalMap: "",
				} as AgentConfig,
			],
		};
		const { repo } = makeMockMailbox({ impostor: ["task"] });

		mockRunAgent.mockResolvedValue(undefined);

		// Simulates the daemon's real getAdditionalTools implementation
		// (Phase 4): a literal string comparison, nothing config-derived.
		const getAdditionalTools = (agentId: string) =>
			agentId === MISSION_COPILOT_AGENT_ID
				? [{ name: "MarkerTool" }]
				: undefined;

		await runOrchestrationLoop(
			buildConfig(tc, repo, {
				getAdditionalTools:
					getAdditionalTools as OrchestratorConfig["getAdditionalTools"],
			}),
		);

		const impostorCtx = mockRunAgent.mock.calls.find(
			(c) => c[0] === "impostor",
		)?.[2] as { additionalTools?: unknown } | undefined;
		expect(impostorCtx?.additionalTools).toBeUndefined();
	});
});

// ---------------------------------------------------------------------------
// TC-9: mission-copilot alert routing (ADR-0016 Phase 6)
// ---------------------------------------------------------------------------

describe("TC-9: mission-copilot alert routing", () => {
	it("records an agent-timeout anomaly when a copilot is in the roster", async () => {
		const tc = makeTeamConfig(["worker", MISSION_COPILOT_AGENT_ID]);
		const { repo } = makeMockMailbox({
			worker: ["task"],
			[MISSION_COPILOT_AGENT_ID]: ["task"],
		});
		const anomalyRecorder = makeMockAnomalyRecorder();

		// worker never resolves except on abort — forces the wall-clock timeout.
		mockRunAgent.mockImplementation(
			async (
				agentId: string,
				_msgs: unknown,
				_ctx: unknown,
				signal?: AbortSignal,
			) => {
				if (agentId !== "worker") return;
				await new Promise<void>((_resolve, reject) => {
					signal?.addEventListener(
						"abort",
						() => reject(new DOMException("Aborted", "AbortError")),
						{ once: true },
					);
				});
			},
		);

		await runOrchestrationLoop(
			buildConfig(tc, repo, { maxAgentRunSeconds: 0.02, anomalyRecorder }),
		);
		// The timeout fires on its own setTimeout, independent of dispatch —
		// give it room to land before asserting.
		await new Promise<void>((r) => setTimeout(r, 100));

		expect(anomalyRecorder.record).toHaveBeenCalledWith(
			expect.objectContaining({
				category: "agent-timeout",
				severity: "hard",
				agentId: "worker",
			}),
		);
	});

	it("still records the anomaly when no copilot is in the roster (mission copilot notification is anomalyRecorder's own concern)", async () => {
		const tc = makeTeamConfig(["worker"]);
		const { repo } = makeMockMailbox({ worker: ["task"] });
		const anomalyRecorder = makeMockAnomalyRecorder();

		mockRunAgent.mockImplementation(
			async (
				_agentId: string,
				_msgs: unknown,
				_ctx: unknown,
				signal?: AbortSignal,
			) => {
				await new Promise<void>((_resolve, reject) => {
					signal?.addEventListener(
						"abort",
						() => reject(new DOMException("Aborted", "AbortError")),
						{ once: true },
					);
				});
			},
		);

		await runOrchestrationLoop(
			buildConfig(tc, repo, { maxAgentRunSeconds: 0.02, anomalyRecorder }),
		);
		await new Promise<void>((r) => setTimeout(r, 100));

		// orchestrator.ts always calls record() — whether the mission copilot
		// gets notified is anomalyRecorder's own internal decision (it checks
		// missionCopilotAgentId, which daemon.ts resolves from the roster
		// before ever constructing the recorder), not orchestrator.ts's.
		expect(anomalyRecorder.record).toHaveBeenCalledWith(
			expect.objectContaining({ category: "agent-timeout" }),
		);
	});

	it("does not throw when no anomalyRecorder is configured at all", async () => {
		const tc = makeTeamConfig(["worker"]);
		const { repo } = makeMockMailbox({ worker: ["task"] });

		mockRunAgent.mockRejectedValue(new Error("boom"));

		await expect(
			runOrchestrationLoop(buildConfig(tc, repo)),
		).resolves.not.toThrow();
	});

	it("records an agent-crash anomaly with the error message", async () => {
		const tc = makeTeamConfig(["worker", MISSION_COPILOT_AGENT_ID]);
		const { repo } = makeMockMailbox({
			worker: ["task"],
			[MISSION_COPILOT_AGENT_ID]: ["task"],
		});
		const anomalyRecorder = makeMockAnomalyRecorder();

		mockRunAgent.mockImplementation(async (agentId: string) => {
			if (agentId === "worker") throw new Error("boom");
		});

		await runOrchestrationLoop(buildConfig(tc, repo, { anomalyRecorder }));

		expect(anomalyRecorder.record).toHaveBeenCalledWith(
			expect.objectContaining({
				category: "agent-crash",
				severity: "hard",
				agentId: "worker",
				message: expect.stringContaining("boom"),
			}),
		);
	});
});

// ---------------------------------------------------------------------------
// TC-10: daemon mode — mid-turn mail is processed without an unrelated
// mailbox insert to trigger it (issue #48)
// ---------------------------------------------------------------------------

describe("TC-10: daemon mode processes mid-turn mail without an unrelated waitForMail trigger", () => {
	it("re-dispatches agent-a via checkIdle() once its turn ends, even though waitForMail() never resolves on its own", async () => {
		// TC-2 covers this exact "mail arrives mid-run" scenario in CLI mode
		// (no waitForMail configured), where it already worked correctly. Issue
		// #48 was specific to daemon mode: the main loop only re-dispatches when
		// waitForMail()'s Change Stream fires on a *new* insert, so a message
		// that arrived while the target agent was active and is still unread
		// once it finishes was never processed until an unrelated later insert
		// happened to wake the loop — observed live losing a message for ~16h.
		const tc = makeTeamConfig(["agent-a"]);
		const { repo, addMail } = makeMockMailbox({ "agent-a": ["first-task"] });

		const runCount: Record<string, number> = { "agent-a": 0 };
		mockRunAgent.mockImplementation(async (agentId: string) => {
			runCount[agentId]++;
			if (runCount[agentId] === 1) {
				// Simulate a teammate's reply arriving while agent-a is still
				// mid-turn on its first task.
				addMail("agent-a", "second-task");
			}
		});

		const ac = new AbortController();
		// Never resolves on its own — simulating "no unrelated mailbox insert
		// ever arrives" — except on abort, matching the real
		// daemon-boot/mail-waiter.ts's own contract (resolves on abort so the
		// main loop can exit cleanly). If checkIdle() didn't re-dispatch,
		// agent-a's second task would never run, since nothing else can wake
		// the main loop in this test.
		const waitForMail = vi.fn(
			() =>
				new Promise<void>((resolve) => {
					ac.signal.addEventListener("abort", () => resolve(), {
						once: true,
					});
				}),
		);

		const donePromise = runOrchestrationLoop(
			buildConfig(tc, repo, { waitForMail, maxRuns: 2 }),
			ac.signal,
		);

		const start = Date.now();
		while (runCount["agent-a"] < 2) {
			if (Date.now() - start > 2000) {
				ac.abort();
				throw new Error(
					"agent-a was never re-dispatched for its mid-turn mail",
				);
			}
			await new Promise((r) => setTimeout(r, 5));
		}
		ac.abort();
		await donePromise;

		expect(runCount["agent-a"]).toBe(2);
	});
});

describe("a failed fire-and-forget dispatch pass (RES-3)", () => {
	it("is logged and retried, not left as an unhandled rejection that would stop the daemon", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		const unhandled: unknown[] = [];
		const onUnhandled = (e: unknown) => unhandled.push(e);
		process.on("unhandledRejection", onUnhandled);
		const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			const tc = makeTeamConfig(["agent-a"]);
			const { repo, addMail } = makeMockMailbox({ "agent-a": ["first"] });
			let runs = 0;
			let failNext = false;
			const realHasUnread = repo.hasUnread.getMockImplementation();
			repo.hasUnread.mockImplementation(async (id: string) => {
				if (failNext) {
					failNext = false;
					throw new Error("Mongo blip");
				}
				// biome-ignore lint/style/noNonNullAssertion: set by makeMockMailbox
				return realHasUnread!(id);
			});
			mockRunAgent.mockImplementation(async () => {
				runs++;
				if (runs === 1) {
					addMail("agent-a", "second");
					failNext = true; // the post-run checkIdle() hits the blip
				}
			});
			const ac = new AbortController();
			const done = runOrchestrationLoop(
				buildConfig(tc, repo, {
					maxRuns: 2,
					waitForMail: () =>
						new Promise<void>((r) =>
							ac.signal.addEventListener("abort", () => r(), { once: true }),
						),
				}),
				ac.signal,
			);
			await vi.advanceTimersByTimeAsync(100);
			expect(runs).toBe(1);
			expect(errSpy.mock.calls.flat().join(" ")).toMatch(/Mongo blip/);
			await vi.advanceTimersByTimeAsync(30_000);
			expect(runs).toBe(2);
			ac.abort();
			await done;
			expect(unhandled).toEqual([]);
		} finally {
			process.off("unhandledRejection", onUnhandled);
			vi.useRealTimers();
		}
	});
});

// ---------------------------------------------------------------------------
// D1 (F-059): a daemon has no dispatch cap
// ---------------------------------------------------------------------------

describe("daemon mode (waitForMail) runs past the CLI's 50-dispatch default", () => {
	it("dispatches 60 times and stops only when aborted", async () => {
		const tc = makeTeamConfig(["agent-a"]);
		const { repo } = makeMockMailbox({ "agent-a": ["task"] });
		// Never drained: markRead is a no-op here, so every dispatchReady()
		// finds unread mail for agent-a.
		repo.markRead.mockImplementation(async () => {});
		const ac = new AbortController();
		const started: string[] = [];
		mockRunAgent.mockImplementation(async (id: string) => {
			started.push(id);
			if (started.length >= 60) ac.abort();
		});
		await runOrchestrationLoop(
			buildConfig(tc, repo, {
				waitForMail: () => new Promise<void>((r) => setTimeout(r, 1)),
			}),
			ac.signal,
		);
		expect(started.length).toBeGreaterThanOrEqual(60);
	});

	it("still honours an explicit maxRuns in daemon mode", async () => {
		const tc = makeTeamConfig(["agent-a"]);
		const { repo } = makeMockMailbox({ "agent-a": ["task"] });
		repo.markRead.mockImplementation(async () => {});
		const started: string[] = [];
		mockRunAgent.mockImplementation(async (id: string) => {
			started.push(id);
		});
		await runOrchestrationLoop(
			buildConfig(tc, repo, {
				maxRuns: 3,
				waitForMail: () => new Promise<void>((r) => setTimeout(r, 1)),
			}),
		);
		expect(started.length).toBe(3);
	});
});

// ---------------------------------------------------------------------------
// #55: an agent whose LLM call failed is not re-dispatched immediately
// ---------------------------------------------------------------------------

describe("LLM-error cooldown (issue #55)", () => {
	it("waits errorCooldownMs before dispatching the failing agent again, then resumes", async () => {
		const tc = makeTeamConfig(["agent-a"]);
		const { repo } = makeMockMailbox({ "agent-a": ["task"] });
		repo.markRead.mockImplementation(async () => {});
		const ac = new AbortController();
		const startedAt: number[] = [];
		const t0 = Date.now();
		mockRunAgent.mockImplementation(
			async (
				_id: string,
				_msgs: unknown,
				ctx: { onMessage?: (m: unknown) => Promise<void> },
			) => {
				startedAt.push(Date.now() - t0);
				await ctx.onMessage?.({
					role: "assistant",
					content: [],
					api: "anthropic-messages",
					provider: "anthropic",
					model: "m",
					usage: {
						input: 0,
						output: 0,
						cacheRead: 0,
						cacheWrite: 0,
						totalTokens: 0,
						cost: {
							input: 0,
							output: 0,
							cacheRead: 0,
							cacheWrite: 0,
							total: 0,
						},
					},
					stopReason: "error",
					errorMessage: "402 in-flight budget",
					timestamp: Date.now(),
				});
				if (startedAt.length >= 2) ac.abort();
			},
		);
		await runOrchestrationLoop(
			buildConfig(tc, repo, {
				waitForMail: () => new Promise<void>((r) => setTimeout(r, 5)),
				errorCooldownMs: () => 150,
			}),
			ac.signal,
		);
		expect(startedAt.length).toBe(2);
		// Mail was waiting the whole time (5 ms ticks); the second dispatch still
		// waited for the cooldown.
		expect(startedAt[1] - startedAt[0]).toBeGreaterThanOrEqual(140);
	});

	it("continues the turn a model error interrupted only when its cooldown ends (ADR-0047)", async () => {
		const tc = makeTeamConfig(["agent-a"]);
		const { repo } = makeMockMailbox({ "agent-a": ["task"] });
		const base = mailboxTurnRecords(repo);
		let interruptedTurn: number | null = null;
		const continuation = {
			turnNumber: 2,
			mail: [],
			continuation: {
				continues: 1,
				endedBy: { kind: "model-error" as const, detail: "m: overloaded" },
				interruptions: 1,
			},
		};
		const turnRecords = {
			...base,
			interrupted: vi.fn(async () => interruptedTurn),
			continueTurn: vi.fn(async () => {
				interruptedTurn = null;
				return { turn: continuation };
			}),
		};
		const ac = new AbortController();
		const started: Array<{ at: number; turn: unknown }> = [];
		const t0 = Date.now();
		mockRunAgent.mockImplementation(
			async (
				_id: string,
				turn: unknown,
				ctx: { onMessage?: (m: unknown) => Promise<void> },
			) => {
				started.push({ at: Date.now() - t0, turn });
				if (started.length === 1) {
					await ctx.onMessage?.({
						role: "assistant",
						content: [],
						stopReason: "error",
						errorMessage: "overloaded",
						timestamp: Date.now(),
					});
					// The runner closes such a turn as interrupted (turn-stop.ts).
					interruptedTurn = 1;
				} else ac.abort();
			},
		);
		await runOrchestrationLoop(
			buildConfig(tc, repo, {
				turnRecords,
				waitForMail: () => new Promise<void>((r) => setTimeout(r, 5)),
				errorCooldownMs: () => 150,
			}),
			ac.signal,
		);
		expect(started).toHaveLength(2);
		expect(started[1]?.turn).toBe(continuation);
		expect(
			(started[1]?.at ?? 0) - (started[0]?.at ?? 0),
		).toBeGreaterThanOrEqual(140);
	});
});

// ---------------------------------------------------------------------------
// Characterization tests written before decomposing runOrchestrationLoop
// (code-quality plan, step 2).
// ---------------------------------------------------------------------------

describe("waitForBudget holds dispatch until the budget gate opens", () => {
	it("starts the agent only after waitForBudget resolves", async () => {
		const tc = makeTeamConfig(["agent-a"]);
		const { repo } = makeMockMailbox({ "agent-a": ["task"] });
		let gateOpenedAt = 0;
		let startedAt = 0;
		mockRunAgent.mockImplementation(
			makeMockRunner({
				durationMs: 5,
				onStart: () => {
					startedAt = Date.now();
				},
			}),
		);
		await runOrchestrationLoop(
			buildConfig(tc, repo, {
				waitForBudget: () =>
					new Promise<void>((resolve) =>
						setTimeout(() => {
							gateOpenedAt = Date.now();
							resolve();
						}, 40),
					),
			}),
		);
		expect(gateOpenedAt).toBeGreaterThan(0);
		expect(startedAt).toBeGreaterThanOrEqual(gateOpenedAt);
	});
});

describe("CLI mode with nothing to dispatch", () => {
	it("returns without running any agent", async () => {
		const tc = makeTeamConfig(["agent-a", "agent-b"]);
		const { repo } = makeMockMailbox({});
		await runOrchestrationLoop(buildConfig(tc, repo));
		expect(mockRunAgent).not.toHaveBeenCalled();
	});
});

describe("teardownOnExit", () => {
	it("tears the workspace down when set, and leaves it when not", async () => {
		const tc = makeTeamConfig(["agent-a"]);
		mockRunAgent.mockImplementation(makeMockRunner({ durationMs: 1 }));

		const kept = buildConfig(tc, makeMockMailbox({ "agent-a": ["t"] }).repo);
		await runOrchestrationLoop(kept);
		expect(
			(
				kept.workspaceManager as unknown as {
					teardown: ReturnType<typeof vi.fn>;
				}
			).teardown,
		).not.toHaveBeenCalled();

		const torn = buildConfig(tc, makeMockMailbox({ "agent-a": ["t"] }).repo, {
			teardownOnExit: true,
		});
		await runOrchestrationLoop(torn);
		expect(
			(
				torn.workspaceManager as unknown as {
					teardown: ReturnType<typeof vi.fn>;
				}
			).teardown,
		).toHaveBeenCalledTimes(1);
	});
});

// ---------------------------------------------------------------------------
// ADR-0047: a turn starts with its mail in one write
// ---------------------------------------------------------------------------

describe("dispatch through the turn records (ADR-0047)", () => {
	it("starts the turn the dispatch reserved, and never marks mail read itself", async () => {
		const tc = makeTeamConfig(["agent-a"]);
		const { repo } = makeMockMailbox({ "agent-a": ["task"] });
		const mail = await repo.listUnread("agent-a");
		let taken = false;
		const turnRecords = {
			dispatch: vi.fn(async () => {
				if (taken) return null;
				taken = true;
				repo.hasUnread.mockImplementation(async () => false);
				return { turnNumber: 42, mail };
			}),
			interrupted: vi.fn(async () => null),
			continueTurn: vi.fn(async () => null),
		};
		const turns: unknown[] = [];
		mockRunAgent.mockImplementation(async (_id: string, turn: unknown) => {
			turns.push(turn);
		});
		await runOrchestrationLoop(buildConfig(tc, repo, { turnRecords }));
		expect(turnRecords.dispatch).toHaveBeenCalledWith("agent-a");
		expect(turns).toEqual([{ turnNumber: 42, mail }]);
		expect(repo.markRead).not.toHaveBeenCalled();
	});

	it("starts nothing when the dispatch finds the mail already taken", async () => {
		const tc = makeTeamConfig(["agent-a"]);
		const { repo } = makeMockMailbox({ "agent-a": ["task"] });
		const turnRecords = {
			dispatch: vi.fn(async () => {
				repo.hasUnread.mockImplementation(async () => false);
				return null;
			}),
			interrupted: vi.fn(async () => null),
			continueTurn: vi.fn(async () => null),
		};
		await runOrchestrationLoop(buildConfig(tc, repo, { turnRecords }));
		expect(turnRecords.dispatch).toHaveBeenCalled();
		expect(mockRunAgent).not.toHaveBeenCalled();
	});
});

describe("turn.no-silent-loss: continuing an interrupted turn (ADR-0047)", () => {
	/** Turn records over the mock mailbox with one interrupted turn of agent-a. */
	function withInterrupted(
		repo: ReturnType<typeof makeMockMailbox>["repo"],
		result: "continued" | "failed",
	) {
		const base = mailboxTurnRecords(repo);
		let pending = true;
		const continuation = {
			turnNumber: 8,
			mail: [],
			continuation: {
				continues: 7,
				endedBy: { kind: "crash" as const },
				interruptions: 1,
			},
		};
		return {
			...base,
			interrupted: vi.fn(async (agentId: string) =>
				pending && agentId === "agent-a" ? 7 : null,
			),
			continueTurn: vi.fn(async () => {
				pending = false;
				return result === "continued"
					? { turn: continuation }
					: {
							failed: {
								turnNumber: 7,
								consumedMail: ["x1"],
								endedBy: {
									kind: "third-interruption" as const,
									detail: "crash",
								},
							},
						};
			}),
			continuation,
		};
	}

	it("closes crashed turns before the first dispatch, then continues before new mail", async () => {
		const tc = makeTeamConfig(["agent-a"]);
		const { repo } = makeMockMailbox({ "agent-a": ["new mail"] });
		const turnRecords = withInterrupted(repo, "continued");
		const order: string[] = [];
		const statsCollector = {
			closeCrashed: vi.fn(async () => {
				order.push("closeCrashed");
				return 1;
			}),
		};
		const turns: Array<{ turnNumber: number }> = [];
		mockRunAgent.mockImplementation(
			async (_id: string, turn: { turnNumber: number }) => {
				order.push(`run ${turn.turnNumber}`);
				turns.push(turn);
			},
		);
		await runOrchestrationLoop(
			buildConfig(tc, repo, {
				turnRecords,
				statsCollector: statsCollector as never,
			}),
		);
		expect(order[0]).toBe("closeCrashed");
		// The continuation first; the new mail waits for the next turn.
		expect(turns[0]).toBe(turnRecords.continuation);
		expect(turns[1]?.turnNumber).toBe(1);
	});

	it("does not continue a paused agent", async () => {
		const tc = makeTeamConfig(["agent-a"]);
		const { repo } = makeMockMailbox({});
		const turnRecords = withInterrupted(repo, "continued");
		await runOrchestrationLoop(
			buildConfig(tc, repo, {
				turnRecords,
				inactiveAgents: async () => new Set(["agent-a"]),
			}),
		);
		expect(turnRecords.continueTurn).not.toHaveBeenCalled();
		expect(mockRunAgent).not.toHaveBeenCalled();
	});

	it("alerts at the third interruption and starts the agent's new mail", async () => {
		const tc = makeTeamConfig(["agent-a"]);
		const { repo } = makeMockMailbox({ "agent-a": ["new mail"] });
		const turnRecords = withInterrupted(repo, "failed");
		const anomalyRecorder = makeMockAnomalyRecorder();
		const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		const turns: Array<{ turnNumber: number }> = [];
		mockRunAgent.mockImplementation(
			async (_id: string, turn: { turnNumber: number }) => {
				turns.push(turn);
			},
		);
		await runOrchestrationLoop(
			buildConfig(tc, repo, { turnRecords, anomalyRecorder }),
		);
		errSpy.mockRestore();
		expect(anomalyRecorder.record).toHaveBeenCalledWith(
			expect.objectContaining({
				category: "agent-crash",
				severity: "hard",
				agentId: "agent-a",
				message: expect.stringContaining("x1"),
			}),
		);
		expect(turns).toHaveLength(1);
		expect(turns[0]).toMatchObject({ turnNumber: 1 });
		expect(turns[0]).not.toHaveProperty("continuation");
	});
});
