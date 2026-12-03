import { describe, expect, it } from "vitest";
import { renderCatalogJson } from "../src/baseline/render-json.js";

const catalog = JSON.parse(renderCatalogJson()) as {
	components: { id: string; root: string; paths: string[] }[];
	operations: { id: string; home: string; rules: string[] }[];
	stores: {
		collection: string;
		owner: string;
		alsoWrittenBy: string[];
		entity: string | null;
	}[];
	entities: { id: string; invariants: { id: string }[] }[];
};

describe("docs/product/catalog.json", () => {
	const components = new Set(catalog.components.map((c) => c.id));

	it("names a component for every operation's home and every store's writers", () => {
		for (const o of catalog.operations) expect(components).toContain(o.home);
		for (const s of catalog.stores) {
			expect(components).toContain(s.owner);
			for (const w of s.alsoWrittenBy) expect(components).toContain(w);
		}
	});

	it("links a store to its entity when one is stored there", () => {
		const entities = new Set(catalog.entities.map((e) => e.id));
		const schedules = catalog.stores.find(
			(s) => s.collection === "scheduledMessages",
		);
		expect(schedules?.entity).toBe("schedule");
		for (const s of catalog.stores)
			if (s.entity) expect(entities).toContain(s.entity);
	});

	it("carries each operation's rules", () => {
		const deliver = catalog.operations.find((o) => o.id === "schedule.deliver");
		expect(deliver?.home).toBe("cp-scheduler");
		expect(deliver?.rules).toContain(
			"Each occurrence delivered once, even with two deliverers",
		);
	});
});
