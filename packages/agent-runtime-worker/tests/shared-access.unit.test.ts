/**
 * The boot step that puts the team's access to shared/ right through
 * magi-admin (ADR-0044, F-088). The helper itself is tested in
 * tests/magi_admin; here, what the daemon does with its answer.
 */

import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MissionAnomaly } from "@magi/agent-config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	type ConvertResult,
	conversionRecord,
	convertSharedAccess,
	type RunMagiAdmin,
} from "../src/shared-access.js";

let daemonDir: string;
beforeEach(() => {
	daemonDir = mkdtempSync(join(tmpdir(), "shared-access-"));
});

const clean: ConvertResult = {
	directories: 4,
	files: 9,
	granted: 3,
	requestsClosed: 1,
	skipped: 0,
	problems: [],
};

function recorder() {
	const anomalies: Array<Omit<MissionAnomaly, "createdAt">> = [];
	return {
		anomalies,
		anomalyRecorder: {
			record: async (a: Omit<MissionAnomaly, "createdAt">) => {
				anomalies.push(a);
			},
		},
	};
}

describe("convertSharedAccess", () => {
	it("does nothing off Fly, where there is no helper", async () => {
		const run = vi.fn<RunMagiAdmin>();
		const { anomalyRecorder, anomalies } = recorder();
		const r = await convertSharedAccess({
			missionId: "m1",
			daemonDir,
			onFly: false,
			anomalyRecorder,
			run,
		});
		expect(r).toBeNull();
		expect(run).not.toHaveBeenCalled();
		expect(anomalies).toEqual([]);
	});

	it("converts the mission's own folder and records nothing when all is well", async () => {
		const run = vi.fn<RunMagiAdmin>().mockResolvedValue(clean);
		const { anomalyRecorder, anomalies } = recorder();
		vi.spyOn(console, "log").mockImplementation(() => {});
		const r = await convertSharedAccess({
			missionId: "m1",
			daemonDir,
			onFly: true,
			anomalyRecorder,
			run,
		});
		expect(run).toHaveBeenCalledWith("convert", "m1");
		expect(r).toEqual(clean);
		expect(anomalies).toEqual([]);
	});

	it("names what it left as it is, as a soft anomaly", async () => {
		const problems = Array.from({ length: 12 }, (_, i) => ({
			path: `reports/l${i}`,
			problem: "a symbolic link: not followed",
		}));
		const run = vi
			.fn<RunMagiAdmin>()
			.mockResolvedValue({ ...clean, skipped: 12, problems });
		const { anomalyRecorder, anomalies } = recorder();
		vi.spyOn(console, "log").mockImplementation(() => {});
		await convertSharedAccess({
			missionId: "m1",
			daemonDir,
			onFly: true,
			anomalyRecorder,
			run,
		});
		expect(anomalies).toHaveLength(1);
		expect(anomalies[0]).toMatchObject({
			category: "shared-access",
			severity: "soft",
		});
		expect(anomalies[0].message).toContain("reports/l0: a symbolic link");
		expect(anomalies[0].message).toContain("(and 2 more)");
	});

	it("reports a failure as a hard anomaly and lets the boot go on", async () => {
		const run = vi
			.fn<RunMagiAdmin>()
			.mockRejectedValue(new Error("sudo: a password is required"));
		const { anomalyRecorder, anomalies } = recorder();
		vi.spyOn(console, "error").mockImplementation(() => {});
		const r = await convertSharedAccess({
			missionId: "m1",
			daemonDir,
			onFly: true,
			anomalyRecorder,
			run,
		});
		expect(r).toBeNull();
		expect(anomalies).toHaveLength(1);
		expect(anomalies[0]).toMatchObject({
			category: "shared-access",
			severity: "hard",
		});
		expect(anomalies[0].message).toContain("sudo: a password is required");
	});

	it("converts once, records it, and only reports at later boots", async () => {
		const run = vi.fn<RunMagiAdmin>().mockResolvedValue(clean);
		const { anomalyRecorder } = recorder();
		vi.spyOn(console, "log").mockImplementation(() => {});
		const deps = {
			missionId: "m1",
			daemonDir,
			onFly: true,
			anomalyRecorder,
			run,
		};
		await convertSharedAccess(deps);
		expect(
			JSON.parse(readFileSync(conversionRecord(daemonDir, "m1"), "utf8")),
		).toMatchObject({
			granted: 3,
			requestsClosed: 1,
		});
		await convertSharedAccess(deps);
		expect(run.mock.calls.map((c) => c[0])).toEqual(["convert", "report"]);
	});

	it("does not record a conversion that failed, so the next boot converts", async () => {
		const run = vi.fn<RunMagiAdmin>().mockRejectedValue(new Error("boom"));
		const { anomalyRecorder } = recorder();
		vi.spyOn(console, "error").mockImplementation(() => {});
		await convertSharedAccess({
			missionId: "m1",
			daemonDir,
			onFly: true,
			anomalyRecorder,
			run,
		});
		expect(existsSync(conversionRecord(daemonDir, "m1"))).toBe(false);
	});
});
