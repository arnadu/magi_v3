/**
 * The scopes of the catalog (ADR-0045): the platform's entries, and those of
 * platform skills and missions in their `baseline.yaml`. Ids are unique across
 * scopes; references run only from mission to skill to platform.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	type Catalog,
	checkScopes,
	loadScopedCatalogs,
	PLATFORM_CATALOG,
} from "../src/baseline/index.js";
import { policyTransitions } from "../src/baseline/scopes.js";
import { loadTeamConfig } from "../src/loader.js";

const ROOT = join(__dirname, "..", "..", "..");
const SCOPES = loadScopedCatalogs(ROOT);

const empty = {
	actors: [],
	components: [],
	entities: [],
	operations: [],
	journeys: [],
	invariants: [],
};
const actor = (id: string) => ({
	id,
	name: id,
	authority: "x",
	reachesThrough: "x",
});
const operation = (id: string, more: object = {}) => ({
	id,
	intent: "x",
	actors: ["OP"],
	home: "core",
	rules: [],
	...more,
});
const component = (id: string) => ({
	id,
	plane: "shared" as const,
	name: id,
	responsibility: "x",
	layer: 0,
	root: id,
	paths: ["**"],
});
const platform: Catalog = {
	...empty,
	scope: "platform",
	actors: [actor("OP")],
	components: [component("core")],
	operations: [operation("file.write")],
};
const skill: Catalog = {
	...empty,
	scope: "skill:queue",
	operations: [operation("queue.run", { startedBy: "file.write" })],
};
const mission: Catalog = {
	...empty,
	scope: "mission:team",
	actors: [actor("reviewer")],
	journeys: [
		{
			id: "T-01",
			title: "x",
			actors: ["OP", "reviewer"],
			operations: ["file.write", "queue.run"],
		},
	],
};

describe("the scopes of the catalog", () => {
	it("catalog.scopes-hold: the repository's hold together, unique ids, references that exist and run one way", () => {
		expect(checkScopes([PLATFORM_CATALOG, ...SCOPES])).toEqual([]);
	});

	it("accept a mission naming a skill's entries and the platform's", () => {
		expect(checkScopes([platform, skill, mission])).toEqual([]);
	});

	it("refuse an id used in two scopes", () => {
		const twice = { ...mission, operations: [operation("file.write")] };
		expect(checkScopes([platform, skill, twice])).toEqual([
			"operation file.write is in both platform and mission:team",
		]);
	});

	it("refuse a reference from the platform to a mission, or from a skill to one", () => {
		for (const from of [platform, skill]) {
			const others = [platform, skill].filter((c) => c !== from);
			const wrong = {
				...from,
				operations: [
					...from.operations,
					operation("x.do", { actors: ["reviewer"] }),
				],
			};
			expect(checkScopes([...others, wrong, mission])).toEqual([
				`${from.scope}: operation x.do may not name the actor reviewer of mission:team`,
			]);
		}
	});

	it("refuse a mission's id in the platform's wording", () => {
		const wrong = {
			...platform,
			operations: [operation("file.write", { rules: ["As T-01 requires"] })],
		};
		expect(checkScopes([wrong, skill, mission])).toEqual([
			"platform: operation file.write may not name the journey T-01 of mission:team",
		]);
	});

	it("refuse a reference to an entry no catalog holds", () => {
		const wrong = {
			...skill,
			operations: [operation("q.run", { home: "gone" })],
		};
		expect(checkScopes([platform, wrong])).toEqual([
			"skill:queue: operation q.run names the component gone, which is in no catalog",
		]);
	});

	it("give every agent of a mission with a catalog its place among the actors", () => {
		for (const c of SCOPES.filter((s) => s.scope.startsWith("mission:"))) {
			const team = loadTeamConfig(join(ROOT, `${c.root}.yaml`));
			const actors = c.actors.map((a) => a.id);
			const missing = team.agents
				.map((a) => a.id)
				.filter((a) => !actors.includes(a));
			expect(missing, c.scope).toEqual([]);
		}
	});
});

describe("transitions read from a policy", () => {
	const policy = {
		owners: { AA: "ann", BB: "bob" },
		moves: {
			open: { from: [], to: "new", who: ["owner"], needs: ["title"] },
			note: { from: "*" as const, to: null, who: ["any"], needs: [] },
			end: {
				from: ["new", "held"],
				to: "done",
				who: ["owner", "lead"],
				needs: [],
			},
		},
	};

	it("give one transition per state a move starts from, and none for a move that changes no state", () => {
		expect(policyTransitions(policy, { lead: ["lea"], any: ["AG"] })).toEqual([
			{
				from: null,
				event: "open",
				to: "new",
				actors: ["ann", "bob"],
				note: "Of the owners, only the item's. Needs: title",
			},
			{
				from: "new",
				event: "end",
				to: "done",
				actors: ["ann", "bob", "lea"],
				note: "Of the owners, only the item's",
			},
			{
				from: "held",
				event: "end",
				to: "done",
				actors: ["ann", "bob", "lea"],
				note: "Of the owners, only the item's",
			},
		]);
	});

	it("refuse a role no actor holds", () => {
		expect(() => policyTransitions(policy, {})).toThrow(/role "lead"/);
	});
});

describe("a baseline.yaml", () => {
	let dir = "";
	afterEach(() => rmSync(dir, { recursive: true, force: true }));

	function load(yaml: string) {
		dir = mkdtempSync(join(tmpdir(), "scopes-"));
		const file = join(dir, "packages/skills/queue/baseline.yaml");
		mkdirSync(dirname(file), { recursive: true });
		mkdirSync(join(dir, "config/teams"), { recursive: true });
		writeFileSync(
			file,
			`title: Queue\nabout: x\napproval: { status: draft, since: "2026-01-01" }\n${yaml}`,
		);
		return loadScopedCatalogs(dir);
	}

	it("takes its scope from its folder", () => {
		expect(load("").map((c) => [c.scope, c.root])).toEqual([
			["skill:queue", "packages/skills/queue"],
		]);
	});

	it("is refused, naming the file and the field, when a field is unknown", () => {
		expect(() => load("scope: platform\n")).toThrow(
			/packages\/skills\/queue\/baseline\.yaml is refused.*scope/,
		);
	});

	it("takes a journey's actors and operations from its steps", () => {
		const [queue] = load(`journeys:
  - id: Q-01
    title: Work the queue
    startsWhen: hourly
    steps:
      - { who: [JOB], does: lists, operations: [queue.list] }
      - { who: [JOB, AG], does: works, operations: [queue.run, queue.list], planned: true }
`);
		expect(queue?.journeys[0]).toMatchObject({
			actors: ["JOB", "AG"],
			operations: ["queue.list", "queue.run"],
		});
	});

	it("may hold an instance of an entity, whose entity and owner must exist", () => {
		const [queue] = load(`instances:
  - { id: code-queue, of: gone, name: Code, owner: nobody, settings: { Runs: hourly } }
`);
		if (!queue) throw new Error("no catalog was loaded");
		expect(checkScopes([queue])).toEqual([
			"skill:queue: instance code-queue names the entity gone, which is in no catalog",
			"skill:queue: instance code-queue names the actor nobody, which is in no catalog",
		]);
	});

	it("is refused when a journey has no steps", () => {
		expect(() =>
			load(
				"journeys: [{ id: Q-01, title: x, startsWhen: hourly, steps: [] }]\n",
			),
		).toThrow(/journeys\.0\.steps/);
	});

	it("is refused when a transition names a state the entity does not declare", () => {
		expect(() =>
			load(`entities:
  - id: item
    name: Item
    store: { kind: other, where: a file }
    states: [{ id: new, meaning: x }]
    transitions: [{ from: null, event: x, to: gone, actors: [OP] }]
`),
		).toThrow(/not declared: gone; in no transition: new/);
	});
});
