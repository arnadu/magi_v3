/**
 * Mission copilot elevated tools — unit tests (ADR-0016, Families A-F).
 *
 * No MongoDB, no LLM. Mongo access is faked with an in-memory collection
 * store; HTTP calls to the monitor server are faked via global.fetch.
 */

import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ObjectId } from "mongodb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { jobDirs } from "../src/job-runner.js";
import { MISSION_COPILOT_AGENT_ID } from "../src/mission-copilot.js";
import { createMissionCopilotTools } from "../src/mission-copilot-tools.js";
import type { MagiTool } from "../src/tools.js";

// ---------------------------------------------------------------------------
// Fake Mongo — just enough surface for mission-copilot-tools.ts's queries.
// ---------------------------------------------------------------------------

function makeFakeDb(seed: Record<string, unknown[]> = {}) {
	const collections = new Map<string, unknown[]>(
		Object.entries(seed).map(([name, docs]) => [name, [...docs]]),
	);
	const updateOneCalls: Array<{
		collection: string;
		filter: unknown;
		update: unknown;
	}> = [];
	const insertOneCalls: Array<{ collection: string; doc: unknown }> = [];

	function getDocs(name: string): unknown[] {
		if (!collections.has(name)) collections.set(name, []);
		// biome-ignore lint/style/noNonNullAssertion: just set above if absent
		return collections.get(name)!;
	}

	/** Minimal operator support ($exists) — enough for this file's queries, not a real Mongo matcher. */
	function matches(
		doc: Record<string, unknown>,
		filter: Record<string, unknown>,
	): boolean {
		return Object.entries(filter).every(([k, v]) => {
			if (v && typeof v === "object" && "$exists" in v) {
				const wantExists = (v as { $exists: boolean }).$exists;
				return k in doc === wantExists;
			}
			if (v instanceof ObjectId) {
				return String(doc[k]) === String(v);
			}
			return doc[k] === v;
		});
	}

	const db = {
		collection(name: string) {
			return {
				async findOne(filter: Record<string, unknown>) {
					const docs = getDocs(name) as Array<Record<string, unknown>>;
					return docs.find((d) => matches(d, filter)) ?? null;
				},
				find(filter: Record<string, unknown> = {}) {
					let docs = (getDocs(name) as Array<Record<string, unknown>>).filter(
						(d) => matches(d, filter),
					);
					const chain = {
						sort(_s: unknown) {
							return chain;
						},
						limit(n: number) {
							docs = docs.slice(0, n);
							return chain;
						},
						async toArray() {
							return docs;
						},
					};
					return chain;
				},
				aggregate(_pipeline: unknown[]) {
					return {
						async toArray() {
							return [];
						},
					};
				},
				async updateOne(filter: unknown, update: unknown, _opts?: unknown) {
					updateOneCalls.push({ collection: name, filter, update });
					return { acknowledged: true };
				},
				async insertOne(doc: Record<string, unknown>) {
					const _id = new ObjectId();
					getDocs(name).push({ _id, ...doc });
					insertOneCalls.push({ collection: name, doc });
					return { acknowledged: true, insertedId: _id };
				},
				async deleteOne(filter: Record<string, unknown>) {
					const docs = getDocs(name) as Array<Record<string, unknown>>;
					const idx = docs.findIndex((d) => matches(d, filter));
					if (idx === -1) return { acknowledged: true, deletedCount: 0 };
					docs.splice(idx, 1);
					return { acknowledged: true, deletedCount: 1 };
				},
				async createIndex() {
					return "ok";
				},
			};
		},
	};

	return { db, collections, updateOneCalls, insertOneCalls, getDocs };
}

function get(tools: MagiTool[], name: string): MagiTool {
	const tool = tools.find((t) => t.name === name);
	if (!tool) throw new Error(`tool ${name} not found`);
	return tool;
}

