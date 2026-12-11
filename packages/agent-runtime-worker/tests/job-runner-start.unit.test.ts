/**
 * The job heartbeat's tick: a failure of the job runner is logged and the
 * next tick runs, never an unhandled rejection that would take the daemon
 * down (CR-032).
 */

import { afterEach, describe, expect, it, vi } from "vitest";

const runPendingJobs = vi.hoisted(() => vi.fn());
vi.mock("../src/job-runner.js", async (importOriginal) => ({
	...(await importOriginal<typeof import("../src/job-runner.js")>()),
	runPendingJobs,
}));
vi.mock("../src/resource-sampler.js", () => ({
	sampleDiskUsage: async () => {},
}));
vi.mock("../src/schedule-ingest.js", () => ({
	createScheduleIngestor: () => ({
		ingest: async () => {},
		claimJobFires: async () => {},
	}),
	ensureScheduleIndexes: async () => {},
}));
vi.mock("../src/linux-user.js", () => ({ buildUidToAgentId: () => new Map() }));

import { startJobRunner } from "../src/daemon-boot/job-runner-start.js";

afterEach(() => {
	vi.restoreAllMocks();
});

describe("the job heartbeat", () => {
	it("logs a failed job run instead of leaving the rejection unhandled (CR-032)", async () => {
		runPendingJobs.mockRejectedValue(new Error("EIO reading jobs/pending"));
		const errors: string[] = [];
		vi.spyOn(console, "error").mockImplementation((m: string) => {
			errors.push(m);
		});
		const unhandled = vi.fn();
		process.on("unhandledRejection", unhandled);
		const stop = startJobRunner(
			{
				sharedDir: "/nonexistent/shared",
				workdir: "/nonexistent",
				missionId: "m1",
				teamConfig: { agents: [] },
				spendLimit: { refusal: async () => null },
			} as unknown as Parameters<typeof startJobRunner>[0],
			false,
		);
		await new Promise((r) => setTimeout(r, 20));
		stop();
		process.off("unhandledRejection", unhandled);
		expect(unhandled).not.toHaveBeenCalled();
		expect(
			errors.some((m) => m.includes("Job tick failed") && m.includes("EIO")),
		).toBe(true);
	});
});
