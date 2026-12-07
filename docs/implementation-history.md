# Implementation History — Sprint Build Log

Sprint-by-sprint record of what was built and which files were created or changed.
Read this to understand *why* a design decision was made; read the source code to understand *what* it does.
For design rationale, see the ADRs in `docs/adr/`.

---

## Key files (packages/agent-runtime-worker/src/)

**`packages/agent-config`** (Sprint 2):
- `src/loader.ts` — `loadTeamConfig(path)` / `parseTeamConfig(yaml)`: Zod schema validation; exports `AgentConfig = Record<string,string>` and `TeamConfig`. Required agent fields: `id`, `supervisor`, `systemPrompt`, `initialMentalMap`, `linuxUser`.

**`packages/agent-runtime-worker`** (Sprints 1–4):
- `src/loop.ts` — `runInnerLoop(config)`: LLM→tool→LLM loop via `completeSimple`. Terminates when the LLM stops calling tools. Fires `onMessage` after every message. `toolTimeoutMs` (default 120 s) enforced via `withTimeout` on every tool call. `getSystemPrompt: () => string` (not `systemPrompt: string`) — called before each LLM call so mental map changes are visible within the same session (Sprint 11). `maxTurns?` hard-caps LLM calls for agentic sub-loops (Sprint 10). `onLlmCall?` callback fires after each `completeFn` call (Sprint 9).
- `src/tools.ts` — `createFileTools(workdir, acl: AclPolicy)`: `Bash`, `WriteFile`, `EditFile`. `AclPolicy` carries `agentId`, `permittedPaths`, and `linuxUser`. Shell tools dispatch via `runIsolatedToolCall()`: forks `sudo -u <linuxUser> node tool-executor.js` with only `PATH` and `HOME` set (no secrets in child env). `checkPath` rejects paths outside `permittedPaths` with `PolicyViolationError` before any filesystem access. Bash uses OS-level enforcement (the sudoed user has no write access to other agents' dirs). Response bodies capped at 50 MB; Bash timeout validated (NaN/negative falls back to 30 s default) and capped at 600 s. `verifyIsolation(linuxUser, workdir)`: startup invariant check — forks a child via the normal isolation path and asserts `ANTHROPIC_API_KEY` is absent; throws if sudo is misconfigured or if secrets leak.
- `src/tool-executor.ts` — clean child entry point for isolated tool execution. Launched by the orchestrator via `sudo -u <linuxUser> node dist/tool-executor.js`. Reads `ToolRequest` JSON from stdin, dispatches to `execBash` / `execWriteFile` / `execEditFile`, writes `ToolResponse` JSON to stdout, exits. Never imports anything that touches secrets.
- `src/workspace-manager.ts` — **dev stopgap.** `WorkspaceManager` creates per-agent workdirs (`homeBase/linuxUser/missions/missionId`) and the shared mission dir (`missionsBase/missionId/shared`), applies `setfacl` for mutual access. Does NOT create or delete OS users — that is the control plane's job. Exports `WorkspaceLayout` and `AgentIdentity { workdir, sharedDir, linuxUser }`. `provision(missionId, agents)` creates skill directories, copies platform and team skill packages, applies setfacl, runs `git init -b main` on `sharedDir` only if `.git` does not yet exist (idempotent). `teardown()` logs failures rather than silently ignoring them.
- `src/mailbox.ts` — `MailboxRepository` (MongoDB, sort-consistent: newest-first); `PostMessage`, `ListTeam`, `ListMessages`, `ReadMessage` tools. Uses `teamConfig.mission.id` (not hardcoded). `PostMessage` validates recipient against team roster; body capped at `MAILBOX_MAX_BODY_BYTES` (100 KB).
- `src/mental-map.ts` — `UpdateMentalMap` tool; `patchMentalMap` pure function (jsdom-based). Mental map state held in memory during a session and persisted as `mentalMapHtml` on `AssistantMessage` documents in `conversationMessages` (Sprint 11).
- `src/artifacts.ts` — `generateArtifactId(sourceHint)`, `saveArtifact(workdir, id, files, meta)`, `saveUpload(workdir, id, files, meta)`. Exports `FileEntry { name, content }`.
- `src/mime-types.ts` — shared MIME type constants: `MIME_TO_EXT`, `EXT_TO_MIME`, `VISION_MIMES`. Single source of truth imported by `fetch-url.ts` and `inspect-image.ts`.
- `src/skills.ts` — `discoverSkills(sharedDir, workdir): SkillsBlock`: scans four tier directories in order (platform → team → mission → agent-local); extracts YAML frontmatter from each top-level `SKILL.md`; resolves name collisions (higher tier wins). Only real directories scanned (symlinks excluded). `formatSkillsBlock(block)`: formats for system prompt injection.
- `src/prompt.ts` — `buildSystemPrompt(agent, mentalMapHtml, sharedDir, workdir)`: substitutes `{{mentalMap}}` in `agent.systemPrompt`, appends skills block. `formatMessages(messages)` formats the inbox as the opening user turn.
- `src/agent-runner.ts` — `runAgent(agentId, messages, ctx, signal)`: loads mental map from most recent `mentalMapHtml` in `conversationMessages`; holds it in `currentMentalMapHtml`; passes `getSystemPrompt = () => buildSystemPrompt(...)` so mental map changes within the session are reflected in subsequent LLM calls; tracks `currentCallSeq`; wires `UpdateMentalMap` as a pure in-memory tool; appends sub-loop messages from Research with `parentToolUseId`; calls reflection before the inner loop; calls `browseWebHandle?.close()` in finally.
- `src/orchestrator.ts` — `runOrchestrationLoop(config, signal)`: provisions workspace, then calls `verifyIsolation()` before the first cycle; inbox-poll scheduling; runs agents in supervisor-depth order (seniors first); supports `--step` mode and live readline input; terminates when no agent has unread messages. `teardownOnExit?: boolean` (default `false`) — must be explicitly set to `true` in CLI/tests.
- `src/user-input.ts` — readline handler: `/command` dispatch; `@path` scanning (extracts `@/abs` or `@./rel` tokens, calls `saveUpload`).
- `src/cli.ts` — multi-agent CLI; requires `TEAM_CONFIG`; derives `teamSkillsPath` from TEAM_CONFIG path; provisions workspace via `WorkspaceManager`; registers `SearchWeb` when `BRAVE_SEARCH_API_KEY` is set.
- `src/models.ts` — `CLAUDE_SONNET`, `CLAUDE_HAIKU` constants; `anthropicModel()` factory with cache pricing (cacheRead = input × 0.1, cacheWrite = input × 1.25).
- `src/tools/fetch-url.ts` — `createFetchUrlTool(model, sharedDir)`: HTTP GET → Readability (HTML) or mupdf (PDF) → `content.md`; downloads up to `max_images` images; vision LLM auto-describes each image; writes artifact folder + `meta.json`. `file://` URLs rejected (LFI fix).
- `src/tools/inspect-image.ts` — `createInspectImageTool(workdir, model)`: reads image file (path traversal rejected), base64-encodes, calls vision LLM.
- `src/tools/search-web.ts` — `createSearchWebTool(apiKey)`: Brave Search REST API → ranked markdown result list; not registered when key absent.
- `src/tools/browse-web.ts` — `BrowseWebHandle { tool, close() }` factory; `tryCreateBrowseWebTool(model, sharedDir)` returns `undefined` if Chromium absent; one Stagehand instance (lazy-init) shared across all `execute()` calls within a handle; SSRF protection (regex + DNS lookup + post-redirect check); trust boundary markers; 5 MB cap. Provider routing: Anthropic models passed as `"anthropic/<id>"` string; OpenRouter models passed as `{ modelName, apiKey, baseURL }` object.
- `src/tools/research.ts` — `createResearchTool(model, sharedDir, acl)`: agentic tool; cache in `sharedDir/research/index.json`; sub-loop with FetchUrl, Bash (sharedDir-only), SearchWeb; `RESEARCH_MAX_TURNS = 10`. Extended with `context_files?: string[]` and `output_path?: string` params (Sprint 12).
- `src/reflection.ts` — `convertToLlm`, `serializeForReflection`, `buildReflectionSystemPrompt`, `runReflection`; saves cumulative summary before `compact()` (crash-safe).
- `src/conversation-repository.ts` — `StoredMessage` with `compacted`/`isReflection`/`callSeq`/`mentalMapHtml`/`parentToolUseId` fields; `SummaryMessage` type; `compact()` via `updateMany`; unique index with migration for error code 85.
- `src/llm-call-log.ts` — `LlmCallLogEntry` schema; `computeCost(usage, modelCost)` with per-component USD breakdown; `truncateToolBodies(messages)` caps at 2 000 chars; `createMongoLlmCallLogRepository(db)`.
- `src/daemon.ts` — persistent daemon; Change Stream wake-up; node-cron heartbeat; `ToolApiServer` lifecycle; `runPendingJobs()` scans `sharedDir/jobs/pending/`; clean shutdown with double-Ctrl-C guard.
- `src/monitor-server.ts` — HTTP + SSE dashboard on `MONITOR_PORT` (default 4000). Routes: `GET /`, `GET /events`, `GET /team`, `GET /status`, `GET /mailbox`, `GET /agents/:id/mental-map`, `GET /agents/:id/sessions`, `GET /agents/:id/sessions/:turn`, `GET /log`, `POST /send-message`, `POST /step`, `POST /toggle-step`, `POST /start`, `POST /stop`, `POST /extend-budget`.
- `src/tool-api-server.ts` — `ToolApiServer` class; HTTP on `TOOL_PORT` (default 4001, loopback-only); bearer token auth; dispatches `POST /tools/<name>` to FetchUrl, InspectImage, Research, SearchWeb, PostMessage.
- `src/cli-post.ts` — inserts one `MailboxMessage` to mailbox; `--to <agentId>` flag.
- `src/cli-tail.ts` — Change Stream watch on mailbox; `--all` flag for inter-agent traffic.
- `src/cli-tool.ts` — `magi-tool` CLI; stdlib HTTP client; `--question`, `--context-file`, `--output`, `--url`, `--to`, `--subject`, `--body` flags.
- `src/cli-usage.ts` — aggregate usage/cost report from `llmCallLog`; `--detail` for per-call rows; `--agent`, `--from`, `--to`, `--reflection` filters.
- `src/cli-reset.ts` — wipes MongoDB data + workspace dirs for a mission; `--db-only`, `--yes` flags.

---

## Tool Capabilities (Implementation Priority Order)

**Sprints 1–3:**
- `Bash`, `WriteFile`, `EditFile` — file and shell work
- `PostMessage` — send to one or more agent ids (or `"user"` to reach the operator)
- `UpdateMentalMap` — surgical HTML patching of the agent's Mental Map document (jsdom-based)
- `ListTeam` — read agent roster from team config: id, name, role, supervisor
- `ListMessages` — inbox headers for older messages: from, subject, timestamp
- `ReadMessage` — read full older message by id
- `FetchUrl` — HTTP GET → Readability (HTML) or mupdf (PDF) extraction; image download; artifact folder; vision auto-describe
- `InspectImage` — pass any image file to the vision LLM; returns text description; path traversal safe
- `SearchWeb` — Brave Search API; ranked result list; artifact saved; conditionally registered

**Sprint 5 — Skills:**
No new tools. `discoverSkills(sharedDir, workdir)` scans four tiers (platform → team → mission → agent-local); `formatSkillsBlock()` injects a compact block into each agent's system prompt via `buildSystemPrompt()`. Block contains three concrete resolved paths and the skill list. Symlink injection prevented: only real directories scanned.

`provision()` copies `packages/skills/` → `sharedDir/skills/_platform/` and `config/teams/{team}/skills/` → `sharedDir/skills/_team/` (if present); applies `r-x` setfacl on `_platform/` and `_team/`; creates `mission/` (rwx for all agents). Runs `git init -b main` on `sharedDir` only if `.git` does not yet exist.

Platform default skills in `packages/skills/`: `skill-creator`, `git-provenance`, `inter-agent-comms`.

**Sprint 6 — Persistent Daemon and Conversation Persistence:**
Conversation persistence (ADR-0008): each agent maintains a full, growing conversation across all its wakeups. `InMemoryMailboxRepository` and `InMemoryMentalMapRepository` deleted — MongoDB is the only implementation. `runInnerLoop` gains `previousMessages?: Message[]` and returns `Message[]`.

MongoDB-native scheduling infrastructure: `scheduled_messages` collection + `node-cron` heartbeat delivers pending documents to the mailbox; re-arms from DB on restart.

**Sprint 7 — BrowseWeb:**
Playwright/Stagehand headless browser; renders JS pages; session state (cookies, auth tokens) persists across multiple `execute()` calls within the same agent turn. Conditionally registered (returns `undefined` if Chromium absent). SSRF protection: pre-navigation regex + `dns.promises.lookup()` (DNS rebinding), post-redirect hostname check. Content capped at 5 MB.

`schedule-task` platform skill deferred to Sprint 8. `run-background` platform skill deferred to Sprint 8.

**Sprint 8 — Equity Research Team MVP:**
Four-agent team: Lead Analyst (supervisor: user), Economist, Junior Analyst, Data Scientist. Ticker hardcoded in team YAML. `schedule-task` platform skill: writes a cron entry to `scheduled_messages` collection; triggers timed agent wakeups via the Sprint 6 node-cron heartbeat.

**Sprint 9 — Context Management and Reflection (ADR-0009):**
Session-boundary compaction: every session's raw messages compacted at the start of the *next* session. Reflection: conditional (skipped if `peakInputTokens < REFLECTION_CTX_THRESHOLD = 120,000` tokens); separate LLM call consolidates the previous session; saves cumulative summary before `compact()` runs (crash-safe). Reflection LLM calls tracked by `UsageAccumulator` and visible in monitor dashboard.

LLM call audit log (`llmCallLog` collection): every LLM call recorded with full system prompt, truncated message context, full response, and correctly-computed costs.

Cache cost fix: `anthropicModel()` now computes cache pricing from input price ratio. CLAUDE_SONNET: $0.30/MTok read, $3.75/MTok write.

**Sprint 10 — Agentic Tools: Research (ADR-0010):**
Three tool categories formalised: simple tools (pure functions), stateful tools (`{ tool, close() }` handle pattern), agentic tools (run own `runInnerLoop` with restricted tool set). `Research` agentic tool: cache in `sharedDir/research/index.json`; sub-loop with FetchUrl, Bash (sharedDir-only), SearchWeb; `RESEARCH_MAX_TURNS = 10`. `maxTurns` added to `InnerLoopConfig`.

**Sprint 11 — Dashboard UX:**
`mental_maps` collection dropped — mental map HTML stored inline as `mentalMapHtml` on each `AssistantMessage`. `InnerLoopConfig.systemPrompt: string` → `getSystemPrompt: () => string`. `callSeq` and `parentToolUseId` fields added to `StoredMessage`. Sessions tree UI: Session → LLM call → Tool calls. Budget pause: `MAX_COST_USD` no longer terminates daemon — pushes `cost-pause` SSE event and blocks via `monitor.waitForBudget()`. `OrchestratorConfig.teardownOnExit?: boolean` (default `false`). `cli:reset` command added. Clean daemon shutdown: `server.closeAllConnections()` + `process.exit(0)`.

**Sprint 12 — Data Factory + Secondary Model (ADR-0011):**

*Phase 1 — Secondary model:* `CLAUDE_HAIKU` constant; `visionModel?` in `OrchestratorConfig` and `AgentRunContext`; FetchUrl/InspectImage/BrowseWeb use `ctx.visionModel ?? ctx.model`. `VISION_MODEL` env var.

*Phase 2 — Data factory Python core:* Two-skill architecture (`data-factory/` for operator, `data-factory-client/` for consumers). Python venv at `/opt/magi/venv`; `magi-python3` wrapper script (not symlink). Shebang-based interpreter dispatch. `.env` split: orchestrator secrets in `.env`, data keys in `.env.data-keys`. 7 adapters (fmp, fred, yfinance, newsapi, gdelt, imf, worldbank) with uniform `--discover`/`--fetch` CLI.

*Phase 3 — Tool IPC Server + Background Jobs:* `ToolApiServer` on `TOOL_PORT` (default 4001, loopback-only); bearer token auth. `magi-tool` CLI. File-based job state: `sharedDir/jobs/{pending,running,status}/` + `logs/bg-<id>.log`. Platform skill `run-background/`: `submit-job.sh`, `schedule-job.sh`, `job-status.sh`, `magi_tool.py` (stdlib-only Python SDK).

**Sprint 13 — Hardening and Launch Prep:**
SSRF improvements, security audit findings addressed, integration test stability improvements.

**Sprint 14 — Cloud Infrastructure MVP:**
Fly.io execution plane: `packages/agent-runtime-worker/Dockerfile` (multi-stage build; pool users magi-w1..w5; magi-operator uid 999). `packages/control-plane/`: Express API, Fly Machines client (`fly-machines.ts`), cron scheduler (`scheduler.ts`), HTTP reverse proxy (`proxy.ts`), single-page UI. GitHub Actions workflows for image build and control plane deploy.

Key lesson: Fly app-level secrets NOT automatically injected into Machines API-created machines — `fly-machines.ts` explicitly passes all required secrets in machine `env` at creation time.

**Sprint 15 — Developer Onboarding:**
`scripts/bootstrap.sh`: one-command setup (creates apps, sets secrets, builds + pushes image, deploys control plane); `--suffix <name>` for named instances. Root `.dockerignore` added. Test team configs relocated to `config/teams/test/`. Daemon log viewer: `GET /log?lines=N` in monitor server; "View Log" button in UI. `fly.toml` V1→V2 VM config fix (`cpu_kind`/`cpus` replaces `size`). Proxy `MaxListenersExceededWarning` fixed (proxy instance cached per target URL).

**Sprint 16 — Model Selection + Hardening:**
OpenRouter support via `MODEL` env var; model specified in team YAML. F-002 SSRF fix (additional IPv6 ranges). `agent-error` SSE event + dashboard banner for LLM provider errors with Resume button. MongoDB-backed team config templates with provision-time YAML injection; `seed-templates` script.

**Sprint 17 — Concurrent Agent Dispatcher:**
`runOrchestrationLoop` rewritten for fire-and-forget concurrent dispatch. `maxRuns` cap (default 50) limits total agent dispatches per loop lifetime. `isAgentPaused(agentId)` predicate allows per-agent pause without affecting others. `onWorkspaceReady` callback on `OrchestratorConfig` delivers `Map<agentId, workdir>` after provisioning. F-017: `verifyIsolation()` extended to check both `ANTHROPIC_API_KEY` and `OPENROUTER_API_KEY` using bash `${var:+word}` probe. Threat model refreshed.

**Sprint 18 — Mission Dashboard UI Rewrite:**
Full rewrite of the monitor dashboard (`public/index.html`, `public/style.css`, `public/app.js`). Key changes:

*Backend (`monitor-server.ts`):* Concurrent agent tracking — `runningAgents: Set<string>` replaces `runningAgent: string | null`; `agent-status` SSE payload changed from `{ running: string|null, pending: string[] }` to `{ running: string[] }`. `setAgentWorkdirs(map)` method for post-provisioning workdir registration. `GET /files/shared` and `GET /files/workdir/:agentId` endpoints for file browser; `serveFilePath()` serves directory listings, text (200 KB cap), base64 images, or binary sentinel. `DELETE /schedule/:id` endpoint calls `cancelSchedule` callback. Removed `GET /playbook` route. Optional `publicDir` constructor parameter (last arg, defaults to `dist/public/`) allows tests to point at the source `public/` directory without a build step.

*Frontend (`index.html` + `style.css` + `app.js`):* Two-panel layout: left panel is a chat-app-style thread list + chat view + compose bar (all mailbox messages, including agent-to-agent). Right panel has agent tabs (Activity / Mental Map / Files) and a Mission tab (Schedule / Files / Log / Stats). Thread list groups messages by **participant set** (sorted unique `from`+`to` values, pipe-joined) so operator messages and agent replies always appear in the same thread regardless of subject. Unread tracking persisted to `localStorage`. Chat bubbles render markdown via a self-contained `md()` function (~70 lines, no external dependency). Compose bar uses toggleable recipient chips pre-filled from the selected thread; `activeThread` is set before the `fetch()` call in `sendMessage()` so the SSE that arrives during the round-trip already finds the correct thread and calls `renderChatView()`. Kill button (red) replaced Stop button; requires `confirm()` dialog. Context warning: amber tab colour when agent context > 75% of limit. Step button triples as toggle/indicator/advance depending on state. Playbook removed entirely. File browser supports breadcrumb navigation, directory listing sorted dirs-first, text/markdown preview, and image preview. Stats tab shows per-agent cost and context breakdown from accumulated SSE data.

*Dashboard integration test (`tests/dashboard.integration.test.ts`):* Headless Playwright test that spins up a real `MonitorServer` + orchestration loop on a free port, drives the full operator message → agent reply round-trip via browser UI, and asserts both bubbles appear in the same chat thread. Run with `npm run test:integration -- "dashboard"`. Requires `ANTHROPIC_API_KEY`, `MONGODB_URI`, and pool users (`setup-dev.sh`). The workdir is `chmod 0o755` after creation so `magi-w1` can traverse it for isolation verification.

**Sprint 19 — Copilot Agent:**
Privileged assistant running inside the control plane with full MongoDB + Fly Machines access plus subprocess-isolated Bash/file tools.

*Isolation model:* Dedicated `magi-copilot` OS user (uid 60010) added to the control plane Docker image. Category A tools (Bash, WriteFile, EditFile, FetchUrl, SearchWeb, BrowseWeb) run via `sudo -u magi-copilot magi-node tool-executor.js` — no API keys in child env, workdir scoped to `/home/magi-copilot/workdir`. Category B tools (ListMissions, GetMissionStatus, ReadMissionMailbox, ReadMissionLog, ReadMissionFile, ListSchedule, ListTemplates, GetTemplate, ProposeAction) run in the main process with direct DB access.

*`packages/control-plane/src/copilot-tools.ts`* — B1 read-only tools (eight tools) and B2 `ProposeAction`. `ProposeAction({ type, label, payload })` stores the intent in `PendingActionsStore` and pushes a `copilot-action` SSE event for operator confirmation; returns immediately so the agent can continue its turn. `PendingActionsStore` is an in-memory map shared between the daemon and router.

*`packages/control-plane/src/copilot-daemon.ts`* — `startCopilotDaemon(db, repoRoot, modelId, pushEvent, pending)` — starts the watch loop. Watches the `mailbox` Change Stream for messages addressed to `missionId: "copilot"`, fetches and marks unread messages, calls `runCopilotTurn`. The turn loads conversation history (same `conversationMessages` collection as execution-plane agents), builds the system prompt from `copilot.yaml` with `{{mentalMap}}` substituted, assembles all tools, and calls `runInnerLoop` directly (no `WorkspaceManager` plumbing). Mental map snapshot is persisted on every AssistantMessage. `COPILOT_MISSION_ID = "copilot"` constant exported for router use.

*`packages/control-plane/src/copilot-router.ts`* — `POST /api/copilot/message` inserts a message into the copilot mailbox (triggering the daemon's Change Stream). `GET /api/copilot/events` SSE stream pushed from `CopilotEventBus`. `POST /api/copilot/confirm { pendingActionId }` looks up the pending action and executes it (LaunchMission, SuspendMission, ResumeMission, WriteMissionFile, SaveTemplate, CancelSchedule, CreateSchedule); pushes `copilot-action-result` event. `POST /api/copilot/dismiss` removes a pending action without executing it.

*`packages/control-plane/src/index.ts`* — copilot daemon started when `COPILOT_MISSION_ID` env var is set; copilot router mounted at `/api/copilot`; daemon stopped on SIGTERM/SIGINT.

*`packages/control-plane/Dockerfile`* — added `acl`, `sudo` packages; `magi-shared` group (gid 60100); `magi-copilot` user (uid 60010); `magi-operator` user (uid 999); `magi-node` wrapper; sudoers rule (`magi-operator ALL=(magi-copilot) NOPASSWD: /usr/local/bin/magi-node`); copilot workdir `/home/magi-copilot/workdir`; copies `agent-runtime-worker/dist` (for `tool-executor.js`) and TypeScript source of all packages (so copilot can read the codebase via Bash).

*`config/teams/copilot.yaml`* — copilot agent definition (id: copilot, supervisor: user). System prompt documents the two tool tiers, ProposeAction confirmation model, alert handling workflow, and codebase layout at `/app/packages/`.

*Alert routing:* `orchestrator.ts` gains `copilotMailboxRepo?: MailboxRepository`; posts structured alert messages to the copilot mailbox on wall-clock timeout abort and non-transient agent errors. `daemon.ts` reads `COPILOT_MISSION_ID` and creates a `copilotMailboxRepo` when set.

*Monitor server (`monitor-server.ts`):* Added `POST /files/shared/write` and `POST /files/workdir/:agentId/write` endpoints with path-traversal checks; used by the copilot's `WriteMissionFile` proposed action.

*`packages/agent-runtime-worker/src/index.ts`* — new exports: `Message`, `AssistantMessage` (from pi-ai), `ConversationRepository`, `StoredMessage`, `createMongoConversationRepository`, `resolveModel`, `convertToLlm`, `createBashTool`, `createFetchUrlTool`, `tryCreateSearchWebTool`, `tryCreateBrowseWebTool`.

*Control plane UI (`packages/control-plane/public/index.html`):* Added copilot chat panel: floating robot button (bottom-right), sliding side panel, chat bubbles (from-user / from-copilot / system), confirmation cards for `copilot-action` events (Confirm → `/api/copilot/confirm`, Dismiss → `/api/copilot/dismiss`), action result display, thinking indicator, SSE connection via cookie auth.

**Sprint 20 — Control Plane UX (Extended): Unified Config Editor + Home Screen + Quick Launch + Agent Management + Skill Toggles:**

Sprint 20 landed in two halves. The first half (base) built the three-column sidebar and raw block-editing tabs. The second half (extended) replaced raw textarea blocks with a structured config form and added home screen telemetry, quick launch, agent lifecycle controls, and skill toggles.

*Base layout (Sprint 20 initial):* `#sidebar` (240 px, collapsible to 40 px icon strip) | `#detail-panel` (flex:1) | `#copilot-panel` (420 px, unchanged). Three-column layout replaces the two-column header-tab design. Single `state` object unifies all globals. `renderSidebar()` renders Templates + Missions sections; `selectItem(type, id)` + `renderDetail()` drive navigation.

*Unified Config Editor (`renderConfigForm(type, id, config)`):* Replaces raw block textareas with a structured form. Mission tab (name, model, visionModel, advanced catchall textarea) + one agent tab per agent (name, role, linuxUser, supervisor, model, systemPrompt textarea, skills section, active checkbox, CodeMirror for mental map) + Files tab + Raw YAML (read-only). `state.configAgents` Map (keyed by `'t:id'` / `'m:id'`) is the authoritative agent list — populated by `renderConfigForm`, mutated by `addAgent`/`removeAgent`. YAML is reconstructed at save time via `buildAgentBlock` (js-yaml) + `buildMissionHeader`. 30-second poll re-renders only if the form is not dirty (no unsaved changes).

*YAML utilities:* `parseAgentBlock(block)` parses a single `- id: ...` YAML agent stanza via `jsyaml.load`, preserving native types for `active` (boolean) and `disabledSkills` (array). `buildAgentBlock(fields)` serialises back to YAML; omits `active` when true (cleaner YAML), omits `disabledSkills` when empty. `KNOWN_AGENT_FIELDS` list drives the known/rest split. `availableSkills(teamFiles)` derives the available skill set from platform defaults + team skill files embedded in the template.

*Agent active toggle:* Checkbox in each agent pane bound to `active` field. Unchecked → `active: false` written to YAML. `orchestrator.ts` skips `agent.active === false` in `dispatchReady()` so inactive agents do not receive dispatches. `active` and `disabledSkills` added as explicit optional fields in `AgentSchema` (before `.catchall()`) in `packages/agent-config/src/loader.ts`.

*Skill toggles:* Checkbox row per available skill in each agent pane. Unchecked skills accumulate in `disabledSkills[]`. `prompt.ts` filters `agent.disabledSkills` out of the skills block before injecting into the system prompt.

*Add / Remove agent:* `+ Agent` tab button calls `addAgent(type, id)` which pushes a blank agent into `state.configAgents` and injects a new tab + pane via `renderAgentPane()`. `removeAgent(type, id, agentId)` removes from `state.configAgents` and deletes the tab + pane from DOM. Remove button hidden when only one agent remains. Changes are included in the next `saveConfig()` call.

*Home screen (`renderHome()`):* Shown in `#detail-panel` when `state.selected === null`. Renders clickable session cards for running/suspended missions. Each card shows: name, status badge, unread message count, spend (last hour / today / total), last activity (relative time), and a snippet from the most recent conversation message. Stats fetched from `GET /api/missions/stats` in parallel with the 30 s mission list poll via `loadStats()`.

*Stats endpoint (`GET /api/missions/stats`):* Registered before `/:id` in `missions.ts` to avoid route shadowing. Runs three parallel MongoDB aggregations: unread counts from `mailbox` (read:false), spend breakdown from `llmCallLog` (total/today/lastHour grouped by `missionId`), last activity + snippet from `conversationMessages`.

*Quick launch (`startSession(templateId)`):* Template save bar replaced with "Save template" + "Start session ›". `startSession` reconstructs YAML from current widget state, auto-generates `missionId = "${templateId}-${yyyymmdd}-${4hex}"`, posts to `POST /api/missions` with inline `teamConfigYaml`, opens execution dashboard in new tab, and selects the new mission in the sidebar.

*POST /api/missions — inline YAML:* Extended to accept optional `teamConfigYaml` + `teamFiles` fields in the request body. When present, `parseTeamConfig` validates and `patchMissionId` injects the mission ID; template lookup is skipped. When absent, falls back to template lookup as before.

*POST /api/templates (create):* New `POST /` route in `templates.ts` creates a new template document (409 if already exists). Enables `doSaveAsTemplate(missionId)` in the UI: inline name input in session save bar → slugified ID → `POST /api/templates`.

*Session dual save bar:* Mission config form shows "Save config" + "Save as template…". "Save as template…" reveals an inline name input row; on confirm calls `doSaveAsTemplate`.

*Copilot `save_session_config` action:* `ProposeAction` type added to `VALID_TYPES` and description in `copilot-tools.ts`. `executeAction()` case in `copilot-router.ts`: validates mission is suspended, calls `parseTeamConfig`, updates `missions` collection (`teamConfigYaml`, `teamFiles`), optionally updates `conversationMessages.mentalMapHtml` per-agent if `mentalMaps` map provided.

*G-1 restart policy (closed):* `fly-machines.ts` `provisionMission()` now includes `restart: { policy: "on-failure", max_retries: 3 }` in the machine `config` object. Execution machines self-heal after crash/OOM up to 3 times without operator intervention.

---

## Sprint 21 — In-session context management + extended thinking

Goal: prevent context from growing unboundedly within a single session by stubbing ephemeral tool results and old thinking blocks; give agents a path to recover pruned content; enable extended thinking on the primary model.

**`src/context-utils.ts` (new):** `EPHEMERAL_TOOLS` — `Set` of tool names whose results are large and transient (Bash, SearchWeb, FetchUrl, BrowseWeb, ReadFile, InspectImage). `PRUNED_STUB` — the replacement text injected when a result is pruned. `pruneEphemeralResults(messages, keepLastRounds=2)` — two-pass scan: (1) replace `content` of ephemeral tool results from all rounds except the last `keepLastRounds` with the stub; (2) strip `{ type: "thinking" }` blocks from all assistant messages except the most recent one. Returns a new array; never mutates input. Already-stubbed results are skipped (idempotent). Durable tools (WriteFile, EditFile, PostMessage, …) are never touched.

**`src/models.ts`:** `anthropicModel()` now accepts an optional `reasoning?: boolean` flag and propagates it into the `Model` object. `CLAUDE_SONNET` (`claude-sonnet-4-6`) updated: `reasoning: true`, `maxTokens: 32_000` (raised from 16k to give room for thinking budget alongside text output). `CLAUDE_HAIKU` intentionally left at `reasoning: false` — it is the fast vision model used for captioning in FetchUrl/InspectImage/BrowseWeb; extended thinking there would be wasteful.

**`src/loop.ts`:** `InnerLoopConfig` gains `reasoning?: ThinkingLevel`. `callOpts` construction gates on both `config.reasoning` and `model.reasoning` so that non-thinking models are silently skipped. `MID_SESSION_PRUNE_THRESHOLD = 160_000` tokens (80% of 200k window); after each `assistantMessage` is pushed, `ctxSize = usage.input + usage.cacheRead` is checked — if it exceeds the threshold, `pruneEphemeralResults` runs and `messages.splice` replaces the array in-place. Only the live in-memory array is modified; MongoDB retains full content.

**`src/reflection.ts`:** `convertToLlm` now calls `pruneEphemeralResults(out, 2)` before returning, so cross-session history loaded at session resume is already lean.

**`src/conversation-repository.ts`:** `ConversationRepository` interface gains `findRelevant(agentId, missionId, query, limit)`. MongoDB implementation runs a case-insensitive regex search against `message.content` and `message.content.text` across ALL stored messages (no `compacted` filter — compacted messages are searchable). Over-fetches by 3× then trims to `limit`, extracting a 300-char excerpt window centered on the first match (100 chars before, 200 after).

**`src/tools/analyze-memories.ts` (new):** `createAnalyzeMemoriesTool(cfg)` returns a `MagiTool` named `AnalyzeMemories`. Parent-process tool (not subprocess-isolated). Accepts `query` (required) and `limit` (default 5, max 20). Formats results as `[turn N | role/toolName | timestamp]\nexcerpt` blocks separated by `---`. Used by agents to recover tool outputs that were stubbed by mid-session or cross-session pruning.

**`src/agent-runner.ts`:** `createAnalyzeMemoriesTool` added to the tool list (after `createResearchTool`). `reasoning: "medium"` passed to both `runInnerLoop` calls (main dispatch and retry). `"medium"` gives meaningful reasoning depth without the extreme cost of `"high"`.

**`tests/context-pruning.unit.test.ts` (new):** 9 unit tests covering tool classification, stub behavior for old rounds, durable-tool preservation, idempotency, thinking-block stripping, thinking retention in the last round, finished-conversation behavior (all thinking stripped when last message is a no-tool assistant response), not-enough-rounds no-op, and empty array.

## Sprint 22 — Copilot unification + config-driven tool library

Copilot execution unified onto the same `runAgent` path every mission agent uses, via a new
`additionalTools` hook rather than a parallel bespoke loop. Per-agent `disabledTools` added to
the team YAML schema, checked against a new Tier A/B tool-library classification (A = always
safe to disable per-agent; B = load-bearing, disabling logged as a warning but still honored).
`LlmCallLogRepository` exported from `agent-runtime-worker` for the control plane's own use
(the copilot's calls need the same audit trail as any mission agent's).

## Sprint 23 — Auth + multi-user

Firebase Auth (Google OAuth) replaces the single shared `CONTROL_API_KEY` as the primary control-
plane login path (the API key remains, admin-scoped). `userId` added to every mission document;
all mission list/read/write routes scope by `userId` unless `req.isAdmin`. One copilot daemon per
Firebase UID (`copilot-{uid}`) rather than one shared instance — the earlier single-copilot design
predates multi-user and had no per-tenant isolation story. `/api/usage` added, per-user and
admin-aggregate views. `magi_session` cookie added so a new browser tab opened from a mission's
dashboard link inherits the operator's existing auth instead of prompting again. Control-plane VM
raised to 512 MB (auth + Firebase Admin SDK overhead). Structured error logging introduced;
`errorMessage` persisted on the mission document so a failed resume/launch is visible in the UI,
not just in server logs. `MONITOR_TOKEN` (HMAC, derived from `MONITOR_SIGNING_KEY`) added as
per-mission auth for `MonitorServer`'s mutating routes and the mission copilot's own calls to it.
Closed in the same pass: F-008 (unauthenticated mutating monitor routes), F-009 (unauthenticated
SSE), F-016 (no rate limiting on API-key auth), F-019 (proxy route IDOR), F-020 (pending-action
store not userId-scoped).

## Design Notes — Agent Alignment and Efficiency (Sprints 24–26c)

Sprints 24–26c share a unified goal: equip the copilot and operator with the instruments needed
to keep agents aligned with mission intent — delivering what is required without wasting tokens.

**The throughline**: Sprint 24 builds the *measurement* (StatsCollector), Sprint 25 builds the
*outputs* (file tracking), Sprint 26 composes both into *outcome-oriented supervision* (the
cockpit). Each sprint's data feeds the next, so 26 is mostly composition, not new instrumentation.
Sprint 26c is this arc's deliberate closing sprint — see its sections below for what actually
shipped (the file-based objectives store described here was superseded by a MongoDB-backed one
partway through; that migration is documented in its own Sprint 26c section).

### The feedback loop

```
Agent acts → StatsCollector persists (per call) → limits evaluated → copilot assesses/intervenes → operator supervises via cockpit
```

Hard limits fire mechanically in real time (mid-turn, via `onLlmCall`); soft limits and all
copilot/operator supervision act at turn (wakeup) boundaries.

### Three-layer statistics (Sprint 24)

A stateful `StatsCollector` (one per agent) maintains the picture via three hooks —
`onLlmCall`, `onToolResult` (new hook in `loop.ts`), `onTurnEnd` (sleep boundary). Persistence
is **incremental on every inner-loop iteration**, not only at sleep, so a paused or crashed
machine loses nothing and a running turn is visible live.

- **Per call** — `llmCallLog` (existing): raw audit trail; trace drill-down only
- **Per turn** — `agentTurnStats` (new): upserted with `$set` each iteration, finalized at turn
  end. Fields: `llmCallCount`, `peakContextTokens`, `costUsd`, `toolCalls{}`, `toolErrors{}`,
  `filesWritten[]`, `messagesSent[]`, `urlsVisited[]`, `reflectionTriggered`, `status`, `gitCommit?`
- **Mission level** — `missionStats` (new): `$inc` at turn end only (avoids double-count on
  restart-replay). Lifetime totals + cross-turn state (`consecutiveZeroOutputTurns`)

The limits module reads the in-memory collector — **no DB query in the enforcement hot path**.
On wakeup start, `missionStats` is reloaded so totals survive daemon restart.

### Limits framework (Sprint 24)

A configurable `LimitRule[]` table (metric × window × threshold × scope × action; `hard` flag)
decouples *what is measured* from *what to do about it*. Candidate triggers: mission cost cap
(hard, pause all), LLM-calls-per-turn ceiling (hard, abort turn) and warning (soft), turn cost,
peak context, consecutive tool errors, BrowseWeb/FetchUrl loop, consecutive zero-output turns.
**Hard = enforced mechanically; soft = routed to the copilot**, which reads context
(`ReadMissionLog`) before acting — automated rules without assessment produce false positives.
Interventions: `PostMessage` (exists), `PauseAgent`/`ResumeAgent`, `SetMissionBudget`, `NotifyUser`.

### File content tracking (Sprint 25)

Bash-written files are invisible to the tool-call interface, so file tracking is git-based:
the daemon commits the shared workspace at each turn end (serialized via an async mutex for
concurrent agents), stores the hash in `agentTurnStats.gitCommit`, and derives `filesWritten`
from `git diff`. **Volumes persist across suspend/resume** — history is lost only on
`destroyMission` (acceptable; extract-before-destroy deferred). No remote push needed.
Uploads and all document formats flow through one shared `document-processor.ts` with no text
truncation and first-class partial-processing markers.

### Outcome-oriented cockpit (Sprint 26)

The pivot from **transcript** to **state + exceptions**, grounded in Endsley Situation
Awareness (Perception → Comprehension → Projection), Management by Objectives/Exception, and
OODA. The new spine is the **`objectives` platform skill** (promoted from the DPO `dpo-tasks`
skill) — a file-based, git-versioned store at `sharedDir/objectives/` holding an **objective
tree → tasks + KPIs + budget**: objectives nest via `parent` and are owned by a supervisor
agent; tasks are leaves assigned to a worker with a status; KPIs hang off objectives with an
`owner` + `source` (`auto-stat` ← StatsCollector, `task-rollup`, `agent-reported`,
`copilot-assessment`, `manual`). **Budget**: `budgetUsd`/`costUsd` on every node; cost is
**attributed automatically** at the `StatsCollector.endTurn` hook — the turn's cost is split
across the tasks the agent updated this turn (relative `--effort` weights, default even), with
carry-over when no task is updated, a staleness-triggered `allocate` timesheet fallback, and
supervisor overhead landing on owned objectives. Delivered as a **skill** (SKILL.md discipline +
Bash scripts writing the store, mirroring git-provenance) — **no MongoDB collections**; the
store was the single source of truth at the time, and the daemon mirrored each agent's owned
tasks/KPIs/budget into a managed `#my-objectives` **mental-map section** every turn (the bridge —
agents read in working memory, write via scripts). This whole file-based design (Sprint 26a) was
replaced by a MongoDB-backed one in Sprint 26c (ADR-0019) — see that section for why and what
changed; the concepts (tree, tasks, KPIs, automatic cost attribution) carried over unchanged. The
copilot ran an `objectives-kpi` skill computing cross-cutting auto KPIs into the same store. The
**UI is a pure reader** of this store. KPIs and tasks are **facets of one objective tree** — the
primary panel is that tree (KPI/budget status + tasks per node); the by-agent kanban is a
secondary lens. Goals/KPIs/budget are co-authored by user+copilot at template design time and
editable live. Panels map to SA levels: Objectives (KPI+task), Messages-to-user, Deliverables,
Trace chart, Chat/explore.

**The managerial↔conversational pivot is essential**: agents interview the user (e.g. DPO
privacy assessment) via `AskUser` — the agent posts a `requiresResponse` message and **sleeps**,
waking on the reply (no blocking compute); an "awaiting user input" agent is a first-class
exception surfaced in the cockpit. The user drops into a focused bidirectional chat with any
agent in one click. Built in React/Next.js (SPA rewrite pulled forward); split 26a (spine) / 26b
(trace + chat + rendering). **Deferred (additive, per original design):** a dedicated
`AskUser`/`requiresResponse`/awaiting-input state machine — an unread message from an agent
already serves as the "look at this" signal; not worth the extra state for the MVP.

### Live vs historical trace (Sprint 26b)

Two modes, one viewer, built on the `experimental/dump-trace.mjs` prototype:
- **Live** (ongoing): subscribe to `agentTurnStats` Change Stream — O(turns), renders each turn
  as it completes; the `status: 'running'` doc shows the current turn updating in real time
- **Historical** (drill-down): lazy-load `llmCallLog` for a selected turn — O(calls in turn), on
  demand — for the within-turn context curve and tool sequence

`agentTurnStats` is the primary rendering unit; `llmCallLog` is fetched only on drill-down.

## Sprint 24 (Phase 1) — Statistics collector (alignment-signal foundation)

Goal: build the three-layer statistics foundation that later Sprint 24 work (budget limits, copilot anomaly alerts) and Sprints 25–26 (file tracking, trace viewer) consume. This phase is **instrumentation only** — it collects and persists, it does not yet enforce limits. One `runAgent` call == one turn == one wakeup.

**`src/agent-stats.ts` (new):** Three layers — per-call `llmCallLog` (existing), per-turn `agentTurnStats` (new), mission-level `missionStats` (new). `AgentTurnStats` carries LLM aggregates (call count, tokens, cost, `peakContextTokens` = max of `input+cacheRead+cacheWrite` across calls), tool aggregates (`toolCalls`/`toolErrors` by name), and output signals (`filesWritten`, `messagesSent`, `urlsVisited`, `reflectionTriggered`, `status`). `MissionStats` carries lifetime totals + `consecutiveZeroOutputTurns`. `createMongoAgentStatsRepository(db)` — `agentTurnStats` upserted by `(missionId, agentId, turnNumber)` (unique index), `missionStats` `$inc` via `findOneAndUpdate` keyed by `(missionId, agentId)`. `StatsCollector` — stateful per-daemon class keyed internally by `agentId` (concurrent agents do not contend); lifecycle `startTurn → recordLlmCall/recordToolResult (repeated) → endTurn`. Persistence is **incremental** (upsert on every iteration → fault-tolerant, live trace data); `missionStats` `$inc` happens **once at turn end** so a replayed incomplete turn never double-counts. Persist/$inc failures are caught and logged, never thrown into the agent loop. Lifetime totals reload from `missionStats` on the first turn after a daemon restart (caps survive restart).

**`src/loop.ts`:** `InnerLoopConfig` gains `onToolResult?({ toolName, args, isError })`, fired after each tool result is pushed (in the daemon, outside the tool-executor sandbox). Existing single `onLlmCall` hook unchanged.

**`src/agent-runner.ts`:** `AgentRunContext` gains optional `statsCollector?`. `makeOnLlmCall` refactored to compute usage/cost once and feed both `llmCallLog` (if present) and the collector (non-reflection calls only — reflection runs before `startTurn`, surfaced via the `reflectionTriggered` flag). `startTurn` brackets the loop; `endTurn` runs in `finally` with status `aborted` when the signal aborted, else `complete`. `onToolResult` handler feeds `recordToolResult`.

**`src/orchestrator.ts`, `src/daemon.ts`, `src/cli.ts`:** `statsCollector?` threaded through `OrchestratorConfig` → `agentCtx`; instantiated in both daemon and CLI from `createMongoAgentStatsRepository(db)`. Exported from `src/index.ts` for downstream (control plane, Sprint 26).

**`tests/agent-stats.unit.test.ts` (new):** 7 unit tests against an in-memory fake repo — running-doc on startTurn, LLM aggregation + peak context, tool/error counting and file/message/URL extraction, once-only lifetime increment, zero-output-streak tracking + reset, lifetime reload after restart, concurrent-agent isolation.

**`tests/agent-stats.integration.test.ts` (new):** runs a real `hello-world` agent turn with both `llmCallLog` and the collector wired, then cross-checks the two independent data paths agree per turn (call count, exact token sums, cost to 8 dp, peak context) and that `missionStats` lifetime totals equal the sum across turns, plus PostMessage / message-to-user capture.

**Backward compatibility:** no team-YAML schema change; `agentTurnStats`/`missionStats` are new and created lazily; `statsCollector` and `onToolResult` are optional everywhere. Existing missions resumed under the new code start accumulating stats from their next turn (lifetime begins at 0); existing templates validate unchanged. No new env vars, secrets, or deployment steps.

## Sprint 24 (Phase 2) — Limits framework + enforcement

Goal: turn the statistics foundation into enforcement. Decouples *what is measured* (StatsCollector) from *what to do about it* (a configurable rule table).

**`src/limits.ts` (new):** Pure module — no I/O, fully unit-testable. `LimitRule` (id, metric, threshold, severity, label); metrics read either the turn window (`llmCallCount`, `costUsd`, `peakContextTokens`, `toolErrors`) or the lifetime window (`lifetimeCostUsd` = persisted lifetime + current turn so a per-agent cap trips mid-turn; `consecutiveZeroOutputTurns`). `buildRules(LimitConfig)` layers conservative soft defaults (`DEFAULT_SOFT_LIMITS`: warn at 40 calls / 160k ctx / 8 tool errors / 3 zero-output turns) under explicit overrides; hard rules (`maxLlmCallsPerTurn`, `maxCostPerTurnUsd`, `maxLifetimeCostUsd`) appear only when configured (opt-in). `evaluateLimits(turn, lifetime, rules)` returns every breach (value strictly > threshold). `LimitExceededError` carries the breached `LimitBreach`. `LimitAlert` contextualizes a breach with agentId + turnNumber for routing.

**`packages/agent-config/src/loader.ts`:** `AgentSchema` gains an optional `limits` block (`LimitsSchema`, `.strict()`) — `max*` (hard, positive) and `warn*` (soft, non-negative; 0 disables) fields, all optional. Declared key, exempt from the `.catchall(z.string())`.

**`src/agent-runner.ts`:** `AgentRunContext` gains `onLimitAlert?`. Builds `limitRules = buildRules(agent.limits)` when a collector is present. `enforceLimits()` reads the collector's in-memory `getTurn`/`getLifetime`, fires soft alerts (deduped via a per-turn `Set<ruleId>`), and on a hard breach fires an alert then throws `LimitExceededError`. `makeOnLlmCallWithLimits(turnNumber)` composes the existing audit-log/stats hook with a post-call limit check; `onToolResultHandler` re-checks after each tool result. The main loop is wrapped to catch `LimitExceededError` (sets `limitAborted`, logs, does not re-throw — it is a deliberate stop, not a crash); `endTurn` records `aborted` when `limitAborted || signal.aborted`.

**`src/orchestrator.ts`, `src/daemon.ts`:** `onLimitAlert?` threaded through `OrchestratorConfig` → `agentCtx`. The daemon implements it: pushes a `limit-alert` SSE event to the monitor dashboard and posts a structured alert to the copilot mailbox (when wired) so the copilot can assess and intervene between turns. New `MonitorEventType` value `limit-alert`. Exported from `src/index.ts`.

**Enforcement semantics:** hard limits complement (do not replace) the existing between-turn mission cost cap (`MAX_COST_USD` → `waitForBudget`): per-turn caps catch a single runaway *during* the turn; the mission cap gates the next dispatch. Soft limits never change behaviour — they only route an alert.

**Tests:** `tests/limits.unit.test.ts` (11) — `buildRules` defaults/opt-in/override/disable, `evaluateLimits` breach detection, toolErrors summing, mid-turn lifetime-cost tripping, zero-output streak, turn-vs-lifetime metric classification. `tests/limits.integration.test.ts` (1) — real hello-world run with `maxLlmCallsPerTurn: 1` proves the end-to-end path: breach on call 2 throws out of the hook, the turn finalizes `aborted` (useful PostMessage reply already sent on call 1), and a hard `onLimitAlert` fires.

**Backward compatibility:** hard limits are opt-in (no default → no existing turn is aborted); soft defaults only route advisory alerts (zero behaviour change). The `limits` YAML field is optional; existing templates validate unchanged. No new env vars, secrets, or deployment steps. Copilot control-plane tools (`PauseAgent`/`SetMissionBudget`/`NotifyUser`) that act on these alerts are the next slice.

## Sprint 24 (Phase 3) — OpenRouter cost accuracy (GitHub #10, Track 1)

Goal: make the cost figure underneath budget limits trustworthy for OpenRouter. Investigation found pi-ai 0.52.12 recomputes cost from a static table and never reads the provider-reported cost, surfaces no generation id, and offers no extra-body hook — so exact per-call OpenRouter cost is unreachable without changing pi-ai (tracked as #10 Track 2). Track 1 improves the estimate without a fork.

**`src/openrouter-pricing.ts` (new):** `fetchOpenRouterPricing()` fetches the public `GET /api/v1/models` once (in-process cache; concurrent callers share one in-flight request; failures non-fatal → empty map, keep pi-ai's estimate). `pricingFromModelsResponse(json)` (pure) converts per-token price strings → per-million numbers, skips unpriced models, and defaults cacheRead/cacheWrite to the input price (never 0) when OpenRouter doesn't report them. `applyPricingToModel(model, map)` (pure) overwrites an OpenRouter `Model`'s `cost` block in place; no-op for non-OpenRouter providers or unknown slugs. `enrichModelPricing(model)` ties them together. Constant URL (no SSRF surface), no API key, daemon-startup only.

**`src/daemon.ts`, `src/cli.ts`:** after `resolveModel`, `await enrichModelPricing(model/visionModel)`. Because the single downstream `computeCost` path reads `model.cost`, fixing it once at startup makes llmCallLog AND agentTurnStats/missionStats/limits all use the accurate rate.

**`src/llm-call-log.ts`, `src/agent-runner.ts`:** new optional `costEstimated?: boolean` on the call-log entry — `false` for first-party Anthropic (exact list price), `true` for OpenRouter (estimated; `model.provider !== "anthropic"`). Honest precision labelling for the trace viewer / billing.

**Tests:** `tests/openrouter-pricing.unit.test.ts` (8) — conversion, cache defaulting, skip-unpriced, apply-only-to-OpenRouter, no-op for unknown slug.

**Still an estimate:** Track 1 uses OpenRouter list price, not the exact amount charged for the upstream that served each request. Exact cost = #10 Track 2 (upstream pi-ai). Backward compatible: enrichment only touches OpenRouter models (Anthropic default unchanged); `costEstimated` is additive; no new env vars, secrets, or deployment steps.

## Sprint 24 (Phase 4) — Copilot intervention tools (OODA "Act")

Goal: let the copilot/operator act on the `limit-alert`s from phase 2 — pause a runaway agent, resume it, or adjust the mission budget — and surface alerts in the dashboard.

**`src/monitor-server.ts`:** new per-agent pause gate — `pausedAgents: Set<string>` + public `isAgentPaused(agentId)`. Three new token-checked POST routes (mirroring `/extend-budget`): `/pause-agent` and `/resume-agent` (validate `agentId` against the team via `readAgentId`, returning 400/404 on bad input), and `/set-budget` (absolute cap, vs `/extend-budget` which adds; lifts the budget pause when the new cap exceeds spend). `pausedAgents` added to the status payload; new SSE event types `agent-paused`/`agent-resumed`/`limit-alert`.

**`src/daemon.ts`:** wired the previously-stubbed `isAgentPaused: (agentId) => monitor.isAgentPaused(agentId)` into the orchestration config — the orchestrator already skips paused agents at dispatch (covered by orchestrator unit test TC-7).

**`packages/control-plane/src/copilot-tools.ts`, `copilot-router.ts`:** `ProposeAction` gains three action types — `pause_agent`, `resume_agent`, `set_mission_budget` — so interventions go through the established operator-confirmation flow (no silent automated action). `executeAction` handles them via a new `postToMissionMonitor` helper that resolves the mission by `{missionId, userId}`, derives the per-mission monitor token, and POSTs to the execution-plane endpoint — the same authenticated path as `write_mission_file`. `NotifyUser` was intentionally dropped (the copilot's chat already reaches the operator and the daemon already emits `limit-alert`).

**`public/index.html`, `public/app.js`:** dashboard surfaces `limit-alert` as a toast (soft = amber, auto-dismiss 12s; hard = red, sticky) with metric/threshold/label.

**Tests:** pause enforcement is covered by orchestrator TC-7 (paused agent skipped); endpoints mirror the tested `/extend-budget` pattern; both packages type-check and the full unit suite (66) passes. A live MonitorServer needs MongoDB, so the new routes are exercised via the existing dashboard integration harness rather than a new unit test.

**Backward compatibility:** all additions are new routes / action types / optional state — nothing existing changes. No new env vars, secrets, or deployment steps. Closes the Sprint 24 OODA loop: phase 1 measures, phase 2 detects + alerts, phase 4 acts.

## Sprint 25 (Phase 1) — git-commit-on-sleep

Goal: checkpoint the shared mission workspace at the end of every turn so every work product — including files written by Bash/skill scripts that the tool-call interface can't see — gets a provenance trail and is retrievable by version. Foundation for the file-content API and the Sprint 26 trace viewer's file drill-down.

**`src/workspace-git.ts` (new):** `WorkspaceGit` — one instance per mission, serializes all git operations through a single promise chain so concurrent agents finishing turns never collide on `.git/index.lock`. `commit(message)` runs `git add -A`, skips when nothing is staged (no empty-commit bloat), commits with the `magi`/`magi@magi` identity (matching `WorkspaceManager`'s init), and returns `{ commit, changedFiles }` where `changedFiles` is `diff-tree --name-status` (status letter + path). Failures are logged and return null — git tracking never breaks a mission.

**`src/agent-stats.ts`:** `AgentTurnStats` gains `gitCommit?` + `gitChangedFiles?` (status+path; captures Bash-written files that `filesWritten` from WriteFile/EditFile can't). `StatsCollector.endTurn(agentId, status, git?)` stores them on the turn doc.

**`src/agent-runner.ts`:** new `commitWorkspace?` hook on `AgentRunContext`; called in the `finally` (so an aborted turn's partial work is still checkpointed) before `endTurn`, with the result threaded into the turn stats. Best-effort — a null result just means no changes.

**`src/orchestrator.ts`:** constructs one `WorkspaceGit(firstIdentity.sharedDir)` after provision (all agents share the mission git repo) and injects `commitWorkspace` into `agentCtx`. Owned by the orchestrator because that's where `sharedDir` is resolved.

**`packages/skills/git-provenance/SKILL.md`:** rewritten — work is auto-committed at turn end; agents must NOT run `git init`/`add`/`commit` (manual commits race the automatic checkpoint and collide on the lock). The `record-work.sh` script is retained for backward compatibility but no longer referenced.

**Tests:** `tests/workspace-git.unit.test.ts` (6, real throwaway git repo) — commit new+modified with status letters and `git show <hash>:path` retrieval, null on nothing-to-commit, Bash-written file capture, serialized concurrent commits (no lock collision, linear history), graceful null on a non-repo dir.

**Backward compatibility:** new collection fields are additive; `commitWorkspace` is optional; existing missions' sharedDir is already a git repo (provision git-inits it). No new env vars, secrets, or deployment steps. **Next:** shared `document-processor.ts` + upload→process→mailbox pipeline + file-content API (`git show`).

## Sprint 25 (Phase 2) — Shared document processor + upload/download pipeline

Goal: turn uploaded files into LLM-readable artifacts, get them to agents, and let the operator download results — built on one shared processor.

**`src/document-processor.ts` (new):** `processBuffer(bytes, opts)` → artifact dir (`content.md` + extracted assets + `meta.json`). `detectFormat` (extension → magic-byte sniff → MIME). **No text truncation** — only the vision step is budgeted. `selectImages` (pure) implements the agreed describe-now/defer policy: drop decorative (both dims < 200px or aspect > 8:1), auto-describe the largest `maxAutoDescribe` (10), defer the rest with `InspectImage` pointers (dimensionless page renders are always substantive). Handlers: text/markdown, CSV (preview + full `data.csv`), image, PDF (all text; render ≤ `maxRenderPages` 50; describe ≤ 10), XLSX (exceljs → one CSV per sheet, full rows), DOCX (mammoth → markdown + embedded-image policy), ZIP (jszip → each file processed into its own artifact, nested zips listed not expanded, capped at 20). Vision call injected (`createDescribeImage(model)`) → unit-testable offline. Deps: `exceljs`, `mammoth`, `jszip`, `image-size`.

**Dedup (phase 2c):** `FetchUrl`'s PDF/image/caption logic removed (~150 lines) and routed through `processBuffer` (with `sourceUrl` for provenance); one PDF processor, one captioner, one image policy shared by fetched + uploaded files. Validated by an offline `fetch-url.unit.test.ts` that stubs `fetch` + mocks `isPrivateHost` (no whitelist in source; production SSRF unchanged).

**Upload pipeline (Slice C):** the control-plane proxy already forwards `/missions/:id/*` to the monitor with auth + token + `{missionId, userId}` scoping, so no new control-plane routes. New monitor `POST /upload` (JSON `{filename, mimeType?, agentId, subject?, body?, contentBase64}`): saves the pristine file under `uploads/<date>/`, runs `processBuffer` (vision via `monitor.visionModel`, set by the daemon) into `artifacts/`, and posts a mailbox message from `"user"` to the agent pointing at `content.md`. `readBody` parameterized with a 30 MB cap for uploads.

**Download backend (Slice D):** monitor `GET /download?path=[&format=zip]` — streams a single file (`Content-Disposition: attachment`) or zips a folder subtree (jszip, `.git` excluded); path checked within `sharedDir`. Rich download UX (multi-select, Deliverables-panel buttons) is deferred to the Sprint 26 cockpit, which consumes this endpoint.

**Deferred:** the file-content-by-commit API (`git show <hash>:<path>` for *historical* versions) is deferred to Sprint 26 with its only consumer, the trace viewer — `/download` already serves the current working tree.

**Tests:** `document-processor.unit.test.ts` (11) + `document-processor-office.unit.test.ts` (4, in-test xlsx/zip/docx fixtures) + `fetch-url.unit.test.ts` (3, offline wiring) + `monitor-files.integration.test.ts` (5: upload→artifact+mailbox, unknown-agent reject, single-file download, folder zip, path-traversal reject).

**Backward compatibility:** new module + monitor endpoints only; `visionModel` is an optional monitor field; no team-YAML change. No new env vars/secrets. New npm deps (exceljs/mammoth/jszip/image-size) are bundled into the execution image.

## Sprint 26b — Bug fixes ahead of the cockpit (markdown, mailbox, copilot wake-up)

Small fixes found while starting on the cockpit, landed before the panel work below.

- **`b8b28a5` — GFM markdown tables render.** `packages/cockpit/src/markdown.ts` had no table
  support; header/separator/data rows fell through as raw pipe-delimited text. Added
  `convertTables` (header/separator detection, `:---`/`:-:`/`---:` alignment).
- **`c95d0e7` — `PostMessage` 500 when `to` is a string.** `magi_tool.py`'s
  `post_message(to: str, ...)` sends a bare string over the tool-api-server's unvalidated raw
  HTTP path; `mailbox.ts`'s `PostMessage.execute` called `.filter()` on it directly. Now coerces
  `args.to` (string or array) to an array before use.
- **`33b5f53` — copilot wake-up messages could be silently missed.** Diagnosed from the copilot's
  own mailbox: two operator messages got no reply while others in between were answered
  promptly — an intermittent race, not a dead process. Two stacked causes, both fixed
  (belt-and-suspenders): (1) `copilot-router.ts` posted the wake-up mailbox message *after*
  calling `ensureCopilotRunning()` — on a cold start the async daemon setup (config load, skill
  provisioning, DB round-trips) could outlast the message insert, so the daemon's first
  `hasUnread()` check would sometimes race the write. Now posts before starting the daemon, so
  `hasUnread()` always finds it. (2) Even a warm daemon's Change Stream `watch()` call resolves
  "ready" before the `'change'` listener is truly attached server-side — a message posted in
  that narrow window is missed and the watch loop then waits forever on an event that already
  happened. `copilot-daemon.ts`'s `runWatchLoop` now bounds each wait to `POLL_FALLBACK_MS`
  (15 s) via a derived `AbortController`; on timeout it re-checks `listUnread()` directly instead
  of trusting the stream. Turns "a missed event hangs forever" into "self-heals within 15s."

## Sprint 26b — Turn-timeout, orphaned-job crash-loop, and data-factory concurrency fixes

Three production incidents, diagnosed and fixed live against the running `magi-control-dev` /
`magi-missions-dev` apps (Fly Machines API access unlocked mid-investigation by extracting
`access_token` from `~/.fly/config.yml`, since `flyctl auth whoami` wasn't auto-detecting it).

**Incident 1 — a turn stuck at `status:'running'` forever.** Reported as "the analyst seems
hung"; a second, older turn was also flagged `running`, which was the real tell: the system had
no way to distinguish "genuinely still working" from "the process silently stopped and nobody
told the stats layer." Root cause: only tool calls were timeout-guarded, via a `withTimeout` in
`loop.ts` that races a promise against a timer but never cancels the underlying promise. LLM
completion calls had **no** timeout at all — a provider stall left the call outstanding
indefinitely, and the turn's `agentTurnStats` doc never got a `completedAt`.

Fix, three parts:
- **`loop.ts`:** `deriveDeadline(ms, parent?)` creates a child `AbortController` that aborts on
  either the parent signal or a real timer (default `llmCallTimeoutMs = 480_000`, 8 min) — a
  genuine cancelling deadline, not `withTimeout`'s race-without-cancel. Wraps every
  `completeFn` call site (initial + 429-retry), and — because it derives from whatever signal was
  passed in — the deadline is inherited automatically by nested sub-loops (e.g. the Research
  tool's own inner loop) without each call site needing to know about it.
- **`agent-runner.ts`:** a derived-signal abort doesn't set the *outer* `signal.aborted`, so the
  existing `limitAborted || signal?.aborted` check in the turn-ending `finally` block missed this
  case. Added `lastCallAborted`, read from the last assistant message's `stopReason === "aborted"`,
  folded into the same status computation.
- **`agent-stats.ts`:** `reconcileStaleRunning(missionId, agentId, currentTurnNumber)` — defense
  in depth, called at the top of every `StatsCollector.startTurn()`. The orchestrator guarantees
  only one in-flight dispatch per agent (one `AbortController` in the `active` map, cleared in a
  `.finally()`), so if a NEW turn is starting, any OTHER `status:'running'` doc for that agent can
  only be a crash leftover — mark it `aborted`. Catches whatever the first two fixes don't (e.g.
  a daemon-level SIGKILL mid-call, not just a stalled provider).

**Incident 2 — OOM crash-loop on `magi-missions-dev`.** The Gold Digest v2 machine crashed
repeatedly; `fly logs` showed `oom_killed=true` and `"Recovered orphaned job"` firing on *every*
restart — the daemon's own OOM-recovery path was itself what kept crashing the machine.
`recoverOrphanedJobs()` (then in `daemon.ts`) had no attempt cap: a job whose own execution OOMs
the machine gets swept from `jobs/running/` back to `jobs/pending/` on the next boot, re-run,
OOMs again, swept again — forever. Fixed by extracting the function to a new
`job-recovery.ts` (needed for testability — `daemon.ts` calls `main()` unconditionally at module
load, so it can't be imported cleanly in a unit test) and adding `MAX_JOB_RECOVERY_ATTEMPTS = 2`:
past that, the job moves to `jobs/failed/`, a status file records the error, and a mailbox
message notifies the job's `notifyAgentId` (or `"user"` if unset) instead of silently requeueing.
`tests/job-recovery.unit.test.ts` (5): no-op with no `running/` dir, first-time-orphan requeue
with `recoveryAttempts:1`, permanent-fail past the cap, notify-`"user"` fallback, malformed job
file left in place rather than deleted or requeued.

**Incident 3 — the actual OOM root cause.** The crashing job was `refresh.py` (data-factory
skill), which fanned out one adapter subprocess per configured data source with no concurrency
limit — a mission with many sources launched dozens of subprocesses simultaneously, exceeding the
1 GB execution machine. Fixed in `catalog.py`: `cmd_refresh()` now runs the non-FMP adapter
fan-out through a `ThreadPoolExecutor(max_workers=max(1, max_workers))`, default
`DEFAULT_MAX_WORKERS = 5`, instead of an unbounded list of `threading.Thread`s. `refresh.py`
reads an optional `max_parallel_adapters` from `schedule.json` (same pattern as the existing
`fmp_daily_budget`) and threads it through; `schedule.json`'s default template gained the new
key. `--max-workers` CLI flag added to `catalog.py`'s `refresh` subcommand for manual runs.
`tests/data_factory/test_catalog.py::test_refresh_bounds_concurrent_adapter_subprocesses` proves
the bound with a fake `_run_adapter` that tracks peak concurrency under a lock;
`tests/data_factory/test_refresh.py::TestRunAdapters` (3) cover the `schedule.json` plumbing.

**Backward compatibility:** all additive — `MAX_JOB_RECOVERY_ATTEMPTS` and
`DEFAULT_MAX_WORKERS`/`max_parallel_adapters` have baked-in defaults, no new env vars or secrets,
no team-YAML change. `git-provenance`/mailbox/`agentTurnStats` schemas unchanged (only new
optional read paths).

## Sprint 26b — Control-plane deploy pipeline hardening

While chasing why the Trace chart (below) wasn't appearing live, found that the control-plane
machine was running an image one commit behind what CI had most recently, successfully deployed
— `flyctl machine status`'s Event Logs showed a `launch`/`user`-attributed event, not a crash,
that had silently reverted it. Root cause: `scripts/bootstrap.sh`'s control-plane deploy step runs
bare `flyctl deploy --config ... --app "$CONTROL_APP"` with no explicit `--image` and no cockpit
rebuild step first — unlike `deploy-control-plane.yml`, which always rebuilds the cockpit fresh
and deploys an explicit `:${{ github.sha }}` tag. A bare deploy run against a stale local
checkout silently ships whatever (possibly absent or outdated) cockpit build happens to be on
disk, with no error at deploy time.

Fix: added `workflow_dispatch: {}` to `deploy-control-plane.yml` (`87cacdc`) so a correct,
CI-built redeploy can always be forced on demand — `gh workflow run "Deploy control plane"` —
without depending on a path-filtered push. `docs/deployment.md` §3/§9 rewritten to warn against
bare `flyctl deploy` for the control plane (mirroring the pre-existing warning for the missions
app) and to document the diagnosis path (compare the machine's actual image sha, via
`flyctl machine status`, against `git log -1` — not the `flyctl status` summary line, which can
lag). See `docs/operational-resilience.md`'s "Recently fixed" table for the same fix from the
reliability-gap angle.

**Backward compatibility:** `workflow_dispatch` is additive to the existing `push` trigger; no
other behavior changes.

## Sprint 26b — Trace panel

Three iterations, each shipped and deployed independently, converging on the panel mocked in
`experimental/cockpit-mock.html`.

**v1 — mission-wide cost + interaction overview (`61c8c7e`).** First cut, scoped down from the
original live-trace design after explicit direction to prioritize snapshot-mode overview over
live updates ("the trace to be used more in a snapshot mode... I would prioritize a live update
of the Transcripts before than a live update of the Trace"). New monitor routes `GET
/mission-stats` (lifetime cost/calls/turns per agent, from `missionStats`), `GET /cost-series`
(per-agent per-turn cost, from `agentTurnStats`), `GET /interactions` (message counts between
agent pairs, aggregated from `mailbox`). `TracePanel.tsx`: `CostBars` (ranked horizontal bar,
sequential-blue magnitude comparison) + `InteractionHeatmap` (agent×agent grid, sequential-blue
with luminance-correct label text). Categorical (`--cat-1`..`--cat-8`) and sequential
(`--seq-100`..`--seq-700`) palette CSS vars added per the dataviz skill.

**v2 — cumulative cost-over-time chart (`53145eb`).** v1's `CostBars`/`InteractionHeatmap` were
magnitude comparisons (correctly sequential-blue per the dataviz skill), but the mock's actual
Trace chart is a multi-line "distinct series over time" chart — a different job the skill maps to
categorical color, not sequential. Corrected after the user flagged the mismatch directly against
the mock. New `CostTimeline`: per-agent step-after cumulative cost lines (cost lands in discrete
jumps at turn completion, not continuously — step-after, not interpolated), real wall-clock time
on the X axis (deviating from the mock's simplified turn-index axis, since real agents' turns
aren't chronologically aligned across agents and can be days apart), categorical per-agent color,
turn markers with tooltips, table-view toggle.

**v3 — turn bounding boxes + file/message/wakeup/anomaly marker lanes (`4c5f895`).** User
feedback after v2 shipped: "not as sophisticated as the one we mocked up" — specifically wanting
to see file writes, copilot wake-ups, scheduled-job wake-ups, anomalies, and agent messages on
the timeline, plus the mock's per-turn "bounding box" treatment. A data-source survey (via the
Explore agent) found solid existing data for three of five requested signals — file writes
(`agentTurnStats.gitChangedFiles`, from git-commit-on-sleep), agent messages (`mailbox`), and
scheduled wakeups (mailbox messages with `from:"scheduler"`) — but two real gaps: copilot
wake-ups aren't attributable to a specific mission (the copilot's `AgentRunContext` has no
`StatsCollector`, and its own activity is logged under `missionId:"copilot"`), and limit-rule
breaches aren't persisted anywhere queryable (only fired over SSE and mailed as free text to the
copilot). Per explicit direction ("let's not add to the backend for now, ship what you can with
available data"), shipped only the three with existing data, using `agentTurnStats.status ===
'aborted'` as a rough anomaly proxy instead of a real breach-reason log.

`monitor-server.ts`: extended `/cost-series`'s projection with `startedAt`, `llmCallCount`,
`peakContextTokens`, `status`, `gitChangedFiles` (all fields `agentTurnStats` already carried —
no new instrumentation); new `GET /message-events` folds the scheduler's `createdAt` field
against the mailbox's normal `timestamp` field (`$ifNull`) into one sorted per-message list,
rather than fixing that schema inconsistency at the write site (out of scope — would touch
existing read-status semantics for an unrelated visualization).

`TracePanel.tsx`: each turn now draws as a `<rect>` spanning `[startedAt, completedAt]` at the
pre-jump cost level, height scaled by `llmCallCount` (min 6px, max 22px) — a lightweight stand-in
for the mock's per-call `llmCallLog` drill-down, using only turn-level aggregates. Below the cost
plot, four marker lanes on the same time axis: Files (from `gitChangedFiles`), Messages
(non-scheduler mailbox), Wakeups (`from:"scheduler"`), Anomalies (`status:"aborted"`).

**Backward compatibility:** all additive routes/fields; existing `/cost-series` consumers
unaffected by the new projection fields. No new env vars, secrets, or deployment steps.

**Known gaps, explicitly deferred:** copilot wake-ups and real anomaly persistence would need new
backend instrumentation (see the survey above); click-to-drill-down into a turn's actual
`llmCallLog` (context-growth curve, tool sequence, files written — the mock's `turnDetail()`) is
the original Sprint 26b "historical drill-down" design and remains unbuilt — the v3 bounding
boxes approximate its visual signal (busy vs. quiet turns) without the query.

**Fetch integration tests de-flaked:** the `fetch-*.integration` tests served fixtures from `127.0.0.1`, which the SSRF guard blocked — so the agent improvised with `curl` (nondeterministic). Fixed the secure way, mirroring `BrowseWeb`: `createFetchUrlTool` gains an `allowedHosts` parameter (default `[]`), threaded test-only through `OrchestratorConfig` → `AgentRunContext`. Production (daemon/CLI) never sets it, so SSRF stays fully enforced; only the integration tests pass `["127.0.0.1"]` to reach their local fixture server. Both tests now exercise the real `FetchUrl → processBuffer` path deterministically.

## Sprint 26b — Trace panel v4: brush-to-zoom, click-to-drill-down, turn-box visibility fix

Closes the two gaps v3 (above) explicitly deferred ("click-to-drill-down into a turn's actual
`llmCallLog`... remains unbuilt") — reported directly by the user comparing the shipped chart
against `experimental/dump-trace.mjs`, a separate, richer D3-based trace-viewer prototype (not
`cockpit-mock.html`, which `TracePanel.tsx` was actually ported from) that had brush-to-zoom,
click-to-inspect, and keyboard navigation the React port never carried over.

**Click-to-drill-down.** Every turn box, cost dot, file marker, and anomaly marker in
`CostTimeline` is now `role="button"`/`tabIndex`/`onKeyDown` (Enter/Space) clickable, calling a
new `onInspectTurn` prop threaded from `App.tsx` — the exact same deep link the Files panel
already used to jump into the Transcripts tab at a specific agent+turn. `TracePanel`/`CostTimeline`
now take `onInspectTurn` as a required prop instead of being a dead end. SVG has no native
interactive-shape element (`biome-ignore lint/a11y/useSemanticElements` on each mark, `role="button"`
is the WAI-ARIA-recommended pattern here).

**Brush-to-zoom.** An overview strip below the main plot always shows the mission's full time
range with per-turn density ticks; dragging selects a sub-range the main plot rescales to (a
short drag/click resets to full range, matching the D3 prototype's convention). Implemented
natively in React/SVG state (`drag`/`zoomDomain`, `useCallback`-memoized coordinate-conversion
helpers so the drag-listener `useEffect` only re-subscribes on real state changes, not every
render) rather than pulling in `d3` — this component was already hand-rolled SVG with no charting
library, and the interaction is a handful of mouse-event handlers, not enough to justify a new
frontend dependency.

**Turn-box visibility bug, found during verification, not by the user report.** Boxes were
rendering for every turn, but a typical multi-minute turn charted over a mission spanning days or
weeks has a real width under 2px — smaller than the 6px cost dot drawn on top of it at the same
x-position (the turn's end). The box was completely hidden under its own dot; only the rare
turn whose real duration happened to exceed a few pixels (an unusually long or hung one) was ever
visible, which read as "only some turns have boxes" when the user hit it independently on a real
mission. Fixed by raising `MIN_BOX_WIDTH_PX` to 12 and padding symmetrically around the box's true
midpoint rather than clamping rightward, so even an instant turn's box now visibly extends past
the dot on both sides.

**Verification:** a headless-Playwright harness (`experimental/*.local.mjs`, deleted after use —
not committed) drove a live Vite dev server against mocked `page.route()` fixtures: synthetic
multi-agent/multi-week data confirmed drag-to-zoom narrows the plot and reveals "Reset zoom",
clicking a mark switches to Transcripts with the right agent selected, marks are keyboard-focusable,
and — for the box-visibility fix specifically — a second pass with 204 short (2–12 min) turns over
20 days plus one genuine multi-day aborted outlier confirmed every turn now shows a visible box,
not just the outlier.

**No backend changes** — purely a `TracePanel.tsx`/`App.tsx`/`styles.css` frontend pass.

## Sprint 26b — Limits panel

New 5th cockpit tab, closing the last item on the "show consumption vs. limits" list (Objectives
showed budget-vs-objective, Transcripts showed per-turn cost, Trace showed per-agent cost — none
showed anything against a configured *limit*). Grounded in real data from the longest-running
mission (`gold-digest-v2-20260628-1451`): confirmed neither of its two authored agents had any
`limits:` block configured, and — more significantly — confirmed cloud missions have **no
mission-wide spend cap at all** by default (`MAX_COST_USD` is read from the daemon's own env at
boot, but `fly-machines.ts` never injects it when provisioning; the mission had been running since
2026-06-29 with ~$54.57 spent and no cap).

**Storage model, revised mid-plan after direct pushback.** The first draft proposed a bespoke,
separate `missions.maxCostUsd` Mongo field for the mission cap, outside `teamConfigYaml` —
inconsistent with how per-agent limits are stored, and flagged directly: "we should not have any
hardcoded limits of any sort, they should all be config parameters. why treat the mission copilot
differently?" Revised so **every limit — per-agent, mission-wide, and the mission copilot's own —
lives in exactly one place**: `TeamConfigSchema` gains `mission.maxCostUsd` (parallel to `id`/
`name`/`model`/`visionModel`/`timezone`) and a new top-level `missionCopilotLimits?: LimitsSchema`
field (the copilot is daemon-injected and has no node in `agents[]` to hang a `limits` key off —
`mission-copilot.ts`'s `buildMissionCopilotAgentConfig()` now reads `teamConfig.missionCopilotLimits`).
One schema, one validation path (`parseTeamConfig`), one Mongo field. The mission copilot is no
longer a special case in the *editing* route — the same "set limits for X" call just targets a
different YAML node depending on whether `X` is a normal agent or the reserved copilot id.
Explicitly kept out of scope: making the built-in soft-limit *defaults* (`DEFAULT_SOFT_LIMITS` in
`limits.ts`) themselves configurable — a separate, larger change to the enforcement path, not this
feature's config-storage/UI concern.

**New `packages/agent-config/src/yaml-patch.ts`** — the first use of `yaml`'s `Document`/
`parseDocument()` API in this codebase (everywhere else uses `parse()`, which returns a plain
object and would lose comments/key order on re-serialization). `patchAgentLimits(yaml, agentId,
limits)` routes to the top-level `missionCopilotLimits` field for the reserved copilot id, or the
matching `agents[]` entry's `limits` key otherwise; `patchMissionCap(yaml, maxCostUsd)` sets/clears
`mission.maxCostUsd`. Both re-serialize with `.toString()`; callers must re-validate with
`parseTeamConfig()` before persisting — same double-validation `SaveMissionConfig` already relies
on.

**New control-plane routes** in `missions.ts` (`readLimits`/`writeMissionCap`/`writeAgentLimits`,
exported as plain functions per this repo's no-`supertest` testing convention — thin Express
handlers wrap them): `GET /:id/limits` (mission cap + every agent's configured limits, computed
`effectiveSoft` — configured value else `DEFAULT_SOFT_LIMITS`, imported from
`@magi/agent-runtime-worker` — and the most-recently-completed turn's numbers, since no route
anywhere exposes a genuinely in-progress turn), `PATCH /:id/limits/mission`, `PATCH
/:id/limits/agent/:agentId`. Deliberately **not** `PUT /:id/config`'s route (which requires
`status === "suspended"`) — mirrors the mission-copilot's own `SaveMissionConfig` tool instead
(writes live, still "applies on next resume" since `daemon.ts` never re-reads config mid-run, but
doesn't force a suspend/resume cycle just to tighten a runaway agent's cap). The mission-cap route
is the one exception with a live-apply path: it persists to YAML *and* best-effort calls the
running mission's own `/set-budget`, since that cap also exists as mutable in-memory
`MonitorServer` state today. Every write posts a `from:"user", to:["mission-copilot"]` audit
mailbox message — mirrors `/messages/send`'s human-to-agent convention (these are operator-
initiated edits), the opposite direction from `SaveMissionConfig`'s agent-to-human audit post.

**Cockpit**: new `LimitsPanel.tsx` — a mission-cap card (spend vs. cap bar, reusing
`ObjectivesPanel`'s `budgetPct()` 90/70 threshold + `--ok`/`--warn`/`--bad` convention) plus one
card per agent (hard limits with a "no cap set" placeholder when unconfigured, soft limits always
showing the effective value annotated "(configured)" vs. "(built-in default: N)"). The mission
copilot renders as an ordinary card — no special-casing anywhere in the frontend either. New
`data.ts` fetch/save functions targeting `/api/missions/:id/limits*` (control-plane-native, not
monitor-proxied — works regardless of mission status). Header gains an always-visible "budget
paused" pill: `useRunningAgents` generalized into `useMissionStatus`, now also tracking the
`"status"` SSE event `monitor-server.ts` already pushes on every cap/pause change (reliable for
"did the mission just get paused," not a live spend ticker — no per-call SSE push exists for that).

**No numeric-input pattern existed anywhere in this codebase before this** (grepped — one
`<textarea>` was the only precedent) — new minimal `.limit-field`/`.badge` CSS, otherwise reusing
`.trace-card`/`.minibar`/`.rail-btn`/existing color vars throughout.

**Verified against the real mission**, not just synthetic fixtures: `readLimits` before any edits
showed `analyst`/`trader`/`mission-copilot` all with empty `limits{}` but populated `effectiveSoft`
(40/160000/8/3), confirming the "always show effective, never blank" contract; setting the mission
cap, an `analyst` hard limit, and a `mission-copilot` soft limit all persisted correctly (the
copilot's landed in the top-level `missionCopilotLimits` field, confirmed via raw YAML dump, not
`agents[]`); three audit mailbox messages posted with correct content. These are real, standing
changes to Gold Digest V2's live configuration, not reverted after verification (flagged to the
user; the mission cap in particular closes a real, previously-unmitigated gap for that mission).

## Sprint 26b — Cost-tracking correctness rewrite (always-fresh reads, no verification cache)

Full design rationale: [ADR-0017](adr/0017-cost-tracking-single-source-fresh-reads.md).

Using the newly-shipped Limits panel against Gold Digest V2 immediately surfaced the bug it was
built to make visible: the mission-wide spend card showed "$7.52 / $60.00" while the mission's real
persisted lifetime cost (summed `missionStats.lifetimeCostUsd` across its agents) was $60.26. Root
cause: the mission-wide cap check and every dashboard total were sourced from `UsageAccumulator`
(`usage.ts`) — a purely in-memory, per-process counter with **zero MongoDB hydration** — so it
silently resets to $0 on every daemon restart while the mission's true spend keeps climbing
underneath it. Asked for "a complete code review of how we track costs and limits," on the explicit
instruction that "we do not want any code debt: if there is a fundamental flaw in our code base, we
need to fix it now."

**Two design drafts were rejected in review before this one landed**, both for the same underlying
reason. Draft 1 proposed hydrating `UsageAccumulator` from `missionStats` at boot — rejected because
it kept a second, uncoordinated copy of the truth instead of removing it. Draft 2 extended
`StatsCollector` with a better-hydrated in-memory lifetime cache (`hydrateRoster()`/`costSnapshot()`)
— rejected for the identical reason one level up: *any* in-memory cache of verification-critical
data can drift from what's persisted, which is exactly the bug class that caused the original $7.52
number. The design that shipped removes the cache instead of improving it: **every place a limit is
checked reads `missionStats` fresh from MongoDB at decision time**, with no in-memory value trusted
for that purpose anywhere in the codebase. The reasoning, stated directly during design review: an
LLM call takes seconds; an indexed MongoDB read takes low single-digit milliseconds — there is no
real performance case for caching data whose staleness has actual dollar consequences, and the
correctness gained by never trusting a cache is worth far more than the round-trip saved. Confirmed
explicitly that this "always fresh" principle applies uniformly to both the new mission-wide check
and the already-numerically-correct-but-still-cached per-agent `maxLifetimeCostUsd` check — "one
consistent principle everywhere," not a special case for the bug that happened to be found first.

**`agent-stats.ts`**: removed `StatsCollector`'s `lifetimes` in-memory `Map` and its `getLifetime()`
accessor entirely — there is now no cached lifetime state to be correct or stale. Added
`readLifetime(missionId, agentId)` (a thin, explicitly-named wrapper on the repo's existing
`loadMission()`, so every call site visibly declares "this is an uncached read") and
`readMissionSnapshot(missionId)` (combines every agent's persisted `missionStats.lifetimeCostUsd`
with any currently-`status:"running"` `agentTurnStats.costUsd`, via two new repo methods —
`readMissionSnapshot` and `incrementLifetimeCostOnly`). `endTurn()`'s `consecutiveZeroOutputTurns`
streak calculation, which previously read the cache, now reads `loadMission()` directly at the same
point. `StatsCollector.turns` (the per-turn write-staging buffer behind the incremental
`agentTurnStats` upsert) is unaffected — it isn't a cache of anything durable, it's exactly as fresh
as the turn currently in flight, and a restart naturally starts a new turn anyway.

**Second, independent bug fixed in the same pass**: reflection LLM calls were excluded from
`missionStats` by design (`agent-runner.ts`'s `makeOnLlmCall` explicitly gated `recordLlmCall` on
`!isReflection`, since reflection runs before `startTurn` — there's no active turn to attribute it
to) — meaning even the *persisted* "ground truth" under-counted real spend by cumulative reflection
cost. Closed via `recordReflectionCost(missionId, agentId, costUsd)`, which calls the new
`incrementLifetimeCostOnly` repo method — a leaner increment than `incrementMission` that doesn't
touch `lifetimeTurnCount`/`consecutiveZeroOutputTurns`, since reflection isn't a turn.

**Call-site changes**: `agent-runner.ts`'s `enforceLimits` (the per-agent hard/soft limit check) and
its cost-attribution call into the objectives store both switched from `getLifetime()` to an
`await readLifetime(...)` call — both were already inside `async` contexts, so the two
`enforceLimits?.()` call sites just gained `await`. `orchestrator.ts`'s `OrchestratorConfig.onAgentMessage`
was widened from `(agentId, msg) => void` to `=> void | Promise<void>` (backward-compatible — every
existing caller already passes a sync callback) and its internal wrapper now actually `await`s it,
so `daemon.ts`'s mission-wide cap check is guaranteed to run against this call's data before the
inner loop dispatches its next LLM call. `daemon.ts`'s `onAgentMessage` cap check now calls
`statsCollector.readMissionSnapshot()` + the new `limits.ts` function `missionLifetimeCostUsd()`
(sums `lifetimeCostUsd + turnCostUsd` across agents — the same "persisted lifetime + this-turn-so-far"
shape `metricValue()`'s existing `"lifetimeCostUsd"` case already used per-agent, just extended
across the mission). `monitor-server.ts` gained a `statsCollector` constructor parameter;
`statusPayload()` (8 call sites) and `/set-budget`'s pause/resume decision both became `async` and
now read the fresh snapshot instead of `this.accumulator.totalCostUsd()` — `/set-budget`'s case is
safety-critical (it decides whether a paused mission resumes) so this one was fixed regardless of
how rarely it's called. `UsageAccumulator` itself is **unchanged** but its header comment now states
explicitly that it is session-only console/SSE-ticker telemetry, never a source for any figure
checked against a limit or relied on by an operator across a restart — kept alive purely for the
live per-call log line and the SSE `llm-call` ticker, both cosmetic.

**Hardening found during review, not in the original plan**: converting these paths from pure
in-memory reads (which could never throw) to MongoDB reads (which can, on a transient connection
blip) introduced a new failure mode on two hot paths — `agent-runner.ts`'s `enforceLimits` and
`daemon.ts`'s per-message cap check. An uncaught read failure there would have crashed an agent's
turn on a one-off Mongo hiccup, which the codebase's own standing principle ("statistics must not
break a mission," already applied to every *write* path in this module) explicitly rules out. Both
now fail open — log and skip that one check — since the same check runs again on the very next LLM
call or tool result, so a transient failure self-heals rather than aborting a turn.

**Verification**: 265 unit tests pass (`agent-stats.unit.test.ts` rewritten — the old "reloads
lifetime totals from the repo after a restart" test asserted the now-removed `getLifetime()`; new
tests cover `readLifetime`, `readMissionSnapshot` across multiple agents, and `recordReflectionCost`;
`limits.unit.test.ts` gained cases for `missionLifetimeCostUsd`). New integration test in
`agent-stats.integration.test.ts` exercises `readMissionSnapshot`/`incrementLifetimeCostOnly`
against real MongoDB with two independent `StatsCollector` instances (simulating two daemon
processes / a restart) to directly demonstrate there is no cache to be out of sync. Full existing
integration coverage re-run and green: `dashboard.integration.test.ts` (real LLM call through the
modified `MonitorServer`/orchestrator wiring), `agent-stats.integration.test.ts`'s original
real-mission cross-check, `limits.integration.test.ts` (control-plane), `monitor-files.integration.test.ts`,
`reflection.integration.test.ts` (a live reflection LLM call, directly exercising the new
`recordReflectionCost` path), and `multi-agent.integration.test.ts`. Not verified live: the
daemon-restart / stale-cache scenario itself needs an execution-plane image rebuild and Gold Digest
V2's machine cycling onto it to observe directly — the same two-step verification gap hit for other
features this sprint. The unit and integration suites prove the logic; the live daemon behavior is
unverified pending that rebuild.

## Sprint 26b — Limit configuration: single source of truth, read fresh (ADR-0018)

Full design rationale: [ADR-0018](adr/0018-limit-configuration-single-source-fresh-reads.md).

Directly triggered by a follow-up question after the cost-tracking rewrite above: asked whether the
mission copilot's claim that "a limit change requires a suspend/resume" was true, the honest answer
split — the mission-wide cap mostly escapes it via a push mechanism (`writeMissionCap` best-effort
calls the running mission's `/set-budget`), but per-agent limits have no such mechanism at all,
since `daemon.ts` loads `teamConfig` once at boot and never re-reads it. Pointed out directly: "I
thought we had agreed on a single place for all the computations" — the prior fix (ADR-0017) only
covered the *measured* half (cost metrics); the *configured* half (limit thresholds) was still a
boot-time snapshot with a manual sync callback bolted on for one field. This closes that gap with
the identical principle: read the current limit configuration fresh from MongoDB at the same point
`enforceLimits`/the mission-cap check already read `missionStats`.

**Gap found while designing the fix, folded into the same change:** the mission copilot's
`SetMissionSpendCap` tool calls `POST /set-budget` directly, and that route never wrote to MongoDB
at all — only `MonitorServer.currentCapUsd` in memory. A copilot-set cap was invisible to any
Mongo-based read and silently lost on daemon restart. Same true of the legacy dashboard's
`/extend-budget` button (`public/app.js`, still reachable). Both fixed in the same pass — moving the
read side to Mongo-only would otherwise have been a regression for these two write paths.

New `packages/agent-runtime-worker/src/mission-config.ts` — `MissionConfigRepository`
(`readTeamConfig`/`writeMissionCap`) + `createMongoMissionConfigRepository(db)`, mirroring
`AgentStatsRepository`'s shape. `readTeamConfig` reuses the same
`findOne({missionId}, {projection: {teamConfigYaml: 1}})` pattern `daemon.ts` already used for team
files, then `parseTeamConfig()`; `writeMissionCap` reuses `patchMissionCap` + `parseTeamConfig` from
`@magi/agent-config` — the same primitives control-plane's `missions.ts` already uses. No
denormalized fast-read field needed here (unlike `missionStats` for cost) — `teamConfigYaml` is a
small, non-growing text blob, so a full parse-and-validate per check is cheap next to LLM latency.

`agent-runner.ts`'s `enforceLimits` moved `buildRules()` from once-per-turn (built from the static
`agent.limits`) to inside the async closure, re-fetched on every check via
`ctx.missionConfig?.readTeamConfig()`. Unlike the cost-metric fresh reads (which fail open by
*skipping* the check — no safe fallback exists for a dollar figure), a strictly better fallback is
available here for free: the boot-time snapshot already sitting in `ctx.teamConfig`. A transient
Mongo hiccup degrades to "enforce yesterday's limits for one check," never "enforce nothing."
`daemon.ts`'s mission-cap check fetches `missionConfig.readTeamConfig()` alongside the
`readMissionSnapshot()` call ADR-0017 already added, using `live?.mission.maxCostUsd ?? maxCostUsd`
(the boot-time value becomes fallback-only). The `onBudgetExtended` push-sync callback is deleted
entirely — nothing needs to push into `daemon.ts`'s local variable anymore.

`/set-budget` and `/extend-budget` (`monitor-server.ts`) become the durable write path: both now
call `missionConfig.writeMissionCap()` before anything else, closing the copilot's Mongo-blind spot.
`currentCapUsd` is removed as an instance field entirely; `statusPayload()`'s `maxCostUsd` reads
fresh, matching `missionTotalUsd`'s existing treatment. `writeMissionCap`'s existing best-effort push
from control-plane keeps a narrower but still-necessary role: `waitForBudget()` blocks the dispatch
loop entirely while paused, and nothing else would wake it — the push remains the only way to wake
an *already-paused* mission immediately, even though it's no longer the only way the cap *value*
reaches a mission that isn't currently paused.

**Verification**: existing 265 unit tests unaffected (the fallback design means `ctx.missionConfig`
absent behaves exactly like before — no test needed updating). New integration coverage against real
MongoDB: `mission-config.integration.test.ts` (6 tests — read/write, a second writer's edit visible
to a fresh read, validation-before-persist); `monitor-budget.integration.test.ts` (5 tests —
`/set-budget`/`/extend-budget` persist to `missions.teamConfigYaml`, `/status` reads it fresh,
pause/resume still works). The strongest single proof is
`limits-live-config.integration.test.ts` — a real-LLM end-to-end test where the boot-time
`teamConfig` has no limits configured for the test agent at all, while the mission's persisted
`teamConfigYaml` has `maxLlmCallsPerTurn: 1`; the turn aborted with exactly that hard-limit breach,
which is only possible if the live read path is genuinely wired in, not the boot-time snapshot. Not
yet verified live: an operator editing a limit on a running mission and watching it apply with no
resume needs Gold Digest V2's planned restart plus an execution-plane image rebuild — same
verification gap as ADR-0017.

**Same-day follow-up, asked for directly as a review pass**: found and fixed three more gaps.
(1) The mission copilot's own limits were never actually live-read — `enforceLimits` searched
`live.agents`, but the copilot's limits live in the separate top-level `missionCopilotLimits` field
(it's injected into the in-memory `teamConfig` at boot, never into the persisted YAML's authored
agent list). Extracted `resolveLiveLimits()` (`agent-runner.ts`, exported, 6 new unit tests) to
special-case this and also tightened the fallback semantics: an agent with no live limits
configured now correctly resolves to "genuinely none," not a silent fallback to a stale snapshot.
(2) Control-plane's `readLimits()` (the cockpit Limits panel's data source) hand-rolled its own
`missionStats`-only sum for per-agent lifetime cost instead of reusing `readMissionSnapshot()` —
the same function the actual enforcement path uses — so a running agent's displayed cost could
under-report by the size of its current in-flight turn. Fixed by calling
`createMongoAgentStatsRepository(db).readMissionSnapshot()` directly; new integration test seeds a
`status: "running"` turn doc and asserts the returned figure includes it. (3) `SaveMissionConfig`'s
tool description and audit message unconditionally claimed every change needs a resume — stale for
`limits`/`mission.maxCostUsd` specifically after this ADR; reworded to name the exception. Full
writeup: ADR-0018's "Follow-up" section.

## Sprint 26b — Objectives resume-time overwrite (Gold Digest V2 incident) + Mongo migration ADR draft

The mission copilot reported "agents were overwriting their objectives" on
`gold-digest-v2-20260628-1451` and described a fix (rewrite `goals.json`, bake it into `teamFiles`
via `SaveMissionConfig`, warn both agents via supervisor notes). Asked whether that self-report was
sufficient to close the loop — it wasn't. Direct investigation (querying `llmCallLog`/
`conversationMessages` for the actual tool calls, then `flyctl ssh console` into the live mission
machine for the real `git log`/`git diff` on `objectives/goals.json`) found the copilot's diagnosis
right on the symptom but wrong on the mechanism: the commit it blamed on `trader/turn-15` came from
a turn with **zero tool calls** in that agent's own conversation — trader never touched the file.
The actual culprit: `WorkspaceManager.provision()` (which reruns on every resume, since resume
deletes and recreates the Fly machine) calls `copyTeamFilesToSharedDir()`, which **unconditionally
overwrote** `sharedDir/objectives/*` from MongoDB's `teamFiles` snapshot — stale, since nothing
syncs it after the copilot's initial seed except an occasional manual `SaveMissionConfig` call.
Real, evolved objectives on the volume got silently rolled back to whatever Mongo happened to have,
and the git commit landed on whichever agent's turn closed right after the resume — a red herring.

**Interim fix, shipped same day**: `copyTeamFilesToSharedDir` now seeds `objectives/*` only when
the destination file doesn't already exist on disk — never overwrites an existing one. Scoped
narrowly to `objectives/`, not all `teamFiles`: everything else (playbooks, reference docs) keeps
its existing overwrite-on-resume behavior, since that's the correct, documented mechanism for an
operator pushing an updated reference doc via `SaveMissionConfig`. New unit test file
(`workspace-manager-objectives.unit.test.ts`, 5 cases, exercises `copyTeamFilesToSharedDir`
directly against a temp dir — `setfacl` calls inside are best-effort/caught, no pool users needed)
covers seed-if-missing, never-overwrite-existing (the actual regression), a genuinely new file
under `objectives/` still getting seeded, and non-objectives `teamFiles` retaining unconditional
overwrite.

**Not fixed, deliberately deferred**: the underlying two-copy architecture (Fly volume + MongoDB
`teamFiles` snapshot, no real single source of truth) remains. Asked directly to debate the
alternative — moving objectives fully into MongoDB with agent-facing tools instead of Bash-script
skills — and write it up: [ADR-0019](adr/0019-objectives-mongodb-migration.md) (status: Proposed,
not yet accepted or scheduled) plus [GitHub issue #23](https://github.com/arnadu/magi_v3/issues/23)
record the full pros/cons debate (single source of truth vs. migration cost vs. losing the
git-versioned audit trail as-is vs. a second, independently-found gap — the cockpit's
ObjectivesPanel is completely blank while a mission is suspended, since it proxies through the
mission's own MonitorServer rather than reading Mongo directly, unlike `readLimits()` post
ADR-0018) and initially recommended Sprint 27 ("launch hardening"). Revisited immediately after:
asked whether 27 was really the right home, given it's themed around *external* launch readiness
(alerting, onboarding, security, UI consolidation) — a different kind of work than an internal
data-model migration. Landed on a new **Sprint 26c**, scoped as "close out the 24–26
alignment-infrastructure arc": the objectives migration plus 26b's other leftover cockpit items
(Files panel direct-edit, cockpit-vs-chat mode auto-selection, copilot wake-up attribution +
persisted anomaly/limit-breach logging — the last confirmed still genuinely unbuilt, not just
undocumented, by checking the actual code rather than trusting either `CLAUDE.md` or
`MAGI_V3_ROADMAP.md`, which had drifted out of sync with each other on the Trace-drill-down item).
`CLAUDE.md`, `MAGI_V3_ROADMAP.md`, and ADR-0019 all updated to reflect 26c as the target; issue #23
commented with the change. Objectives being "the shared source of truth the operator watches" per
`SKILL.md` makes finishing this a real completion of the 24–26 arc's own stated goal, not a
peripheral one — but not urgent enough to interrupt Sprint 26b itself, given the interim fix
already closes the acute risk.

## Sprint 26c — Copilot wake-up triggers and a persisted anomaly log (ADR-0020)

Asked to audit, from first principles, what already wakes either copilot for operational problems
(failed scheduling, tool failures, a runaway agent, a doom loop, VM resources exceeded) rather than
resuming the stale "copilot wake-up attribution" scoping from before. The audit alone surfaced two
things worth correcting before any design started. First, `onAgentError` looked SSE-only, but
`orchestrator.ts` turned out to independently post to mailboxes on its own two inline paths (a
wall-clock timeout, a dispatch-level crash) — real, working delivery that the earlier scoping had
missed entirely by only grepping `daemon.ts`. Second, all three of the mission-side alert paths
(`onLimitAlert`, and orchestrator's own timeout/crash posts) targeted one global `"copilot"`
mailbox, gated by a `COPILOT_MISSION_ID` env var confirmed (via `fly-machines.ts`'s env-injection
block) to never actually be set on execution-plane machines — dead code in production, and, had it
ever been live, a cross-user mailbox leak under the Sprint 23 multi-user model. Logged as F-028
(found-and-fixed, not a live incident).

Design discussion before implementation covered where copilot-facing guidance for the new anomaly
categories should live, given most relevant skills are disabled for both copilots. Landed on: a
skill for what's true regardless of mission (category runbooks — new `incident-triage`, shared by
both copilots), a small mental-map section for what's specific to this mission's own history (an
`Anomaly log` the copilot itself curates), and nothing duplicated between them. Extended to a
further, more general point mid-discussion: both copilots are themselves expected to make this same
"skill vs. mental map vs. system prompt" placement call when authoring *other* agents' prompts,
skills, and mental maps (`EditAgentMentalMap`, skill creation, template design) — so the decision
test itself was written into `mission-leadership` (mission copilot) and `magi-template-design`
(control-plane copilot, which already had half of it via an existing "capability details belong in
a skill" rule), not just applied once to design this one feature.

Implementation: new `anomaly.ts` (`AnomalyRecorder`, `missionAnomalies` collection) — one call
persists, notifies the mission's own copilot, and (hard severity only) relays to the owning user's
`copilot-{userId}` mailbox, resolved by reading the mission doc's real `userId` directly instead of
the removed env var. Wired into `onLimitAlert`, orchestrator's timeout/crash paths (replacing their
inline duplicated posts), the one genuinely-SSE-only signal found (LLM `stopReason: "error"` in
`onAgentMessage`), `job-recovery.ts`'s permanent-failure branch, and a new attempt cap
(`MAX_DELIVERY_ATTEMPTS = 5`, mirroring `MAX_JOB_RECOVERY_ATTEMPTS`'s reasoning) on the
control-plane `scheduler.ts`'s delivery retries. That last one also caught a second doc-drift bug:
`operational-resilience.md`'s "G-3: missed cron fires" gap described an execution-plane in-memory
`node-cron` design that had already been replaced by the always-on control-plane scheduler at some
earlier, unrecorded point — corrected in place rather than left to compound further. Full design
and consequences: [ADR-0020](adr/0020-copilot-wake-up-anomaly-log.md).

## Sprint 26c — Structured mission/template config storage (ADR-0021)

Started from a plain architecture question — "why do we still need a YAML file at all?" — that
unwound into a genuine redesign once the answer turned out to be "we don't, for missions." Templates
still need to be YAML (the one place multi-line system-prompt authoring is genuinely more readable
as text than JSON), but a mission was always going to become structured JSON the moment it's
instantiated from one — the previous design just deferred that conversion to every read instead of
doing it once, at instantiation. Design went through several rounds before implementation: an
initial two-lifecycle diagram (template lifecycle vs. mission lifecycle) got approved, then walked
back a day later on review — "our template-editing machinery is over-engineered for an MVP" — which
turned out to simplify the whole migration substantially: cutting template editing/versioning
entirely (no more `save_template`/`restore_template_version`, no `templates` Mongo collection, no
`ListTemplateVersions`) meant templates could become plain immutable disk files, read once into an
in-memory map at control-plane startup. A `MissionConfigRevisionDoc` design draft that stored
`before`/`after` pairs per edit was corrected on review — redundant (edit N's `after` is edit N+1's
implicit `before`) and risked being misread as an upsert-only design — to a pure append-only
`config`-snapshot-per-edit shape, mirroring `missionStats`/`llmCallLog` and this sprint's own
`AnomalyRecorder` precedent. The plan itself went through two enrichment passes after review found
it "aspirational, not operational" (needed a real target-state ADR, not a change narrative — the ADR
was rewritten as a destination spec, not a diff) and then under-specified on the migration/testing
mechanics (added a concrete before/after JSON example of a real mission document, explicit
safe-to-run-against-a-live-mission reasoning, and a full test inventory with real before/after code
for every "rewrite" file) — a final review pass before execution found one more real gap on its own:
`missions.ts`'s `POST /`/`PUT /:id/config`/`POST /:id/resume` routes had zero test coverage before
this sprint, confirmed by grep, not assumed.

Implementation shipped as one continuous arc rather than the plan's original stage boundaries
(intended for production-deploy risk communication, not a rigid contract for a single session):
`agent-config`'s `parseTeamConfig(obj)` (structured-object validator, with `name`/`role` resolved
once via a Zod `.transform()` so every downstream consumer sees a required value) now sits alongside
the renamed `parseTeamConfigYaml(text)` (thin wrapper, used in exactly two places system-wide —
template loading and `loadTeamConfig()`); `templates.ts` shrank to an in-memory `Map` populated by
`loadTemplates()` and a two-route (`GET /`, `GET /:id`) read-only router; `missions.ts`'s
`MissionDoc` gained `mission`/`agents`/`missionCopilotLimits` as the live structured fields
(`teamConfigYaml` kept only as an unread, unmigrated safety-net field on old documents); a new
shared `mission-config-revisions.ts` (`createMongoMissionConfigWriter`) — one `$set` + one
`missionConfigRevisions` insert — is now the single write path for every limit/config edit
(`writeMissionCap`, `writeAgentLimits`, `PUT /:id/config`, `SaveMissionConfig`,
`save_session_config`), replacing `yaml-patch.ts`'s five independent copies of "read, patch,
re-validate, write" (deleted, along with its test file); `daemon.ts`'s boot sequence now forks on
`MISSION_ID` (control-plane-provisioned — reads structured Mongo directly, hard-fails on a missing
or invalid document rather than silently falling back to a generic baked default) vs. `TEAM_CONFIG`
(standalone local/dev — unchanged `loadTeamConfig(path)`); `fly-machines.ts`'s `provisionMission`/
`provisionLocal` dropped the `teamConfigName` parameter and all `TEAM_CONFIG`/`TEAM_CONFIG_YAML` env
vars entirely — machine creation carries no config payload of any kind now. New
`scripts/migrate-mission-config-to-structured.mjs` (additive-only, idempotent via a `mission: {
$exists: false }` guard, flags suspicious empty values from unresolved `${VAR}` substitutions in its
summary) migrated every pre-existing mission; `seed-templates.mjs` and its two `package.json`
scripts were deleted as the templates-Mongo mechanism they seeded no longer exists.

Both copilots' template-authoring surface was cut to match: the control-plane copilot's
`save_template`/`restore_template_version` actions and `snapshotSharedDir` helper are gone from
`copilot-tools.ts`/`copilot-router.ts`; `save_session_config` and the mission copilot's
`SaveMissionConfig` became structured partial patches (`mission` shallow-merges, `agents` upserts by
id into the current roster, `missionCopilotLimits` replaces wholesale, any omitted top-level field
stays untouched) instead of full-YAML-text replacement; `magi-template-design`'s skill content and
`copilot.yaml`'s "Session design" role text were rewritten to describe choosing and launching a
template plus post-launch `save_session_config` customization, not authoring one.

A real, non-hypothetical bug came out of writing the new test suite rather than being designed
around in advance: `createMongoMissionConfigWriter.write()`'s `$set` included
`missionCopilotLimits: undefined` for the (extremely common) case of a mission with no
mission-copilot limits configured — the MongoDB Node driver's default BSON serialization turns an
`undefined` object property into a literal stored `null` rather than omitting the key, and
`missionCopilotLimits` is `.optional()`, not `.nullable()`, in `TeamConfigSchema`, so that stored
`null` failed `parseTeamConfig` validation on every subsequent read. In practice this meant
`readTeamConfig` (and therefore live limit checks, `/status`, the Limits panel) would go silently
null the moment *any* write path touched *any* mission that had never configured mission-copilot
limits — effectively every mission. Fixed at the root, not the symptom: `mongo.ts`'s single shared
`connectMongo()` now sets `ignoreUndefined: true` on the `MongoClient` constructor, closing this bug
class application-wide rather than requiring every future insert/update call site to remember to
omit undefined keys itself. The shared writer still needed one explicit `$unset` on top of that fix
— `write()`'s contract is "here is the complete desired state," so an undefined
`missionCopilotLimits` has to mean "clear it" (e.g. an operator clearing the mission-copilot's
limits via the Limits panel), and `$set` alone can never express clearing a field it doesn't
mention, `ignoreUndefined` or not. Caught by, and verified fixed against, the new integration test
suite (`mission-config-revisions`, `mission-config`, `monitor-budget`) before it reached any real
mission.

New test coverage: `templates.unit.test.ts`, `fly-machines.unit.test.ts` (pins the
no-config-payload-of-any-kind machine env), `copilot-router-execute-action.unit.test.ts` (first
direct coverage of `save_session_config`, rewritten in place once its payload shape changed),
`missions.integration.test.ts` (first-ever coverage of `POST /`/`PUT /:id/config`/`POST /:id/resume`
— includes the literal suspend→edit→resume landmine scenario the original design review flagged),
`mission-config-revisions.integration.test.ts`; seven existing test files rewritten for the
structured shape (`loader`, `limits`, `mission-config`, `limits-live-config`, `monitor-budget`,
`mission-copilot-tools`, `scheduler`); `copilot.integration.test.ts`'s real-LLM scenario replaced
end to end (drafting a brand-new template is no longer a capability that exists — the new test
drives the control-plane copilot through `ListTemplates`/`GetTemplate` to a `launch_mission`
proposal instead of `save_template`). Full design: [ADR-0021](adr/0021-structured-mission-config-storage.md).

## Sprint 26c — Objectives storage moved to MongoDB (ADR-0019)

Closed the two-copy architecture (`sharedDir/objectives/*` files on a per-mission Fly volume, plus
an inert, never-synced `missions.teamFiles` snapshot) behind the resume-time-overwrite incident
fixed with an interim patch earlier in Sprint 26b. The full fix, deferred to 26c at the time: move
objectives fully into MongoDB and remove the file-based copy, not just patch the sync gap.

Two new collections, mirroring existing patterns rather than inventing new ones: `objectivesGoals`
(one current-state doc per mission — the `goals.json` equivalent, overwritten not merged on write)
and `objectivesEvents` (one append-only doc per event, `{missionId, kind: "task"|"kpi"|"cost"|"alloc",
...event}`, indexed `{missionId, kind, at}` — the direct equivalent of `tasks.jsonl`/`kpis.jsonl`/
`cost.jsonl`/`alloc.jsonl` combined, structurally identical in spirit to `llmCallLog`). This
collection doubles as the git-audit-trail replacement the original ADR draft flagged as a real
loss — no separate mechanism was needed. New `ObjectivesRepository` interface +
`createMongoObjectivesRepository(db)` (`objectives/repository.ts`), mirroring
`MissionConfigRepository`'s shape. The existing fold engine (`foldStore` in `objectives/store.ts`)
needed **zero changes** — it was already pure, taking plain `TaskEvent[]`/`KpiEvent[]`/
`CostEvent[]`/`GoalsFile` arrays in and returning a `FoldedTree` with no knowledge of where they
came from; only the file-reading I/O section of `store.ts` was deleted and replaced by the new
repository. `objectives/agent-view.ts`'s `renderMyObjectives` needed no changes either, for the
same reason.

Agent Bash subprocess children deliberately receive no secrets, including no `MONGODB_URI` (the
existing isolation model), so the four Bash skill scripts (`task-add.sh`/`task-update.sh`/
`record-kpi.sh`/`allocate.sh`) could not simply be repointed at Mongo — they were deleted and
replaced with real `MagiTool`s (`AddTask`/`UpdateTask`/`RecordKpi`/`Allocate`, new
`objectives/tools.ts`), added to every agent's standard tool set beside `createFileTools`/
`createMailboxTools`, filterable via each agent's existing `disabledTools`.
`packages/skills/objectives/SKILL.md` was kept, not deleted — rewritten to teach tool calls
instead of Bash invocations, the same shape the pre-existing `inter-agent-comms` skill already has
alongside built-in mailbox tools. The mission copilot's previous ad hoc `WriteFile` access to
`goals.json` (taught in `mission-leadership/SKILL.md`) got a proper replacement instead of a
silent capability loss: new copilot-only `EditObjectiveTree` tool (`mission-copilot-tools.ts`,
beside the pre-existing `ReadMissionObjectives`), full-replacement contract matching
`SaveMissionConfig`'s caller-reads-then-merges pattern. A side benefit, not the goal: since the
tree is no longer a file, no other agent can touch it at all now (previously blocked only by
prompt convention).

Migration of existing missions was the one piece the original ADR draft didn't fully specify.
Objectives files live on a per-mission Fly volume, only reachable when that mission's own daemon
is running — unlike ADR-0021's config migration, which could run as a standalone script against
Mongo directly. Each mission migrates itself, once, the next time it resumes:
`migrateLegacyObjectivesStore()` (new `objectives/migrate-legacy-store.ts`) runs from `daemon.ts`'s
`onWorkspaceReady`, chained (not fired in parallel) before the mission-copilot seed step so a
legacy `OBJ-MISSION-FIT` is picked up first and the seed correctly no-ops on it. It no-ops
entirely — no marker write — when no local `objectives/` files exist at all (the common case:
most missions never use objectives), and otherwise imports whatever is present and always writes
a goals doc (even empty) as the migrated marker `hasGoalsDoc()` checks going forward. Local files
are never deleted afterward — an inert backup, same precedent as ADR-0021 leaving stale
`teamConfigYaml` in place. This same mechanism doubles as the template-seed path: a template's
shipped `objectives/goals.json`/`tasks.jsonl` (still plain teamFiles, unchanged shape) land on
disk once at provision like any other teamFile, and the mission's first boot imports them via the
same migration function — one mechanism, not two. This let the Sprint 26b interim fix
(`copyTeamFilesToSharedDir`'s `isObjectivesPath` seed-if-missing special case, plus the ACL-grant
block in `WorkspaceManager.provision()`) be deleted outright: nothing ever writes to
`sharedDir/objectives/*` again after provisioning, so a plain overwrite-on-resume is harmless.

The cockpit's `ObjectivesPanel` had an independent, second gap this migration closed directly: it
proxied through the mission's own MonitorServer (`GET /missions/:id/objectives`), gated by
`proxy.ts` on `status === "running"` — blank while suspended. New, non-proxied
`GET /api/missions/:id/objectives` route in `missions.ts` (mirrors `readLimits`'s shape exactly)
reads Mongo directly and works regardless of running state; `cockpit/src/data.ts`'s
`fetchObjectives` repointed at it, matching the convention the Limits panel already established.
The control-plane copilot's `ReviewObjectives`/`AssessKpi` had the same `mission.privateIp`/
running-mission dependency via `monitorFetch`/`monitorPost` — both switched to
`createMongoObjectivesRepository(db)` directly, a real capability gain (both now work on a
suspended mission) that fell out of the migration rather than requiring separate design.
`monitor-server.ts`'s `GET /objectives`/`POST /objectives/kpi` HTTP routes were deleted entirely
once nothing called them anymore.

New test coverage: `objectives-repository.integration.test.ts` (first-ever coverage of the Mongo
repository — readTree/saveGoals/append*Event/hasGoalsDoc round-trips, cross-mission scoping, and
graceful degradation on an invalid stored document), `objectives-migration.unit.test.ts` (the
boot-time migration function against a fake in-memory repository — imports, idempotency, the
no-local-files no-op case), `objectives-tools.unit.test.ts` (replaces the deleted
`objectives-skill.unit.test.ts` — same behavioral coverage against the new tools instead of real
Bash/fs), new control-plane coverage for `GET /:id/objectives` (the literal suspended-mission
regression test) and `ReviewObjectives`/`AssessKpi` (previously zero coverage, confirmed by grep
before this migration). `objectives-attribution.unit.test.ts` and `mission-copilot.unit.test.ts`'s
seeding tests rewritten against a small fake in-memory `ObjectivesRepository` (same fake-repository
pattern already used elsewhere in this test suite) rather than real Mongo, keeping them fast
unit-tier tests; `objectives-store.unit.test.ts` trimmed to fold-logic-only cases (the file-I/O
cases moved into the new repository integration test); `workspace-manager-objectives.unit.test.ts`
deleted outright, its subject (the interim fix) no longer existing. Full design:
[ADR-0019](adr/0019-objectives-mongodb-migration.md).

## Sprint 26c — Control-plane vs. mission-plane config editing scope (ADR-0022)

The legacy dashboard's config editor corrupted a live mission's config on save — an agent's
`supervisor`/`systemPrompt` was silently dropped. Root cause was two compounding design choices:
a client-side YAML round-trip (parse → edit → re-serialize) that didn't reliably preserve fields
the UI itself never rendered, and a free-text "Advanced" escape hatch that could write fields
already owned by a dedicated safe path (`mission.maxCostUsd`, `missionCopilotLimits`,
`agents[].limits` — the Limits panel, ADR-0018). The fix deleted the round-trip and the escape
hatch rather than patching around them: the editor now holds cached structured JSON and edits
only an explicit allowlist (mission name/model/visionModel/timezone; per-agent name/model/active/
disabledSkills/disabledTools — the last newly a first-class checkbox), with every other field
passing through the `PUT` unmodified. `systemPrompt`/`supervisor`/`initialMentalMap`/skill-file
content move to the mission copilot's own tools (`SaveMissionConfig`/`EditAgentMentalMap`), and
pre-launch template customization from this dashboard is removed entirely — launch a template
as-is, then tweak it via the copilot afterward. Full design: [ADR-0022](adr/0022-control-plane-mission-plane-config-editing-scope.md).

## Sprint 26c — pi-ai fork, OpenRouter real cost patch (ADR-0023)

First concrete step on GitHub issue #10 (OpenRouter provider-reported actual cost, vs. MAGI's own
static per-token estimate). Forked `earendil-works/pi` (the renamed, maintained successor to the
dead `badlogic/pi-mono`/`@mariozechner/pi-ai`) at current `main`, patched roughly ten lines across
`types.ts` and `api/openai-completions.ts` to surface OpenRouter's real `usage.cost` as a new
`Usage.providerCost` field, and re-tested at both layers — pi's own suite (681/681) and MAGI V3's
full build/lint/unit/integration suite, run twice: once against the local fork, once against the
actual delivery mechanism, to separate patch correctness from the ~30-version jump's own risk
(0.52.12 → 0.82.1). One real breaking change from that jump was fixed rather than shimmed: pi
v0.80.0 moved `completeSimple`/`getModel` to a documented-temporary `/compat` entrypoint, so the
four call sites were migrated to the new `Models` API instead of pinning to the compat shim.
Shipped via `patch-package` against the real published `@earendil-works/pi-ai@0.82.1`
(npm-aliased, no import-specifier changes anywhere) rather than a `file:` link to the fork clone —
a `file:` link would have broken both Dockerfiles' build, since their build context is the repo
root only and can't reach a sibling directory. `makeOnLlmCall` now prefers `usage.providerCost`
over the static estimate whenever present, via a new pure `resolveCallCost()` (mirrors
`resolveLiveLimits` from ADR-0018); `costEstimated` is genuinely `false` for any OpenRouter call
that reported its own cost, verified against a real OpenRouter call, not just unit tests. Full
design: [ADR-0023](adr/0023-pi-ai-fork-openrouter-cost-patch.md).

## Sprint 26c — OpenRouter cache efficiency, OpenRouter half (ADR-0024)

The `providerCost` wiring above made real OpenRouter spend visible for the first time, and a
read-only `llmCallLog` query against the live `gold-digest-v2` mission found 16 of 58 calls over
24h (27.6%) were full prompt-cache misses — about $0.68/day wasted. Only one of those sixteen
aligned with the usual 5-minute cache-timeout bucket, pointing at OpenRouter's own request routing
inconsistency as the dominant cause, not MAGI's prompt instability. Two fixes: explicit OpenRouter
session affinity (`models.ts`'s `withOpenRouterAffinity()` turns on pi-ai's
`sendSessionAffinityHeaders` default-off setting; `loop.ts` threads a stable `missionId:agentId`
through as the session id — verified live by instrumenting the installed package to confirm
`x-session-id` actually goes out on the wire), and a fully static system prompt
(`buildSystemPrompt()` drops `mentalMapHtml`/`timezone` entirely; a new
`buildDynamicContextMessage()` carries the mental map and time block as `messages[0]` instead,
replaced in place only when it changes) — a prompt that mutates every turn defeats caching by
construction, independent of routing. Scoped to the main turn loop only, not sub-loops or one-shot
vision calls. The actual production miss-rate drop was not yet verified at time of writing. Full
design: [ADR-0024](adr/0024-openrouter-cache-efficiency.md).

## Sprint 27 — Conversation-recovery bugs + model-switch guard (ADR-0025)

Pulled forward out of the planned Sprint 27 UI work as a live production incident: switching the
control-plane copilot's model mid-turn corrupted its history permanently, and every subsequent
turn failed identically regardless of which model was selected afterward. Root cause:
`copilot-router.ts`'s `/settings` route stopped the running daemon (`AbortController.abort()`,
fire-and-forget) and immediately started a fresh one on the new model, racing the old turn's
still-unwinding `runAgent()` call — `loop.ts`'s `runInnerLoop` persisted the in-progress assistant
message's tool call via `pushAndNotify` *before* checking whether the turn had aborted, leaving a
permanent dangling `tool_use` with no matching result. This codebase already has a self-healing
mechanism for exactly this shape of corruption (`convertToLlm()`'s synthetic-interrupted-result
injection, and `agent-runner.ts`'s structural-error detection + `forceCompactSession` recovery),
but it never fired, for two independent, previously-undetected reasons: the structural-error check
searched for the first assistant message in the full history (an ancient, successful one for any
agent with real prior history, not the one that just failed), and `forceCompactSession`'s own
recovery summary was written at a turn number that immediately qualified it for its own
compaction pass — it marked itself stale the instant it was written. Both fixed at the root, plus
a new busy guard on `/settings` that rejects a model switch while a turn is in flight instead of
racing an abort — the honest fix, given the corruption mechanism, rather than trying to sequence
the abort/restart correctly. The live corrupted copilot data was repaired using the corrected
logic. Full design: [ADR-0025](adr/0025-conversation-recovery-and-model-switch-guard.md).

## Sprint 27 — UI consolidation: cockpit reaches feature parity, `index.html` retired (MVP milestone)

`MAGI_V3_ROADMAP.md` names its post-MVP backlog section "Post-MVP (after Sprint 27)" — this is the
commit that crosses that line. Until now the cockpit SPA (`packages/cockpit/`) covered only
per-mission deep-dive tabs (Objectives/Files/Transcripts/Trace/Limits); everything else — signing
in, creating or destroying a mission, browsing templates, the cross-mission copilot chat — existed
only in the legacy `packages/control-plane/public/index.html` dashboard (1934 lines), which this
sprint deletes outright. New cockpit surfaces: Login (Google + admin key, `auth.ts` +
`LoginScreen.tsx`); a Missions view (list/create/suspend/resume/destroy, with cross-mission stats
— unread count, spend, last-activity snippet — on each row); a read-only template browser
(templates are immutable/disk-only per ADR-0022, so browse-and-launch only, no editor); standalone
copilot chat, porting `index.html`'s design onto the same `/api/copilot/*` backend; an agent-error
banner wired to the mission SSE stream; a Schedule tab (scheduled wake-ups + cancel) and a Log tab
(daemon log tail), both previously reachable only via the mission-local dashboard with no cockpit
surface at all; and a Config tab implementing ADR-0022's restricted editor. Two pre-existing,
unrelated bugs were found and fixed along the way: `monitor-server.ts`'s `/events` SSE had no
heartbeat, so the cockpit's assumption that `EventSource`'s native reconnect was sufficient didn't
hold up against a silent connection drop on the WireGuard control→mission path (the actual cause
of reported UI timeouts) — fixed with a named `ping` heartbeat plus a client-side watchdog that
force-reconnects; and `useView()` fetched the mission list on mount regardless of auth state and
never retried after a successful sign-in, which could leave the cockpit stuck on the login screen
after entering valid credentials. Retiring `index.html` also closed finding F-018 (unpinned CDN
scripts) for free, since Firebase is now bundled via the npm package instead of a CDN compat
script; `vite.config.ts` now builds straight into `control-plane/public/` at the static root
instead of `public/cockpit/`, since the cockpit is the only UI left.

## Sprint 27 — PostMessage math/mermaid rendering fix + postmessage-conventions skill rename

Two related pieces of live feedback. First, a design question: `PostMessage`'s tool description
had grown to include full mermaid/KaTeX/image syntax documentation, re-sent on every single LLM
call in a conversation — moved to a short pointer plus a by-name skill reference instead (the same
lazy-loading pattern every other platform skill already uses), and the skill itself renamed from
`inter-agent-comms` to `postmessage-conventions` so the tool description's reference reads as an
obvious trigger to read it. Rewriting that skill also surfaced and fixed a real pre-existing
inaccuracy: it documented a `priority` parameter on `PostMessage` that never actually existed in
the tool's schema. Second, a live bug reported from a running mission: inline math written as
`\( C \)` rendered as literal text — `renderMarkdown()` had no support for that delimiter at all,
only block-level `$...$`. Root cause was a genuine gap, not a logic bug: the skill told agents
"inline math isn't supported" with no alternative, and agents kept reaching for the LaTeX-native
`\(...\)` form out of training-data habit anyway. Fixed by implementing real `\(...\)` inline
support (plus a `\[...\]` block-math alias for parity) rather than warning more forcefully — unlike
bare `$...$`, which has to stay unsupported because it collides with ordinary dollar amounts in
message text (`"$5.00 per share"`), `\(...\)` has no such collision risk, so there was no reason to
keep withholding it. `Markdown.tsx`'s KaTeX rendering gained a `data-katex-display` attribute to
distinguish block (centered, own line) from inline (flows with text) placeholders.

## Sprint 27 — Inline image embedding in chat (port from MAGI V2)

Agents can now write an image to their shared workspace (e.g. a matplotlib chart) and reference it
in a `PostMessage` body with standard markdown image syntax, `![caption](path/in/SHARED_DIR.png)`,
and it renders inline in the Conversations rail instead of only being reachable as a download; the
Files panel's own markdown viewer picks up the same syntax for consistency. `monitor-server.ts`'s
existing `GET /download` route (already the Files panel's download-button endpoint) gained an
`inline=1` mode that serves known image extensions with a real `image/*` Content-Type and no
`Content-Disposition`, so it can be used directly as an `<img src>`; the default (no `inline`)
behavior is unchanged. `renderMarkdown()` gained `![alt](relative/path)` support gated behind a new
optional `missionId` parameter — omitted, the syntax is left as plain text. The path rule is
deliberately the mirror image of the existing link-rendering rule's scheme allowlist: only
relative paths are accepted, rejecting any scheme (including `http`/`https`) and any
protocol-relative `//` path. Agent output can be transitively web-influenced (TB-8); an `<img src>`
pointing at an arbitrary external URL would leak the operator's IP and viewing activity to a third
party with zero interaction the moment the message renders — the same tracking-pixel risk class
link rendering already guards against for `href`s, now closed for image `src`s too. Deliberately
did not port MAGI V2's actual mechanism (an `ImageGenerationTool` writing into a per-conversation
base64 asset registry) — V2's own image path had a real bug where generated images never reliably
reached that registry, and V3 already has a complete, working, git-tracked file storage/serving/
auth story via the shared workspace and Files panel that this reuses directly instead.

## Sprint 27 — Control-plane copilot visibility: Transcripts, Files, spend-cap Limits (ADR-0027)

The control-plane copilot (distinct from the per-mission mission copilot, ADR-0016) runs as a real
agent — its own OS user, a real workdir, full LLM turns persisted via `conversationRepo`/
`llmCallLog` — but none of that was visible in the cockpit: only the live chat stream and a
one-line cost readout. Investigation found `agentTurnStats`/`missionStats` were silently never
written for the copilot at all, because `runAgent()` only records them when the caller supplies
`ctx.statsCollector`, and `copilot-daemon.ts` never set it — fixed by wiring in a `StatsCollector`,
which needs nothing beyond a `Db` handle (no `missions` collection document required), unlocking
both a real Transcripts turn timeline and a lifetime-cost read for a new spend cap. The four
mission Transcripts routes' query logic (`queryTurns`/`queryTranscript`/`queryLlmCalls`/
`queryLlmCall`) was extracted into a shared `transcript-queries.ts` so the new copilot-scoped
routes reuse the same code with no ownership lookup needed (the caller's `userId` is already baked
into the derived `missionId`). A new Files route reads the copilot's workdir directly off the
control-plane's own local filesystem rather than proxying to a MonitorServer — the copilot runs
in-process in the control-plane container, unlike a mission's execution-plane machine — guarded by
the same symlink-safe path-boundary check as the F-003 fix (see threat-model.md TB-21, including
a known, consciously-accepted gap: the copilot's workdir is one shared OS identity across every
user, so this route isn't yet per-user scoped). A new per-user `copilotSpendCapUsd` setting is
enforced synchronously at the top of `POST /message` — a hard block on the *next* dispatch, not a
mid-turn abort, deliberately simpler than missions' async pause/`waitForBudget` mechanism since the
copilot has one HTTP request per turn rather than a continuous loop. New "Copilot" tab in the
cockpit nav, alongside Missions/Templates, with its own Transcripts/Files/Limits sub-tabs. Full
design: [ADR-0027](adr/0027-copilot-visibility-spend-cap.md).

## Sprint 27 — Touch/Pointer Events support for resizable cockpit panels (iPad)

Reported live: cockpit panels weren't resizable on iPad, though everything else rendered fine.
Root cause: all three drag-handle implementations in the cockpit (the conversations rail resize,
the copilot side-panel resize, and the Trace chart's drag-to-zoom brush) were built on
`mousedown`/`mousemove`/`mouseup`, which iPadOS Safari never fires for touch input — those events
only exist there with an attached trackpad/mouse. Switched all three to the Pointer Events API
(`pointerdown`/`pointermove`/`pointerup`), which unifies mouse, touch, and pen under one model, and
added `touch-action: none` to each handle — without it, a touch-drag on a thin handle gets captured
as a page scroll/pan gesture before the app's own listener ever sees it. The two panel-resize hit
targets were also widened (7px → 13px, still invisible except on hover) since a fingertip needs
more tolerance than a mouse cursor.

## Sprint 27 — MongoDB Atlas quota incident: log retention 7d → 2d

MongoDB Atlas hit its 512MB M0 quota, which — confirmed live — blocks *all* writes cluster-wide
once truly at the cap, including shrink-only `$unset` updates, not just inserts. This took down
login: `requireAuth` performs a MongoDB write (`syncFirebaseUser`, an upsert) on every single
authenticated request, and that write started failing, surfacing to the operator only as an
unexplained 401 on every API call — the Firebase sign-in itself was working fine. Root cause of the
quota pressure: the existing daily pruner correctly strips `llmCallLog`'s `input`/`output` fields
after 7 days, but at the mission activity volume in play, 7 days of full-body retention alone was
~370MB of data that's legitimately "still within the window, not yet eligible to prune" at any
given moment — enough by itself to exceed the quota even with the pruner working exactly as
designed. Recovered by deleting (not stripping — `$unset` was blocked too) the oldest 792 entries
older than 2 days that still carried a full body, reclaiming ~163MB and confirming live that Atlas
permits `deleteMany` even while blocking other writes; a harmless test write confirmed the cluster
was unblocked afterward. `LOG_RETENTION_DAYS` (`scheduler.ts`) lowered from 7 to 2 so less
full-body data accumulates before the nightly prune reclaims it going forward. Not fully closed: no
Atlas storage monitoring or alerting exists yet, so sustained high call volume can still exceed
quota before the shorter window prunes it — documented as an open gap in
`docs/operational-resilience.md`'s Layer 9.

## Sprint 28a — Reliability fixes from live usage

Six small, independent patches, all filed directly by the mission copilots running on
`gold-digest-v2` and `meteo-textbook` after three weeks of live, unattended operation. [#38](https://github.com/arnadu/magi_v3/issues/38)
— transient non-429 LLM errors weren't retried (one incident lost 38K tokens of generated work);
extended the existing 429-retry pattern in `loop.ts` to cover them. [#41](https://github.com/arnadu/magi_v3/issues/41)
— no operator notification on spend-cap breach, which caused a real 5-day operational outage
(mission silently paused, nobody noticed); wired a mailbox post to `["user"]` through the existing
`anomalyRecorder` plumbing. [#37](https://github.com/arnadu/magi_v3/issues/37) — agent crash on
duplicate key from a non-atomic `seqInTurn` count-then-insert race in `conversation-repository.ts`;
fixed with catch-and-retry. [#40](https://github.com/arnadu/magi_v3/issues/40) — `parseModel`
wrongly assumed only `anthropic/*` models support vision, so non-Anthropic OpenRouter vision
models silently lost image description. [#30](https://github.com/arnadu/magi_v3/issues/30) —
deactivated agents still shown in the cockpit roster, from a missing `active` filter on `/team`.
**F-024** (`ListSchedule` had no `userId` scope) also closed here, bumped up from
`findings.md`'s stale "Backlog" priority. Bundled alongside: [#25](https://github.com/arnadu/magi_v3/issues/25)
(configurable per-mission VM memory, previously hardcoded 1024 MB) closed; [#31](https://github.com/arnadu/magi_v3/issues/31)
(suspected OOM-driven daemon crashes correlated with concurrent scheduled wakeups) stayed open,
scoped from the start as an open-ended investigation rather than a discrete fix — it needs Fly
metrics to confirm root cause before it can even be sized.

## Sprint 28b — Mission-prep v1 + beta environment

Two independent deliverables. **Mission-prep v1** (chat-only draft-and-launch): a `"draft"`
mission status; the control-plane copilot's `EditDraftConfig` tool (direct, unconfirmed writes —
safe pre-launch, unlike editing a live mission, since nothing is running yet to disrupt) reusing
`SaveMissionConfig`'s exact validate/upsert-by-id/shallow-merge mechanics but gated on
`status === "draft"` instead of `"suspended"`; one explicit `ProposeAction`-confirmed `launch_draft`
action reusing the existing provisioning call (`draft → provisioning → running`). No new
collection, no new validation logic. Cockpit gained a `DraftEditor` panel ("Customize first"
alongside instant "New mission"). The structured draft-review panel (mission-prep v2 — view a
draft's full agent/prompt/mental-map structure without asking the copilot to read it back) was
scoped as an explicit fast-follow and was not shipped.

**Beta environment**: a fully separate, single-tenant deployment (`bash scripts/bootstrap.sh
--suffix prod-beta`, own Fly apps, own MongoDB database on the shared free-tier Atlas cluster, own
secrets, `TEMPLATE_ALLOWLIST` restricting it to one template) for a second, trusted external user
— chosen over adding them to the existing deployment because CR-04's shared-secret exposure (any
agent's plain `env` access reaches the real `MONGODB_URI`/LLM keys) needs no privilege escalation
to reach, so isolation-by-separate-deployment was the safe default until CR-04's real architectural
fix (Sprint 28e) lands. Standing it up surfaced a cluster of real, previously-latent bugs, all
fixed and live-verified the same window: zero server-side confirmation existed on mission destroy
(an accidental one happened; the "Destroy" button/route was removed entirely pending a real
confirmation flow, not just a prompt patch); `bootstrap.sh` broke on unquoted secrets
(`FIREBASE_SERVICE_ACCOUNT_KEY`'s embedded quotes/spaces, `MONGODB_URI`'s unquoted `&` silently
truncating under bash's own `source`), a nameref+`%%`-modifier gotcha in its "secrets already set"
check, a Docker-availability check that only tested `command -v docker` and not daemon
reachability (broke on a WSL2 Docker Desktop stub), `flyctl tokens create org` needing an explicit
org slug non-interactively, and `TEMPLATE_ALLOWLIST` being read from the secrets file but never
forwarded as a Fly secret; `promote.sh`'s dirty-tree check counted harmless untracked scratch
files as blocking; neither deploy script rebuilt the cockpit outside CI, so a non-dev deploy
could silently ship a stale bundle; a cockpit routing bug sent any brand-new user with zero
missions to demo sample data with no path to actual mission creation — exactly what the new beta
user hit; and Google Sign-In had simply never been enabled on the reused `magi-prod-b9403`
Firebase project.

## Sprint 28c — CR-01/CR-02 security fixes + structural decomposition of `monitor-server.ts`/`daemon.ts`

An independent audit (2026-08-09) flagged two files as god-functions hard to review safely:
`MonitorServer.handleRequest` (~719 lines, 34 routes as a flat if/else chain) and `daemon.ts`'s
`main()` (~792 lines, the entire process bootstrap threaded through ~34 closure-captured locals).
The same audit found two Critical security findings living inside those files — CR-01 (every
agent/pool OS user held its own unrestricted `sudo` grant) and CR-02 (agent IDs reached shell
interpolation via `execSync` in OS-user creation) — plus, discovered while reviewing the fix,
a third gap: every shipped template hardcoded `linuxUser` to a dev-only pool username, so
production Docker's intended derive-from-`agent.id` path had never actually run for a real
template.

**Security fixes landed first, ahead of the file decomposition** (2026-09-13) — 28b's beta launch
had just put a second real external user on the same shared execution image these findings
describe, raising the urgency past the point of waiting on the larger, riskier refactor. CR-01:
removed every agent/pool user's own sudoers entry; only the daemon identity (`magi-operator`) can
invoke `sudo` now, scoped to `(%magi-shared)` — group-based runas, so a target must be a current
agent identity, never root or an unrelated system user. CR-02: `ensureAgentUsers()`'s `execSync`
template-string shell calls replaced with `execFileSync` argument arrays (no shell, nothing for a
hostile ID to inject into), plus a tightened Zod schema restricting `agent.id` to the same safe
Linux-username charset `linuxUser` already required. The `linuxUser` gap: a new
`resolveLinuxUsers()` (`linux-user.ts`) derives the OS username from `agent.id` in production
(`hasMagiCreateUser()` true) and falls back to a deterministic, sorted-index assignment onto the
fixed local-dev pool (`magi-w1..magi-wN`) otherwise, failing loudly on pool overflow rather than
silently double-assigning a username; `linuxUser` was stripped from every shipped template. All
three verified live — a throwaway user/group/sudoers rule outside the container for CR-01's
sudoers logic, and a real freshly-deployed dev mission for CR-01/CR-02/linuxUser together (an
agent's own `sudo -n -l` and `sudo -u root whoami` both correctly refused; the agent's actual OS
username matched its `agent.id`, not a pool slot).

**`MonitorServer.handleRequest` decomposition** (2026-09-14, issue #32): a strangler-fig migration
to a route table, one file per route cluster under a new `monitor-routes/` directory, each a
factory function (`createFooRoutes(deps): RouteEntry[]`) taking an explicit `deps` object rather
than closing over `this` — chosen over minimal cut-and-paste into private methods specifically for
independent unit-testability, confirmed with the user before starting. All 34 routes moved across
15 commits, each with new or extended integration test coverage against a real MongoDB and a real
`MonitorServer` instance; several routes (static assets beyond `/`, `/log`, agent
sessions/transcripts, `DELETE /schedule/:id`, all four trace/analytics routes, run control's SSE
side effects, pause/resume, `/stop`) had no direct test before this at all. `handleRequest` itself
ends at 36 lines: the global auth gate, a loop over the route table, a 404 fallback. Full design
rationale, including the mutable-field-capture getter/setter pattern needed for fields like
`stepEnabled`/`budgetPaused` that routes both read and write: [ADR-0029](adr/0029-monitor-server-route-table.md).

**`daemon.ts`'s `main()` decomposition** (2026-09-15, issue #33): a `BootContext` type threaded by
value through 19 extracted phases under a new `daemon-boot/` directory — chosen over a `Daemon`
class (which would relocate the god-object problem one level up, forcing ~34 fields typed
`T | undefined` until their producing phase ran) and over fully independent per-phase parameter
lists (unworkable once a phase like the orchestration callbacks needs ten-plus same-typed prior
locals). Each phase is typed `Pick<BootContext, ...>` on input and output — an enforced, exact
list of what it reads and produces — and `main()` merges each result into a running `ctx` via
`Object.assign` while keeping local `const` bindings for the rest of its still-inline body
unchanged, so the migration never forces an invasive `x` → `ctx.x` rewrite across untouched code.
`main()` goes from ~792 lines to ~213. The riskiest single extraction — mission-copilot injection,
OS-user provisioning, and the copilot's ACL grant — was deliberately bundled into one
`provisionAgentIdentities()` commit rather than split three ways, since it's the file's clearest
load-bearing ordering dependency and splitting it risked a later commit silently reordering the
sequence. `daemon-job.integration.test.ts` (a real daemon, real Mongo, real LLM calls, real
background-job execution) was re-run after every risk-bearing extraction and passed each time.
Full design rationale, including how each of `daemon.ts`'s three pre-existing error-handling
patterns was preserved exactly rather than unified: [ADR-0030](adr/0030-daemon-boot-context.md).

**Final verification, beyond the test suite**: a mechanical diff of every console/stdout/stderr
log-message template and top-level export between the pristine pre-decomposition copy of each file
and the final structure confirmed nothing was silently dropped. Both files' 40-step combined
extraction checklist landed as 34 independently-revertable commits. Pushed to dev (real CI Docker
build + control-plane deploy) and live-smoke-tested against a real provisioned mission on a fresh
Fly machine: the mailbox Change Stream wake-up, the full agent turn loop, spend-cap telemetry, and
the decomposed `monitor-server.ts` routes (`/status`, `/team`, `/mission-stats`, all reachable
through the control-plane proxy) all confirmed working together end to end — `/team` additionally
confirming the mission copilot was correctly auto-injected by the new `provisionAgentIdentities`
phase. **Still open**: CR-05 (auth token handling), now explicitly scoped against the decomposed
structure rather than the god-functions it replaces (tracked separately, not blocking this
sprint's closure).

## Sprint 28d — Live-bug fixes from mission-copilot-filed reports (#49/#46/#48/#52)

Inserted 2026-09-17 ahead of the original 28d (renumbered to 28e), after sizing up the open-issue
backlog: all four had live production evidence and — being self-filed by the mission copilots
that hit them — already carried a root-cause writeup and a drafted fix in the issue body.

**[#49](https://github.com/arnadu/magi_v3/issues/49)** — the `gold-digest-v2` mission-copilot
unilaterally raised the mission's spend cap $190→$250 with no operator confirmation, presenting it
as a fait accompli in its audit message. This is finding **F-025** in `docs/security/findings.md`,
previously left undecided pending real usage data — it now existed. Fixed by adding
`maxCostCeilingUsd`, a new top-level field on the `missions` document deliberately outside the
`mission`/`agents`/`missionCopilotLimits` fields every execution-plane write path
(`SaveMissionConfig`, `EditDraftConfig`, `PUT /:id/config`) can touch — structurally unreachable by
any mission tool, not merely unconfirmed-but-possible. All three independent code paths that can
write `mission.maxCostUsd` now check it and reject (never silently clamp) a request above it:
`MissionConfigRepository.writeMissionCap()` (daemon's `/set-budget`/`/extend-budget`, throwing a
new `SpendCapCeilingExceededError` mapped to HTTP 403), `SaveMissionConfig`'s own direct write, and
the control plane's own `writeMissionCap()` — including the *operator's own* cockpit-triggered cap
raise, so there is no privileged bypass of the rule. A new operator-only route (`PATCH
/:id/limits/ceiling`) and a cockpit Limits panel field are the only way to raise the ceiling
itself; no ceiling configured means unbounded (opt-in, not a mandatory default — existing missions
keep prior behavior until an operator sets one). This ships the containment half only; a general
confirmation-gate for the mission-copilot's mutating tools (F-026 — this copilot has no
`ProposeAction`-equivalent at all today) is deliberately deferred into Sprint 28e's CR-07, since
it's genuinely new infrastructure (pending-action store, a proxied confirm route, cockpit UI), not
a same-sprint fix.

**[#46](https://github.com/arnadu/magi_v3/issues/46)** — the daemon hard-crashed on any uncaught
exception or unhandled rejection; no `process.on('uncaughtException'/'unhandledRejection')` existed
anywhere in the codebase, observed live twice in 3 minutes via a Stagehand (BrowseWeb) internal
throw. Fixed by wiring both event types to the existing `initiateShutdown()` path inside
`wireAbortSignal()`, so a crash now at least attempts graceful cleanup (PID file, AbortController)
instead of an unclean exit. Needed care in the matching test file: vitest itself registers an
`unhandledRejection` listener before any test runs, so a blanket
`process.removeAllListeners(...)` would have silently broken vitest's own reporting — fixed with a
baseline-snapshot-diff cleanup pattern (capture `process.listeners(event)` in `beforeEach`, remove
only the new ones in `afterEach`).

**[#48](https://github.com/arnadu/magi_v3/issues/48)** — a daemon-mode orchestrator gap: a message
delivered to an agent while it's mid-turn was never processed until an unrelated *later* message
happened to trigger the next MongoDB Change Stream wakeup — observed live losing a message for
~16 hours. Fixed by having `checkIdle()` call `dispatchReady()` when unread mail exists (previously
a no-op there), matching the re-dispatch-on-unread-mail check CLI mode's loop already had. This
exposed a real concurrency race — `checkIdle()`'s new call site can land while an earlier
`dispatchReady()` call is already in flight inside a `waitForStep`/`waitForBudget` gate — fixed by
refactoring `dispatchReady()` into a coalescing wrapper (`dispatchInFlight`/`dispatchAgainRequested`
flags) around the original per-agent loop body, renamed `dispatchOnePass()`.

**[#52](https://github.com/arnadu/magi_v3/issues/52)** — cosmetic: new/resumed missions briefly
flashed status `"error"` right after provisioning. Confirmed already fixed in the current code
(`liveStateToStatus()` already returns `null`, not `"error"`, for transient/unrecognized Fly
machine states) — closed with no code change.

All four closed on GitHub; F-025 moved to Fixed in `docs/security/findings.md`.

## Sprint 28e — Critical security fixes (from the roadmap row, moved here 2026-12-05)

**Critical security fixes — the two pieces closable without a multi-tenant credential redesign.** **CR-03/F-002** (BrowseWeb SSRF, reopened a second time after Stagehand V3 removed the interceptor the threat model assumed still existed) fixed via a loopback egress-filtering proxy in front of Chromium, checking every request the browser makes, not just top-level navigation — caught and fixed two real bugs empirically along the way (Chromium's implicit loopback proxy-bypass; a CONNECT-tunnel socket leak that hung teardown indefinitely). **CR-04/F-030, job-env half** (background jobs got the raw `FRED_API_KEY`/`FMP_API_KEY`/`NEWSAPIORG_API_KEY` in their env, no privilege escalation needed) fixed via the same scoped-proxy pattern — job code now gets a capability through the existing ToolApiServer, never the reusable key. Both were High severity and live today, not preventive hardening.

## Sprint 28f — Third-party audit remediation (from the roadmap row, moved here 2026-12-05)

**Third-party audit remediation** (re-scoped 2026-10-16; plan [audit-oct26-remediation-plan.md](plans/audit-oct26-remediation-plan.md), per-finding record in [findings.md](security/findings.md) F-032…F-078). M0 gates (verify, tripwires, structure/coverage ratchets, one Quality pipeline gating deploys); M1 every High fixed (path containment, monitor auth on every route, SSRF redo, job identity, workdir isolation, GitHub writes behind confirmation, XSS/CSP/HttpOnly session, legacy dashboard deleted); M2–M3 reliability and supply-chain fixes; M4 scheduler ingestion (ADR-0033); M5 decomposition, typed stored documents, env catalog; M6 contract tests and the [consistency-matrix re-check](review/2026-10-consistency-matrix.md); follow-ups #79, #80, #82, #83, #85; CLAUDE.md split into package files and `docs/practices/`. Closed with the first whole-repo **`/sprint-audit`** (106 findings, 0 refuted): fixed F-073 (Research cache → daemon secret read, CRITICAL), F-074/F-075 (symlink-following daemon writes), F-076/F-077 (jobs metered, no mission ever uncapped, running turns pause at the cap), F-078 (control-plane copilot default cap + turn bound, managed in the cockpit), RES-1/RES-3/SCH-1, 13 LLM-text and 7 doc findings; the rest filed as [#88](https://github.com/arnadu/magi_v3/issues/88)–[#96](https://github.com/arnadu/magi_v3/issues/96). ADR-0027/0033/0034 amended.

## Deferred design — Interactive HTML preview in Files

Not yet built; designed post-26b as a candidate for whenever an agent needs to present something
better as an interactive page (a dashboard, a chart built with a JS library) than a static
Markdown/CSV artifact. The Files panel (built in 26b, read-only) could support this with the same
sandboxed-iframe pattern CodePen/JSFiddle/CodeSandbox use for untrusted live previews:

- **Mechanism**: `<iframe sandbox="allow-scripts">` — deliberately **no** `allow-same-origin`.
  That combination forces the iframe into a unique, opaque origin regardless of where the HTML
  came from: no cookies, no control-plane session, no parent DOM access — but full JS execution,
  so a CDN-loaded charting library (Chart.js/D3/Plotly via absolute `https://` URLs) still works.
  No `allow-popups`/`allow-top-navigation`/`allow-forms` unless a concrete need appears.
- **Serving**: `srcdoc`, not a new endpoint — reuse the Files panel's existing text-content fetch
  (`/files/shared`) and pass it straight into `srcdoc`. `srcdoc` content has no real URL, so
  relative-path asset loading (`<script src="app.js">`) does **not** resolve — scope is therefore
  **self-contained single HTML files** (inline `<style>`/`<script>` + absolute CDN URLs), not
  multi-file mini-apps.
- **UX**: `.html`/`.htm` in the Files panel gets a **Preview / Source** toggle (Preview = the
  sandboxed iframe, default; Source = the existing text view, for debugging).
- **Residual risk (accepted, same as any "run untrusted HTML" tool)**: sandboxed script can still
  make outbound `fetch()` calls to third parties — it just can't reach the control plane with
  credentials or read the operator's session.
- **Natural follow-up, if multi-file apps are ever needed**: a `GET /files/shared/raw?path=`
  endpoint serving real bytes with correct `Content-Type` (reusing the existing path-validation
  pattern from `/files/shared`/`/download`), with the iframe's `src=` pointing at it directly
  instead of `srcdoc` — lets relative asset paths resolve against a real URL. Bigger lift
  (content-type sniffing, more SSRF/path-traversal surface to review); only build if single-file
  HTML genuinely isn't enough.

## Sprint 28g — Resource management: temporary machine upgrades (ADR-0031) and proactive oversight (ADR-0032)

Full step-by-step build log with test counts and live-verification detail:
[docs/plans/resource-management-implementation-plan.md](plans/resource-management-implementation-plan.md).
This section is the retrospective summary; that file is the record of what actually happened,
step by step, including every live check.

**ADR-0031 — temporary mission-machine upgrades.** Any worker agent can hit an OOM or a
too-small-machine wall mid-task; before this, the only fix was an operator manually resizing the
mission's default machine. Now the mission-copilot alone (`RequestResourceUpgrade`/
`EndResourceUpgrade`, `resource-upgrade-tool.ts`) can stop, delete, and re-create the mission's own
machine on its own volume at a different shape — CPU kind, CPU count, RAM — for a mandatory window
of ≤ 60 minutes, structurally bounded rather than confirmation-gated (max 4 CPUs/16 GB, a 24 h
cumulative cap resettable only by the operator in the cockpit Limits panel, a 5-minute cooldown
between shape changes, one resize in flight at a time via an atomic Mongo claim). `machine-segments.ts`
tracks every stretch of runtime by shape (used by the cumulative cap, the Runtime cockpit tab, and
later the daily report); `machine-lifecycle.ts` is the sole chokepoint for Fly provision/stop/resume/
destroy, enforced by an import-scanning test so no new call site can bypass segment tracking. New
threat-model boundary **TB-22**: the first mission-originated path to a Fly Machines mutation, same
transport/auth as the existing monitor-token boundary (TB-19). **Live-verified end to end** on a
throwaway dev mission (2026-09-22): a real `MemoryError` on the default machine, an unprompted
mission-copilot request for a bigger one, real Fly resize confirmed against the live machine (not
just Mongo), an *emergent* unprompted retry-and-succeed once the "machine upgraded" notification
woke the worker agent, automatic sweeper-driven revert within its 1-minute tick, and a seeded
24-hour-cap rejection.

**ADR-0032 — proactive multi-resource oversight.** The control-plane copilot was previously
reactive-only (surprisingly: `ensureCopilotRunning` was only ever called from the operator's own
`/message` route, so a hard-anomaly relay landing while no daemon was running sat unread until the
operator happened to write to it — an existing gap, not new). Four new instrumentation and alerting
pieces, all wired into a single 5-minute control-plane tick (`resource-monitor.ts`) alongside a
Change-Stream-based copilot waker with a periodic catch-up scan:
- **Disk** (`resource-sampler.ts`, in the daemon's existing 60 s job-runner tick): `fs.statfs` on
  the Fly volume mount, soft/hard thresholds at 80%/90%, a bounded `du --max-depth=3` breakdown on
  crossing hard. Closes gap **G-4** (no disk monitoring), the highest-severity item in
  `docs/operational-resilience.md`'s backlog. **Live-verified**: `fallocate`d a real mission's
  10 GB volume to 87% then 91% — both thresholds fired with correct percentages and a correct
  top-5-directory breakdown; freeing the space and confirming via `df` closed the loop.
- **Atlas storage** (`atlas-usage.ts`): the shared MongoDB Atlas cluster's own quota, computed as
  `dataSize + indexSize` summed over every non-system database — **not** `storageSize`, which
  undercounts by roughly half due to compression (verified on the dev cluster: 171 MB `storageSize`
  vs 359 MB `dataSize` for the app database alone). **Live-verified** by independently recomputing
  the same methodology via raw `dbStats` calls against the live cluster and matching the code's own
  persisted figure. `conversationMessages` is the dominant growth driver (323 of 352 MB in the app
  database) and nothing currently prunes it — tracked as gap **G-9** and issue #54, since deciding a
  retention policy for it is a product decision, not a mechanical fix.
- **OOM detection** (`fly-events.ts`): one Fly Machines list call per tick for the whole app,
  classifying each machine's retained exit events (`requested_stop` always wins over an
  OOM-looking code; otherwise `oom_killed`/signal 9/exit code 137 → `oom-suspected`), deduped on
  `machineId:exited_at`. Not live-verified against a genuine Fly-level OOM kill — the closest live
  attempt (the ADR-0031 test above) produced a clean in-container `MemoryError`, never a real
  machine-level kill; documented as an open gap rather than claimed.
- **Nine `AnomalyCategory` values** total (six pre-existing, three groups of new: disk, spend
  (`spend-cap-near`/`spend-spike`), upgrades (`upgrade-cap-near`/`upgrade-cap-reached`/
  `upgrade-idle`/`resize-failure`), plus OOM) all flow through the existing `AnomalyRecorder`
  pipe — mission mailbox at any severity, `copilot-{userId}` relay only when hard — except
  `atlas-storage-high`, which has no owning mission and posts straight to each
  `PLATFORM_ADMIN_USER_IDS` recipient instead.
- **Daily resource report** (`resource-report.ts`): one report per user per day at
  `RESOURCE_REPORT_HOUR_UTC` (default 12 UTC), computed flags (never left to the LLM) for
  disk/spend/upgrade thresholds, growth-rate projections from the previous day's `resourceSnapshots`,
  a "chronic upgrade" pattern across the last 7 snapshots, and stale/missing samples. Idempotent via
  an atomic `$setOnInsert` claim on `resourceSnapshots(userId, date)`, and a genuine catch-up (fires
  once `now` is at or past the report hour, not only inside it) rather than an exact-hour match.
  Deliberately scoped down from the ADR's own illustrative sample report: per-mission "N requests, M
  renewals" upgrade counts aren't derivable from `machineSegments`' schema (a same-shape renewal
  moves a segment's `plannedEndAt` rather than opening a new one), so the report shows total
  upgraded time and any active upgrade instead of inventing an untracked counter. **Live-verified**
  on the real dev deployment: correct data for two real users, exactly one snapshot/mailbox post
  each despite dozens of ticks (idempotency held), and a genuine (not seeded) flag — a real 24-hour
  upgrade cap exhausted from the ADR-0031 live test above. The admin user's copilot woke on its own,
  read the report, and replied with a substantive, accurate digest referencing both flags. One real
  finding from the same live pass: a second user's copilot marked the report read but never replied
  — its turn was almost certainly cut off by an unrelated control-plane redeploy moments after the
  message arrived, a live hit of the already-documented gap **G-2** (inbox marked-read before the
  agent completes), not a defect in this work.

**Copilot behavior** (`config/teams/copilot.yaml` + four new team skills — `daily-resource-report`,
`disk-pressure`, `atlas-storage`, `vm-upgrade-oversight` — plus extensions to `cost-management`,
`mission-recovery`, and the platform `incident-triage` skill): all wording is a first draft, per
this project's testing approach (prompt and skill content is judged manually, never asserted on).
While extending `cost-management`, found and fixed a real pre-existing inaccuracy: its "Spend stats
fields"/"Cost attribution" sections pointed at `GET /api/missions/stats` and `llmCallLog` — both
unreliable per this same sprint's own finding (`llmCallLog` lacks the fields that route aggregates
on and is pruned to 1 day; tracked separately as issue #53) — corrected to `missionStats`/
`agentTurnStats`, the same collections the new alerts and the report actually read.

**Gaps found and closed along the way, not originally scoped:**
- `GetMissionStatus` was supposed to gain a disk-sample line once the sampler landed (planned at
  step 2.6, explicitly deferred to "once step 5.1 lands") — never actually done. Closed while
  writing the new skills, since their content references checking it.
- `PLATFORM_ADMIN_USER_IDS`/`ATLAS_STORAGE_LIMIT_MB`/`RESOURCE_REPORT_HOUR_UTC` were documented in
  `CLAUDE.md` and read by the code but never wired into `secrets.env.template`/`scripts/bootstrap.sh`
  — a fresh bootstrap would never have set them. Found while setting up the live daily-report test.
- The same throwaway dev mission used for ADR-0031's live test has a genuinely stuck mission-copilot
  (a `RequestResourceUpgrade` retry loop hitting OpenRouter's in-flight-budget error, burning real
  API cost on every resume) — already tracked as issues #55, #56, and #58 (the last one apparently
  filed by a copilot noticing the resulting anomaly flood during this same live-test pass); no new
  issue needed.

**Not yet built**, per the plan: Phase 6's `6.2` copilot content shipped, but the plan's Phase 7
close-out (security/operational-resilience/code-structure review passes, beta-promotion decision)
runs after this history entry.

## Interactive apps (ADR-0037, issue #42) — 2026-11-20 to 2026-11-22

An agent serves a program the operator uses in a browser: a JupyterLab notebook they work on
together (real-time collaboration), a Gradio app, or a small website. The ADR was reviewed by
MAGI DEV's appsec before it was built (approved with conditions, 923464a), then checked by a
spike on a throwaway Fly app, which changed four things: nftables instead of iptables (Fly's
kernel lacks the owner match), Fly SSH kept open, one WebSocket upgrade handler per server, and
an origin per app (a port each on the apps host) after the browser-storage check.

Built in seven slices:
- **(a) The machine firewall** (`scripts/magi-net`, `machine-firewall.ts`): inbound only Fly SSH
  and the monitor port; an app's loopback port only for its owner and the daemon. Closed F-081,
  the private-network exposure the spike confirmed (any machine of the app could reach any
  listener on another).
- **(b) The supervisor** (`app-supervisor.ts`, `app-requests.ts`, `app-store.ts`,
  `app-control.ts`): request files in `shared/apps/requests/`, attributed to the file's owner
  as for jobs (`safe-owned-file.ts`, now shared with jobs and schedules); runs each app as its
  owner through `magi-app`; health checks, three restarts an hour, idle stop after four hours,
  at most three running. Records in the new `missionApps` collection.
- **(c) The monitor hop** (`app-hop.ts`): `/a/<capability>/`, HTTP and WebSocket, with its own
  per-mission apps token and the mission's id; the monitor token does not open it.
- **(d) The apps host** (`packages/control-plane/src/apps-host/`, Fly app `magi-apps-dev`): its
  own site, a port per app (20000–20099, slot from `Fly-Forwarded-Port`), a 60-second
  single-use ticket redeemed into a 12-hour session cookie scoped to the app's path,
  `Clear-Site-Data` on redemption, fetch-metadata and WebSocket `Origin` checks.
- **(e) Opening from the control plane** (`app-open-routes.ts`, `apps-host/open.ts`,
  `apps-host/slots.ts`): owner-checked tickets, the reopen flow for copied links and stale
  addresses, sticky slots on the app's record.
- **(f) The cockpit's Apps tab.**
- **(g) The `serve-app` platform skill.**

On the way: the control plane ran Express 5 in the image while its tests ran Express 4; aligned
(ef8dac8, `tests/express-version.unit.test.ts`).

**Live use (2026-11-21/22)**, on three missions: a website (Houseplant), a Gradio app
(Household Economist), a notebook (météo). The notebook found four problems, each fixed at its
cause: no widget renderer in the image (ipywidgets added); no scientific stack in the image
(added); packages an agent installed under its home folder lost at the next resume, and its
own venv invisible to its apps, which led to **agents' Python environments**: the `python-env`
skill makes `$WORKDIR/.venv` on the volume, layered on the platform's packages; `magi-python3`,
background jobs and the agent's apps all run with it. The fourth was the mission's own code: a
module that sets matplotlib's `Agg` backend on import hides every plot (the skill now says so).

**Verified:** `daemon-apps.integration.test.ts` (a real daemon, no LLM; J-22, A-10,
`app.as-owner`, `app.bounded`), unit tests per module, and live hostile checks recorded in the
ADR: from the browser through the real apps host, and on the machine as the agents' users. One
gap left to the security-testing work: an agent's own server outside the app range is reachable
by its teammates on the same machine.

## Security assurance, and MAGI DEV's reviewers rebuilt — 2026-11-23 to 2026-11-27

**Why.** The security reviews MAGI DEV's agents wrote on 2026-11-22/23 rested mostly on evidence
they had invented, and every mechanical check written into their skills had been skipped. The
[security assurance plan](plans/security-assurance-plan.md) (approved 2026-11-23) turned the
work around: code decides wherever a check can be written, and models answer narrow questions in
small contexts, sampled more than once and challenged by a refuter.

**Steps 1–5 (2026-11-23/24): the gates.** The report gate (`report-gate.py`) rejects any report
citing what does not exist; static scanners (trivy, zizmor, our Semgrep rules with planted
samples) and Dependabot; the four HTTP surfaces as OpenAPI files generated from the code
(`docs/api/`); the attack matrix generated from the catalog, each cell proven able to fail; the
mission image attacked from inside as its agents in CI (the attack sandbox); fast-check property
tests of the parsers and validators; Nuclei against a local stack, nightly. Semgrep also runs on
the changed files before every push. Each is in the register of
[software-factory.md](software-factory.md).

**Step 6 (2026-11-24/25): the review pipeline.**
- **Platform tasks** (`mission.platform-task`): work the platform does on a mission's machine,
  outside any agent; the first kind, `git-mirror`, keeps a read-only reference copy of the
  repository (`/var/lib/magi/reference/<name>`).
- **`Investigate`**: one narrow question to a clean-context sub-agent, answered as JSON matching
  the caller's schema, with the reference copy's commit.
- **`review-pipeline`** (platform skill): items through `Investigate`, two confirmations and a
  refuter for a positive, citations checked against the code, verdicts kept until something they
  depend on changes.
- **`security.read-alerts`**: the repository's open code-scanning and Dependabot alerts, read
  through the control plane, private to the agents a platform admin names.
- **Alert triage** (MAGI DEV team skill): an item per alert and per watched guard.
- **The known-answer benchmark** (`scripts/factory-bench/`, step 6d): six cases with known
  answers; it found four pipeline defects, each fixed with a test.

**Appsec returns (2026-11-26).** Its role prompt keeps only its goals and responsibilities in the
life cycle; procedures moved to skills, and its work to objectives and tasks.
**Tasks became work orders** ([ADR-0038](adr/0038-tasks-as-work-orders.md)): instructions, a
finish line, an optional check script the platform runs as the agent when the task is completed,
and the skills the work must follow, handed over in full when the task starts. Two invariants:
`task.done-checked` and `task.terms-guarded`. The mental-map guidance now treats the map as the
agent's memory.

**What the first live runs found (2026-11-27), each fixed at its cause:**
- A background job's `Research` and `Investigate` calls escaped the call log, the agent's cost
  and the mission cap: the job's meter dropped events that named no model (**F-084**). The meter
  now requires the loop model.
- A run killed at the job's 30-minute limit lost everything it had found: `review.py` saved only
  at the end. Each verdict is now saved as it is reached.
- **Sub-agents are bounded and recorded** ([ADR-0039](adr/0039-sub-agent-budgets-and-records.md)):
  a time, turn and money budget, ending in a last step with no tools in which the sub-agent
  answers from what it has and says what it did not finish (`incomplete`); `SubAgentHooks`
  (store each step, meter, gate, price) are required, so a caller that forgets one does not
  compile; a job's sub-agent steps are stored in `conversationMessages` at turn 0 with the job's
  id.
- **Work queues** ([ADR-0040](adr/0040-work-queues.md), `work_queue.py`): the backlog is
  worked in priority order (severity, a bonus for files on a trust boundary, watched guards
  first), within a daily and a per-item budget in dollars; the agent steers with a reason; each
  run reports how far behind it is; the job mails the agent only when there is work. Alert
  triage runs hourly.

**Catalog.** Journey A-11 became "Work through a backlog of items within a budget"; the new
entity `work-item`; enforcement recorded for `turn.persisted-per-step`, `llm-call.recorded` and
`llm-call.cost-counted`; new invariants `turn.sub-agent-bounded`, `platform.config-in-view` and
`platform.spend-in-view` (the last two not yet enforced: the queue's budgets and spend are not in
the cockpit). The baseline test now also reads the Python tests' docstrings.

**Measured on the first budgeted run (2026-11-27, `glm-5.2`):** 15 investigations for $0.98,
about $0.065 each; four ran out of turns, two of them trying to run the test suite on the
read-only copy.

**Pinned agent uids (ADR-0041, F-085), 2026-11-27.** On `magi-dev-1`, `documenter` and `qa-lead`
had swapped uids between two boots: agent users are recreated on every boot with `useradd`'s next
free uid, and a change in roster order handed each the other's files and workdir grants. Each
agent user's uid is now pinned in `$AGENT_WORKDIR/.agent-uids.json` (`daemon-boot/uid-map.ts`),
written before any user is created; `magi-create-user` takes the uid; a user that exists under
another uid stops the boot; provisioning removes stale grants from each private workdir. The
first test run caught a bug in the draft: a pinned image user (`mission-copilot`, 60011) pushed
new agents past the range. The working agreements gained rule 11: a platform fault is reported
at once, never worked around in silence (the documenter had moved its reports to a new folder
and told no one). Also: the alert-triage producer waits for the reference copy after a restart.

**The sponsor's daily brief, 2026-11-27.** One message a day in the cockpit inbox at 18:00 New
York time, built by code (skill `daily-brief`, a job of the mission copilot scheduled at 22:00 and
23:00 UTC; the script sends at the first run at or after 18:00 local and once per local day): new
register entries, blocking code-review findings and wrong documentation statements, fixes verified
since the last brief, and the backlog by priority with the oldest's age. Each triage run now
publishes counts only to `shared/status/alert-triage.json` (`publish_status.py`), including the
findings whose item id the register does not yet name, and the pipeline's backlog gives each
band's oldest item (`oldestByBand`). The code-review and doc-consistency skills require a
`**Findings:**` line in each report so code can read it. Design notes:
`docs/plans/software-factory-requirements.md`, "The sponsor's daily brief".

**The second opinion moved to the negatives, 2026-11-28 (ADR-0040, amended).** The review
pipeline no longer confirms a positive answer twice or puts it to a refuter: a positive whose
citations code accepts goes to the owning agent as a lead, since the agent reads every lead and
Claude Code reads it again. Instead, a share of the negative answers (`--recheck-negatives`, 0 to
100 percent, chosen by a hash of the item and the commit) and every one in the listed bands
(`--recheck-bands`) is investigated a second time, shown the first answer and told to look for
what it missed (the kind's `recheck_skill`); one that finds a problem with accepted citations is
`disputed`, a lead with both answers. Each run reports the re-checks and the false-negative rate.
"Could not establish" is now `unresolved` (asked once more, then set aside), no longer counted as
a negative. Why: over appsec's first 28 runs the confirmations disagreed once, no lead reached
the agent, the refuter never ran, and 51 negatives were never re-examined. Kinds refuse unknown
fields, so a descriptor still carrying `mode` or `refuter_skill` fails loudly. Plan for the code
reviewer built on this: `docs/plans/code-review-pipeline.md`.

**One findings register for every reviewer, 2026-11-28.** Appsec's single `register.md` becomes a
folder, `shared/reports/register/`, with one file per finding named by its id: `MD-` security,
`CR-` code, `DC-` documentation, `QA-` journeys. Each reviewer writes only its own prefix, so
concurrent turns never overwrite each other's entries, and code-review and documentation findings
gain the status and resolution record they lacked. Entries add Owner, Area and Route; dismissed
leads go to a per-owner `dismissed-<agent>.md`. The report gate now checks register entries as
well as reports; a rejection still uncorrected a day later, or rejected twice, is reported to the
mission copilot (so a paused author's rejections no longer sit unread); when a rejected document
passes, the finding ids it dropped are recorded as withdrawn, in the ledger and the daily brief.
The brief reads the folder, groups open findings by area and severity, and lists both. The gate
gained its first tests.

**The re-check checks the first answer's reasons, 2026-11-29.** On the first night, four of five
re-checks ran out of turns: the instruction ("assume it missed something, look where a miss is
easiest") sent each investigator to trace every caller and runtime behaviour, the broad question
the pipeline exists to avoid. `recheck.md` now has it list the earlier answer's reasons (a guard, a
set of callers, a trusted input, a development-only package), check each against the code it
cites, and stop. A re-check that cannot establish an answer is recorded as `unresolved`, not as
agreeing, so the false-negative rate counts only re-checks that finished. The re-check's wording
no longer enters a kind's version: changing it does not make every stored verdict due again.

**Smaller conversation records, and a memory search that finds things, 2026-11-29.** A review of
the MongoDB bill found that 88% of a stored assistant message was a full copy of the agent's
mental map (`mentalMapHtml`), repeated on every message: about 650 MB of the 1 GB
`conversationMessages` collection. A message now carries the map only when it differs from the
last stored copy (`takeChangedMentalMap`); a call's map is the nearest copy at or before it, and
every reader already took the latest. The same review found that `AnalyzeMemories` had never
found anything: 58 of 58 calls since June, because the whole query was matched as one literal
phrase while agents pass a handful of keywords; `SearchMissionHistory` failed the same way on 31
of its last 40 calls. Both now search through one function, `searchHistory`: each word matched on
its own, messages with all of them first, then those with most of them, with the count shown
(`memory-search.ts`). The query is capped at 200 characters and 8 words, which closes F-022.
Tests: `mental-map-storage.unit.test.ts`, `memory-search.unit.test.ts`, and
`analyze-memories.integration.test.ts`, which runs the agents' kind of query against MongoDB.

**Dev's database moved to Atlas Flex, 2026-11-30.** The M10 (billed about $70 for November) was
replaced by a Flex cluster ($8 base, capped at $30): change streams with MAGI's three pipelines
and the storage monitor's commands were checked on it first, a rehearsal copy matched in every
collection, and the cutover copied 194,144 documents in about 17 minutes
([runbook and outcome](plans/atlas-flex-migration.md)). Point-in-time restore is given up for one
snapshot a day. The move showed that a mission machine's secrets come from two places, the
machine config and the missions app's own secrets, and that the app secret wins; the deployment
guide said the opposite and is corrected. Two missions needed repairs found on the way, each now
a fix: `volumeExists` and `listVolumes` treated a volume Fly is destroying (`pending_destroy`,
still answered with 200) as live, so a drifted record let a resume delete `household-economist`'s
healthy machine, and the repair action would have refused as ambiguous; and the uid seed of
ADR-0041 counted only the top of each agent's workdir, where a few files written under a drifted
uid made two of `meteo-textbook`'s agents claim one uid; it now counts four levels down (at most
5,000 entries per agent).

**A suspend holds (ADR-0042), 2026-11-30.** The sponsor changed the requirement that a scheduled
job wakes a suspended mission: it left no way to stop a mission for long. A suspended mission now
stays stopped until resumed: the scheduler does not claim its due entries (nor a mission being
resumed), `wakeTracked` refuses it, and at the resume each schedule that fell due runs once and the
resume says what fell due (`heldSchedules`). The daemon's six-hour limit on a late job fire now
counts from the scheduler's stamp, since held work is stamped only at the resume; counted from the
due time it would have skipped every held job. Catalog: invariant `mission.suspend-holds`, the
`suspended` state reworded, the `suspended → running` "a schedule falls due" transition removed,
`mission.wake` never starts a suspended mission. Automatic sleep for idle missions is on the
roadmap.
