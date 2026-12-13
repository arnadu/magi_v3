/**
 * The one loader of the catalog (ADR-0045): the platform's entries from this
 * package, and those of each platform skill and each mission kept in the
 * repository from its `baseline.yaml`. An entry's scope is the file it is
 * written in. `checkScopes` holds what no single file can show: ids unique
 * across scopes, and references only from mission to skill to platform.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import type { z } from "zod";
import { ACTORS } from "./actors.js";
import { COMPONENTS } from "./components.js";
import {
	DELIVERY_ACTORS,
	DELIVERY_ENTITIES,
	DELIVERY_JOURNEYS,
} from "./delivery.js";
import { ENTITIES } from "./entities.js";
import { ENTRY_CLASSES } from "./entry-classes.js";
import { JOURNEYS } from "./journeys.js";
import { OPERATIONS } from "./operations.js";
import { PLATFORM_INVARIANTS } from "./platform-invariants.js";
import {
	type Catalog,
	type Policy,
	PolicySchema,
	type Scope,
	type ScopedCatalog,
	ScopedCatalogFileSchema,
	type ScopedEntityFile,
} from "./scope-shapes.js";
import { SECURITY_INVARIANTS } from "./security-invariants.js";
import type { Component, Entity, Instance, Transition } from "./types.js";

export const PLATFORM_CATALOG: Catalog = {
	scope: "platform",
	actors: [...ACTORS, ...DELIVERY_ACTORS],
	components: COMPONENTS,
	entities: [...ENTITIES, ...DELIVERY_ENTITIES],
	operations: OPERATIONS,
	journeys: [...JOURNEYS, ...DELIVERY_JOURNEYS],
	invariants: [...PLATFORM_INVARIANTS, ...SECURITY_INVARIANTS],
};

/** Where each kind of scope is written, from the repository root. */
const SCOPE_ROOTS = [
	["skill", "packages/skills"],
	["mission", "config/teams"],
] as const;

function parseFile<T>(schema: z.ZodType<T>, path: string, data: unknown): T {
	const r = schema.safeParse(data);
	if (r.success) return r.data;
	const problems = r.error.issues.map(
		(i) => `${i.path.join(".") || "(file)"}: ${i.message}`,
	);
	throw new Error(`[baseline] ${path} is refused: ${problems.join("; ")}`);
}

/** The transitions a policy allows: one per state a move starts from; a move that changes no state makes none. */
export function policyTransitions(
	policy: Policy,
	roles: Readonly<Record<string, readonly string[]>>,
): Transition<string, string>[] {
	const holders = (role: string): readonly string[] => {
		const actors =
			role === "owner" ? Object.values(policy.owners) : roles[role];
		if (!actors)
			throw new Error(
				`[baseline] the policy names the role "${role}", which no actor is given`,
			);
		return actors;
	};
	return Object.entries(policy.moves).flatMap(([move, rule]) => {
		const { to, from, needs } = rule;
		if (to === null) return [];
		if (from === "*")
			throw new Error(
				`[baseline] the move "${move}" goes to ${to} from any state; name the states`,
			);
		const actors = [...new Set(rule.who.flatMap(holders))];
		const note = [
			...(rule.who.includes("owner") ? ["Of the owners, only the item's"] : []),
			...(needs.length > 0 ? [`Needs: ${needs.join(", ")}`] : []),
		].join(". ");
		return (from.length === 0 ? [null] : from).map((f) => ({
			from: f,
			event: move,
			to,
			actors,
			...(note ? { note } : {}),
		}));
	});
}

function toEntity(e: ScopedEntityFile, dir: string, path: string): Entity {
	const { transitionsFrom, transitions: written, ...rest } = e;
	let transitions: readonly Transition<string, string>[] = written ?? [];
	if (transitionsFrom) {
		const policyPath = join(dir, transitionsFrom.policy);
		transitions = policyTransitions(
			parseFile(
				PolicySchema,
				policyPath,
				JSON.parse(readFileSync(policyPath, "utf8")),
			),
			transitionsFrom.roles,
		);
	}
	const declared = new Set(e.states.map((s) => s.id));
	const used = new Set(
		transitions.flatMap((t) => (t.from === null ? [t.to] : [t.from, t.to])),
	);
	const unknown = [...used].filter((s) => !declared.has(s));
	const unreached = [...declared].filter((s) => !used.has(s));
	if (unknown.length > 0 || unreached.length > 0)
		throw new Error(
			`[baseline] ${path}, ${e.id}: states and transitions disagree (not declared: ${unknown.join(", ") || "none"}; in no transition: ${unreached.join(", ") || "none"})`,
		);
	return { ...rest, transitions };
}

/** The component a mission's configuration is (ADR-0045, decision 6). */
function teamComponent(name: string, title: string, root: string): Component {
	return {
		id: `team-${name}`,
		plane: "shared",
		name: `${title}: configuration`,
		responsibility: `What the mission ${title} adds to the platform: its skills with their scripts, its team files and its catalog`,
		layer: 0,
		root,
		paths: ["**"],
	};
}