describe("mission-copilot-tools", () => {
	let sharedDir: string;
	let mailboxPosts: Array<Record<string, unknown>>;
	let fetchMock: ReturnType<typeof vi.fn>;

	beforeEach(() => {
		sharedDir = join(
			mkdtempSync(join(tmpdir(), "mission-copilot-tools-")),
			"shared",
		);
		mkdirSync(sharedDir, { recursive: true });
		mailboxPosts = [];
		fetchMock = vi.fn();
		vi.stubGlobal("fetch", fetchMock);
	});
	afterEach(() => {
		rmSync(join(sharedDir, ".."), { recursive: true, force: true });
		vi.unstubAllGlobals();
	});

	function buildTools(
		dbOverride?: ReturnType<typeof makeFakeDb>["db"],
		cancelBackgroundJobImpl: (jobId: string) => boolean = () => false,
		controlPlaneUrl = "",
	) {
		const fake = makeFakeDb();
		const db = dbOverride ?? fake.db;
		const mailboxRepo = {
			async post(msg: Record<string, unknown>) {
				mailboxPosts.push(msg);
				return { id: "m1", timestamp: new Date(), readBy: [], ...msg };
			},
			async listUnread() {
				return [];
			},
			async markRead() {},
			async hasUnread() {
				return false;
			},
		};
		const tools = createMissionCopilotTools({
			// biome-ignore lint/suspicious/noExplicitAny: minimal fake Db surface for tests
			db: db as any,
			missionId: "m1",
			sharedDir,
			// biome-ignore lint/suspicious/noExplicitAny: minimal fake MailboxRepository
			mailboxRepo: mailboxRepo as any,
			monitorPort: 4000,
			monitorToken: "test-token",
			cancelBackgroundJob: cancelBackgroundJobImpl,
			controlPlaneUrl,
		});
		return { tools, fake };
	}

	// ── Spec table (MAGI_V3_SPEC.md §6) ──────────────────────────────────────

	it("matches the mission-copilot tool table in MAGI_V3_SPEC.md, in build order", () => {
		const spec = readFileSync(
			join(__dirname, "..", "..", "..", "MAGI_V3_SPEC.md"),
			"utf8",
		);
		const from = spec.indexOf("The mission-copilot's full set");
		const table = spec.slice(from, spec.indexOf("**Resource oversight", from));
		const documented = [...table.matchAll(/^\| `([^`]+)` \|/gm)].map(
			(m) => m[1],
		);
		expect(documented).toEqual(buildTools().tools.map((t) => t.name));
	});

	// ── Zero-mission-id-param invariant ─────────────────────────────────────

	it("no tool's parameter schema declares a missionId field", () => {
		const { tools } = buildTools();
		for (const tool of tools) {
			const props = (
				tool.parameters as { properties?: Record<string, unknown> }
			).properties;
			expect(Object.keys(props ?? {})).not.toContain("missionId");
		}
	});

	it("includes the machine-upgrade tools (ADR-0031), which only the mission copilot is given", () => {
		const { tools } = buildTools();
		const names = tools.map((t) => t.name);
		expect(names).toContain("RequestResourceUpgrade");
		expect(names).toContain("EndResourceUpgrade");
	});

	// ── Family A ─────────────────────────────────────────────────────────────

	describe("ReadMissionConfig / SaveMissionConfig", () => {
		const BASE_MISSION = { id: "m1", name: "Test" };
		const BASE_AGENTS = [
			{
				id: "lead",
				name: "lead",
				role: "lead",
				supervisor: "user",
				systemPrompt: "x",
				initialMentalMap: "<section></section>",
			},
		];

		it("ReadMissionConfig returns the structured config with trust-boundary-marked team files", async () => {
			const fake = makeFakeDb({
				missions: [
					{
						missionId: "m1",
						mission: BASE_MISSION,
						agents: BASE_AGENTS,
						teamFiles: [{ path: "skills/x/SKILL.md", content: "do the thing" }],
					},
				],
			});
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "ReadMissionConfig").execute("t1", {});
			expect(result.isError).toBeFalsy();
			const parsed = JSON.parse(result.content[0].text);
			expect(parsed.mission).toEqual(BASE_MISSION);
			expect(parsed.agents).toEqual(BASE_AGENTS);
			expect(parsed.teamFiles[0].contentPreview).toContain(
				"TEAMMATE-AUTHORED CONTENT",
			);
			expect(parsed.teamFiles[0].contentPreview).toContain("do the thing");
		});

		it("SaveMissionConfig errors when the mission has no structured config stored", async () => {
			const fake = makeFakeDb({ missions: [{ missionId: "m1" }] });
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "SaveMissionConfig").execute("t1", {
				mission: { name: "Renamed" },
			});
			expect(result.isError).toBe(true);
			expect(fake.updateOneCalls).toHaveLength(0);
		});

		it("SaveMissionConfig rejects an invalid resulting config without writing", async () => {
			const fake = makeFakeDb({
				missions: [
					{ missionId: "m1", mission: BASE_MISSION, agents: BASE_AGENTS },
				],
			});
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "SaveMissionConfig").execute("t1", {
				mission: { name: "" },
			});
			expect(result.isError).toBe(true);
			expect(fake.updateOneCalls).toHaveLength(0);
			expect(fake.insertOneCalls).toHaveLength(0);
		});

		it("SaveMissionConfig rejects an authored agent with the reserved mission-copilot id", async () => {
			const fake = makeFakeDb({
				missions: [
					{ missionId: "m1", mission: BASE_MISSION, agents: BASE_AGENTS },
				],
			});
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "SaveMissionConfig").execute("t1", {
				agents: [
					{
						id: MISSION_COPILOT_AGENT_ID,
						supervisor: "user",
						systemPrompt: "x",
						initialMentalMap: "<section></section>",
					},
				],
			});
			expect(result.isError).toBe(true);
			expect(result.content[0].text).toContain("reserved");
			expect(fake.updateOneCalls).toHaveLength(0);
		});

		it("SaveMissionConfig writes on success, logs a revision, and posts an audit message", async () => {
			const fake = makeFakeDb({
				missions: [
					{ missionId: "m1", mission: BASE_MISSION, agents: BASE_AGENTS },
				],
			});
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "SaveMissionConfig").execute("t1", {
				mission: { name: "Renamed" },
			});
			expect(result.isError).toBeFalsy();
			const missionsUpdates = fake.updateOneCalls.filter(
				(c) => c.collection === "missions",
			);
			expect(missionsUpdates).toHaveLength(1);
			const revisions = fake.insertOneCalls.filter(
				(c) => c.collection === "missionConfigRevisions",
			);
			expect(revisions).toHaveLength(1);
			expect(mailboxPosts).toHaveLength(1);
			expect(mailboxPosts[0].to).toEqual(["user"]);
		});

		// ── Model catalog check on edits (issue #86) ─────────────────────────

		it("SaveMissionConfig keeps a stored model id that has left the catalog when the edit leaves it alone", async () => {
			const fake = makeFakeDb({
				missions: [
					{
						missionId: "m1",
						mission: { ...BASE_MISSION, visionModel: "retired/vision-v0" },
						agents: BASE_AGENTS,
					},
				],
			});
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "SaveMissionConfig").execute("t1", {
				agents: [{ ...BASE_AGENTS[0], systemPrompt: "updated" }],
			});
			expect(result.isError).toBeFalsy();
			expect(
				fake.updateOneCalls.filter((c) => c.collection === "missions"),
			).toHaveLength(1);
		});

		it("SaveMissionConfig still refuses an unknown model id the edit introduces, naming the field", async () => {
			const fake = makeFakeDb({
				missions: [
					{ missionId: "m1", mission: BASE_MISSION, agents: BASE_AGENTS },
				],
			});
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "SaveMissionConfig").execute("t1", {
				mission: { visionModel: "someone/made-this-up-v0" },
			});
			expect(result.isError).toBe(true);
			expect(result.content[0].text).toContain("mission.visionModel");
			expect(fake.updateOneCalls).toHaveLength(0);
		});

		// ── Spend-cap ceiling (issue #49 / finding F-025) ───────────────────

		it("rejects a maxCostUsd patch above the mission's ceiling, without writing anything", async () => {
			const fake = makeFakeDb({
				missions: [
					{
						missionId: "m1",
						mission: BASE_MISSION,
						agents: BASE_AGENTS,
						maxCostCeilingUsd: 100,
					},
				],
			});
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "SaveMissionConfig").execute("t1", {
				mission: { maxCostUsd: 150 },
			});
			expect(result.isError).toBe(true);
			expect(result.content[0].text).toContain("ceiling");
			expect(
				fake.updateOneCalls.filter((c) => c.collection === "missions"),
			).toHaveLength(0);
			expect(
				fake.insertOneCalls.filter(
					(c) => c.collection === "missionConfigRevisions",
				),
			).toHaveLength(0);
		});

		it("allows a maxCostUsd patch at or below the ceiling", async () => {
			const fake = makeFakeDb({
				missions: [
					{
						missionId: "m1",
						mission: BASE_MISSION,
						agents: BASE_AGENTS,
						maxCostCeilingUsd: 100,
					},
				],
			});
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "SaveMissionConfig").execute("t1", {
				mission: { maxCostUsd: 100 },
			});
			expect(result.isError).toBeFalsy();
			expect(
				fake.updateOneCalls.filter((c) => c.collection === "missions"),
			).toHaveLength(1);
		});

		it("allows any maxCostUsd when no ceiling is configured (legacy/opt-in)", async () => {
			const fake = makeFakeDb({
				missions: [
					{ missionId: "m1", mission: BASE_MISSION, agents: BASE_AGENTS },
				],
			});
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "SaveMissionConfig").execute("t1", {
				mission: { maxCostUsd: 1_000_000 },
			});
			expect(result.isError).toBeFalsy();
		});

		it("does not re-check the ceiling when maxCostUsd is unchanged from the current value", async () => {
			const fake = makeFakeDb({
				missions: [
					{
						missionId: "m1",
						mission: { ...BASE_MISSION, maxCostUsd: 50 },
						agents: BASE_AGENTS,
						maxCostCeilingUsd: 10, // already inconsistent with the stored cap
					},
				],
			});
			const { tools } = buildTools(fake.db);
			// Patches something unrelated — maxCostUsd is carried over unchanged
			// via the shallow-merge, not newly "set" by this call.
			const result = await get(tools, "SaveMissionConfig").execute("t1", {
				mission: { name: "Renamed" },
			});
			expect(result.isError).toBeFalsy();
		});

		it("upserts an agent by id into the current roster (patch semantics)", async () => {
			const fake = makeFakeDb({
				missions: [
					{ missionId: "m1", mission: BASE_MISSION, agents: BASE_AGENTS },
				],
			});
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "SaveMissionConfig").execute("t1", {
				agents: [
					{
						id: "lead",
						supervisor: "user",
						systemPrompt: "updated",
						initialMentalMap: "<section></section>",
					},
					{
						id: "worker",
						supervisor: "lead",
						systemPrompt: "y",
						initialMentalMap: "<section></section>",
					},
				],
			});
			expect(result.isError).toBeFalsy();
			const missionsUpdate = fake.updateOneCalls.find(
				(c) => c.collection === "missions",
			);
			const update = missionsUpdate?.update as {
				$set: { agents: Array<{ id: string; systemPrompt: string }> };
			};
			const ids = update.$set.agents.map((a) => a.id).sort();
			expect(ids).toEqual(["lead", "worker"]);
			expect(
				update.$set.agents.find((a) => a.id === "lead")?.systemPrompt,
			).toBe("updated");
		});

		it("omitting teamFiles does not touch the stored teamFiles field (regression: used to silently wipe it via ?? [])", async () => {
			const fake = makeFakeDb({
				missions: [
					{ missionId: "m1", mission: BASE_MISSION, agents: BASE_AGENTS },
				],
			});
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "SaveMissionConfig").execute("t1", {
				mission: { name: "Renamed" },
				// teamFiles deliberately omitted — must preserve, not wipe.
			});
			expect(result.isError).toBeFalsy();
			const teamFilesUpdate = fake.updateOneCalls.find(
				(c) =>
					c.collection === "missions" &&
					"teamFiles" in (c.update as { $set: Record<string, unknown> }).$set,
			);
			expect(teamFilesUpdate).toBeUndefined();
		});

		it("passing teamFiles: [] explicitly does clear it (the intentional path)", async () => {
			const fake = makeFakeDb({
				missions: [
					{ missionId: "m1", mission: BASE_MISSION, agents: BASE_AGENTS },
				],
			});
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "SaveMissionConfig").execute("t1", {
				mission: { name: "Renamed" },
				teamFiles: [],
			});
			expect(result.isError).toBeFalsy();
			const teamFilesUpdate = fake.updateOneCalls.find(
				(c) =>
					c.collection === "missions" &&
					"teamFiles" in (c.update as { $set: Record<string, unknown> }).$set,
			);
			const update = teamFilesUpdate?.update as {
				$set: Record<string, unknown>;
			};
			expect(update.$set.teamFiles).toEqual([]);
		});
	});

	// ── Family E ─────────────────────────────────────────────────────────────

	describe("PauseAgent", () => {
		it("rejects targeting itself", async () => {
			const { tools } = buildTools();
			const result = await get(tools, "PauseAgent").execute("t1", {
				agentId: MISSION_COPILOT_AGENT_ID,
			});
			expect(result.isError).toBe(true);
			expect(fetchMock).not.toHaveBeenCalled();
		});

		it("posts to the monitor and audits on success", async () => {
			fetchMock.mockResolvedValue(
				new Response(JSON.stringify({ ok: true, paused: ["worker"] }), {
					status: 200,
				}),
			);
			const { tools } = buildTools();
			const result = await get(tools, "PauseAgent").execute("t1", {
				agentId: "worker",
			});
			expect(result.isError).toBeFalsy();
			expect(fetchMock).toHaveBeenCalledWith(
				"http://127.0.0.1:4000/pause-agent",
				expect.objectContaining({
					method: "POST",
					headers: expect.objectContaining({ "x-monitor-token": "test-token" }),
				}),
			);
			expect(mailboxPosts).toHaveLength(1);
		});
	});

	describe("CreateScheduledMessage / CancelScheduledMessage / ListScheduledMessages", () => {
		it("CreateScheduledMessage writes the real scheduler.ts-compatible schema and audits", async () => {
			const fake = makeFakeDb();
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "CreateScheduledMessage").execute("t1", {
				to: ["worker"],
				body: "b",
				subject: "Daily check-in",
				cron: "0 6 * * *",
			});
			expect(result.isError).toBeFalsy();
			expect(fake.insertOneCalls).toHaveLength(1);
			const doc = fake.insertOneCalls[0].doc as Record<string, unknown>;
			// Field names must match scheduler.ts's deliver() reader exactly —
			// an earlier draft of this tool copied monitor-server.ts's
			// unrelated (buggy) scheduledFor/cronExpression field names, which
			// scheduler.ts never reads.
			expect(doc.missionId).toBe("m1");
			expect(doc.to).toEqual(["worker"]);
			expect(doc.cron).toBe("0 6 * * *");
			expect(doc.status).toBe("pending");
			expect(doc.deliverAt).toBeInstanceOf(Date);
			expect(mailboxPosts).toHaveLength(1);
		});

		it("a cron-only schedule's first deliverAt is the expression's own next occurrence, not now", async () => {
			// Regression test: an earlier version defaulted deliverAt to `new
			// Date()` whenever only `cron` was given, so a "next Monday 08:00"
			// schedule fired within minutes of being created instead of
			// waiting for its actual first occurrence — found live.
			const fake = makeFakeDb();
			const { tools } = buildTools(fake.db);
			const before = Date.now();
			const result = await get(tools, "CreateScheduledMessage").execute("t1", {
				to: ["worker"],
				body: "b",
				subject: "Weekly check-in",
				cron: "0 8 * * 1", // Monday 08:00
			});
			expect(result.isError).toBeFalsy();
			const doc = fake.insertOneCalls[0].doc as Record<string, unknown>;
			const deliverAt = doc.deliverAt as Date;
			// The next Monday 08:00 is never less than a few hours away from
			// "now" in any timezone-agnostic sense, and never more than 7 days.
			const deltaMs = deliverAt.getTime() - before;
			expect(deltaMs).toBeGreaterThan(60_000);
			expect(deltaMs).toBeLessThanOrEqual(7 * 24 * 60 * 60 * 1000);
		});

		it("rejects an invalid cron expression instead of silently defaulting deliverAt", async () => {
			const fake = makeFakeDb();
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "CreateScheduledMessage").execute("t1", {
				to: ["worker"],
				body: "b",
				subject: "Bad schedule",
				cron: "not a cron expression",
			});
			expect(result.isError).toBe(true);
			expect(fake.insertOneCalls).toHaveLength(0);
		});

		it("rejects when neither deliverAt nor cron is provided", async () => {
			const fake = makeFakeDb();
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "CreateScheduledMessage").execute("t1", {
				to: ["worker"],
				body: "b",
				subject: "No schedule given",
			});
			expect(result.isError).toBe(true);
			expect(fake.insertOneCalls).toHaveLength(0);
		});

		it("ListScheduledMessages reads back what CreateScheduledMessage wrote", async () => {
			const fake = makeFakeDb();
			const { tools } = buildTools(fake.db);
			await get(tools, "CreateScheduledMessage").execute("t1", {
				to: ["worker"],
				body: "b",
				subject: "Daily check-in",
				cron: "0 6 * * *",
				label: "daily-checkin",
			});
			const result = await get(tools, "ListScheduledMessages").execute(
				"t1",
				{},
			);
			const parsed = JSON.parse(result.content[0].text);
			expect(parsed).toHaveLength(1);
			expect(parsed[0].subject).toBe("Daily check-in");
			expect(parsed[0].cron).toBe("0 6 * * *");
			expect(parsed[0].label).toBe("daily-checkin");
		});

		it("CancelScheduledMessage is scoped to this mission — cannot cancel another mission's schedule", async () => {
			const otherMissionId = new ObjectId();
			const fake = makeFakeDb({
				scheduled_messages: [
					{
						_id: otherMissionId,
						missionId: "other-mission",
						status: "pending",
					},
				],
			});
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "CancelScheduledMessage").execute("t1", {
				id: otherMissionId.toHexString(),
			});
			expect(result.isError).toBe(true);
			expect(fake.getDocs("scheduled_messages")).toHaveLength(1);
		});

		it("CancelScheduledMessage deletes its own mission's schedule and audits", async () => {
			const id = new ObjectId();
			const fake = makeFakeDb({
				scheduled_messages: [{ _id: id, missionId: "m1", status: "pending" }],
			});
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "CancelScheduledMessage").execute("t1", {
				id: id.toHexString(),
			});
			expect(result.isError).toBeFalsy();
			expect(fake.getDocs("scheduled_messages")).toHaveLength(0);
			expect(mailboxPosts).toHaveLength(1);
		});

		it("CancelScheduledMessage rejects a malformed id without throwing", async () => {
			const { tools } = buildTools();
			const result = await get(tools, "CancelScheduledMessage").execute("t1", {
				id: "not-a-valid-object-id",
			});
			expect(result.isError).toBe(true);
		});
	});

	describe("CancelBackgroundJob / RestartBackgroundJob / ListBackgroundJobs", () => {
		it("CancelBackgroundJob reports failure (not a thrown error) when the job isn't running", async () => {
			const { tools } = buildTools(undefined, () => false);
			const result = await get(tools, "CancelBackgroundJob").execute("t1", {
				jobId: "job-1",
			});
			expect(result.isError).toBe(true);
			expect(mailboxPosts).toHaveLength(0);
		});

		it("CancelBackgroundJob calls the registry callback and audits on success", async () => {
			const calls: string[] = [];
			const { tools } = buildTools(undefined, (jobId) => {
				calls.push(jobId);
				return true;
			});
			const result = await get(tools, "CancelBackgroundJob").execute("t1", {
				jobId: "job-1",
			});
			expect(result.isError).toBeFalsy();
			expect(calls).toEqual(["job-1"]);
			expect(mailboxPosts).toHaveLength(1);
		});

		it("RestartBackgroundJob errors clearly when no completed job matches the id", async () => {
			const { tools } = buildTools();
			const result = await get(tools, "RestartBackgroundJob").execute("t1", {
				jobId: "never-ran",
			});
			expect(result.isError).toBe(true);
		});

		it("RestartBackgroundJob resubmits the original spec into the daemon-private queue", async () => {
			const { mkdir, writeFile } = await import("node:fs/promises");
			const statusDir = jobDirs(sharedDir).status;
			await mkdir(statusDir, { recursive: true });
			await writeFile(
				join(statusDir, "old-job.json"),
				JSON.stringify({
					id: "old-job",
					agentId: "worker",
					scriptPath: "/shared/scripts/refresh.py",
					args: ["--full"],
					notifyAgentId: "worker",
					exitCode: 1,
					completedAt: new Date().toISOString(),
				}),
				"utf8",
			);
			const { tools } = buildTools();
			const result = await get(tools, "RestartBackgroundJob").execute("t1", {
				jobId: "old-job",
			});
			expect(result.isError).toBeFalsy();
			const parsed = JSON.parse(result.content[0].text);
			expect(parsed.newJobId).toBeTruthy();
			expect(parsed.newJobId).not.toBe("old-job");

			const { readFile, readdir } = await import("node:fs/promises");
			const pendingFiles = await readdir(jobDirs(sharedDir).queue);
			expect(pendingFiles).toEqual([`${parsed.newJobId}.json`]);
			const newSpec = JSON.parse(
				await readFile(
					join(jobDirs(sharedDir).queue, `${parsed.newJobId}.json`),
					"utf8",
				),
			);
			expect(newSpec.agentId).toBe("worker");
			expect(newSpec.scriptPath).toBe("/shared/scripts/refresh.py");
			expect(newSpec.args).toEqual(["--full"]);
			expect(mailboxPosts).toHaveLength(1);
		});

		it("ListBackgroundJobs reports pending, running, and completed jobs from their respective directories", async () => {
			const { mkdir, writeFile } = await import("node:fs/promises");
			await mkdir(join(sharedDir, "jobs", "pending"), { recursive: true });
			await mkdir(jobDirs(sharedDir).running, { recursive: true });
			await mkdir(jobDirs(sharedDir).status, { recursive: true });
			await writeFile(
				join(sharedDir, "jobs", "pending", "p1.json"),
				JSON.stringify({ id: "p1", agentId: "worker", scriptPath: "a.py" }),
			);
			await writeFile(
				join(jobDirs(sharedDir).running, "r1.json"),
				JSON.stringify({ id: "r1", agentId: "worker", scriptPath: "b.py" }),
			);
			await writeFile(
				join(jobDirs(sharedDir).status, "s1.json"),
				JSON.stringify({
					id: "s1",
					agentId: "worker",
					scriptPath: "c.py",
					exitCode: 0,
				}),
			);
			await writeFile(
				join(jobDirs(sharedDir).status, "s2.json"),
				JSON.stringify({
					id: "s2",
					agentId: "worker",
					scriptPath: "d.py",
					exitCode: 1,
				}),
			);
			const { tools } = buildTools();
			const result = await get(tools, "ListBackgroundJobs").execute("t1", {});
			const parsed = JSON.parse(result.content[0].text) as Array<{
				id: string;
				status: string;
			}>;
			const byId = Object.fromEntries(parsed.map((j) => [j.id, j.status]));
			expect(byId.p1).toBe("pending");
			expect(byId.r1).toBe("running");
			expect(byId.s1).toBe("completed");
			expect(byId.s2).toBe("failed");
		});
	});

	// ── Trust-boundary marking spot checks ──────────────────────────────────

	describe("trust-boundary marking", () => {
		it("ReadAgentMentalMap wraps the returned HTML", async () => {
			const fake = makeFakeDb({
				conversationMessages: [
					{
						agentId: "worker",
						missionId: "m1",
						mentalMapHtml: "<section id='tasks'>do the thing</section>",
						turnNumber: 1,
						seqInTurn: 0,
					},
				],
			});
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "ReadAgentMentalMap").execute("t1", {
				agentId: "worker",
			});
			expect(result.content[0].text).toContain("TEAMMATE-AUTHORED CONTENT");
			expect(result.content[0].text).toContain("do the thing");
		});

		it("ReadMissionMailboxAll wraps the returned messages", async () => {
			const fake = makeFakeDb({
				mailbox: [
					{
						missionId: "m1",
						from: "worker",
						to: ["user"],
						subject: "status",
						body: "all good",
						timestamp: new Date(),
					},
				],
			});
			const { tools } = buildTools(fake.db);
			const result = await get(tools, "ReadMissionMailboxAll").execute(
				"t1",
				{},
			);
			expect(result.content[0].text).toContain("TEAMMATE-AUTHORED CONTENT");
			expect(result.content[0].text).toContain("all good");
		});
	});

	// ── ListAgentSessions / ReadAgentUsage (HTTP thin wrappers) ─────────────

	describe("ListAgentSessions", () => {
		it("fetches the monitor route and applies the limit client-side", async () => {
			const sessions = Array.from({ length: 5 }, (_, i) => ({ turnNumber: i }));
			fetchMock.mockResolvedValue(
				new Response(JSON.stringify(sessions), { status: 200 }),
			);
			const { tools } = buildTools();
			const result = await get(tools, "ListAgentSessions").execute("t1", {
				agentId: "worker",
				limit: 2,
			});
			expect(fetchMock).toHaveBeenCalledWith(
				"http://127.0.0.1:4000/agents/worker/sessions",
				expect.anything(),
			);
			const parsed = JSON.parse(result.content[0].text);
			expect(parsed).toEqual([{ turnNumber: 3 }, { turnNumber: 4 }]);
		});

		it("returns a window from its start, and refuses a malformed date", async () => {
			const sessions = Array.from({ length: 6 }, (_, i) => ({
				turnNumber: i,
				startTime: `2026-10-${17 + i}T05:00:00.000Z`,
			}));
			fetchMock.mockResolvedValue(
				new Response(JSON.stringify(sessions), { status: 200 }),
			);
			const { tools } = buildTools();
			const result = await get(tools, "ListAgentSessions").execute("t1", {
				agentId: "worker",
				since: "2026-10-19",
				until: "2026-10-22",
				limit: 2,
			});
			expect(
				JSON.parse(result.content[0].text).map(
					(x: { turnNumber: number }) => x.turnNumber,
				),
			).toEqual([2, 3]);
			const bad = await get(tools, "ListAgentSessions").execute("t1", {
				agentId: "worker",
				since: "yesterday",
			});
			expect(bad.isError).toBe(true);
		});

		it("clamps a requested limit above the ceiling instead of honoring it verbatim", async () => {
			const sessions = Array.from({ length: 150 }, (_, i) => ({
				turnNumber: i,
			}));
			fetchMock.mockResolvedValue(
				new Response(JSON.stringify(sessions), { status: 200 }),
			);
			const { tools } = buildTools();
			const result = await get(tools, "ListAgentSessions").execute("t1", {
				agentId: "worker",
				limit: 10_000,
			});
			const parsed = JSON.parse(result.content[0].text);
			expect(parsed).toHaveLength(100);
		});

		it("parses a large sessions payload correctly instead of falling back to truncated/corrupted JSON (regression: monitorGet must return the raw body, not truncate before the caller's JSON.parse)", async () => {
			// Each entry padded so the raw JSON body comfortably exceeds truncate()'s
			// 20,000-char budget — this used to break because monitorGet truncated
			// the envelope before this tool ever got a chance to parse it.
			const sessions = Array.from({ length: 800 }, (_, i) => ({
				turnNumber: i,
				note: "x".repeat(50),
			}));
			fetchMock.mockResolvedValue(
				new Response(JSON.stringify(sessions), { status: 200 }),
			);
			const { tools } = buildTools();
			const result = await get(tools, "ListAgentSessions").execute("t1", {
				agentId: "worker",
				limit: 5,
			});
			const parsed = JSON.parse(result.content[0].text);
			expect(parsed).toHaveLength(5);
			expect(parsed[4].turnNumber).toBe(799);
		});
	});

	describe("ReadSharedFile", () => {
		it("extracts just the file content, not the raw JSON envelope", async () => {
			fetchMock.mockResolvedValue(
				new Response(
					JSON.stringify({
						type: "file",
						name: "notes.md",
						encoding: "text",
						content: "hello world",
					}),
					{ status: 200 },
				),
			);
			const { tools } = buildTools();
			const result = await get(tools, "ReadSharedFile").execute("t1", {
				path: "notes.md",
			});
			expect(result.isError).toBeFalsy();
			expect(result.content[0].text).toContain("hello world");
			expect(result.content[0].text).not.toContain('"encoding"');
			expect(result.content[0].text).toContain("TEAMMATE-AUTHORED CONTENT");
		});

		it("truncates large file content instead of returning a corrupted envelope (regression: monitorGet must not truncate before JSON.parse)", async () => {
			const bigContent = "a".repeat(25_000);
			fetchMock.mockResolvedValue(
				new Response(
					JSON.stringify({
						type: "file",
						name: "big.txt",
						encoding: "text",
						content: bigContent,
					}),
					{ status: 200 },
				),
			);
			const { tools } = buildTools();
			const result = await get(tools, "ReadSharedFile").execute("t1", {
				path: "big.txt",
			});
			expect(result.isError).toBeFalsy();
			expect(result.content[0].text).toContain(
				"[Output truncated at 20000 chars]",
			);
			expect(result.content[0].text).not.toContain('"encoding"');
		});

		it("passes non-text files through as a placeholder, not raw binary/base64 data", async () => {
			fetchMock.mockResolvedValue(
				new Response(
					JSON.stringify({
						type: "file",
						name: "photo.png",
						encoding: "base64",
						content: "iVBORw0KGgo".repeat(100),
					}),
					{ status: 200 },
				),
			);
			const { tools } = buildTools();
			const result = await get(tools, "ReadSharedFile").execute("t1", {
				path: "photo.png",
			});
			expect(result.isError).toBeFalsy();
			expect(result.content[0].text).toContain("not readable as text");
			expect(result.content[0].text).not.toContain("iVBORw0KGgo");
		});
	});

	describe("ListGithubIssues / ReportGithubIssue", () => {
		it("errors clearly (not a throw) when no control plane URL is configured", async () => {
			const { tools } = buildTools(undefined, undefined, "");
			const result = await get(tools, "ListGithubIssues").execute("t1", {});
			expect(result.isError).toBe(true);
			expect(result.content[0].text).toContain("unavailable");
			expect(fetchMock).not.toHaveBeenCalled();
		});

		it("ListGithubIssues sends missionId and the monitor token to the proxy", async () => {
			fetchMock.mockResolvedValue(
				new Response(JSON.stringify([{ number: 1 }]), { status: 200 }),
			);
			const { tools } = buildTools(
				undefined,
				undefined,
				"https://control.example",
			);
			await get(tools, "ListGithubIssues").execute("t1", { query: "bug" });
			const [url, init] = fetchMock.mock.calls[0];
			expect(String(url)).toContain(
				"https://control.example/api/mission-copilot/github/issues?",
			);
			expect(String(url)).toContain("missionId=m1");
			expect(String(url)).toContain("query=bug");
			expect((init as RequestInit).headers).toMatchObject({
				"x-monitor-token": "test-token",
			});
		});

		it("ReportGithubIssue posts missionId/title/body/labels to the proxy", async () => {
			fetchMock.mockResolvedValue(
				new Response(
					JSON.stringify({ ok: true, issueNumber: 42, url: "https://x" }),
					{ status: 200 },
				),
			);
			const { tools } = buildTools(
				undefined,
				undefined,
				"https://control.example",
			);
			const result = await get(tools, "ReportGithubIssue").execute("t1", {
				title: "Bug",
				body: "Details",
			});
			expect(result.isError).toBeFalsy();
			const [url, init] = fetchMock.mock.calls[0];
			expect(url).toBe(
				"https://control.example/api/mission-copilot/github/issue",
			);
			const sentBody = JSON.parse((init as RequestInit).body as string);
			expect(sentBody).toEqual({
				missionId: "m1",
				title: "Bug",
				body: "Details",
				labels: undefined,
			});
		});

		it("surfaces a non-OK proxy response as a tool error, not a throw", async () => {
			fetchMock.mockResolvedValue(
				new Response("Unauthorized", { status: 401 }),
			);
			const { tools } = buildTools(
				undefined,
				undefined,
				"https://control.example",
			);
			const result = await get(tools, "ReportGithubIssue").execute("t1", {
				title: "Bug",
				body: "Details",
			});
			expect(result.isError).toBe(true);
			expect(result.content[0].text).toContain("401");
		});
	});

	describe("mission-copilot-tools input validation (MC6/MC7)", () => {
		it("SetMissionSpendCap refuses a non-positive, infinite or absurd cap without touching the monitor", async () => {
			const fake = makeFakeDb();
			const { tools } = buildTools(fake.db);
			for (const capUsd of [0, -5, Number.POSITIVE_INFINITY, Number.NaN, 1e9]) {
				const r = await get(tools, "SetMissionSpendCap").execute("t1", {
					capUsd,
				});
				expect(r.isError, String(capUsd)).toBe(true);
			}
			expect(fetchMock).not.toHaveBeenCalled();
		});

		it("CreateScheduledMessage refuses garbage deliverAt, a far-future date, a sub-5-minute cron and oversized text", async () => {
			const fake = makeFakeDb();
			const { tools } = buildTools(fake.db);
			const base = { to: ["worker"], subject: "s", body: "b" };
			const cases: Array<[Record<string, unknown>, RegExp]> = [
				[{ ...base, deliverAt: "next tuesday" }, /not an ISO date-time/],
				[
					{ ...base, deliverAt: "2999-01-01T00:00:00Z" },
					/more than a year ahead/,
				],
				[{ ...base, cron: "* * * * *" }, /more often than every 5 minutes/],
				[{ ...base, cron: "0 6 * * *", subject: "x".repeat(201) }, /subject/],
				[{ ...base, cron: "0 6 * * *", to: [] }, /recipients/],
			];
			for (const [args, re] of cases) {
				const r = await get(tools, "CreateScheduledMessage").execute(
					"t1",
					args,
				);
				expect(r.isError, JSON.stringify(args).slice(0, 60)).toBe(true);
				expect(r.content[0].text, JSON.stringify(args).slice(0, 60)).toMatch(
					re,
				);
			}
			expect(fake.insertOneCalls).toHaveLength(0);
		});

		it("CreateScheduledMessage checks recipients against the mission's roster when one is stored", async () => {
			const fake = makeFakeDb({
				missions: [{ missionId: "m1", agents: [{ id: "worker" }] }],
			});
			const { tools } = buildTools(fake.db);
			const bad = await get(tools, "CreateScheduledMessage").execute("t1", {
				to: ["worker", "ghost"],
				subject: "s",
				body: "b",
				cron: "0 6 * * *",
			});
			expect(bad.isError).toBe(true);
			expect(bad.content[0].text).toMatch(/unknown recipient\(s\) ghost/);
			const good = await get(tools, "CreateScheduledMessage").execute("t1", {
				to: ["worker", "user", MISSION_COPILOT_AGENT_ID],
				subject: "s",
				body: "b",
				cron: "0 6 * * *",
			});
			expect(good.isError).toBeFalsy();
		});
	});
});

