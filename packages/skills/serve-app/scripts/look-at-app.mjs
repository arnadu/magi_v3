#!/usr/bin/env node
// serve-app/scripts/look-at-app.mjs — see one of your running apps as the operator sees it.
//
//   node look-at-app.mjs <name> [--path /sub/page] [--width 1440] [--height 900] [--full-page]
//                        [--wait-ms 3000] [--out <file.png>]
//
// Opens the app in a headless Chromium on its loopback port (only you and the platform can reach
// it), waits until the page settles, and saves a screenshot: by default
// $WORKDIR/apps/screenshots/<name>-<time>.png. Then look at it with InspectImage.
//
// The page loads only from your app: the platform serves it under `/a/<capability>/`, and that
// prefix is stripped here; a request to any other host (fonts, analytics, a CDN) is refused, so
// what you see is what your app itself serves. Browser errors on the page are printed.
//
// Environment: SHARED_DIR (required; the apps' status files), WORKDIR (the default output).

import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const PLATFORM_MODULES = "/app/node_modules/";
const NAME = /^[a-z][a-z0-9-]{0,39}$/;
const DEADLINE_MS = 60_000;

/**
 * The URL to load instead of `url`, or null to refuse it: same port on loopback only, with the
 * apps host's `/a/<capability>` prefix removed (the app's own links carry it).
 */
export function routeFor(url, port) {
	let u;
	try {
		u = new URL(url);
	} catch {
		return null;
	}
	if (u.protocol === "data:" || u.protocol === "blob:") return url;
	if (u.protocol !== "http:" && u.protocol !== "ws:") return null;
	if (u.hostname !== "127.0.0.1" || u.port !== String(port)) return null;
	const m = u.pathname.match(/^\/a\/[A-Za-z0-9_-]+(\/.*)?$/);
	if (m) u.pathname = m[1] ?? "/";
	return u.toString();
}

/** The options, or why they are wrong. */
export function parseArgs(argv) {
	const [name, ...rest] = argv;
	if (!NAME.test(name ?? ""))
		return {
			error:
				"usage: look-at-app.mjs <name> [--path /p] [--width W] [--height H] [--full-page] [--wait-ms N] [--out f.png]",
		};
	const o = {
		name,
		path: "/",
		width: 1440,
		height: 900,
		fullPage: false,
		waitMs: 3000,
		out: null,
	};
	for (let i = 0; i < rest.length; i++) {
		const flag = rest[i];
		const value = rest[i + 1];
		const number = () => {
			const n = Number(value);
			i++;
			return Number.isInteger(n) && n > 0 && n <= 20_000 ? n : null;
		};
		if (flag === "--full-page") o.fullPage = true;
		else if (flag === "--path") {
			if (!value?.startsWith("/")) return { error: "--path must start with /" };
			o.path = value;
			i++;
		} else if (flag === "--out") {
			if (!value?.endsWith(".png"))
				return { error: "--out must name a .png file" };
			o.out = value;
			i++;
		} else if (
			flag === "--width" ||
			flag === "--height" ||
			flag === "--wait-ms"
		) {
			const n = number();
			if (n === null)
				return { error: `${flag} needs a whole number between 1 and 20000` };
			o[flag === "--wait-ms" ? "waitMs" : flag.slice(2)] = n;
		} else return { error: `unknown flag: ${flag}` };
	}
	return o;
}

/** playwright-core: beside this script in a checkout, else the platform's own install. */
function playwrightCore() {
	for (const base of [import.meta.url, PLATFORM_MODULES])
		try {
			return createRequire(base).resolve("playwright-core");
		} catch {}
	die("playwright-core is not installed: report it to the mission copilot");
}

function die(message) {
	console.error(`look-at-app: ${message}`);
	process.exit(1);
}

async function main() {
	const o = parseArgs(process.argv.slice(2));
	if (o.error) die(o.error);
	const shared = process.env.SHARED_DIR;
	if (!shared) die("SHARED_DIR is not set");
	let app;
	try {
		app = JSON.parse(
			readFileSync(join(shared, "apps", "status", `${o.name}.json`), "utf8"),
		);
	} catch {
		die(`no app named ${o.name} (serve-app.sh status lists them)`);
	}
	if (app.status !== "running" || !app.port)
		die(
			`${o.name} is ${app.status}, not running: start it first (serve-app.sh start ${o.name})`,
		);
	const out =
		o.out ??
		join(
			process.env.WORKDIR ?? process.env.HOME ?? ".",
			"apps",
			"screenshots",
			`${o.name}-${new Date().toISOString().replace(/[:.]/g, "-")}.png`,
		);
	mkdirSync(dirname(out), { recursive: true });

	// Commands run with only PATH and HOME: the image's browsers are not under HOME.
	process.env.PLAYWRIGHT_BROWSERS_PATH ??= "/opt/ms-playwright";
	const { chromium } = createRequire(import.meta.url)(playwrightCore());
	const browser = await chromium.launch({ headless: true });
	const timer = setTimeout(() => {
		console.error(`look-at-app: gave up after ${DEADLINE_MS / 1000}s`);
		process.exit(1);
	}, DEADLINE_MS);
	try {
		const page = await browser.newPage({
			viewport: { width: o.width, height: o.height },
		});
		const refused = new Set();
		const errors = [];
		await page.route("**/*", (route) => {
			const url = route.request().url();
			const to = routeFor(url, app.port);
			if (to === null) {
				refused.add(new URL(url).host);
				return route.abort();
			}
			return to === url ? route.continue() : route.continue({ url: to });
		});
		page.on("pageerror", (e) => errors.push(e.message));
		page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
		await page
			.goto(`http://127.0.0.1:${app.port}${o.path}`, {
				waitUntil: "networkidle",
				timeout: 30_000,
			})
			.catch((e) =>
				errors.push(`the page did not settle: ${e.message.split("\n")[0]}`),
			);
		await page.waitForTimeout(o.waitMs);
		await page.screenshot({ path: out, fullPage: o.fullPage });
		console.log(
			`Saved ${out} (${o.width}x${o.height}${o.fullPage ? ", full page" : ""}). Look at it with InspectImage.`,
		);
		if (refused.size)
			console.log(`Refused (not your app): ${[...refused].join(", ")}`);
		for (const e of errors.slice(0, 10)) console.log(`Page error: ${e}`);
	} finally {
		clearTimeout(timer);
		await browser.close();
	}
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
