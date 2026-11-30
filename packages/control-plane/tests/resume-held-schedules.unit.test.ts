/** What a suspended mission held, for the resume's report (mission.suspend-holds). */
import { describe, expect, it, vi } from "vitest";
import {
	describeHeld,
	heldSchedules,
} from "../src/mission-lifecycle-actions.js";
import { fakeDb } from "./support/fake-db.js";

vi.mock("../src/fly-machines.js", () => ({ getMachineState: vi.fn() }));
vi.mock("../src/machine-lifecycle.js", () => ({ wakeTracked: vi.fn() }));
vi.mock("../src/resource-upgrade.js", () => ({
	createUpgradeSweeper: vi.fn(),
}));

const now = new Date("2026-12-10T18:30:00Z");
const entry = (label: string, cron: string | undefined, deliverAt: string) => ({
	_id: label,
	missionId: "m1",
	label,
	subject: label,
	to: ["a"],
	body: "",
	status: "pending",
	deliverAt: new Date(deliverAt),
	...(cron ? { cron } : {}),
});

describe("heldSchedules", () => {
	it("counts every occurrence that fell due while suspended, and a one-off as one", async () => {
		const { db } = fakeDb({
			scheduled_messages: [
				entry("alert-triage", "0 * * * *", "2026-12-10T08:00:00Z"),
				entry("daily-brief", "0 23 * * *", "2026-11-30T23:00:00Z"),
				entry("reminder", undefined, "2026-12-01T09:00:00Z"),
				entry("not-yet", "0 * * * *", "2026-12-10T19:00:00Z"),
				{
					...entry("other", "0 * * * *", "2026-12-10T08:00:00Z"),
					missionId: "m2",
				},
			],
		});
		const held = await heldSchedules(db, "m1", now);
		expect(held).toEqual([
			{ label: "alert-triage", missed: 11 },
			{ label: "daily-brief", missed: 10 },
			{ label: "reminder", missed: 1 },
		]);
		expect(describeHeld(held)).toBe(
			"While suspended, 3 schedule(s) fell due: alert-triage (11 occurrences), daily-brief (10 occurrences), reminder (1 occurrence). Each runs once now, then on its usual times.",
		);
		expect(describeHeld([])).toBe("");
	});
});
