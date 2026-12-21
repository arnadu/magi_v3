/**
 * The register of work (ADR-0043, docs/plans/factory-backlog.md): one append-only log of events,
 * `reports/register/events.jsonl` in a mission's shared folder, one JSON line per change. An
 * item's state is the replay of its events in order; any field an event carries overrides the
 * earlier value. Written only through the findings-register skill's `items.py`, which validates
 * each event against the JSON Schema generated from this shape
 * (`register-event.schema.json` beside it, kept fresh by a test).
 */
import { z } from "zod";

/** Where an item is in its life: verified → placed → in progress → fixed → done, or closed. */
export const REGISTER_STATES = [
	"verified",
	"placed",
	"in progress",
	"fixed",
	"done",
	"closed",
] as const;

/**
 * The moves an event makes. `open` creates an item (state verified); `note` and `update` add to
 * its history or change its fields without moving it; `reclassify` changes its kind, area or
 * severity with a reason; `reopen` sends a fix back to placed.
 */
export const REGISTER_MOVES = [
	"open",
	"note",
	"update",
	"reclassify",
	"place",
	"start",
	"fix",
	"confirm",
	"reopen",
	"close",
] as const;

/** Why an item left the list without a fix (the sponsor, 2026-12-07: no finding is ignored). */
export const REGISTER_CLOSE_REASONS = [
	"mistake",
	"no longer a finding",
	"duplicate",
	"accepted risk",
	"withdrawn",
] as const;

export const REGISTER_KINDS = ["finding", "deliverable"] as const;
export const REGISTER_AREAS = [
	"security",
	"code",
	"documentation",
	"journeys",
] as const;
export const REGISTER_SEVERITIES = [
	"CRITICAL",
	"HIGH",
	"MEDIUM",
	"LOW",
] as const;

const text = (max: number) => z.string().min(1).max(max);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** A roadmap deliverable's id, as docs/roadmap.json spells it. */
const deliverableId = z
	.string()
	.max(100)
	.regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const RegisterEventSchema = z
	.object({
		/** When, ISO 8601. */
		at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/),
		/** Who: the agent that ran items.py (its OS identity), or `code` for a job. */
		by: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
		/** The item: `<area prefix>-<number>` (MD-007, CR-017, DC-034) or a deliverable's id. */
		id: z.string().regex(/^([A-Z]{2}-\d{3,}|[a-z0-9]+(-[a-z0-9]+)*)$/),
		move: z.enum(REGISTER_MOVES),
		note: text(4000).optional(),
		kind: z.enum(REGISTER_KINDS).optional(),
		title: text(300).optional(),
		owner: z
			.string()
			.regex(/^[a-z][a-z0-9-]{0,39}$/)
			.optional(),
		area: z.enum(REGISTER_AREAS).optional(),
		severity: z.enum(REGISTER_SEVERITIES).optional(),
		/** Another reviewer the item also concerns (a code defect routed to appsec). */
		route: z
			.string()
			.regex(/^[a-z][a-z0-9-]{0,39}$/)
			.optional(),
		/** Where the defect is: `path:line`, as cited. */
		where: z.array(text(400)).max(20).optional(),
		/** How it was found: the report, or the lead's item id and run. */
		found: text(1000).optional(),
		/** The day it was verified: the start of its deadline. */
		foundOn: day.optional(),
		/** What goes wrong, for whom, when. */
		path: text(8000).optional(),
		/** What its owner read to confirm it, at which commit. */
		verified: text(4000).optional(),
		fixProposed: text(4000).optional(),
		/** Other ids of the same work: an official F-NNN, a GitHub issue #N, an alert cs-N. */
		aliases: z
			.array(z.string().regex(/^(F-\d{3,}|#\d+|cs-\d+)$/))
			.max(10)
			.optional(),
		/**
		 * The deliverable this item belongs to: a defect found on that deliverable's work branch,
		 * which holds its merge. Not what addresses the item (that is `deliverables`).
		 */
		parent: deliverableId.optional(),
		/**
		 * The roadmap deliverables that address this item, each with how it does. Many to many: an
		 * ask may take several deliverables, a deliverable answers several asks. Each event that
		 * changes the links carries the whole list (items.py computes it), so the replay's "the
		 * later value wins" keeps every link.
		 */
		deliverables: z
			.array(z.object({ id: deliverableId, how: text(2000) }).strict())
			.max(20)
			.optional(),
		/** A commit (fix) or a mail (a decision) the move rests on. */
		ref: text(200).optional(),
		reason: z.enum(REGISTER_CLOSE_REASONS).optional(),
		/**
		 * Its place in the development lead's line of open items, set by `place`: lower is
		 * sooner. items.py computes it from the item it goes before or after.
		 */
		rank: z.number().finite().optional(),
	})
	.strict();

export type RegisterEvent = z.infer<typeof RegisterEventSchema>;

/** The JSON Schema items.py validates each line against. */
export function registerEventJsonSchema(): Record<string, unknown> {
	return z.toJSONSchema(RegisterEventSchema, { target: "draft-2020-12" });
}
