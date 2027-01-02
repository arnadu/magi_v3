/**
 * The control copilot takes its turns as a mission agent does (ADR-0047): an
 * interrupted turn is continued before new mail, a chain at its third
 * interruption is failed and the operator told, a turn that ends interrupted
 * backs off before its continuation, and over the spend cap an interrupted
 * turn waits.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/copilot-spend.js", () => ({
	checkCopilotSpendCap: vi.fn(async () => null),
}));
vi.mock("../src/copilot-turn.js", () => ({
	runCopilotTurn: vi.fn(async () => {}),
}));
vi.mock("../src/usage-queries.js", () => ({
	lifetimeUsage: vi.fn(async () => null),
}));

import { type TurnStep, takeTurn } from "../src/copilot-daemon.js";
import { checkCopilotSpendCap } from "../src/copilot-spend.js";
import { runCopilotTurn } from "../src/copilot-turn.js";

const turn = (n: number, continues?: number) => ({
	turnNumber: n,
	mail: [],
	...(continues !== undefined
		? {
				continuation: {
					continues,
					endedBy: { kind: "model-error" as const, detail: "429" },
					interruptions: 1,
				},
			}
		: {}),
});

function step(records: Partial<TurnStep["turnRecords"]>) {
	const events: [string, unknown][] = [];
	const markRead = vi.fn(async () => {});
	const s: TurnStep = {
		db: {} as never,
		missionId: "copilot-u1",
		agentId: "copilot",
		mailboxRepo: { listUnread: async () => [], markRead } as never,
		turnRecords: {
			dispatch: vi.fn(async () => turn(8)),
			interrupted: vi.fn(async () => null),
			continueTurn: vi.fn(async () => null),
			...records,
		},
		turnDeps: {} as never,
		pushEvent: (type, data) => void events.push([type, data]),
		signal: new AbortController().signal,
		busyRef: { current: false },
		failedTurns: 0,
	};
	return { s, events, markRead };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	vi.useRealTimers();
	vi.mocked(runCopilotTurn).mockReset();
	vi.mocked(checkCopilotSpendCap).mockReset();
});

describe("turn.no-silent-loss: copilot turns", () => {
	it("continues an interrupted turn before taking new mail", async () => {
		let left: number | null = 5;
		const { s } = step({
			interrupted: vi.fn(async () => left),
			continueTurn: vi.fn(async () => {
				left = null;
				return { turn: turn(9, 5) };
			}),
		});
		await takeTurn(s);
		expect(s.turnRecords.continueTurn).toHaveBeenCalledWith("copilot", 5);
		expect(s.turnRecords.dispatch).not.toHaveBeenCalled();
		expect(vi.mocked(runCopilotTurn).mock.calls[0][1]).toMatchObject({
			turnNumber: 9,
			continuation: { continues: 5 },
		});
		expect(s.failedTurns).toBe(0);
	});

	it("fails a chain at its third interruption, tells the operator, and takes the new mail", async () => {
		let left: number | null = 5;
		const { s, events } = step({
			interrupted: vi.fn(async () => left),
			continueTurn: vi.fn(async () => {
				left = null;
				return {
					failed: {
						turnNumber: 5,
						consumedMail: ["m1"],
						endedBy: {
							kind: "third-interruption" as const,
							detail: "thrown: boom",
						},
					},
				};
			}),
		});
		await takeTurn(s);
		expect(events[0][0]).toBe("copilot-error");
		expect(JSON.stringify(events[0][1])).toMatch(/interrupted 3 times.*m1/);
		expect(s.turnRecords.dispatch).toHaveBeenCalledOnce();
		expect(vi.mocked(runCopilotTurn).mock.calls[0][1]).toMatchObject({
			turnNumber: 8,
		});
	});

	it("backs off after a turn that ended interrupted, before its continuation", async () => {
		const { s, events } = step({ interrupted: vi.fn(async () => null) });
		vi.mocked(runCopilotTurn).mockImplementation(async () => {
			vi.mocked(s.turnRecords.interrupted).mockResolvedValue(8);
		});
		const done = takeTurn(s);
		await vi.runAllTimersAsync();
		await done;
		expect(s.failedTurns).toBe(1);
		expect(
			events.some(
				([t, d]) =>
					t === "copilot-error" &&
					/turn 8 was interrupted/.test(JSON.stringify(d)),
			),
		).toBe(true);
	});

	it("over the spend cap, an interrupted turn waits: no turn runs and no mail is dropped", async () => {
		vi.mocked(checkCopilotSpendCap).mockResolvedValue("over the cap");
		const { s, markRead } = step({ interrupted: vi.fn(async () => 5) });
		const done = takeTurn(s);
		await vi.runAllTimersAsync();
		await done;
		expect(runCopilotTurn).not.toHaveBeenCalled();
		expect(s.turnRecords.continueTurn).not.toHaveBeenCalled();
		expect(markRead).not.toHaveBeenCalled();
	});
});
