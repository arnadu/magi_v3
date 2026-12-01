import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		globals: true,
		environment: "node",
		// Unit tests only — integration tests require a live API key and are run separately.
		include: ["packages/*/tests/**/*.test.ts"],
		exclude: ["packages/*/tests/**/*.integration.test.ts", "node_modules"],
		passWithNoTests: true,
		setupFiles: ["./vitest.setup.ts"],
		coverage: {
			provider: "v8",
			reporter: ["text", "html", "json-summary"],
			include: ["packages/*/src/**/*.ts"],
			// The cockpit counts only its pure modules: components (.tsx) and hooks
			// need React and a DOM this node suite does not run, auth needs
			// Firebase, the API client a server, and type-only files have no code.
			exclude: [
				"packages/*/src/**/*.d.ts",
				"packages/cockpit/src/**/*.tsx",
				"packages/cockpit/src/**/use-*.ts",
				"packages/cockpit/src/app-hooks.ts",
				"packages/cockpit/src/auth.ts",
				"packages/cockpit/src/api/**",
				"packages/cockpit/src/data.ts",
				"packages/cockpit/src/types.ts",
				"packages/cockpit/src/llm-call-types.ts",
			],
			// Per-package floors (issue #44), maintained by hand: set to a few tenths
			// under what CI last measured, because coverage differs slightly between a
			// developer machine and the runner (tests that skip without pool users or
			// setfacl) — `autoUpdate` wrote a local maximum here once and CI then failed
			// by 0.06 points. Raise them deliberately after a sprint's tests land
			// (the CI `verify` job prints per-package totals after the coverage run —
			// scripts/audit/coverage-totals.mjs); a drop fails `npm run verify`;
			// lowering one is the visible escape hatch (e.g. deleting well-covered
			// code), never a `?? default`.
			// Recalibrated 2026-11-30 for vitest 4, whose V8 coverage remaps through the AST
			// and counts branches and functions more strictly: the same tests measured lower
			// (agent-runtime-worker branches 84.5 → 65.8 locally). Each floor that the new
			// measure put below its old value keeps the margin it had under what was measured.
			thresholds: {
				// Risk-weighted floors (#44): the modules that enforce path containment,
				// SSRF, spend limits and authentication stay near-fully covered.
				"packages/agent-runtime-worker/src/{safe-path,ssrf,safe-http,limits}.ts":
					{ statements: 90 },
				"packages/control-plane/src/{spend-policy,auth-limiter,copilot-spend,usage-queries}.ts":
					{ statements: 90 },
				"packages/cockpit/src/**": {
					statements: 97.8,
					branches: 91,
					functions: 89,
				},
				"packages/agent-config/src/**": {
					statements: 90.5,
					branches: 91.4,
					functions: 89.7,
				},
				"packages/agent-runtime-worker/src/**": {
					statements: 61.7,
					branches: 63.5,
					functions: 59.8,
				},
				"packages/control-plane/src/**": {
					statements: 57.6,
					// 88.6 → 86.8 (2026-11-24): the attack matrix (attack-matrix-http.unit.test.ts)
					// builds the whole app, loading route modules no unit test loaded before. A
					// file never loaded adds almost no branches to the total, so loading one shows
					// branches that were always there: more code covered, a lower percentage.
					branches: 74.9,
					functions: 74.8,
				},
			},
		},
	},
});
