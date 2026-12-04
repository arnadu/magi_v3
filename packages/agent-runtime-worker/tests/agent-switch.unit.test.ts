/** agent-switch.ts: one switch for a pause and `active: false` (agent.pause-holds, #109). */
import type { TeamConfig } from "@magi/agent-config";
import { describe, expect, it, vi } from "vitest";
import {
	agentSwitchFor,
	inMemoryAgentSwitch,
	storedAgentSwitch,
} from "../src/agent-switch.js";
import type { MissionConfigRepository } from "../src/mission-config.js";

const config = (off: string[] = []): TeamConfig =>
	({
		mission: { id: "m1", name: "M" },
		agents: ["a", "b"].map((id) => ({
			id,
			name: id,
			role: id,
			supervisor: "user",
			systemPrompt: "p",
			initialMentalMap: "m",
			...(off.includes(id) ? { active: false } : {}),
		})),
	}) as TeamConfig;

function repo(stored: () => TeamConfig | null) {
	return {
		readTeamConfig: vi.fn(async () => stored()),
		writeAgentActive: vi.fn(async () => {}),
	} as unknown as MissionConfigRepository & {
		writeAgentActive: ReturnType<typeof vi.fn>;
	};
}

describe("storedAgentSwitch", () => {
	it("reads the stored config at every call, so a pause made elsewhere counts at once", async () => {
		let stored = config();
		const sw = storedAgentSwitch(
			repo(() => stored),
			"m1",
			config(),
		);
		expect([...(await sw.inactive())]).toEqual([]);
		stored = config(["b"]);
		expect([...(await sw.inactive())]).toEqual(["b"]);
	});

	it("uses a config the caller has just read instead of reading it again", async () => {
		const r = repo(() => config());
		const sw = storedAgentSwitch(r, "m1", config());
		expect([...(await sw.inactive(config(["a"])))]).toEqual(["a"]);
		expect(r.readTeamConfig).not.toHaveBeenCalled();
	});

	it("never rejects: a failed read falls back to the switches read at boot", async () => {
		const err = vi.spyOn(console, "error").mockImplementation(() => {});
		const r = {
			readTeamConfig: vi.fn(async () => {
				throw new Error("connection reset");
			}),
		} as unknown as MissionConfigRepository;
		const sw = storedAgentSwitch(r, "m1", config(["b"]));
		expect([...(await sw.inactive())]).toEqual(["b"]);
		expect(err.mock.calls[0]?.[0]).toMatch(/connection reset/);
		err.mockRestore();
	});

	it("writes a pause as the agent's active flag in the stored config", async () => {
		const r = repo(() => config());
		await storedAgentSwitch(r, "m1", config()).set("a", false, "operator");
		expect(r.writeAgentActive).toHaveBeenCalledWith(
			"m1",
			"a",
			false,
			"operator",
		);
	});

	it("falls back to the switches read at boot when the stored config cannot be read", async () => {
		const err = vi.spyOn(console, "error").mockImplementation(() => {});
		const sw = storedAgentSwitch(
			repo(() => null),
			"m1",
			config(["a"]),
		);
		expect([...(await sw.inactive())]).toEqual(["a"]);
		expect(err).toHaveBeenCalledWith(expect.stringContaining("unreadable"));
		err.mockRestore();
	});
});

describe("inMemoryAgentSwitch", () => {
	it("switches an agent off and on, and refuses one not on the roster", async () => {
		const sw = inMemoryAgentSwitch(["a", "b"], ["b"]);
		await sw.set("a", false, "operator");
		expect([...(await sw.inactive())].sort()).toEqual(["a", "b"]);
		await sw.set("b", true, "operator");
		expect([...(await sw.inactive())]).toEqual(["a"]);
		await expect(sw.set("z", false, "operator")).rejects.toThrow("roster");
	});
});

describe("agentSwitchFor", () => {
	it("uses the stored config when there is one, memory otherwise", async () => {
		const r = repo(() => config(["a"]));
		expect([
			...(await agentSwitchFor(config(), {
				repo: r,
				missionId: "m1",
			}).inactive()),
		]).toEqual(["a"]);
		expect([...(await agentSwitchFor(config(["b"]), null).inactive())]).toEqual(
			["b"],
		);
	});
});
