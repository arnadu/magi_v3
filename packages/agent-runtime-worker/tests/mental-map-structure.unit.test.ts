import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

// The mental-map tools reach only elements with an id, and replace or remove them whole. A
// section, its heading and its instructions are the structure an agent's designer chose: they
// must carry no id, or one edit erases them. The ids belong to the content inside.

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const TEAMS = join(REPO, "config", "teams");
const COPILOT_MAP = join(
	HERE,
	"..",
	"prompts",
	"mission-copilot-mental-map.html",
);

/** Ids that would let an edit erase designed structure: on a section, or around a heading. */
function structureIds(html: string): string[] {
	const doc = new JSDOM(`<body>${html}</body>`).window.document;
	return Array.from(doc.querySelectorAll("[id]"))
		.filter(
			(el) =>
				el.tagName === "SECTION" ||
				el.querySelector("h1,h2,h3,h4,h5,h6") !== null,
		)
		.map((el) => el.id);
}

function shippedMaps(): { where: string; html: string }[] {
	const maps: { where: string; html: string }[] = [];
	for (const file of readdirSync(TEAMS).filter((f) => f.endsWith(".yaml"))) {
		const team = parse(readFileSync(join(TEAMS, file), "utf8")) as {
			agents?: { id: string; initialMentalMap?: string }[];
		};
		for (const agent of team.agents ?? []) {
			if (agent.initialMentalMap)
				maps.push({
					where: `${file} ${agent.id}`,
					html: agent.initialMentalMap,
				});
		}
	}
	maps.push({
		where: "mission copilot",
		html: readFileSync(COPILOT_MAP, "utf8"),
	});
	return maps;
}

describe("mental map structure", () => {
	it("flags an id on a section or on an element holding a heading, not on content", () => {
		expect(structureIds('<section id="a"><p>x</p></section>')).toEqual(["a"]);
		expect(structureIds('<div id="b"><h2>B</h2><p>x</p></div>')).toEqual(["b"]);
		expect(
			structureIds(
				'<section><h2>C</h2><ul id="c"><li id="c1">x</li></ul></section>',
			),
		).toEqual([]);
	});

	it("every shipped initial mental map keeps its sections and headings out of reach", () => {
		const maps = shippedMaps();
		expect(maps.length).toBeGreaterThan(10);
		const offenders = maps
			.map(({ where, html }) => ({ where, ids: structureIds(html) }))
			.filter((m) => m.ids.length > 0);
		expect(offenders).toEqual([]);
	});
});
