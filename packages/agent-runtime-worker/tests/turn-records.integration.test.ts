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

	it("turn.dispatch-recorded: writes the turn with its mail and marks exactly that mail read", async () => {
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

	async function interruptedTurn(
		turnNumber: number,
		mailIds: string[],
		endedBy: { kind: string; detail?: string },
		interruptions = 0,
	) {
		await db.collection("agentTurnStats").insertOne({
			missionId,
			agentId,
			turnNumber,
			status: "interrupted",
			endedBy,
			consumedMail: mailIds,
			interruptions,
			startedAt: new Date(),
		});
	}

	it("continues an interrupted turn with its mail, under a new number", async () => {
		const a = await post("the work");
		await db
			.collection("mailbox")
			.updateOne({ id: a.id }, { $addToSet: { readBy: agentId } });
		await interruptedTurn(3, [a.id], { kind: "crash" });
		const records = createMongoTurnRecords(db, missionId);
		expect(await records.interrupted(agentId)).toBe(3);
		const result = await records.continueTurn(agentId, 3);
		expect(result && "turn" in result ? result.turn : null).toMatchObject({
			turnNumber: 4,
			continuation: { continues: 3, interruptions: 1 },
		});
		if (!result || !("turn" in result)) throw new Error("not continued");
		expect(result.turn.mail.map((m) => m.id)).toEqual([a.id]);
		const old = await db
			.collection("agentTurnStats")
			.findOne({ missionId, agentId, turnNumber: 3 });
		expect(old).toMatchObject({ status: "continued", continuedBy: 4 });
		const next = await db
			.collection("agentTurnStats")
			.findOne({ missionId, agentId, turnNumber: 4 });
		expect(next).toMatchObject({
			status: "running",
			continues: 3,
			consumedMail: [a.id],
			interruptions: 1,
		});
		expect(await records.interrupted(agentId)).toBeNull();
	});

	it("two callers continuing the same turn: one wins", async () => {
		await interruptedTurn(0, [], { kind: "shutdown" });
		const records = createMongoTurnRecords(db, missionId);
		const results = await Promise.all([
			records.continueTurn(agentId, 0),
			records.continueTurn(agentId, 0),
		]);
		expect(results.filter((r) => r !== null)).toHaveLength(1);
		expect(
			await db
				.collection("agentTurnStats")
				.countDocuments({ missionId, status: "running" }),
		).toBe(1);
	});

	it("fails the chain at the third interruption, and starts nothing", async () => {
		await interruptedTurn(
			7,
			["m1"],
			{ kind: "model-error", detail: "x: overloaded" },
			2,
		);
		const result = await createMongoTurnRecords(db, missionId).continueTurn(
			agentId,
			7,
		);
		expect(result).toEqual({
			failed: {
				turnNumber: 7,
				consumedMail: ["m1"],
				endedBy: {
					kind: "third-interruption",
					detail: "model-error: x: overloaded",
				},
			},
		});
		expect(
			await db
				.collection("agentTurnStats")
				.findOne({ missionId, turnNumber: 7 }),
		).toMatchObject({ status: "failed", interruptions: 3 });
		expect(
			await db.collection("agentTurnStats").countDocuments({ missionId }),
		).toBe(1);
	});

	it("does not count an unreadable history as an interruption", async () => {
		await interruptedTurn(2, [], { kind: "history-unreadable" }, 2);
		const result = await createMongoTurnRecords(db, missionId).continueTurn(
			agentId,
			2,
		);
		expect(result && "turn" in result).toBe(true);
	});
});
