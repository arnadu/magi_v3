import {
	getBuiltinModel,
	getBuiltinModels,
} from "@mariozechner/pi-ai/providers/all";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	isKnownModelId,
	MAX_OUTPUT_TOKENS,
	PLATFORM_OPENROUTER_MODELS,
	parseModel,
	piModels,
} from "../src/models.js";
import { chatAnswer, stubProvider } from "./pi-ai-wire-fixture.js";

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

describe("OpenRouter models, as MAGI calls them", () => {
	it("never ask for more output than the platform's limit, whatever the registry says", () => {
		for (const { id } of getBuiltinModels("openrouter"))
			expect(parseModel(id).maxTokens, id).toBeLessThanOrEqual(
				MAX_OUTPUT_TOKENS,
			);
	});

	it("are asked for medium reasoning as such, not raised to the next level listed", () => {
		for (const { id } of getBuiltinModels("openrouter"))
			expect(parseModel(id).thinkingLevelMap?.medium, id).not.toBeNull();
	});

	it("send the session for sticky routing, registered or not (issue #24)", async () => {
		for (const id of ["z-ai/glm-5.2", "some-new-vendor/text-model-v1"]) {
			const sent = stubProvider(() => chatAnswer({}));
			await piModels.completeSimple(
				parseModel(id),
				{ messages: [{ role: "user", content: "hi", timestamp: 1 }] },
				{ sessionId: "mission:agent" },
			);
			expect(sent[0].headers["x-session-id"], id).toBe("mission:agent");
		}
	});
});

describe("parseModel: vision-capable fallback for unregistered OpenRouter ids (issue #40)", () => {
	it("a registry-hit model keeps its real capability data, not the fallback", () => {
		// deepseek-v3.2 is text-only in the registry — confirms the fallback
		// logic below is not accidentally short-circuiting registry hits.
		const model = parseModel("deepseek/deepseek-v3.2");
		expect(model.input).not.toContain("image");
	});

	it("grants image support to unregistered anthropic/* ids (still, for back-compat)", () => {
		const model = parseModel("anthropic/claude-9000-hypothetical");
		expect(model.input).toContain("image");
	});

	it("grants image support to unregistered known-vision-family ids", () => {
		expect(parseModel("google/gemini-9.9-hypothetical").input).toContain(
			"image",
		);
		expect(parseModel("openai/gpt-4o-hypothetical").input).toContain("image");
		expect(parseModel("mistralai/pixtral-hypothetical").input).toContain(
			"image",
		);
	});

	it("does not grant image support to an unregistered text-only-family id", () => {
		// The exact bug from issue #40: an unregistered non-Anthropic model
		// used to always fall back to text-only, silently disabling image
		// auto-description even for a real vision model. This case (a
		// genuinely unlisted, unknown vendor) should still default to
		// text-only — the fix is precision (known families), not a blanket
		// default of true.
		const model = parseModel("some-new-vendor/text-model-v1");
		expect(model.input).not.toContain("image");
	});
});

describe("OpenRouter models the platform prices itself", () => {
	it("an id pi-ai's registry does not ship stays refused", () => {
		expect(isKnownModelId("tencent/no-such-model")).toBe(false);
		expect(isKnownModelId("constructor/x")).toBe(false);
	});

	it("an entry pi-ai's registry now ships must be removed from the platform table", () => {
		const shipped = Object.keys(PLATFORM_OPENROUTER_MODELS).filter(
			// biome-ignore lint/suspicious/noExplicitAny: getBuiltinModel expects a literal from models.generated
			(id) => getBuiltinModel("openrouter", id as any) !== undefined,
		);
		expect(shipped).toEqual([]);
	});
});
