/**
 * The register's event shape (register-event.ts) and the JSON Schema the findings-register
 * skill's items.py validates against: one definition, the file kept fresh.
 * UPDATE_REGISTER_SCHEMA=1 (npm run docs:register-schema) rewrites the file.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	RegisterEventSchema,
	registerEventJsonSchema,
} from "../src/register-event.js";

const SCHEMA_FILE = join(
	__dirname,
	"../../../config/teams/software-factory/skills/findings-register/scripts/register-event.schema.json",
);

describe("register events", () => {
	it("the skill's JSON Schema is generated from the shape", () => {
		const fresh = `${JSON.stringify(registerEventJsonSchema(), null, 1)}\n`;
		if (process.env.UPDATE_REGISTER_SCHEMA === "1")
			writeFileSync(SCHEMA_FILE, fresh);
		expect(existsSync(SCHEMA_FILE)).toBe(true);
		expect(readFileSync(SCHEMA_FILE, "utf8")).toBe(fresh);
	});

	it("accepts an opening event and refuses unknown fields and bad values", () => {
		const open = {
			at: "2026-12-05T00:20:37Z",
			by: "code-reviewer",
			id: "CR-017",
			move: "open",
			kind: "finding",
			title: "a pending job over its agent's cap is deleted",
			owner: "code-reviewer",
			area: "code",
			severity: "MEDIUM",
			where: ["packages/agent-runtime-worker/src/job-runner.ts:358"],
			aliases: ["F-026", "#94", "cs-12"],
		};
		expect(RegisterEventSchema.safeParse(open).success).toBe(true);
		expect(
			RegisterEventSchema.safeParse({ ...open, colour: "red" }).success,
		).toBe(false);
		expect(
			RegisterEventSchema.safeParse({ ...open, severity: "high" }).success,
		).toBe(false);
		expect(
			RegisterEventSchema.safeParse({ ...open, by: "Dev Lead" }).success,
		).toBe(false);
		expect(
			RegisterEventSchema.safeParse({ ...open, aliases: ["x"] }).success,
		).toBe(false);
		expect(
			RegisterEventSchema.safeParse({
				...open,
				move: "close",
				reason: "not worth it",
			}).success,
		).toBe(false);
	});
});
