/**
 * fly-machines.ts — provisionMission()/provisionLocal() config-payload shape
 * (ADR-0021).
 *
 * Pins the post-migration target behavior: machine creation carries no
 * team-config payload of any kind (no TEAM_CONFIG/TEAM_CONFIG_YAML env var,
 * no teamConfigName parameter) — the daemon reads its structured config
 * directly from `missions` at boot via MISSION_ID. This is new coverage:
 * fly-machines.ts had zero prior tests. No real Fly API calls — global fetch
 * is mocked.
 */

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	listVolumes,
	machineExists,
	provisionLocal,
	provisionMission,
	volumeExists,
} from "../src/fly-machines.js";

describe("provisionMission (ADR-0021: no config payload)", () => {
	const ORIGINAL_ENV = { ...process.env };
	let fetchMock: ReturnType<typeof vi.fn>;

	beforeEach(() => {
		process.env.FLY_MISSIONS_APP_NAME = "magi-missions-test";
		process.env.FLY_API_TOKEN_MACHINES = "test-token";
		process.env.MONGODB_URI = "mongodb://test";
		process.env.ANTHROPIC_API_KEY = "test-anthropic-key";

		fetchMock = vi.fn(async (url: string) => {
			if (url.includes("/volumes")) {
				return new Response(JSON.stringify({ id: "vol_123" }), {
					status: 200,
				});
			}
			if (url.includes("/machines")) {
				return new Response(
					JSON.stringify({ id: "machine_abc", private_ip: "fdaa::1" }),
					{ status: 200 },
				);
			}
			throw new Error(`Unexpected fetch: ${url}`);
		});
		vi.stubGlobal("fetch", fetchMock);
	});

	afterEach(() => {
		process.env = { ...ORIGINAL_ENV };
		vi.unstubAllGlobals();
	});

	it("creates a volume then a machine, returning the handle", async () => {
		const handle = await provisionMission("mission-1");
		expect(handle).toEqual({
			machineId: "machine_abc",
			privateIp: "fdaa::1",
			volumeId: "vol_123",
		});
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("skips volume creation when existingVolumeId is provided", async () => {
		const handle = await provisionMission("mission-1", {
			existingVolumeId: "vol_existing",
		});
		expect(handle.volumeId).toBe("vol_existing");
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock.mock.calls[0][0]).toContain("/machines");
	});

	it("requests a 30-day snapshot retention on a new volume (Fly's default is 5)", async () => {
		await provisionMission("mission-1");
		const volumeCall = fetchMock.mock.calls.find((c) =>
			(c[0] as string).includes("/volumes"),
		);
		const body = JSON.parse((volumeCall?.[1] as RequestInit).body as string);
		expect(body.snapshot_retention).toBe(30);
	});

	it("machine env carries MISSION_ID but no team-config payload of any kind", async () => {
		await provisionMission("mission-1");

		const machineCall = fetchMock.mock.calls.find((c) =>
			(c[0] as string).includes("/machines"),
		);
		expect(machineCall).toBeDefined();
		const body = JSON.parse((machineCall?.[1] as RequestInit).body as string);
		const env = body.config.env as Record<string, string>;

		expect(env.MISSION_ID).toBe("mission-1");
		expect(env).not.toHaveProperty("TEAM_CONFIG");
		expect(env).not.toHaveProperty("TEAM_CONFIG_YAML");
		expect(body).not.toHaveProperty("teamConfigName");
		// No env key holds a serialized team-config payload.
		for (const [key, value] of Object.entries(env)) {
			expect(key.toLowerCase()).not.toContain("teamfiles");
			expect(typeof value).toBe("string");
		}
	});

	it("machine env includes runtime secrets and the monitor/tool ports", async () => {
		await provisionMission("mission-1");
		const machineCall = fetchMock.mock.calls.find((c) =>
			(c[0] as string).includes("/machines"),
		);
		const body = JSON.parse((machineCall?.[1] as RequestInit).body as string);
		const env = body.config.env as Record<string, string>;

		expect(env.MONITOR_PORT).toBe("4000");
		expect(env.TOOL_PORT).toBe("4001");
		expect(env.ANTHROPIC_API_KEY).toBe("test-anthropic-key");
		expect(env.MONGODB_URI).toBe("mongodb://test");
	});

	it("defaults guest memory/cpu to 1024 MB / 1 cpu when unset (issue #25)", async () => {
		await provisionMission("mission-1");
		const machineCall = fetchMock.mock.calls.find((c) =>
			(c[0] as string).includes("/machines"),
		);
		const body = JSON.parse((machineCall?.[1] as RequestInit).body as string);
		expect(body.config.guest).toEqual({
			cpu_kind: "shared",
			cpus: 1,
			memory_mb: 1024,
		});
	});

	it("uses opts.memoryMb/opts.cpus for the guest config when provided (issue #25)", async () => {
		await provisionMission("mission-1", { memoryMb: 2048, cpus: 2 });
		const machineCall = fetchMock.mock.calls.find((c) =>
			(c[0] as string).includes("/machines"),
		);
		const body = JSON.parse((machineCall?.[1] as RequestInit).body as string);
		expect(body.config.guest).toEqual({
			cpu_kind: "shared",
			cpus: 2,
			memory_mb: 2048,
		});
	});
});

describe("provisionLocal (ADR-0021: no team.yaml written)", () => {
	let localDir: string;
	const ORIGINAL_ENV = { ...process.env };

	beforeEach(() => {
		localDir = mkdtempSync(join(tmpdir(), "magi-local-provision-test-"));
		process.env.LOCAL_MISSIONS_DIR = localDir;
	});

	afterEach(() => {
		rmSync(localDir, { recursive: true, force: true });
		process.env = { ...ORIGINAL_ENV };
	});

	it("writes teamFiles to disk but no config/team.yaml file", () => {
		const handle = provisionLocal("mission-local-1", {
			teamFiles: [{ path: "skills/foo/SKILL.md", content: "# Foo" }],
		});

		expect(handle.privateIp).toBe("127.0.0.1");
		const missionDir = join(localDir, "mission-local-1");
		const written = readFileSync(
			join(missionDir, "team", "skills", "foo", "SKILL.md"),
			"utf-8",
		);
		expect(written).toBe("# Foo");

		expect(() =>
			readFileSync(join(missionDir, "team.yaml"), "utf-8"),
		).toThrow();
	});

	it("works with no teamFiles at all", () => {
		const handle = provisionLocal("mission-local-2", {});
		expect(handle.machineId).toBe("local-mission-local-2");
	});
});

describe("flyFetch resilience (FLY6)", () => {
	const ORIGINAL_ENV = { ...process.env };
	beforeEach(() => {
		process.env.FLY_MISSIONS_APP_NAME = "magi-missions-test";
		process.env.FLY_API_TOKEN_MACHINES = "test-token";
	});
	afterEach(() => {
		process.env = { ...ORIGINAL_ENV };
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it("retries a GET that gets 429 then succeeds", async () => {
		vi.useFakeTimers();
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(new Response("slow down", { status: 429 }))
			.mockResolvedValueOnce(
				new Response(JSON.stringify({ id: "vol_1" }), { status: 200 }),
			);
		vi.stubGlobal("fetch", fetchMock);
		const p = volumeExists("vol_1");
		await vi.advanceTimersByTimeAsync(1_500);
		expect(await p).toBe(true);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("does not retry a POST on a 5xx (it may have been applied)", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValue(new Response("boom", { status: 502 }));
		vi.stubGlobal("fetch", fetchMock);
		await expect(provisionMission("mission-x")).rejects.toThrow();
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("sends a bounded request: every call carries an AbortSignal", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValue(
				new Response(JSON.stringify({ id: "v" }), { status: 200 }),
			);
		vi.stubGlobal("fetch", fetchMock);
		await volumeExists("v");
		const init = fetchMock.mock.calls[0][1] as RequestInit;
		expect(init.signal).toBeInstanceOf(AbortSignal);
	});

	it("machineExists: a destroyed machine Fly still answers for is gone; a lookup failure throws", async () => {
		const answer = (status: number, body: unknown) =>
			vi.stubGlobal(
				"fetch",
				vi
					.fn()
					.mockResolvedValue(new Response(JSON.stringify(body), { status })),
			);
		answer(200, { id: "m", state: "destroyed" });
		expect(await machineExists("m")).toBe(false);
		answer(200, { id: "m", state: "destroying" });
		expect(await machineExists("m")).toBe(false);
		answer(200, { id: "m", state: "stopped" });
		expect(await machineExists("m")).toBe(true);
		answer(404, { error: "not found" });
		expect(await machineExists("m")).toBe(false);
		answer(403, { error: "forbidden" });
		await expect(machineExists("m")).rejects.toThrow(/look up machine m: 403/);
	});

	it("volumeExists: a volume Fly still answers for while destroying it is gone", async () => {
		const answer = (status: number, body: unknown) =>
			vi.stubGlobal(
				"fetch",
				vi
					.fn()
					.mockResolvedValue(new Response(JSON.stringify(body), { status })),
			);
		answer(200, {
			id: "v",
			name: "household_economist",
			state: "pending_destroy",
		});
		expect(await volumeExists("v")).toBe(false);
		answer(200, { id: "v", state: "destroyed" });
		expect(await volumeExists("v")).toBe(false);
		answer(200, { id: "v", state: "created" });
		expect(await volumeExists("v")).toBe(true);
		answer(404, { error: "not found" });
		expect(await volumeExists("v")).toBe(false);
	});

	it("listVolumes leaves out volumes being destroyed, so one mission's name matches one volume", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue(
				new Response(
					JSON.stringify([
						{
							id: "vol_old",
							name: "household_economist",
							state: "pending_destroy",
						},
						{ id: "vol_new", name: "household_economist", state: "created" },
					]),
					{ status: 200 },
				),
			),
		);
		expect((await listVolumes()).map((v) => v.id)).toEqual(["vol_new"]);
	});
});
