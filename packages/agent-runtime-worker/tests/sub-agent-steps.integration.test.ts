/**
 * A sub-agent's stored steps against real MongoDB (ADR-0047 §4): read back in
 * order with the start marker, and by value only within one mission, agent,
 * call and job — a job's steps are never a turn's, and never another job's.
 */

import { randomUUID } from "node:crypto";
import type { Message } from "@mariozechner/pi-ai";
import type { Db, MongoClient } from "mongodb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMongoConversationRepository } from "../src/conversation-repository.js";
import { connectMongo } from "../src/mongo.js";

const user = (content: string): Message => ({
	role: "user",
	content,
	timestamp: 1,
});

describe("sub-agent steps (ADR-0047 §4)", () => {
	// biome-ignore lint/style/noNonNullAssertion: required env var; vitest.setup.ts validates presence
	const MONGODB_URI = process.env.MONGODB_URI!;
	let client: MongoClient;
	let db: Db;
	let missionId: string;

	beforeEach(async () => {
		({ client, db } = await connectMongo(MONGODB_URI, "magi-test"));
		missionId = `test-sub-agent-steps-${randomUUID()}`;
	});

	afterEach(async () => {
		await db.collection("conversationMessages").deleteMany({
			missionId: { $in: [missionId, `${missionId}-other`] },
		});
		await client.close();
	});

	it("reads a call's steps in order, with its start marker, scoped to mission, agent, call and job", async () => {
		const repo = createMongoConversationRepository(db);
		await repo.append("a1", missionId, [
			{
				turnNumber: 4,
				parentToolUseId: "c1",
				message: user("first"),
				subAgent: {
					tool: "Investigate",
					reference: { name: "r", commit: "abc" },
				},
			},
		]);
		await repo.append("a1", missionId, [
			{ turnNumber: 4, parentToolUseId: "c1", message: user("second") },
		]);
		await repo.append("a1", missionId, [
			{ turnNumber: 5, parentToolUseId: "c1", message: user("continued") },
		]);
		// The same call id elsewhere: a job, another job, another agent, another mission.
		await repo.append("a1", missionId, [
			{
				turnNumber: 0,
				parentToolUseId: "c1",
				jobId: "job-1",
				message: user("job-1"),
			},
			{
				turnNumber: 0,
				parentToolUseId: "c1",
				jobId: "job-2",
				message: user("job-2"),
			},
		]);
		await repo.append("a2", missionId, [
			{ turnNumber: 4, parentToolUseId: "c1", message: user("a2") },
		]);
		await repo.append("a1", `${missionId}-other`, [
			{ turnNumber: 4, parentToolUseId: "c1", message: user("other mission") },
		]);

		const turn = await repo.loadSubAgentSteps("a1", missionId, "c1");
		expect(turn.map((s) => (s.message as { content: string }).content)).toEqual(
			["first", "second", "continued"],
		);
		expect(turn[0].subAgent?.reference?.commit).toBe("abc");
		expect(turn[1].subAgent).toBeUndefined();

		const job = await repo.loadSubAgentSteps("a1", missionId, "c1", "job-1");
		expect(job.map((s) => (s.message as { content: string }).content)).toEqual([
			"job-1",
		]);

		// None of them is part of the agent's own history.
		expect(await repo.load("a1", missionId)).toEqual([]);
	});
});
