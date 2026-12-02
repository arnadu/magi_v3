/**
 * Scheduler delivery — the machine wake-up branch. scheduler.unit.test.ts
 * never sets `machineId`, so this is the only place the branch runs: Fly's
 * state lookup and the lifecycle layer are mocked, Mongo is the shared fake.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { getMachineState } from "../src/fly-machines.js";
import { wakeTracked } from "../src/machine-lifecycle.js";
import { deliver } from "../src/scheduler.js";
import { fakeDb } from "./support/fake-db.js";

vi.mock("../src/fly-machines.js", () => ({ getMachineState: vi.fn() }));
vi.mock("../src/machine-lifecycle.js", () => ({ wakeTracked: vi.fn() }));
vi.mock("../src/resource-upgrade.js", () => ({
	createUpgradeSweeper: vi.fn(),
}));

const state = vi.mocked(getMachineState);
const wake = vi.mocked(wakeTracked);

const due = new Date(Date.now() - 60_000);

function scenario(mission: Record<string, unknown>) {
	return fakeDb({
		missions: [
			{
				missionId: "m1",
				userId: "u1",
				machineId: "mach-old",
				volumeId: "vol-1",
				mission: { memoryMb: 2048 },
				...mission,
			},
		],
		scheduled_messages: [
			{
				_id: "s1",
				missionId: "m1",
				to: ["lead"],
				subject: "brief",
				body: "go",
				deliverAt: due,
				status: "pending",
			},
		],
	});
}

beforeEach(() => {
	vi.resetAllMocks();
	wake.mockResolvedValue({ reprovisioned: false, machineId: "mach-old" });
});

describe("deliver — waking the mission's machine", () => {
	it("leaves a started machine alone and delivers", async () => {
		state.mockResolvedValue("started");
		const { db, data } = scenario({});
		await deliver(db);
		expect(wake).not.toHaveBeenCalled();
		expect(data.mailbox).toHaveLength(1);
		expect(data.scheduled_messages[0].status).toBe("delivered");
	});

	it("wakes a stopped machine through wakeTracked with the volume, so a gone machine is re-provisioned", async () => {
		state.mockResolvedValue("stopped");
		const { db, data } = scenario({});
		await deliver(db);
		expect(wake).toHaveBeenCalledWith(db, {
			missionId: "m1",
			machineId: "mach-old",
			volumeId: "vol-1",
			mission: { memoryMb: 2048 },
		});
		expect(data.mailbox).toHaveLength(1);
	});

	it("treats a machine Fly no longer knows (state lookup throws) as needing a wake, not as a delivery failure", async () => {
		state.mockRejectedValue(new Error("404"));
		wake.mockResolvedValue({ reprovisioned: true, machineId: "mach-new" });
		const { db, data } = scenario({});
		await deliver(db);
		expect(wake).toHaveBeenCalledTimes(1);
		expect(data.mailbox).toHaveLength(1);
		expect(data.scheduled_messages[0].status).toBe("delivered");
	});

	it("does not wake during a resize (the re-created machine reads the mailbox on boot)", async () => {
		state.mockResolvedValue("stopped");
		const { db, data } = scenario({ resize: { claimedAt: new Date() } });
		await deliver(db);
		expect(wake).not.toHaveBeenCalled();
		expect(data.mailbox).toHaveLength(1);
	});

	it("counts a failed wake as a delivery attempt and reopens the message", async () => {
		state.mockResolvedValue("stopped");
		wake.mockRejectedValue(new Error("Volume vol-1 does not exist on Fly"));
		const { db, data } = scenario({});
		await deliver(db);
		expect(data.mailbox ?? []).toHaveLength(0);
		expect(data.scheduled_messages[0]).toMatchObject({
			status: "pending",
			deliveryAttempts: 1,
		});
	});
});

describe("deliver — a delivery that hangs", () => {
	it("counts as a failed attempt after its time limit, and the entry is retried, not lost", async () => {
		state.mockReturnValue(new Promise(() => {})); // Fly never answers
		const { db, data } = scenario({});
		await deliver(db, { deliveryTimeoutMs: 20 });
		const doc = data.scheduled_messages[0];
		expect(doc.status).toBe("pending");
		expect(doc.deliveryAttempts).toBe(1);
		expect(data.mailbox ?? []).toHaveLength(0);
	});

	it("never delivers twice when the hung wake answers after the retry took over", async () => {
		let answerLate: (v: string) => void = () => {};
		state.mockReturnValueOnce(new Promise((r) => (answerLate = r)));
		state.mockResolvedValue("started");
		const { db, data } = scenario({});
		await deliver(db, { deliveryTimeoutMs: 20 });
		expect(data.scheduled_messages[0]).toMatchObject({
			status: "pending",
			deliveryAttempts: 1,
		});
		data.scheduled_messages[0].deliverAt = due; // the retry is due now
		await deliver(db, { deliveryTimeoutMs: 1_000 });
		expect(data.mailbox ?? []).toHaveLength(1);
		answerLate("started"); // the abandoned attempt finally hears from Fly
		await new Promise((r) => setTimeout(r, 20));
		expect(data.mailbox ?? []).toHaveLength(1);
		expect(data.scheduled_messages[0].status).toBe("delivered");
	});

	it("never flags a job twice when the hung wake answers after the retry took over", async () => {
		let answerLate: (v: string) => void = () => {};
		state.mockReturnValueOnce(new Promise((r) => (answerLate = r)));
		state.mockResolvedValue("started");
		const { db, data } = scenario({});
		Object.assign(data.scheduled_messages[0], {
			kind: "job",
			label: "nightly",
		});
		await deliver(db, { deliveryTimeoutMs: 20 });
		data.scheduled_messages[0].deliverAt = due;
		await deliver(db, { deliveryTimeoutMs: 1_000 });
		const fire = data.scheduled_messages[0].pendingFire;
		expect(fire).toBeDefined();
		delete data.scheduled_messages[0].pendingFire; // the daemon claims the fire
		answerLate("started");
		await new Promise((r) => setTimeout(r, 20));
		expect(data.scheduled_messages[0].pendingFire).toBeUndefined();
	});

	it("reports a tick that is still running past the stall limit, once", async () => {
		let release: () => void = () => {};
		state.mockReturnValue(new Promise((r) => (release = () => r("started"))));
		const { db } = scenario({});
		const stalls: number[] = [];
		let clock = 0;
		const opts = {
			onStall: (ms: number) => stalls.push(ms),
			now: () => clock,
			deliveryTimeoutMs: 60_000,
		};
		const first = deliver(db, opts);
		clock = 6 * 60_000;
		await deliver(db, opts); // skipped: the first is still running
		await deliver(db, opts);
		expect(stalls).toEqual([6 * 60_000]);
		release();
		await first;
	});
});

describe("mission.suspend-holds: deliver leaves a suspended mission alone", () => {
	it("neither wakes it nor delivers to it, and does not count the hold as a failed delivery", async () => {
		state.mockResolvedValue("stopped");
		const { db, data } = scenario({ status: "suspended" });
		await deliver(db);
		expect(wake).not.toHaveBeenCalled();
		expect(data.mailbox ?? []).toHaveLength(0);
		const s = data.scheduled_messages[0];
		expect(s.status).toBe("pending");
		expect(s.deliveryAttempts ?? 0).toBe(0);
	});

	it("holds a mission being resumed too, so its backlog waits until it runs", async () => {
		state.mockResolvedValue("stopped");
		const { db, data } = scenario({ status: "provisioning" });
		await deliver(db);
		expect(wake).not.toHaveBeenCalled();
		expect(data.scheduled_messages[0].status).toBe("pending");
	});

	it("delivers a held schedule once after the resume, then re-arms it on its cron", async () => {
		state.mockResolvedValue("started");
		const { db, data } = scenario({ status: "suspended" });
		data.scheduled_messages[0].cron = "0 * * * *";
		data.scheduled_messages[0].deliverAt = new Date(
			Date.now() - 10 * 3_600_000,
		);
		await deliver(db);
		expect(data.mailbox ?? []).toHaveLength(0);
		data.missions[0].status = "running";
		await deliver(db);
		expect(data.mailbox).toHaveLength(1);
		expect(data.scheduled_messages[0].status).toBe("pending");
		expect(data.scheduled_messages[0].deliverAt.getTime()).toBeGreaterThan(
			Date.now(),
		);
	});
});
