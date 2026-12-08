/**
 * The developer's mailbox (deliverable `developer-address`, docs/plans/review-before-merge.md):
 * in a mission with `mission.developerMailbox`, agents mail `developer`, the party outside the
 * mission who builds the platform. These routes are its only way to read that mail and to answer.
 * Admin only (the CONTROL_API_KEY caller): the developer is not a tenant, and a signed-in user
 * sees a 404 as for a mission it does not own.
 */

import { DEVELOPER_PARTY_ID } from "@magi/agent-config";
import {
	createMongoMailboxRepository,
	MAILBOX_MAX_BODY_BYTES,
	MISSION_COPILOT_AGENT_ID,
} from "@magi/agent-runtime-worker";
import type { Request, RequestHandler, Response } from "express";
import type { AsyncRoutes } from "./async-handler.js";
import { routeParam } from "./async-handler.js";
import { postMailbox } from "./mailbox-writer.js";
import type { MissionDoc, MissionRouteDeps } from "./mission-scope.js";

const MAX_LISTED = 200;
const MAX_SUBJECT_CHARS = 300;

/** The mission, when the caller is the admin and the mission has a developer mailbox; else 404. */
async function developerMission(
	{ col }: MissionRouteDeps,
	req: Request,
	res: Response,
): Promise<MissionDoc | null> {
	if (req.isAdmin !== true) {
		res.status(404).json({ error: "Not found" });
		return null;
	}
	const mission = await col.findOne({ missionId: routeParam(req, "id") });
	if (!mission?.mission?.developerMailbox) {
		res
			.status(404)
			.json({ error: "Not found: no mission with a developer mailbox" });
		return null;
	}
	return mission;
}

// GET /:id/developer/inbox[?all=1&limit=N] — unread mail to the developer, oldest first;
// with all=1, the latest N messages, read or not, newest first.
function getInbox(deps: MissionRouteDeps): RequestHandler {
	return async (req, res) => {
		if (!(await developerMission(deps, req, res))) return;
		const repo = createMongoMailboxRepository(deps.db, routeParam(req, "id"));
		const limit = Math.min(
			Math.max(Number(req.query.limit) || 50, 1),
			MAX_LISTED,
		);
		const messages =
			req.query.all === "1"
				? await repo.list(DEVELOPER_PARTY_ID, { limit })
				: (await repo.listUnread(DEVELOPER_PARTY_ID)).slice(0, limit);
		res.json({
			messages: messages.map((m) => ({
				...m,
				read: m.readBy.includes(DEVELOPER_PARTY_ID),
			})),
		});
	};
}

// POST /:id/developer/read { ids: string[] } — marks those messages read by the developer.
function postRead(deps: MissionRouteDeps): RequestHandler {
	return async (req, res) => {
		if (!(await developerMission(deps, req, res))) return;
		const raw: unknown = req.body?.ids;
		const ids = Array.isArray(raw)
			? raw.filter((id): id is string => typeof id === "string")
			: [];
		if (ids.length > 0) {
			await createMongoMailboxRepository(
				deps.db,
				routeParam(req, "id"),
			).markRead(ids, DEVELOPER_PARTY_ID);
		}
		res.json({ ok: true, marked: ids.length });
	};
}

// POST /:id/developer/send { to: string | string[], subject, body } — mail from the developer to
// agents of the mission (its roster and the mission copilot), waking them like any message.
function postSend(deps: MissionRouteDeps): RequestHandler {
	return async (req, res) => {
		const mission = await developerMission(deps, req, res);
		if (!mission) return;
		const rawTo = req.body?.to;
		const to = (Array.isArray(rawTo) ? rawTo : [rawTo]).filter(
			(t): t is string => typeof t === "string" && t.length > 0,
		);
		const subject = req.body?.subject;
		const body = req.body?.body;
		if (
			to.length === 0 ||
			typeof subject !== "string" ||
			!subject.trim() ||
			typeof body !== "string" ||
			!body.trim()
		) {
			res.status(400).json({ error: "to, subject and body are required" });
			return;
		}
		if (
			subject.length > MAX_SUBJECT_CHARS ||
			body.length > MAILBOX_MAX_BODY_BYTES
		) {
			res.status(400).json({
				error: `subject over ${MAX_SUBJECT_CHARS} characters or body over ${MAILBOX_MAX_BODY_BYTES}`,
			});
			return;
		}
		const roster = new Set([
			...(mission.agents ?? []).map((a) => a.id),
			MISSION_COPILOT_AGENT_ID,
		]);
		const unknown = to.filter((t) => !roster.has(t));
		if (unknown.length > 0) {
			res.status(400).json({
				error: `unknown recipient(s): ${unknown.join(", ")}: not on this mission's roster`,
			});
			return;
		}
		const msg = await postMailbox(deps.db, {
			missionId: routeParam(req, "id"),
			from: DEVELOPER_PARTY_ID,
			to,
			subject,
			body,
		});
		res.json({ ok: true, id: msg.id });
	};
}

export function registerMissionDeveloperRoutes(
	routes: AsyncRoutes,
	deps: MissionRouteDeps,
): void {
	routes.get("/:id/developer/inbox", "message.read", getInbox(deps));
	routes.post("/:id/developer/read", "message.read", postRead(deps));
	routes.post("/:id/developer/send", "message.send", postSend(deps));
}
