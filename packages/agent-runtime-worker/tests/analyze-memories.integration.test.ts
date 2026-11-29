/**
 * AnalyzeMemories against real MongoDB, with the queries agents actually send: a handful of
 * keywords, not a phrase. Before the fix every one of 58 live calls found nothing, because the
 * whole query was matched as one literal string.
 */

import { randomUUID } from "node:crypto";
import type { Db, MongoClient } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMongoConversationRepository } from "../src/conversation-repository.js";
import { connectMongo } from "../src/mongo.js";

describe("AnalyzeMemories finds old messages by their keywords", () => {
	// biome-ignore lint/style/noNonNullAssertion: required env var; vitest.setup.ts validates presence
	const MONGODB_URI = process.env.MONGODB_URI!;
	let client: MongoClient;
	let db: Db;
	const missionId = `analyze-memories-${randomUUID()}`;
	const agentId = "mission-copilot";
	const text = (t: string) => ({
		role: "assistant",
		content: [{ type: "text", text: t }],
	});

	beforeAll(async () => {
		({ client, db } = await connectMongo(MONGODB_URI, "magi-test"));
		const at = (d: string) => new Date(`2026-11-${d}T12:00:00Z`);
		await db.collection("conversationMessages").insertMany([
			{
				agentId,
				missionId,
				turnNumber: 1,
				seqInTurn: 0,
				compacted: true,
				savedAt: at("10"),
				message: text(
					"EditObjectiveTree: CODE objective, budgetUsd 15; DOCS budgetUsd 10",
				),
			},
			{
				agentId,
				missionId,
				turnNumber: 2,
				seqInTurn: 0,
				compacted: true,
				savedAt: at("12"),
				message: {
					role: "toolResult",
					toolName: "Bash",
					toolCallId: "t1",
					content: [
						{
							type: "text",
							text: "job bg-6e319989 finished: yfinance refresh ok",
						},
					],
				},
			},
			{
				agentId,
				missionId,
				turnNumber: 3,
				seqInTurn: 0,
				savedAt: at("14"),
				message: text("the budget review is next week"),
			},
			{
				agentId: "someone-else",
				missionId,
				turnNumber: 1,
				seqInTurn: 0,
				savedAt: at("14"),
				message: text("CODE objective budgetUsd 99"),
			},
		]);
	});

	afterAll(async () => {
		await db.collection("conversationMessages").deleteMany({ missionId });
		await client.close();
	});

	it("finds a compacted message holding every keyword, in any order", async () => {
		const repo = createMongoConversationRepository(db);
		const r = await repo.findRelevant(
			agentId,
			missionId,
			"budgetUsd CODE objective",
			5,
		);
		expect(r[0]?.turnNumber).toBe(1);
		expect(r[0]?.matched).toBe(3);
		expect(r.every((x) => !x.excerpt.includes("99"))).toBe(true); // another agent's
	});

	it("ranks partial matches when no message has every word", async () => {
		const repo = createMongoConversationRepository(db);
		const r = await repo.findRelevant(
			agentId,
			missionId,
			"bg-6e319989 background job yfinance",
			5,
		);
		expect(r[0]?.toolName).toBe("Bash");
		expect(r[0]?.matched).toBe(3);
		expect(r[0]?.of).toBe(4);
	});

	it("still finds nothing when nothing matches", async () => {
		const repo = createMongoConversationRepository(db);
		expect(
			await repo.findRelevant(agentId, missionId, "zebra quokka", 5),
		).toEqual([]);
	});
});
