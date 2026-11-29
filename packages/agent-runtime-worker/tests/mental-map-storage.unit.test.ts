import { describe, expect, it } from "vitest";
import { takeChangedMentalMap } from "../src/agent-runner-turn.js";

describe("the mental map stored with assistant messages", () => {
	it("is stored the first time, then only when it changes", () => {
		const state = { mentalMapHtml: "<p>start</p>", lastStoredMentalMap: null };
		expect(takeChangedMentalMap(state)).toBe("<p>start</p>");
		expect(takeChangedMentalMap(state)).toBeUndefined();
		state.mentalMapHtml = "<p>edited</p>";
		expect(takeChangedMentalMap(state)).toBe("<p>edited</p>");
		expect(takeChangedMentalMap(state)).toBeUndefined();
	});

	it("is not stored again when a turn starts from the copy already stored", () => {
		const state = {
			mentalMapHtml: "<p>same</p>",
			lastStoredMentalMap: "<p>same</p>",
		};
		expect(takeChangedMentalMap(state)).toBeUndefined();
	});
});
