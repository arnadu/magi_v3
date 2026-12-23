/**
 * serve-app's look-at-app.mjs: what the headless browser may load when an agent looks at its own
 * app, and its options. The screenshot itself needs Chromium and a running app (checked on dev).
 */

import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const SCRIPT = join(
	dirname(fileURLToPath(import.meta.url)),
	"../../skills/serve-app/scripts/look-at-app.mjs",
);
const { routeFor, parseArgs } = await import(pathToFileURL(SCRIPT).href);

describe("look-at-app", () => {
	it("loads only from the app's own loopback port, without the apps host's prefix", () => {
		expect(routeFor("http://127.0.0.1:20000/", 20000)).toBe(
			"http://127.0.0.1:20000/",
		);
		expect(
			routeFor("http://127.0.0.1:20000/a/cap_1-x/assets/app.js?v=2", 20000),
		).toBe("http://127.0.0.1:20000/assets/app.js?v=2");
		expect(routeFor("http://127.0.0.1:20000/a/cap", 20000)).toBe(
			"http://127.0.0.1:20000/",
		);
		expect(routeFor("data:image/png;base64,xx", 20000)).toBe(
			"data:image/png;base64,xx",
		);
	});

	it("refuses every other host, port and scheme", () => {
		for (const url of [
			"http://127.0.0.1:20001/",
			"http://localhost:20000/",
			"https://fonts.googleapis.com/css",
			"http://169.254.169.254/latest/meta-data",
			"file:///etc/passwd",
			"not a url",
		])
			expect(routeFor(url, 20000)).toBeNull();
	});

	it("takes a name and checked options", () => {
		expect(
			parseArgs([
				"dashboard",
				"--width",
				"1024",
				"--full-page",
				"--path",
				"/x",
			]),
		).toMatchObject({
			name: "dashboard",
			width: 1024,
			fullPage: true,
			path: "/x",
		});
		expect(parseArgs(["Bad Name"]).error).toMatch(/usage/);
		expect(parseArgs(["d", "--width", "-3"]).error).toMatch(/whole number/);
		expect(parseArgs(["d", "--out", "x.jpg"]).error).toMatch(/png/);
		expect(parseArgs(["d", "--path", "x"]).error).toMatch(/start with/);
		expect(parseArgs(["d", "--zoom"]).error).toMatch(/unknown flag/);
	});
});
