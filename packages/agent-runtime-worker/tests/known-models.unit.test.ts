import { getBuiltinModels } from "@mariozechner/pi-ai/providers/all";
import { describe, expect, it } from "vitest";
import {
	assertKnownModels,
	isKnownModelId,
	KNOWN_ANTHROPIC_MODEL_IDS,
	unknownModelIds,
} from "../src/models.js";

function assertKnownModelsMessage(m: { model?: string }): string {
	try {
		assertKnownModels(m);
		return "";
	} catch (e) {
		return (e as Error).message;
	}
}

describe("known model ids (MD1)", () => {
	it("accepts the platform's Anthropic ids and registry OpenRouter ids, rejects the rest", () => {
		for (const id of KNOWN_ANTHROPIC_MODEL_IDS)
			expect(isKnownModelId(id)).toBe(true);
		expect(isKnownModelId("claude-sonnet-9-9")).toBe(false);
		expect(isKnownModelId("deepseek/deepseek-chat")).toBe(true);
		expect(isKnownModelId("someone/made-this-up-v0")).toBe(false);
	});

	it("rejects every id whose registry price is a placeholder, routers first (F-079)", () => {
		// Estimated at $0 or less, such a model would keep a mission's spend
		// below any cap forever.
		const routers = getBuiltinModels("openrouter").filter(
			(m) =>
				m.id.startsWith("openrouter/") ||
				(m.cost.input <= 0 && m.cost.output <= 0 && !m.id.endsWith(":free")),
		);
		expect(routers.length).toBeGreaterThan(3);
		for (const { id } of routers) expect(isKnownModelId(id), id).toBe(false);
		expect(isKnownModelId("openrouter/auto")).toBe(false);
		expect(assertKnownModelsMessage({ model: "openrouter/auto" })).toContain(
			"openrouter/auto",
		);
	});

	it("accepts a model OpenRouter offers for nothing, marked :free", () => {
		const free = getBuiltinModels("openrouter").find((m) =>
			m.id.endsWith(":free"),
		);
		expect(free && isKnownModelId(free.id)).toBe(true);
	});

	it("lists the unknown ids a config names, so the caller can refuse it", () => {
		expect(unknownModelIds({})).toEqual([]);
		expect(
			unknownModelIds({
				model: "deepseek/deepseek-chat",
				visionModel: "nope/model",
			}),
		).toEqual(["nope/model"]);
	});

	it("on an edit, refuses only ids that differ from the stored config (#86)", () => {
		const stored = {
			model: "claude-retired-1",
			visionModel: "retired/vision-v0",
		};
		expect(unknownModelIds(stored, stored)).toEqual([]);
		expect(
			unknownModelIds({ ...stored, visionModel: "nope/model" }, stored),
		).toEqual(["nope/model"]);
		expect(unknownModelIds(stored)).toEqual([
			"claude-retired-1",
			"retired/vision-v0",
		]);
	});

	it("validates the image agent model like the other model fields", () => {
		expect(() =>
			assertKnownModels({ imageAgentModel: "anthropic/claude-sonnet-5" }),
		).not.toThrow();
		expect(() => assertKnownModels({ imageAgentModel: "nope/model" })).toThrow(
			/mission\.imageAgentModel: unknown model id/,
		);
	});

	it("names the offending field in the refusal", () => {
		expect(() => assertKnownModels({ visionModel: "nope/model" })).toThrow(
			/mission\.visionModel: unknown model id "nope\/model"/,
		);
	});
});
