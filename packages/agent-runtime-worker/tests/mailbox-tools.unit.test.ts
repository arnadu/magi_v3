import type { TeamConfig } from "@magi/agent-config";
import type { Db } from "mongodb";
import { describe, expect, it } from "vitest";
import {
	createMailboxTools,
	createMongoMailboxRepository,
	type MailboxMessage,
	type MailboxRepository,
} from "../src/mailbox.js";
import { checkToolArguments } from "../src/tool-args.js";
import type { MagiTool } from "../src/tools.js";

function fakeRepo(listResult: MailboxMessage[] = []): MailboxRepository & {
	posted: MailboxMessage[];
	listCalls: Array<{ limit?: number; since?: Date; search?: string }>;
} {
	const posted: MailboxMessage[] = [];
	const listCalls: Array<{ limit?: number; since?: Date; search?: string }> =
		[];
	return {
		posted,
		listCalls,
		async post(msg) {
			const full: MailboxMessage = {
				...msg,
				id: String(posted.length),
				timestamp: new Date(),
				readBy: [],
			};
			posted.push(full);
			return full;
		},
		async listUnread() {
			return [];
		},
		async markRead() {},
		async hasUnread() {
			return false;
		},
		async list(_agentId, opts) {
			listCalls.push(opts ?? {});
			return listResult;
		},
		async get() {
			return null;
		},
	};
}

const teamConfig: TeamConfig = {
	mission: { id: "test-mission", name: "Test" },
	agents: [
		{
			id: "analyst",
			supervisor: "user",
			systemPrompt: "x",
			initialMentalMap: "x",
		},
	],
};

function findPostMessage(repo: MailboxRepository) {
	const tools = createMailboxTools(repo, teamConfig, "job-script");
	const tool = tools.find((t) => t.name === "PostMessage");
	if (!tool) throw new Error("PostMessage tool not registered");
	return tool;
}

/** The tool as the loop and the Tool API call it: arguments validated first. */
async function validatedCall(tool: MagiTool, args: Record<string, unknown>) {
	const checked = checkToolArguments(tool, {
		id: "id1",
		name: tool.name,
		arguments: args,
	});
	if (!checked.ok) throw new Error(checked.message);
	return tool.execute("id1", checked.args);
}

describe("PostMessage", () => {
	it("accepts to as an array (the LLM-schema-conformant shape)", async () => {
		const repo = fakeRepo();
		const tool = findPostMessage(repo);
		const result = await tool.execute("id1", {
			to: ["analyst"],
			subject: "s",
			body: "b",
		});
		expect(result.isError).toBeFalsy();
		expect(repo.posted).toHaveLength(1);
		expect(repo.posted[0].to).toEqual(["analyst"]);
	});

	it("accepts to as a bare string (the Tool API path, e.g. magi_tool.py) once validated", async () => {
		const repo = fakeRepo();
		const tool = findPostMessage(repo);
		const result = await validatedCall(tool, {
			to: "analyst",
			subject: "s",
			body: "b",
		});
		expect(result.isError).toBeFalsy();
		expect(repo.posted[0].to).toEqual(["analyst"]);
	});

	it("reads a JSON-encoded list in a string as the list once validated", async () => {
		const repo = fakeRepo();
		const tool = findPostMessage(repo);
		const result = await validatedCall(tool, {
			to: '["analyst", "user"]',
			subject: "s",
			body: "b",
		});
		expect(result.isError).toBeFalsy();
		expect(repo.posted[0].to).toEqual(["analyst", "user"]);
	});

	it("rejects an unknown recipient", async () => {
		const repo = fakeRepo();
		const tool = findPostMessage(repo);
		const result = await tool.execute("id1", {
			to: ["nobody"],
			subject: "s",
			body: "b",
		});
		expect(result.isError).toBe(true);
		expect(repo.posted).toHaveLength(0);
		// The model is told what it sent and what would have worked.
		const text = (result.content[0] as { text: string }).text;
		expect(text).toContain('["nobody"]');
		expect(text).toContain("Valid recipients: analyst");
	});
});

