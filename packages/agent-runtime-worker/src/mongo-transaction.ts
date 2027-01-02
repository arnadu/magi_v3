/**
 * One MongoDB transaction around `work` (ADR-0047): either every write in it
 * lands or none does. The driver retries a transient transaction error and an
 * unknown commit result itself; `work` may therefore run more than once, so
 * it must compute its result from what it reads inside the transaction, never
 * from state kept across attempts.
 */

import type { ClientSession, Db } from "mongodb";

/** Longest a commit may take before it is abandoned and retried by the driver. */
const MAX_COMMIT_MS = 10_000;

export async function inTransaction<T>(
	db: Db,
	work: (session: ClientSession) => Promise<T>,
): Promise<T> {
	const session = db.client.startSession();
	try {
		return await session.withTransaction(work, {
			maxCommitTimeMS: MAX_COMMIT_MS,
		});
	} finally {
		await session.endSession();
	}
}
