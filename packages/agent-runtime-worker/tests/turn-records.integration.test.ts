/**
 * The dispatch transaction against real MongoDB (ADR-0047 §2): a turn and the
 * mail it reads are written together, the turn number continues above every
 * number the agent ever used, and two dispatches racing for the same mail
 * start one turn.
 */

import { randomUUID } from "node:crypto";
import type { Db, MongoClient } from "mongodb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMongoMailboxRepository } from "../src/mailbox.js";
import { connectMongo } from "../src/mongo.js";
import { createMongoTurnRecords } from "../src/turn-records.js";

describe("turn records: dispatch (ADR-0047)", () => {
	// biome-ignore lint/style/noNonNullAssertion: required env var; vitest.setup.ts validates presence
	const MONGODB_URI = process.env.MONGODB_URI!;
	let client: MongoClient;
	let db: Db;
	let missionId: string;
	const agentId = "alpha";

	beforeEach(async () => {
		({ client, db } = await connectMongo(MONGODB_URI, "magi-test"));
		missionId = `test-turn-records-${randomUUID()}`;
	});

	afterEach(async () => {
		for (const c of ["mailbox", "agentTurnStats", "conversationMessages"])
			await db.collection(c).deleteMany({ missionId });
		await client.close();
	});

	async function post(subject: string) {
		return createMongoMailboxRepository(db, missionId).post({
			missionId,
			from: "user",
			to: [agentId],
			subject,
			body: subject,
		});
	}

	it("writes the turn with its mail and marks exactly that mail read", async () => {
		const a = await post("one");
		const b = await post("two");
		const turn = await createMongoTurnRecords(db, missionId).dispatch(agentId);
		expect(turn?.turnNumber).toBe(0);
		expect(turn?.mail.map((m) => m.id)).toEqual([a.id, b.id]);
		const record = await db
			.collection("agentTurnStats")
			.findOne({ missionId, agentId, turnNumber: 0 });
		expect(record).toMatchObject({
			status: "running",
			consumedMail: [a.id, b.id],
			interruptions: 0,
		});
		expect(
			await createMongoMailboxRepository(db, missionId).hasUnread(agentId),
		).toBe(false);
	});

	it("writes nothing when there is no mail", async () => {
		expect(
			await createMongoTurnRecords(db, missionId).dispatch(agentId),
		).toBeNull();
		expect(
			await db.collection("agentTurnStats").countDocuments({ missionId }),
		).toBe(0);
	});

	it("reserves the number above both the conversation and the turn records (#102)", async () => {
		await db.collection("conversationMessages").insertOne({
			agentId,
			missionId,
			turnNumber: 54,
			seqInTurn: 0,
			compacted: true,
			message: { role: "user", content: "old", timestamp: 0 },
			savedAt: new Date(),
		});
		await db.collection("agentTurnStats").insertOne({
			missionId,
			agentId,
			turnNumber: 57,
			status: "complete",
		});
		await post("next");
		const turn = await createMongoTurnRecords(db, missionId).dispatch(agentId);
		expect(turn?.turnNumber).toBe(58);
	});

	it("two dispatches racing for the same mail start one turn", async () => {
		await post("contested");
		const records = createMongoTurnRecords(db, missionId);
		const results = await Promise.all([
			records.dispatch(agentId),
			records.dispatch(agentId),
		]);
		expect(results.filter((r) => r !== null)).toHaveLength(1);
		expect(
			await db.collection("agentTurnStats").countDocuments({ missionId }),
		).toBe(1);
		const mail = await db.collection("mailbox").findOne({ missionId });
		expect(mail?.readBy).toEqual([agentId]);
	});
});