describe("ListMessages", () => {
	it("includes every recipient, not just the caller, so a co-addressed agent can see who else got the message", async () => {
		const msg: MailboxMessage = {
			id: "m1",
			missionId: "test-mission",
			from: "user",
			to: ["analyst", "mission-copilot"],
			subject: "Shared task",
			body: "b",
			timestamp: new Date("2026-07-16T11:33:00.000Z"),
			readBy: [],
		};
		const repo = fakeRepo([msg]);
		const tools = createMailboxTools(repo, teamConfig, "job-script");
		const tool = tools.find((t) => t.name === "ListMessages");
		if (!tool) throw new Error("ListMessages tool not registered");
		const result = await tool.execute("id1", {});
		expect(result.content[0].text).toContain("to=analyst,mission-copilot");
	});

	it("clamps a requested limit above the ceiling instead of passing it through verbatim", async () => {
		const repo = fakeRepo([]);
		const tools = createMailboxTools(repo, teamConfig, "job-script");
		const tool = tools.find((t) => t.name === "ListMessages");
		if (!tool) throw new Error("ListMessages tool not registered");
		await tool.execute("id1", { limit: 10_000 });
		expect(repo.listCalls).toHaveLength(1);
		expect(repo.listCalls[0].limit).toBe(100);
	});

	it("truncates a long result instead of returning it unbounded", async () => {
		const messages: MailboxMessage[] = Array.from({ length: 600 }, (_, i) => ({
			id: String(i),
			missionId: "test-mission",
			from: "user",
			to: ["analyst"],
			subject: `subject ${i}`,
			body: "b",
			timestamp: new Date("2026-07-16T11:33:00.000Z"),
			readBy: [],
		}));
		const repo = fakeRepo(messages);
		const tools = createMailboxTools(repo, teamConfig, "job-script");
		const tool = tools.find((t) => t.name === "ListMessages");
		if (!tool) throw new Error("ListMessages tool not registered");
		const result = await tool.execute("id1", {});
		expect(result.content[0].text).toContain(
			// Both caps apply (T2): the 500 kept lines also exceed the character
			// cap, so the note reports the character cut and the line total.
			"[Output truncated at 20000 chars; 600 lines total]",
		);
	});
});

describe("PostMessage to the developer", () => {
	const send = (cfg: TeamConfig, repo: MailboxRepository) => {
		const tool = createMailboxTools(repo, cfg, "analyst").find(
			(t) => t.name === "PostMessage",
		);
		if (!tool) throw new Error("PostMessage tool not registered");
		return tool.execute("id1", { to: ["developer"], subject: "s", body: "b" });
	};

	it("is refused in a mission without a developer mailbox", async () => {
		const repo = fakeRepo();
		const result = await send(teamConfig, repo);
		expect(result.isError).toBe(true);
		expect(repo.posted).toHaveLength(0);
	});

	it("is delivered in a mission that opts in", async () => {
		const repo = fakeRepo();
		const cfg: TeamConfig = {
			...teamConfig,
			mission: { ...teamConfig.mission, developerMailbox: true },
		};
		const result = await send(cfg, repo);
		expect(result.isError).toBeFalsy();
		expect(repo.posted[0].to).toEqual(["developer"]);
	});
});

describe("reading another agent's mail (MD-008)", () => {
	/** A database whose mailbox collection records the filters it is queried with. */
	function recordingDb() {
		const filters: { findOne: unknown[]; updateMany: unknown[] } = {
			findOne: [],
			updateMany: [],
		};
		const col = {
			createIndex: async () => "",
			findOne: async (filter: unknown) => {
				filters.findOne.push(filter);
				return null;
			},
			updateMany: async (filter: unknown) => {
				filters.updateMany.push(filter);
				return {};
			},
		};
		const db = { collection: () => col } as unknown as Db;
		return { db, filters };
	}

	it("fetches a message only for one of its recipients", async () => {
		const { db, filters } = recordingDb();
		await createMongoMailboxRepository(db, "m1").get("msg-1", "analyst");
		expect(filters.findOne).toEqual([
			{ missionId: "m1", id: "msg-1", to: "analyst" },
		]);
	});

	it("marks read only the messages addressed to the reader", async () => {
		const { db, filters } = recordingDb();
		await createMongoMailboxRepository(db, "m1").markRead(
			["a", "b"],
			"analyst",
		);
		expect(filters.updateMany).toEqual([
			{ missionId: "m1", id: { $in: ["a", "b"] }, to: "analyst" },
		]);
	});

	it("ReadMessage asks the repository as the calling agent", async () => {
		const asked: Array<[string, string]> = [];
		const repo = {
			...fakeRepo(),
			async get(id: string, agentId: string) {
				asked.push([id, agentId]);
				return null;
			},
		};
		const tool = createMailboxTools(repo, teamConfig, "analyst").find(
			(t) => t.name === "ReadMessage",
		);
		if (!tool) throw new Error("ReadMessage tool not registered");
		const out = await validatedCall(tool, { id: "msg-1" });
		expect(asked).toEqual([["msg-1", "analyst"]]);
		expect(JSON.stringify(out)).toContain("not found");
	});
});
