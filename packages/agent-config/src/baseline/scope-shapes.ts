/**
 * The shapes of a catalog written outside this package (ADR-0045): a platform
 * skill's `packages/skills/<name>/baseline.yaml` and a mission's
 * `config/teams/<template>/baseline.yaml`. The same entries as the platform's
 * (`types.ts`), as data: those files are not compiled with this package, so
 * Zod checks here what `tsc` checks for the platform.
 */
import { z } from "zod";
import type { Approval } from "./render-parts.js";
import type {
	Actor,
	Component,
	Entity,
	Instance,
	Invariant,
	Journey,
	Operation,
} from "./types.js";

/** Whose requirement an entry is; taken from where it is written. */
export type Scope = "platform" | `skill:${string}` | `mission:${string}`;

const text = z.string().trim().min(1);
/** A slug, with dots between an entry's name and its part (`work-item.ordered`). */
const id = z.string().regex(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/);
const actorId = z.string().regex(/^([A-Z]{2,3}|[a-z][a-z0-9-]*)$/);
const journeyId = z.string().regex(/^[A-Z]{1,3}-\d{2}$/);
const adr = z.custom<`ADR-${number}`>(
	(v) => typeof v === "string" && /^ADR-\d{4}$/.test(v),
	"not an ADR id (ADR-NNNN)",
);

const ActorShape = z.strictObject({
	id: actorId,
	name: text,
	authority: text,
	reachesThrough: text,
});

const EnforcementShape = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal("test") }),
	z.strictObject({ kind: z.literal("scan"), query: text }),
	z.strictObject({ kind: z.literal("runtime"), where: text }),
	z.strictObject({ kind: z.literal("review") }),
]);

const InvariantShape = z.strictObject({
	id,
	text,
	enforcedBy: z.array(EnforcementShape),
	decidedBy: adr.optional(),
	open: text.optional(),
});

/** A state's id is the value its code stores, spaces included (`in progress`). */
const stateId = z.string().regex(/^[a-z][a-z -]*$/);

const TransitionShape = z.strictObject({
	from: stateId.nullable(),
	event: text,
	to: stateId,
	actors: z.array(actorId).min(1),
	note: text.optional(),
});

/**
 * Transitions read from the policy file the code enforces, so that the rules
 * keep one home. `roles` says which actors hold each role the policy names,
 * except `owner`: those are the policy's own `owners`.
 */
const TransitionsFromShape = z.strictObject({
	/** The policy file, relative to the folder of the catalog. */
	policy: z.string().regex(/^[\w-]+(\/[\w-]+)*\.json$/),
	roles: z.record(z.string(), z.array(actorId).min(1)),
});

const EntityShape = z
	.strictObject({
		id,
		name: text,
		/** A skill or a mission keeps its state in files: collections are the platform's. */
		store: z.strictObject({ kind: z.literal("other"), where: text }),
		states: z
			.array(
				z.strictObject({
					id: stateId,
					meaning: text,
					stored: text.nullable().optional(),
					planned: z.boolean().optional(),
				}),
			)
			.min(1),
		transitions: z.array(TransitionShape).optional(),
		transitionsFrom: TransitionsFromShape.optional(),
		invariants: z.array(InvariantShape).default([]),
		notes: text.optional(),
	})
	.refine(
		(e) => (e.transitions === undefined) !== (e.transitionsFrom === undefined),
		"needs either transitions or transitionsFrom, not both",
	);

/** A particular queue, say, of the entity that says how every queue behaves. */
const InstanceShape = z.strictObject({
	id,
	of: id,
	name: text,
	owner: actorId,
	settings: z.record(text, text),
	planned: z.boolean().optional(),
});

/** The platform's shape without its group: one page holds a scope's operations. */
const OperationShape = z.strictObject({
	id,
	intent: text,
	actors: z.array(actorId).min(1),
	home: id,
	rules: z.array(text),
	read: z.boolean().optional(),
	planned: z.boolean().optional(),
	startedBy: id.optional(),
});

/** A journey is written as its steps: its actors and operations are theirs, so the two cannot disagree. */
const JourneyShape = z
	.strictObject({
		id: journeyId,
		title: text,
		startsWhen: text,
		steps: z
			.array(
				z.strictObject({
					who: z.array(actorId).min(1),
					does: text,
					operations: z.array(id).default([]),
					leaves: text.optional(),
					planned: z.boolean().optional(),
				}),
			)
			.min(1),
		note: text.optional(),
	})
	.transform((j) => ({
		...j,
		actors: [...new Set(j.steps.flatMap((s) => s.who))],
		operations: [...new Set(j.steps.flatMap((s) => s.operations))],
	}));

/** One `baseline.yaml`. Every list may be left out. */
export const ScopedCatalogFileSchema = z.strictObject({
	title: text,
	about: text,
	/** How its entities relate to one another, one statement each. */
	relations: z.array(text).default([]),
	approval: z.strictObject({
		status: z.enum(["draft", "approved"]),
		since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
	}),
	actors: z.array(ActorShape).default([]),
	entities: z.array(EntityShape).default([]),
	instances: z.array(InstanceShape).default([]),
	operations: z.array(OperationShape).default([]),
	journeys: z.array(JourneyShape).default([]),
	invariants: z.array(InvariantShape).default([]),
});
export type ScopedEntityFile = z.infer<typeof EntityShape>;

/** What `transitionsFrom` needs of a policy file; its other fields are its code's. */
export const PolicySchema = z.object({
	owners: z.record(z.string(), z.string()),
	moves: z.record(
		z.string(),
		z.object({
			from: z.union([z.literal("*"), z.array(z.string())]),
			to: z.string().nullable(),
			who: z.array(z.string()).min(1),
			needs: z.array(z.string()),
		}),
	),
});
export type Policy = z.infer<typeof PolicySchema>;

/** The entries of one scope, in the platform's own types. */
export interface Catalog {
	scope: Scope;
	actors: readonly Actor[];
	components: readonly Component[];
	entities: readonly Entity[];
	operations: readonly Omit<Operation, "group">[];
	journeys: readonly Journey[];
	/** Those of no single entity. */
	invariants: readonly Invariant[];
}

/** A catalog read from a `baseline.yaml`. */
export interface ScopedCatalog extends Catalog {
	scope: Exclude<Scope, "platform">;
	/** The skill's or the template's name. */
	name: string;
	title: string;
	about: string;
	/** How its entities relate to one another, one statement each. */
	relations: readonly string[];
	approval: Approval;
	/** The folder the scope covers, from the repository root. */
	root: string;
	/** The policy file an entity's transitions were read from, by entity id. */
	policies: Readonly<Record<string, string>>;
	instances: readonly Instance[];
}
