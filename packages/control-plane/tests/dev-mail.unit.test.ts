/**
 * scripts/dev-mail.mjs, the developer's client for its mailbox routes: the parts that need no
 * network.
 */
import { describe, expect, it } from "vitest";
import {
	formatMessage,
	nextHeader,
	readKey,
} from "../../../scripts/dev-mail.mjs";

describe("dev-mail", () => {
	it("reads the admin key's first token, without quotes or carriage returns", () => {
		expect(readKey('A=1\nCONTROL_API_KEY="k1 # admin"\r\nB=2')).toBe("k1");
		expect(readKey("CONTROL_API_KEY='k2'\n")).toBe("k2");
		expect(readKey("OTHER=1\n")).toBeNull();
	});

	it("keeps the pick's header fields, up to its first section", () => {
		const text =
			"# Next\n\n**Item:** the gate\n**Id:** model-call-gate\nprose\n## Why\n**Item:** no";
		expect(nextHeader(text)).toEqual([
			"**Item:** the gate",
			"**Id:** model-call-gate",
		]);
	});

	it("shows who sent a message, to whom, when, and whether it is read", () => {
		const out = formatMessage({
			id: "m1",
			from: "dev-lead",
			to: ["developer"],
			subject: "started",
			body: "b",
			timestamp: "2026-12-08T10:01:00.000Z",
			read: false,
		});
		expect(out).toContain(
			"m1 (unread) · 2026-12-08 10:01 UTC · from dev-lead to developer",
		);
		expect(out).toContain("Subject: started");
	});
});
