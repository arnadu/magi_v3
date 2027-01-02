/**
 * Sprint 5 — Integration Test: Agent Skills
 *
 * Scenario:
 *   - Lead receives a task: create a report-format mission skill, then delegate
 *     PDF analysis to Worker using that skill.
 *   - Lead uses skill-creator (platform skill) to scaffold report-format.
 *   - Lead writes the SKILL.md requiring: ## TLDR, ## Sources.
 *   - Lead PostMessages to Worker with the PDF URL and skill instructions.
 *   - Worker discovers the report-format skill, fetches the PDF via FetchUrl,
 *     inspects page images via InspectImage, and writes report.md with a TLDR.
 *   - report.md is committed automatically at the end of Worker's turn
 *     (git-commit-on-sleep, Sprint 25) — Worker does not commit it manually.
 *   - Worker PostMessages the report path back to Lead.
 *   - Lead reports to user.
 *
 * Assertions:
 *   1. report-format mission skill file was created by Lead.
 *   2. report.md in the shared folder contains a TLDR section.
 *   3. git log in the shared folder shows a commit touching report.md
 *      (the automatic checkpoint — not authored by "worker": commit-on-sleep
 *      uses a fixed daemon identity, not the writing agent's own name).
 *   4. Lead sent at least one message to user.
 *
 * Requires:
 *   - ANTHROPIC_API_KEY and MONGODB_URI in environment or .env file.
 *   - setup-dev.sh (pool users magi-w1, magi-w2 must exist).
 */

import { randomUUID } from "node:crypto";
import {
	chmodSync,
	createReadStream,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
} from "node:fs";
import * as http from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTeamConfig } from "@magi/agent-config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMongoConversationRepository } from "../src/conversation-repository.js";
import type { MailboxMessage } from "../src/mailbox.js";
import { createMongoMailboxRepository } from "../src/mailbox.js";
import { connectMongo } from "../src/mongo.js";
import { runOrchestrationLoop } from "../src/orchestrator.js";
import { runGit } from "../src/safe-git.js";
import { createMongoTurnRecords } from "../src/turn-records.js";
import type { AgentIdentity } from "../src/workspace-manager.js";
import { WorkspaceManager } from "../src/workspace-manager.js";
import { TEST_MODEL } from "./test-models.js";

const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI)
	throw new Error("MONGODB_URI env var is required for integration tests");

// ---------------------------------------------------------------------------
// Test-only WorkspaceManager: skip teardown so the sharedDir is still intact
// when we run filesystem assertions after runOrchestrationLoop returns.
// The test's finally block handles full cleanup via rmSync(tmpDir).
// ---------------------------------------------------------------------------

class NoTeardownWorkspaceManager extends WorkspaceManager {
	override teardown(
		_missionId: string,
		_identities: Map<string, AgentIdentity>,
	): void {
		// intentional no-op
	}
}

// ---------------------------------------------------------------------------
// Local HTTP server for test documents
// ---------------------------------------------------------------------------

const HERE = dirname(fileURLToPath(import.meta.url));

const TEST_DOCS = join(HERE, "..", "..", "..", "testdata", "documents");

const MIME: Record<string, string> = {
	".html": "text/html",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".png": "image/png",
	".pdf": "application/pdf",
};

let server: http.Server;
let baseUrl: string;

beforeAll(
	() =>
		new Promise<void>((resolve) => {
			server = http.createServer((req, res) => {
				const filePath = join(TEST_DOCS, req.url ?? "/");
				try {
					const stat = statSync(filePath);
					const mime =
						MIME[extname(filePath).toLowerCase()] ?? "application/octet-stream";
					res.writeHead(200, {
						"Content-Type": mime,
						"Content-Length": stat.size,
					});
					createReadStream(filePath).pipe(res);
				} catch {
					res.writeHead(404);
					res.end("Not found");
				}
			});
			server.listen(0, "127.0.0.1", () => {
				const addr = server.address() as { port: number };
				baseUrl = `http://127.0.0.1:${addr.port}`;
				resolve();
			});
		}),
);

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

const TEAM_CONFIG_PATH = join(
	HERE,
	"..",
	"..",
	"..",
	"config",
	"teams",
	"test",
	"skills-test.yaml",
);

// Platform skills: packages/skills/ in the repo root.
const PLATFORM_SKILLS_PATH = join(HERE, "..", "..", "..", "packages", "skills");

// ---------------------------------------------------------------------------
// Test
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// MAGI_KEEP_WORKSPACE=1  — keep workspace after the test so you can inspect
//   files, git log, report.md, etc.  A fixed dir is used so the path is known:
//   /tmp/magi-skills-test/  (wiped at the START of the next run, not at the end)
// ---------------------------------------------------------------------------

const KEEP_WORKSPACE = Boolean(process.env.MAGI_KEEP_WORKSPACE);
const FIXED_WORKSPACE = join(tmpdir(), "magi-skills-test");

