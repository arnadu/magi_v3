/**
 * The mission image's Chromium is the one its playwright-core looks for: installed by that very
 * package's CLI, copied from the builder, never by a separately pinned `playwright@<version>`,
 * which fell behind the lockfile once and left BrowseWeb, image previews and look-at-app with no
 * browser.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const dockerfile = readFileSync(
	fileURLToPath(new URL("../Dockerfile", import.meta.url)),
	"utf8",
).replace(/\\\n/g, " ");

describe("the mission image's Chromium", () => {
	it("is installed by the builder's own playwright-core", () => {
		expect(dockerfile).toMatch(
			/COPY --from=builder \/app\/node_modules\/playwright-core (\S+)\s*\nRUN node \1\/cli\.js install chromium/,
		);
		expect(dockerfile).not.toMatch(/playwright@\d/);
	});

	it("lands in the world-readable path every agent user reads", () => {
		expect(dockerfile).toMatch(
			/ENV PLAYWRIGHT_BROWSERS_PATH=\/opt\/ms-playwright/,
		);
		expect(dockerfile).toMatch(/chmod -R a\+rX \/opt\/ms-playwright/);
	});
});
