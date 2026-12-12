/**
 * The catalog as JSON (docs/product/catalog.json): what scripts that cannot import TypeScript
 * need of it — Software Factory's code-review producer, which tells an investigator what MAGI expects of
 * the code it reads: the component a file belongs to, the operations that component is the home
 * of and their rules, the stores it writes and their entities' invariants. The Markdown documents
 * are for people; this one is for code, so it carries ids rather than prose layout.
 */
import { ENTITIES } from "./entities.js";
import { PLATFORM_INVARIANTS } from "./platform-invariants.js";
import type { ScopedCatalog } from "./scope-shapes.js";
import { PLATFORM_CATALOG } from "./scopes.js";
import { SECURITY_INVARIANTS } from "./security-invariants.js";
import { DATA_STORES } from "./stores.js";
import type { Invariant } from "./types.js";

const invariant = (i: Invariant) => ({
	id: i.id,
	text: i.text,
	enforced: i.enforcedBy.length > 0,
});

export function renderCatalogJson(scopes: readonly ScopedCatalog[]): string {
	const all = [PLATFORM_CATALOG, ...scopes];
	const catalog = {
		about:
			"Generated from packages/agent-config/src/baseline/ by `npm run docs:baseline`; edit the catalog, not this file. A file belongs to the component whose root contains it and one of whose paths matches the rest of its path: `dir/` a directory, `**` the whole root, anything else a glob. Each component, operation and entity carries its scope (ADR-0045); `scopes` lists those beside the platform, and what must always hold in each.",
		components: all.flatMap((k) =>
			k.components.map((c) => ({
				id: c.id,
				scope: k.scope,
				name: c.name,
				layer: c.layer,
				root: c.root,
				paths: c.paths,
			})),
		),
		operations: all.flatMap((k) =>
			k.operations.map((o) => ({
				id: o.id,
				scope: k.scope,
				intent: o.intent,
				actors: o.actors,
				home: o.home,
				rules: o.rules,
				...(o.planned ? { planned: true } : {}),
			})),
		),
		stores: DATA_STORES.map((s) => ({
			collection: s.collection,
			owner: s.owner,
			alsoWrittenBy: (s.alsoWrittenBy ?? []).map((w) => w.component),
			entity:
				ENTITIES.find(
					(e) =>
						e.store.kind === "collection" &&
						e.store.collection === s.collection,
				)?.id ?? null,
		})),
		entities: all.flatMap((k) =>
			k.entities.map((e) => ({
				id: e.id,
				scope: k.scope,
				name: e.name,
				states: e.states.map((s) => s.id),
				invariants: e.invariants.map(invariant),
			})),
		),
		scopes: scopes.map((c) => ({
			id: c.scope,
			title: c.title,
			root: c.root,
			invariants: c.invariants.map(invariant),
		})),
		platformInvariants: PLATFORM_INVARIANTS.map(invariant),
		securityInvariants: SECURITY_INVARIANTS.map(invariant),
	};
	return `${JSON.stringify(catalog, null, "\t")}\n`;
}
