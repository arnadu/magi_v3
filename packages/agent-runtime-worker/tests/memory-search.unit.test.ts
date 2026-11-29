import { describe, expect, it } from "vitest";
import {
	excerptAround,
	MAX_QUERY_WORDS,
	matchedWords,
	queryWords,
} from "../src/memory-search.js";

describe("AnalyzeMemories' reading of a query", () => {
	it("splits keywords, lower-cases them, drops punctuation and repeats", () => {
		expect(queryWords("SEC-T6 doneWhen, check SEC-T6 (skills)")).toEqual([
			"sec-t6",
			"donewhen",
			"check",
			"skills",
		]);
	});

	it("caps the query's length and its words (F-022)", () => {
		expect(queryWords("x".repeat(10_000))[0]?.length).toBe(200);
		expect(queryWords("a1 b2 c3 d4 e5 f6 g7 h8 i9 j10")).toHaveLength(
			MAX_QUERY_WORDS,
		);
	});

	it("escapes regular-expression characters so a word matches literally", () => {
		expect(queryWords("a.b*c")).toEqual(["a\\.b\\*c"]);
		expect(matchedWords("value a.b*c here", queryWords("a.b*c"))).toBe(1);
		expect(matchedWords("value aXbbc here", queryWords("a.b*c"))).toBe(0);
	});

	it("counts the words a message contains, whatever their order", () => {
		const words = queryWords("budget objectives CODE");
		expect(
			matchedWords(
				"The CODE objective's budget was $15; objectives list",
				words,
			),
		).toBe(3);
		expect(matchedWords("budget only", words)).toBe(1);
	});

	it("excerpts around the first word found", () => {
		const text = `${"a".repeat(500)} the budget is 15 ${"b".repeat(500)}`;
		const ex = excerptAround(text, queryWords("budget"));
		expect(ex).toContain("the budget is 15");
		expect(ex.startsWith("…") && ex.endsWith("…")).toBe(true);
	});
});