describe("integration: agent skills — skill creation and discovery", () => {
	it("Lead creates report-format skill; Worker follows it, report is auto-committed, reports to user", async () => {
		// Use a fixed, human-readable path when keeping; otherwise a fresh temp dir.
		const tmpDir = KEEP_WORKSPACE
			? FIXED_WORKSPACE
			: mkdtempSync(join(tmpdir(), "magi-skills-int-"));
		// mkdtempSync creates with mode 0700 — pool users need execute to traverse.
		if (!KEEP_WORKSPACE) chmodSync(tmpDir, 0o755);

		if (KEEP_WORKSPACE) {
			// Clean up from a previous keep-workspace run so state is fresh.
			rmSync(tmpDir, { recursive: true, force: true });
			mkdirSync(tmpDir, { recursive: true });
			console.log(
				`\n[test] Workspace: ${tmpDir}  (MAGI_KEEP_WORKSPACE=1 — not removed after test)\n`,
			);
		}

		const missionId = `skills-test-${randomUUID()}`;
		const userMessages: MailboxMessage[] = [];

		const { client, db } = await connectMongo(MONGODB_URI);
		try {
			const baseTeamConfig = loadTeamConfig(TEAM_CONFIG_PATH);
			const teamConfig = {
				...baseTeamConfig,
				mission: { ...baseTeamConfig.mission, id: missionId },
			};

			const mailboxRepo = createMongoMailboxRepository(db, missionId);
			const conversationRepo = createMongoConversationRepository(db);

			const workspaceManager = new NoTeardownWorkspaceManager({
				layout: {
					homeBase: join(tmpDir, "home"),
					missionsBase: join(tmpDir, "missions"),
				},
				platformSkillsPath: PLATFORM_SKILLS_PATH,
			});

			const pdfUrl = `${baseUrl}/test-pdf.pdf`;

			await mailboxRepo.post({
				missionId,
				from: "user",
				to: ["lead"],
				subject: "Skills test task",
				body:
					"Create a report-format mission skill (with TLDR and Sources " +
					"requirements), then delegate analysis of this PDF to Worker: " +
					`${pdfUrl}\n` +
					"Worker should follow the skill, write report.md in the shared folder " +
					"(it's committed automatically), and report back. Once Worker replies, " +
					"report to me with a summary.",
			});

			const ac = new AbortController();

			await runOrchestrationLoop(
				{
					teamConfig,
					mailboxRepo,
					turnRecords: createMongoTurnRecords(db, missionId),
					conversationRepo,
					model: TEST_MODEL,
					workdir: tmpDir,
					workspaceManager,
					maxCycles: 40,
					onUserMessage: (msg) => {
						userMessages.push(msg);
						console.log(`\n[→ USER from ${msg.from}] ${msg.subject}`);
						console.log(msg.body.slice(0, 500));
					},
					onAgentMessage: (agentId, msg) => {
						if (msg.role === "assistant") {
							// biome-ignore lint/suspicious/noExplicitAny: pi-ai types
							for (const block of (msg as any).content ?? []) {
								if (block.type === "text" && block.text?.trim()) {
									console.log(
										`  [${agentId}] ${block.text.trim().slice(0, 200)}`,
									);
								} else if (block.type === "toolCall") {
									const args = JSON.stringify(block.arguments ?? {});
									const preview =
										args.length > 80 ? `${args.slice(0, 80)}…` : args;
									console.log(`  [${agentId}] → ${block.name}(${preview})`);
								}
							}
						} else if (msg.role === "toolResult") {
							// biome-ignore lint/suspicious/noExplicitAny: pi-ai types
							const tr = msg as any;
							const text = (tr.content ?? [])
								.filter((b: { type: string }) => b.type === "text")
								.map((b: { text: string }) => b.text)
								.join("")
								.trim();
							const preview =
								text.length > 150 ? `${text.slice(0, 150)}…` : text;
							console.log(`  [${agentId}] ← ${tr.toolName}: ${preview}`);
						}
					},
				},
				ac.signal,
			);

			// teardown is a no-op — sharedDir is still intact for assertions.
			const sharedDir = join(tmpDir, "missions", missionId, "shared");

			// 1. Lead created the report-format mission skill.
			const skillMdPath = join(
				sharedDir,
				"skills",
				"mission",
				"report-format",
				"SKILL.md",
			);
			expect(existsSync(skillMdPath)).toBe(true);

			// 2. report.md exists in the shared folder and contains a TLDR section.
			const reportPath = join(sharedDir, "report.md");
			expect(existsSync(reportPath)).toBe(true);
			const reportContent = readFileSync(reportPath, "utf-8");
			expect(reportContent).toMatch(/TLDR/i);

			// 3. The automatic end-of-turn commit (git-commit-on-sleep) captured
			// report.md — not authored by "worker": commit-on-sleep always commits
			// as the daemon's own fixed identity, regardless of which agent wrote
			// the file (see workspace-git.ts).
			const { stdout: gitLog } = await runGit(sharedDir, [
				"log",
				"--name-only",
				"--format=",
			]);
			expect(gitLog).toMatch(/report\.md/);

			// 4. Lead sent at least one message to the user.
			expect(userMessages.length).toBeGreaterThanOrEqual(1);
		} finally {
			await db.collection("mailbox").deleteMany({ missionId });
			await db.collection("conversationMessages").deleteMany({ missionId });
			await client.close();
			if (!KEEP_WORKSPACE) {
				rmSync(tmpDir, { recursive: true });
			}
		}
	}, 480_000); // 8-minute timeout — multiple agents + LLM skill-creation + PDF fetch
});
