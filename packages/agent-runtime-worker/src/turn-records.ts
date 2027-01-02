/**
 * A turn and the mail it reads come into being together (ADR-0047 §2): the
 * turn record is inserted and its mail marked read in one transaction, so mail
 * is never read without a stored turn that holds it, and a crash at any point
 * leaves either both or neither.
 *
 * The turn number is reserved here, above every number the agent ever used in
 * its conversation or its turn records, so it never goes back (#102) and the
 * record's key is fixed for the whole turn.
 */

import { type MailboxMessage, storedCollection } from "@magi/agent-config";
import type { ClientSession, Db } from "mongodb";
import { freshTurn } from "./agent-stats.js";
import { inTransaction } from "./mongo-transaction.js";

/** A turn the dispatcher started: its reserved number and the mail it reads. */
export interface DispatchedTurn {
	turnNumber: number;
	mail: MailboxMessage[];
}

export interface TurnRecords {
	/**
	 * Start a turn for the agent with all its unread mail. Null when it has none,
	 * or when another reader took the mail or the turn number first.
	 */
	dispatch(agentId: string): Promise<DispatchedTurn | null>;
}

/** Raised inside the transaction to abort it when the mail changed under it. */
class MailTaken extends Error {}

export function createMongoTurnRecords(db: Db, missionId: string): TurnRecords {
	const mailbox = storedCollection(db, "mailbox");
	const turns = storedCollection(db, "agentTurnStats");
	const conversation = storedCollection(db, "conversationMessages");

	async function lastTurnNumber(
		agentId: string,
		session: ClientSession,
	): Promise<number> {
		const [msg, turn] = await Promise.all([
			conversation.findOne(
				{ agentId, missionId },
				{ sort: { turnNumber: -1 }, projection: { turnNumber: 1 }, session },
			),
			turns.findOne(
				{ missionId, agentId },
				{ sort: { turnNumber: -1 }, projection: { turnNumber: 1 }, session },
			),
		]);
		return Math.max(msg?.turnNumber ?? -1, turn?.turnNumber ?? -1);
	}

	return {
		async dispatch(agentId) {
			try {
				return await inTransaction(db, async (session) => {
					const mail = await mailbox
						.find(
							{ missionId, to: agentId, readBy: { $ne: agentId } },
							{ session },
						)
						.sort({ timestamp: 1 })
						.toArray();
					if (mail.length === 0) return null;
					const ids = mail.map((m) => m.id);
					const turnNumber = (await lastTurnNumber(agentId, session)) + 1;
					await turns.insertOne(
						{
							...freshTurn(missionId, agentId, turnNumber, false),
							consumedMail: ids,
						},
						{ session },
					);
					const read = await mailbox.updateMany(
						{
							missionId,
							to: agentId,
							id: { $in: ids },
							readBy: { $ne: agentId },
						},
						{ $addToSet: { readBy: agentId } },
						{ session },
					);
					if (read.modifiedCount !== ids.length) throw new MailTaken();
					return { turnNumber, mail };
				});
			} catch (e) {
				// Another dispatch took the mail, or reserved the same number first
				// (the unique turn index): nothing was written, and that one runs it.
				if (e instanceof MailTaken) return null;
				if ((e as { code?: number }).code === 11000) return null;
				throw e;
			}
		},
	};
}
