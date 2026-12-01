import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const SCRIPT = join(import.meta.dirname, "..", "scripts", "review-units.mjs");

// One run of the extractor for every file the tests read: each run loads the TypeScript parser,
// which takes seconds on a loaded machine.
function unitsOf(files: Record<string, string>): Record<string, unknown> {
	const dir = mkdtempSync(join(tmpdir(), "review-units-"));
	const paths = Object.entries(files).map(([name, text]) => {
		const path = join(dir, name);
		writeFileSync(path, text);
		return path;
	});
	const out = JSON.parse(
		execFileSync(process.execPath, [SCRIPT, ...paths, "/nonexistent/x.ts"], {
			encoding: "utf8",
		}),
	);
	return Object.fromEntries(
		Object.entries(out).map(([k, v]) => [k.slice(k.lastIndexOf("/") + 1), v]),
	);
}

const SOURCE = `import { x } from "./x";

export function plain(a: number) {
	if (a > 1 && x) return a ?? 0;
	return a > 0 ? 1 : 2;
}

export const arrow = async (s: string) => {
	for (const c of s) {
		try {
			await c;
		} catch {}
	}
};

const notAFunction = 3;

export class Box {
	private n = 0;
	constructor(n: number) {
		this.n = n;
	}
	get size() {
		return this.n;
	}
	handler = () => {
		function nested() {
			return 1;
		}
		return nested();
	};
	method() {
		switch (this.n) {
			case 1:
				return "one";
			default:
				return "other";
		}
	}
}

namespace Inner {
	export function deep() {}
}
`;

describe("review-units.mjs", () => {
	let units: Record<string, unknown>;
	beforeAll(() => {
		units = unitsOf({
			"mod.ts": SOURCE,
			"x.mjs": "export function go() {\n\treturn 1;\n}\n",
		});
	}, 30_000);

	it("lists top-level functions, function values, class members and namespace members with their lines and branches", () => {
		expect(units["mod.ts"]).toEqual([
			{ name: "plain", kind: "function", start: 3, end: 6, branches: 4 },
			{ name: "arrow", kind: "function", start: 8, end: 14, branches: 2 },
			{
				name: "Box.constructor",
				kind: "method",
				start: 20,
				end: 22,
				branches: 0,
			},
			{ name: "Box.size", kind: "method", start: 23, end: 25, branches: 0 },
			{ name: "Box.handler", kind: "method", start: 26, end: 31, branches: 0 },
			{ name: "Box.method", kind: "method", start: 32, end: 39, branches: 1 },
			{ name: "Inner.deep", kind: "function", start: 43, end: 43, branches: 0 },
		]);
	});

	it("reads JavaScript, and reports a file it cannot read instead of failing the batch", () => {
		expect(units["x.mjs"]).toEqual([
			{ name: "go", kind: "function", start: 1, end: 3, branches: 0 },
		]);
		expect((units["x.ts"] as { error: string }).error).toContain("ENOENT");
	});
});
