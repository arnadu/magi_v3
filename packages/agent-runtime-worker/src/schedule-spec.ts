/**
 * What a schedule file may say (`shared/schedules/<label>.json`): the fields the platform acts on,
 * checked against the mission's roster and the file's author. Only the sanitised spec leaves here.
 */

import { isAbsolute } from "node:path";
import type { ScheduledJobSpec } from "@magi/agent-config";
import { resolveDeliverAt } from "./mission-copilot-schedule-input.js";

const MAX_ARGS = 64;
const MAX_ARG_LEN = 4096;

export type ParsedMessage = {
	kind: "message";
	to: string[];
	subject: string;
	body: string;
	cron: string;
	deliverAt: Date;
};
export type ParsedJob = {
	kind: "job";
	jobSpec: ScheduledJobSpec;
	cron: string;
	deliverAt: Date;
};
export type Parsed = ParsedMessage | ParsedJob;
export type Rejected = { reject: string };

function isStringArray(v: unknown, max: number, maxLen: number): v is string[] {
	return (
		Array.isArray(v) &&
		v.length <= max &&
		v.every((s) => typeof s === "string" && s.length <= maxLen)
	);
}

function validateJobSpec(
	js: unknown,
	owner: string,
	roster: ReadonlySet<string>,
): ScheduledJobSpec | Rejected {
	if (!js || typeof js !== "object" || Array.isArray(js)) {
		return { reject: "jobSpec must be an object" };
	}
	const j = js as Record<string, unknown>;
	if (j.agentId !== owner) {
		return {
			reject: `jobSpec.agentId "${String(j.agentId)}" but the file is owned by "${owner}" — a scheduled job runs as whoever created the schedule`,
		};
	}
	if (typeof j.scriptPath !== "string" || !isAbsolute(j.scriptPath)) {
		return { reject: "jobSpec.scriptPath must be an absolute path" };
	}
	const args = j.args ?? [];
	if (!isStringArray(args, MAX_ARGS, MAX_ARG_LEN)) {
		return {
			reject: `jobSpec.args must be up to ${MAX_ARGS} strings of at most ${MAX_ARG_LEN} characters`,
		};
	}
	const spec: ScheduledJobSpec = {
		agentId: owner,
		scriptPath: j.scriptPath,
		args,
	};
	if (j.notifyAgentId !== undefined) {
		const notifyAgentId = String(j.notifyAgentId);
		if (!roster.has(notifyAgentId)) {
			return {
				reject: `jobSpec.notifyAgentId "${notifyAgentId}" is not an agent of this mission`,
			};
		}
		spec.notifyAgentId = notifyAgentId;
	}
	if (j.notifySubject !== undefined) {
		const notifySubject = String(j.notifySubject);
		if (notifySubject.length > 200) {
			return { reject: "jobSpec.notifySubject must be at most 200 characters" };
		}
		spec.notifySubject = notifySubject;
	}
	return spec;
}

function validateMessageFields(
	spec: Record<string, unknown>,
	roster: ReadonlySet<string>,
): Omit<ParsedMessage, "kind" | "cron" | "deliverAt"> | Rejected {
	if (!isStringArray(spec.to, 20, 128) || spec.to.length === 0) {
		return { reject: "to must name 1–20 recipients" };
	}
	const to = [...new Set(spec.to.map((t) => t.trim()).filter(Boolean))];
	const unknown = to.filter((t) => !roster.has(t));
	if (unknown.length > 0) {
		return {
			reject: `unknown recipient(s) ${unknown.join(", ")} — not agents of this mission`,
		};
	}
	const { subject, body } = spec;
	if (typeof subject !== "string" || !subject.trim() || subject.length > 200) {
		return { reject: "subject must be 1–200 characters" };
	}
	if (typeof body !== "string" || !body.trim() || body.length > 20_000) {
		return { reject: "body must be 1–20000 characters" };
	}
	return { to, subject, body };
}

/**
 * Validate one parsed file against the roster and the author. Returns the
 * sanitised spec (only the fields the platform acts on) or the refusal.
 */
export function validateScheduleSpec(
	raw: unknown,
	label: string,
	owner: string,
	roster: ReadonlySet<string>,
	now: () => Date,
): Parsed | Rejected {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		return { reject: "not a JSON object" };
	}
	const spec = raw as Record<string, unknown>;
	if (spec.label !== undefined && spec.label !== label) {
		return {
			reject: `label "${String(spec.label)}" does not match the file name "${label}"`,
		};
	}
	if (typeof spec.cron !== "string" || !spec.cron.trim()) {
		return { reject: "cron is required (5-field expression)" };
	}
	const when = resolveDeliverAt(undefined, spec.cron, () => now().getTime());
	if ("error" in when) return { reject: when.error };
	const common = { cron: spec.cron, deliverAt: when.deliverAt };

	if (spec.jobSpec !== undefined) {
		const jobSpec = validateJobSpec(spec.jobSpec, owner, roster);
		if ("reject" in jobSpec) return jobSpec;
		return { kind: "job", jobSpec, ...common };
	}
	const message = validateMessageFields(spec, roster);
	if ("reject" in message) return message;
	return { kind: "message", ...message, ...common };
}
