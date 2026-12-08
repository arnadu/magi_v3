import type { Server } from "node:http";
import express from "express";
import { afterEach, describe, expect, it } from "vitest";
import { createMissionsRouter } from "../src/missions.js";
import { fakeDb } from "./support/fake-db.js";

let server: Server | undefined;
afterEach(
	() =>
		new Promise<void>((r) => {
			if (!server) return r();
			server.close(() => r());
			server = undefined;
		}),
);

async function startApp(
	missions: Record<string, unknown>[],
	mailbox: Record<string, unknown>[],
	isAdmin: boolean,
) {
	const { db, data } = fakeDb({ missions, mailbox });
	const app = express();
	app.use(express.json());
	app.use((req, _res, next) => {
		req.userId = isAdmin ? "admin" : "u1";
		req.isAdmin = isAdmin;
		next();
	});
	app.use("/api/missions", createMissionsRouter(db as never));
	server = await new Promise((resolve) => {
		const s = app.listen(0, "127.0.0.1", () => resolve(s));
	});
	const addr = server?.address();
	const port = typeof addr === "object" && addr ? addr.port : 0;
	return { base: `http://127.0.0.1:${port}/api/missions`, data };
}

const factory = {
	missionId: "f1",
	userId: "u1",
	name: "Software Factory",
	status: "running",
	createdAt: new Date(),
	mission: { id: "f1", name: "Software Factory", developerMailbox: true },
	agents: [{ id: "dev-lead" }, { id: "appsec" }],
};
const other = {
	...factory,
	missionId: "g1",
	mission: { id: "g1", name: "Gold" },
};
const mail = (id: string, to: string[], readBy: string[] = []) => ({
	id,
	missionId: "f1",
	from: "dev-lead",
	to,
	subject: `s-${id}`,
	body: "b",
	timestamp: new Date(Date.UTC(2026, 11, 8, 10, Number(id.slice(1)))),
	readBy,
});

const post = (url: string, body: unknown) =>
	fetch(url, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});

describe("the developer's mailbox routes", () => {
	it("are hidden from a signed-in user, even the mission's owner", async () => {
		const { base } = await startApp([factory], [], false);
		expect((await fetch(`${base}/f1/developer/inbox`)).status).toBe(404);
		expect(
			(
				await post(`${base}/f1/developer/send`, {
					to: "dev-lead",
					subject: "s",
					body: "b",
				})
			).status,
		).toBe(404);
	});

	it("exist only for a mission with a developer mailbox", async () => {
		const { base } = await startApp([factory, other], [], true);
		expect((await fetch(`${base}/g1/developer/inbox`)).status).toBe(404);
		expect((await fetch(`${base}/f1/developer/inbox`)).status).toBe(200);
	});

	it("list the unread mail to the developer, and mark it read", async () => {
		const { base } = await startApp(
			[factory],
			[
				mail("m1", ["developer"]),
				mail("m2", ["user"]),
				mail("m3", ["developer"], ["developer"]),
			],
			true,
		);
		const unread = (await (
			await fetch(`${base}/f1/developer/inbox`)
		).json()) as {
			messages: { id: string; read: boolean }[];
		};
		expect(unread.messages.map((m) => m.id)).toEqual(["m1"]);
		await post(`${base}/f1/developer/read`, { ids: ["m1", 42] });
		const after = (await (
			await fetch(`${base}/f1/developer/inbox`)
		).json()) as {
			messages: unknown[];
		};
		expect(after.messages).toEqual([]);
		const all = (await (
			await fetch(`${base}/f1/developer/inbox?all=1`)
		).json()) as {
			messages: { id: string; read: boolean }[];
		};
		expect(all.messages.map((m) => m.id).sort()).toEqual(["m1", "m3"]);
		expect(all.messages.every((m) => m.read)).toBe(true);
	});

	it("send from the developer to the roster only", async () => {
		const { base, data } = await startApp([factory], [], true);
		const bad = await post(`${base}/f1/developer/send`, {
			to: ["dev-lead", "nobody"],
			subject: "s",
			body: "b",
		});
		expect(bad.status).toBe(400);
		expect((await bad.json()).error).toContain("nobody");
		expect(
			(
				await post(`${base}/f1/developer/send`, {
					to: "dev-lead",
					subject: "",
					body: "b",
				})
			).status,
		).toBe(400);
		const ok = await post(`${base}/f1/developer/send`, {
			to: ["dev-lead", "mission-copilot"],
			subject: "started work-register",
			body: "b",
		});
		expect(ok.status).toBe(200);
		const sent = (data.mailbox ?? []) as { from: string; to: string[] }[];
		expect(sent).toHaveLength(1);
		expect(sent[0]?.from).toBe("developer");
		expect(sent[0]?.to).toEqual(["dev-lead", "mission-copilot"]);
	});
});