describe("CancelScheduledMessage for a file-backed schedule (ADR-0033 §3)", () => {
	it("removes the schedule file and marks the document cancelled instead of deleting it", async () => {
		const sharedDir = join(
			mkdtempSync(join(tmpdir(), "magi-mc-sched-")),
			"shared",
		);
		mkdirSync(join(sharedDir, "schedules"), { recursive: true });
		try {
			const id = new ObjectId();
			const file = join(sharedDir, "schedules", "daily-brief.json");
			writeFileSync(file, "{}");
			const fake = makeFakeDb({
				scheduled_messages: [
					{
						_id: id,
						missionId: "m1",
						status: "pending",
						origin: "shared-schedules",
						label: "daily-brief",
					},
				],
			});
			const tools = createMissionCopilotTools({
				// biome-ignore lint/suspicious/noExplicitAny: minimal fake Db surface for tests
				db: fake.db as any,
				missionId: "m1",
				sharedDir,
				// biome-ignore lint/suspicious/noExplicitAny: minimal fake MailboxRepository
				mailboxRepo: { post: async () => ({}) } as any,
				monitorPort: 4000,
				monitorToken: "test-token",
				cancelBackgroundJob: () => false,
				controlPlaneUrl: "",
			});
			const cancel = tools.find((t) => t.name === "CancelScheduledMessage");
			if (!cancel) throw new Error("tool missing");
			const result = await cancel.execute("t1", { id: id.toHexString() });
			expect(result.isError).toBeFalsy();
			expect(existsSync(file)).toBe(false);
			// The fake records updates rather than applying them: the document
			// must survive (not deleteOne) and receive a status: cancelled $set.
			expect(fake.getDocs("scheduled_messages")).toHaveLength(1);
			const cancelled = fake.updateOneCalls.find(
				(c) =>
					c.collection === "scheduled_messages" &&
					(c.update as { $set?: { status?: string } }).$set?.status ===
						"cancelled",
			);
			expect(cancelled).toBeDefined();
		} finally {
			rmSync(join(sharedDir, ".."), { recursive: true, force: true });
		}
	});
});