/** Every `baseline.yaml` of the repository at `repoRoot`, skills first; throws on one that is malformed. */
export function loadScopedCatalogs(repoRoot: string): ScopedCatalog[] {
	return SCOPE_ROOTS.flatMap(([kind, parent]) =>
		readdirSync(join(repoRoot, parent), { withFileTypes: true })
			.filter((d) => d.isDirectory())
			.map((d) => d.name)
			.sort()
			.filter((name) =>
				existsSync(join(repoRoot, parent, name, "baseline.yaml")),
			)
			.map((name): ScopedCatalog => {
				const root = `${parent}/${name}`;
				const path = `${root}/baseline.yaml`;
				const { entities, ...file } = parseFile(
					ScopedCatalogFileSchema,
					path,
					parse(readFileSync(join(repoRoot, path), "utf8")),
				);
				return {
					...file,
					scope: `${kind}:${name}`,
					name,
					root,
					components:
						kind === "mission" ? [teamComponent(name, file.title, root)] : [],
					entities: entities.map((e) =>
						toEntity(e, join(repoRoot, root), path),
					),
					policies: Object.fromEntries(
						entities.flatMap((e) =>
							e.transitionsFrom
								? [[e.id, `${root}/${e.transitionsFrom.policy}`]]
								: [],
						),
					),
				};
			}),
	);
}

type Kind =
	| "actor"
	| "component"
	| "entity"
	| "instance"
	| "operation"
	| "journey"
	| "invariant";

interface Entry {
	kind: Kind;
	id: string;
	scope: Scope;
	refs: { kind: Kind; id: string }[];
	/** Its wording, where another entry's id may be named. */
	prose: string;
}

function entriesOf(c: Catalog & { instances?: readonly Instance[] }): Entry[] {
	const entry = (
		kind: Kind,
		e: { id: string },
		refs: [Kind, readonly string[]][] = [],
	): Entry => ({
		kind,
		id: e.id,
		scope: c.scope,
		refs: refs.flatMap(([k, ids]) => ids.map((id) => ({ kind: k, id }))),
		prose: JSON.stringify(e),
	});
	return [
		...c.actors.map((a) => entry("actor", a)),
		...c.components.map((x) => entry("component", x)),
		...c.entities.map((e) =>
			entry("entity", e, [["actor", e.transitions.flatMap((t) => t.actors)]]),
		),
		...(c.instances ?? []).map((x) =>
			entry("instance", x, [
				["entity", [x.of]],
				["actor", [x.owner]],
			]),
		),
		...c.operations.map((o) =>
			entry("operation", o, [
				["actor", o.actors],
				["component", [o.home]],
				["operation", o.startedBy ? [o.startedBy] : []],
			]),
		),
		...c.journeys.map((j) =>
			entry("journey", j, [
				["actor", j.actors],
				["operation", j.operations],
			]),
		),
		...[...c.entities.flatMap((e) => e.invariants), ...c.invariants].map((i) =>
			entry("invariant", i),
		),
	];
}

/** Whether an entry of `from` may name one of `to`: its own scope, the platform, or, for a mission, a skill. */
function mayName(from: Scope, to: Scope): boolean {
	return (
		from === to ||
		to === "platform" ||
		(from.startsWith("mission:") && to.startsWith("skill:"))
	);
}

/** An id that cannot be taken for an ordinary word, so finding it in prose means it is named. */
const isDistinctive = (e: Entry) => e.kind !== "actor" && /[-.]/.test(e.id);

function names(prose: string, id: string): boolean {
	const isIdChar = (c: string | undefined) =>
		c !== undefined && /[\w-]/.test(c);
	for (let i = prose.indexOf(id); i >= 0; i = prose.indexOf(id, i + 1))
		if (!isIdChar(prose[i - 1]) && !isIdChar(prose[i + id.length])) return true;
	return false;
}

/** What is wrong between the scopes: duplicate ids, references to nothing, references against the direction. */
export function checkScopes(catalogs: readonly Catalog[]): string[] {
	const entries = catalogs.flatMap(entriesOf);
	const problems: string[] = [];
	const byId = new Map<string, Entry>();
	for (const e of entries) {
		const key = `${e.kind} ${e.id}`;
		const first = byId.get(key);
		if (first) problems.push(`${key} is in both ${first.scope} and ${e.scope}`);
		else byId.set(key, e);
	}
	const entryClasses = new Set<string>(ENTRY_CLASSES.map((c) => c.id));
	for (const e of entries)
		if (e.kind === "operation" && entryClasses.has(e.id))
			problems.push(`operation ${e.id} has the id of an entry class`);

	// Of a duplicate id, only the first entry is what the id names.
	const distinctive = entries.filter(
		(e) => isDistinctive(e) && byId.get(`${e.kind} ${e.id}`) === e,
	);
	for (const e of entries) {
		const against = new Set<string>();
		for (const r of e.refs) {
			const target = byId.get(`${r.kind} ${r.id}`);
			if (!target)
				problems.push(
					`${e.scope}: ${e.kind} ${e.id} names the ${r.kind} ${r.id}, which is in no catalog`,
				);
			else if (!mayName(e.scope, target.scope))
				against.add(`${target.kind} ${target.id} of ${target.scope}`);
		}
		for (const t of distinctive)
			if (!mayName(e.scope, t.scope) && names(e.prose, t.id))
				against.add(`${t.kind} ${t.id} of ${t.scope}`);
		for (const a of against)
			problems.push(`${e.scope}: ${e.kind} ${e.id} may not name the ${a}`);
	}
	return problems;
}
