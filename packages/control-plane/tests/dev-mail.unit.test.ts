/**
 * scripts/dev-mail.mjs, the developer's client for its mailbox routes: the parts that need no
 * network.
 */
import { describe, expect, it } from "vitest";
import {
	formatMessage,
	nextHeader,
	READY_TO,
	readKey,
	readyItem,
	readyMessage,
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

	describe("ready", () => {
		it("factory.every-reviewer-answers: is sent to every reviewer and the lead", () => {
			expect([...READY_TO].sort()).toEqual([
				"appsec",
				"code-reviewer",
				"dev-lead",
				"documenter",
				"product-manager",
			]);
		});

		it("finds the item by position, even when the note says the same", () => {
			expect(readyItem(["my-item", "--note", "my-item"])).toBe("my-item");
			expect(readyItem(["--note", "see DC-054", "my-item"])).toBe("my-item");
			expect(readyItem(["my-item"])).toBe("my-item");
			expect(readyItem(["--note", "only a note"])).toBeUndefined();
		});

		const head = "0123456789abcdef0123456789abcdef01234567";
		const ok = {
			item: "model-call-gate",
			branch: "work/model-call-gate",
			head,
			remoteHead: head,
			dirty: false,
			log: ["0123456 feat(gate): one gate"],
		};

		it("names the branch and the exact commit, to the code reviewer and the lead", () => {
			const m = readyMessage({ ...ok, note: "Start with gate.ts." });
			expect(m.to).toEqual(READY_TO);
			expect(m.subject).toBe(
				"ready model-call-gate at work/model-call-gate 0123456789ab",
			);
			expect(m.body).toContain(`at ${head}.`);
			expect(m.body).toContain("- 0123456 feat(gate): one gate");
			expect(m.body).toContain("Start with gate.ts.");
			expect(m.body).toContain("--parent model-call-gate");
		});

		it("is refused unless the reviewers can read exactly what is meant", () => {
			const why = (over: Partial<typeof ok>) =>
				readyMessage({ ...ok, ...over }).error;
			expect(why({ item: "Not A Slug" })).toMatch(/not an item id/);
			expect(why({ branch: "main" })).toMatch(
				/on main, not work\/model-call-gate/,
			);
			expect(why({ dirty: true })).toMatch(/uncommitted/);
			expect(why({ remoteHead: undefined })).toMatch(/not on GitHub/);
			expect(why({ remoteHead: "f".repeat(40) })).toMatch(/push it first/);
			expect(why({ log: [] })).toMatch(/no commit beyond main/);
		});
	});
});
