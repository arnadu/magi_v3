/**
 * The tests' in-memory database refuses a field path that would walk into an object's prototype,
 * so no test can pollute Object.prototype through it.
 */

import type { Db } from "mongodb";
import { describe, expect, it } from "vitest";
import { type Doc, fakeDb } from "./support/fake-db.js";

describe("fakeDb field paths", () => {
	it("refuses __proto__, constructor and prototype in a path", async () => {
		const { db } = fakeDb({ things: [{ id: "a" }] });
		const col = (db as unknown as Db).collection<Doc>("things");
		for (const path of [
			"__proto__.polluted",
			"constructor.prototype.polluted",
			"x.__proto__",
		]) {
			await expect(
				col.updateOne({ id: "a" }, { $set: { [path]: 1 } }),
			).rejects.toThrow(/reserved key/);
		}
		expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
	});

	it("still reads, writes and unsets ordinary nested fields", async () => {
		const { db, data } = fakeDb({ things: [{ id: "a", tags: ["t"] }] });
		const col = (db as unknown as Db).collection<Doc>("things");
		await col.updateOne(
			{ id: "a" },
			{ $set: { "limits.daily": 5 }, $addToSet: { tags: "u" } },
		);
		expect(await col.findOne({ "limits.daily": 5 })).not.toBeNull();
		await col.updateOne({ id: "a" }, { $unset: { "limits.daily": "" } });
		expect((data.things as Doc[])[0]).toEqual({
			id: "a",
			tags: ["t", "u"],
			limits: {},
		});
	});
});
