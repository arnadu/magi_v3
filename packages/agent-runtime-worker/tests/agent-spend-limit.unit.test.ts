import type { TeamConfig } from "@magi/agent-config";
import { describe, expect, it, vi } from "vitest";
import { agentSpendLimit, lifetimeCapUsd } from "../src/agent-spend-limit.js";

const config = (caps: Record<string, number | undefined>): TeamConfig =>
	({
		mission: { id: "m1", name: "t" },
		agents: Object.entries(caps).map(([id, cap]) => ({
			id,
			limits: cap === undefined ? {} : { maxLifetimeCostUsd: cap },
		})),
	}) as unknown as TeamConfig;

const snapshot = (spent: Record<string, [number, number]>) => async () =>
	Object.entries(spent).map(([agentId, [lifetimeCostUsd, turnCostUsd]]) => ({
		agentId,
		lifetimeCostUsd,
		turnCostUsd,
	}));

describe("agentSpendLimit", () => {
	it("agent.spend-limit: an agent over its lifetime cap is held, its running turn's cost included, until the cap is raised", async () => {
		let stored = config({ reviewer: 30, writer: 30, free: undefined });
		const limit = agentSpendLimit({
			missionId: "m1",
			bootConfig: config({ reviewer: 20, writer: 20, free: undefined }),
			readConfig: async () => stored,
			readSnapshot: snapshot({
				reviewer: [29, 2], // over 30 only with its running turn
				writer: [10, 0],
				free: [500, 0], // no cap set
			}),
		});
		expect([...(await limit.overLimit()).keys()]).toEqual(["reviewer"]);
		expect(await limit.refusal("reviewer")).toMatch(
			/spent \$31\.00 of its \$30 lifetime cap/,
		);
		expect(await limit.refusal("writer")).toBeNull();
		stored = config({ reviewer: 40, writer: 30, free: undefined });
		expect(await limit.refusal("reviewer")).toBeNull();
	});

	it("uses the boot-time limits when the stored config cannot be read, or there is none", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const failing = agentSpendLimit({
			missionId: "m1",
			bootConfig: config({ reviewer: 20 }),
			readConfig: async () => {
				throw new Error("down");
			},
			readSnapshot: snapshot({ reviewer: [21, 0] }),
		});
		expect(await failing.refusal("reviewer")).not.toBeNull();
		const local = agentSpendLimit({
			missionId: "m1",
			bootConfig: config({ reviewer: 20 }),
			readConfig: async () => null,
			readSnapshot: snapshot({ reviewer: [21, 0] }),
		});
		expect(await local.refusal("reviewer")).not.toBeNull();
	});

	it("holds no one when the costs cannot be read (the in-turn limit still applies)", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const limit = agentSpendLimit({
			missionId: "m1",
			bootConfig: config({ reviewer: 20 }),
			readConfig: async () => null,
			readSnapshot: async () => {
				throw new Error("down");
			},
		});
		expect((await limit.overLimit()).size).toBe(0);
	});

	it("reads the cap as a turn's limit check does", () => {
		expect(lifetimeCapUsd({ maxLifetimeCostUsd: 30 })).toBe(30);
		expect(lifetimeCapUsd({})).toBeUndefined();
		expect(lifetimeCapUsd({ maxLifetimeCostUsd: 0 })).toBeUndefined();
	});
});
