import { entryTrigger } from "@magi/agent-config";
import { recoverOrphanedJobs } from "../job-recovery.js";
import {
	ensureJobDirs,
	jobDirs,
	runningJobCount,
	runPendingJobs,
} from "../job-runner.js";
import { buildUidToAgentId } from "../linux-user.js";
import { sampleDiskUsage } from "../resource-sampler.js";
import {
	createScheduleIngestor,
	ensureScheduleIndexes,
} from "../schedule-ingest.js";
import type { BootContext } from "./context.js";

type JobRunnerContext = Pick<
	BootContext,
	| "sharedDir"
	| "workdir"
	| "missionId"
	| "mailboxRepo"
	| "anomalyRecorder"
	| "toolApiServer"
	| "toolPort"
	| "teamConfig"
	| "db"
	| "spendLimit"
>;

/**
 * F-010: recover jobs left in jobs/running/ by a prior daemon run (they have
 * no live token, so their magi-tool calls would fail with 401 — moving them
 * back to pending/ lets the next heartbeat retry them, or fail them out
 * permanently past the crash-count threshold, see recoverOrphanedJobs' own
 * doc comment), then start the job-runner heartbeat.
 */
export async function startBackgroundJobs(
	ctx: JobRunnerContext,
	missionCopilotEnabled: boolean,
	/** Test seam: what starts the heartbeat. */
	start: typeof startJobRunner = startJobRunner,
): Promise<Pick<BootContext, "stopJobRunner">> {
	const dirs = jobDirs(ctx.sharedDir);
	ensureJobDirs(dirs);
	// One document per schedule file even if two ticks race (ADR-0033 §3).
	await ensureScheduleIndexes(ctx.db);
	await recoverOrphanedJobs(
		dirs,
		ctx.missionId,
		ctx.mailboxRepo,
		ctx.anomalyRecorder,
	);
	return { stopJobRunner: start(ctx, missionCopilotEnabled) };
}

/**
 * Start a heartbeat that, every minute: imports the agents' schedule files
 * into `scheduled_messages` and turns the control plane's job-fire stamps
 * into queued jobs (schedule-ingest.ts, ADR-0033 §3), then runs pending
 * background jobs. Scheduled delivery itself — the clock — is the control
 * plane's (scheduler.ts); the daemon only executes.
 *
 * Returns a cleanup function that stops the interval.
 */
export function startJobRunner(
	ctx: JobRunnerContext,
	missionCopilotEnabled: boolean,
): () => void {
	const {
		sharedDir,
		workdir,
		missionId,
		toolApiServer,
		toolPort,
		mailboxRepo,
		teamConfig,
		db,
		anomalyRecorder,
		spendLimit,
	} = ctx;
	// Who may submit a job: resolved once; the roster does not change while
	// the daemon runs (a config change restarts it).
	const uidToAgentId = buildUidToAgentId(teamConfig.agents);
	const daemonUid = process.getuid?.() ?? -1;
	const schedules = createScheduleIngestor({
		sharedDir,
		missionId,
		db,
		teamConfig,
		uidToAgentId,
		daemonUid,
		anomalyRecorder,
	});
	function tick(): void {
		sampleDiskUsage({
			db,
			anomalyRecorder,
			missionId,
			// The Fly Volume mount root, not the per-agent `workdir` above — any
			// path on the same filesystem gives statfs() the same totals, but
			// `du`'s breakdown should cover the whole mission, not one agent.
			workdir: process.env.AGENT_WORKDIR ?? process.cwd(),
			rssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
			runningJobs: runningJobCount(),
			// FLY_APP_NAME is unset in local dev, where AGENT_WORKDIR is an
			// ordinary host directory, not a real volume — alerting on its
			// fill level there would be meaningless.
			alertsEnabled: Boolean(process.env.FLY_APP_NAME),
		}).catch((e) =>
			console.error(
				`[resource-sampler] Uncaught failure { missionId: "${missionId}", error: "${(e as Error).message}" }`,
			),
		);
		// Schedules first so a job fired this minute runs this minute; a
		// failure there must not stop the job runner.
		schedules
			.ingest()
			.then(() => schedules.claimJobFires())
			.catch((e) =>
				console.error(
					`[daemon:scheduler] Schedule tick failed { missionId: "${missionId}", error: "${(e as Error).message}" } — schedule files and job fires are retried next minute`,
				),
			)
			.then(() =>
				runPendingJobs({
					sharedDir,
					workdir,
					missionId,
					teamConfig,
					toolApiServer,
					toolPort,
					mailboxRepo,
					missionCopilotEnabled,
					uidToAgentId,
					daemonUid,
					spendRefusal: (agentId) => spendLimit.refusal(agentId),
				}),
			)
			.catch((e) =>
				console.error(
					`[daemon:jobs] Job tick failed { missionId: "${missionId}", error: "${(e as Error).message}" } — pending jobs are tried again next minute`,
				),
			);
	}

	// Run any pending jobs immediately on startup (handles crash recovery).
	tick();

	const handle = setInterval(entryTrigger("job.run", tick), 60_000);
	return () => clearInterval(handle);
}
