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

import {
	type AgentTurnStats,
	type MailboxMessage,
	type StoredDocs,
	storedCollection,
	type TurnEnd,
} from "@magi/agent-config";
import type { ClientSession, Collection, Db } from "mongodb";
import { freshTurn } from "./agent-stats.js";
import { inTransaction } from "./mongo-transaction.js";

/** Interruptions in one chain of continued turns before it is failed. */
export const MAX_INTERRUPTIONS = 3;

/** What a continuing turn picks up: the turn it continues and why that one stopped. */
export interface ContinuationOf {
	continues: number;
	endedBy: TurnEnd;
	/** Interruptions in the chain so far, this one included. */
	interruptions: number;
}

/** A turn the dispatcher started: its reserved number and the mail it reads. */
export interface DispatchedTurn {
	turnNumber: number;
	mail: MailboxMessage[];
	/** Set when the turn continues an interrupted one (ADR-0047). */
	continuation?: ContinuationOf;
}

/** An interrupted turn that reached the last interruption, closed as failed. */
export interface FailedChain {
	turnNumber: number;
	consumedMail: string[];
	endedBy: TurnEnd;
}

export type ContinueResult =
	| { turn: DispatchedTurn }
	| { failed: FailedChain }
	/** Another caller continued it first. */
	| null;

export interface TurnRecords {
	/**
	 * Start a turn for the agent with all its unread mail. Null when it has none,
	 * or when another reader took the mail or the turn number first.
	 */
	dispatch(agentId: string): Promise<DispatchedTurn | null>;
	/** The agent's oldest interrupted turn, or null. */
	interrupted(agentId: string): Promise<number | null>;
	/**
	 * Continue an interrupted turn: it becomes `continued`, and a new running
	 * turn holds its mail. At the last interruption it is closed `failed`
	 * instead. Matched only while it is interrupted, so two callers cannot
	 * both continue it.
	 */
	continueTurn(agentId: string, turnNumber: number): Promise<ContinueResult>;
}

/**
 * An agent's next turn, for every caller that runs turns (the dispatcher, the
 * control copilot): the continuation of its interrupted turn if it has one
 * (new mail waits for the turn after), else a turn with its unread mail.
 * A chain at its last interruption is closed failed and reported through
 * `onFailed`; the agent then takes its new mail. Null when there is nothing
 * to run or another caller got there first.
 */
export async function nextTurn(
	turnRecords: TurnRecords,
	agentId: string,
	onFailed: (failed: FailedChain) => void,
): Promise<DispatchedTurn | null> {
	const interrupted = await turnRecords.interrupted(agentId);
	if (interrupted === null) return turnRecords.dispatch(agentId);
	const result = await turnRecords.continueTurn(agentId, interrupted);
	if (result === null) return null;
	if ("turn" in result) return result.turn;
	onFailed(result.failed);
	return turnRecords.dispatch(agentId);
}

/** What the operator is told when a chain of interruptions ends failed. */
export function failedChainMessage(
	agentId: string,
	failed: FailedChain,
): string {
	return (
		`Agent "${agentId}" was interrupted ${MAX_INTERRUPTIONS} times on the same work ` +
		`(turn ${failed.turnNumber}, last: ${failed.endedBy.detail}); the turn is closed as ` +
		`failed and its mail (${failed.consumedMail.join(", ") || "none"}) stays read. ` +
		"Investigate with ReadAgentSessionDetail before deciding what to do with it."
	);
}

/** Raised inside a transaction to abort it when another caller got there first. */
class MailTaken extends Error {}

export function createMongoTurnRecords(db: Db, missionId: string): TurnRecords {
	const mailbox = storedCollection(db, "mailbox");
	const turns = storedCollection(db, "agentTurnStats");
	const conversation = storedCollection(db, "conversationMessages");

	const cols = { mailbox, turns, conversation, missionId };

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
					const turnNumber = (await lastTurnNumber(cols, agentId, session)) + 1;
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

		async interrupted(agentId) {
			const doc = await turns.findOne(
				{ missionId, agentId, status: "interrupted" },
				{ sort: { turnNumber: 1 }, projection: { turnNumber: 1 } },
			);
			return doc?.turnNumber ?? null;
		},

		async continueTurn(agentId, turnNumber) {
			try {
				return await inTransaction(db, (session) =>
					continueInTransaction(cols, agentId, turnNumber, session),
				);
			} catch (e) {
				if (e instanceof MailTaken) return null;
				if ((e as { code?: number }).code === 11000) return null;
				throw e;
			}
		},
	};
}

interface Cols {
	mailbox: Collection<MailboxMessage>;
	turns: Collection<AgentTurnStats>;
	conversation: Collection<StoredDocs["conversationMessages"]>;
	missionId: string;
}

async function lastTurnNumber(
	{ turns, conversation, missionId }: Cols,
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

/** The body of continueTurn, inside its transaction. */
async function continueInTransaction(
	cols: Cols,
	agentId: string,
	turnNumber: number,
	session: ClientSession,
): Promise<ContinueResult> {
	const { mailbox, turns, missionId } = cols;
	const open = {
		missionId,
		agentId,
		turnNumber,
		status: "interrupted" as const,
	};

	const old = await turns.findOne(open, { session });
	if (!old) return null;
	const endedBy: TurnEnd = old.endedBy ?? { kind: "crash" };
	// A compacted history is the platform's repair, not the agent's failure.
	const interruptions =
		(old.interruptions ?? 0) + (endedBy.kind === "history-unreadable" ? 0 : 1);
	const consumedMail = old.consumedMail ?? [];
	if (interruptions >= MAX_INTERRUPTIONS) {
		const failedBy: TurnEnd = {
			kind: "third-interruption",
			detail: `${endedBy.kind}${endedBy.detail ? `: ${endedBy.detail}` : ""}`,
		};
		const closed = await turns.updateOne(
			open,
			{ $set: { status: "failed", endedBy: failedBy, interruptions } },
			{ session },
		);
		if (closed.matchedCount === 0) throw new MailTaken();
		return { failed: { turnNumber, consumedMail, endedBy: failedBy } };
	}
	const next = (await lastTurnNumber(cols, agentId, session)) + 1;
	const claimed = await turns.updateOne(
		open,
		{ $set: { status: "continued", continuedBy: next } },
		{ session },
	);
	if (claimed.matchedCount === 0) throw new MailTaken();
	await turns.insertOne(
		{
			...freshTurn(missionId, agentId, next, false),
			consumedMail,
			continues: turnNumber,
			interruptions,
		},
		{ session },
	);
	const mail = await mailbox
		.find({ missionId, id: { $in: consumedMail } }, { session })
		.sort({ timestamp: 1 })
		.toArray();
	return {
		turn: {
			turnNumber: next,
			mail,
			continuation: { continues: turnNumber, endedBy, interruptions },
		},
	};
}
