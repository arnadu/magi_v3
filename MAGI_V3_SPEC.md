# MAGI V3 — Technical Specification

## 1. Overview

MAGI V3 is an autonomous multi-agent system where teams of AI agents run long-horizon missions. Agents write and run code, browse the web, process data, communicate with teammates, and publish work products.

The architecture makes three advances over MAGI V2:
1. **Workspace persistence and isolation** — agents run with OS-level identity (Linux users, ACL-governed dirs); private and shared workspaces survive across sessions on persistent Fly.io volumes.
2. **Sandboxed tool execution** — all shell tools are dispatched via `sudo -u <linuxUser>` subprocesses with no secrets in the child environment; application-layer ACL validation runs before OS enforcement.
3. **Scalable multi-agent orchestration** — teams of agents coordinate via a structured mailbox; the daemon sleeps on a MongoDB Change Stream and wakes only when mail arrives or a scheduled trigger fires; each production mission runs as an isolated Fly.io machine.

---

## 2. System Architecture

### Production runtime

```
                      Developer / Operator
                            (browser)
                                │ HTTPS
                                ▼
        ┌───────────────────────────────────────────────────┐
        │  Control Plane   magi-control-{name}.fly.dev       │
        │  (always-on Fly.io machine)                        │
        │                                                    │
        │   Mission API          Fly Machines client         │
        │   (CRUD + lifecycle)   (provision/suspend/resume)  │
        │                                                    │
        │   Cron scheduler       HTTP reverse proxy          │
        │   (scheduled_messages  + Single-page UI            │
        │    delivery)                                       │
        └──────────────────────────┬─────────────────────────┘
                                   │  Fly private WireGuard
                                   │  http://[privateIp]:4000
                                   ▼
        ┌───────────────────────────────────────────────────┐
        │  Execution Plane   magi-missions-* app             │
        │  (on-demand Fly.io machine, one per active mission)│
        │                                                    │
        │   Daemon                                           │
        │   ├── Monitor server :4000  (SSE dashboard)        │
        │   ├── Tool API server :4001 (background jobs)      │
        │   └── Orchestration loop (Change Stream wake-up)   │
        │                                                    │
        │   Agent pool (sudo-isolated subprocesses)          │
        │   magi-w1 │ magi-w2 │ … │ magi-w5                 │
        │   (no secrets in child env; ACL-enforced dirs)     │
        │                                                    │
        │   Workspace /missions/{id}/  (Fly Volume, 10 GB)   │
        │   ├── shared/  (git repo, skills, research, jobs)  │
        │   └── home/{user}/missions/{id}/  (per-agent)      │
        └──────────┬────────────────────────────────────────┘
                   │  outbound only
        ┌──────────┼──────────┬──────────────┐
        ▼          ▼          ▼              ▼
    MongoDB    Anthropic   Brave         FRED / FMP /
    Atlas      API         Search API    NewsAPI / etc.
```

### CI/CD pipeline

```
  Developer
      │
      │  git push origin main
      ▼
  GitHub (arnadu/magi_v3)
      │
      ├── packages/agent-runtime-worker/**  ──▶  build-execution-image.yml
      │   packages/agent-config/**               │  docker build
      │   packages/skills/**                     │  docker push
      │   config/**                              ▼
      │                              registry.fly.io/magi-missions-dev:latest
      │                              (pulled by new Execution Plane machines)
      │
      ├── packages/control-plane/**   ──▶  deploy-control-plane.yml
      │   packages/agent-runtime-worker/**       │  flyctl deploy
      │   packages/agent-config/**               ▼
      │   packages/cockpit/**         magi-control-dev.fly.dev
      │   config/**                   (rolling restart)
      │   (+ root package files — see quality.yml for the full filter)
      │
      └── (both triggers require all gates to pass: lint, typecheck, tests,
          SAST, dep audit, secret scan)
```

For local development setup and environment variables, see [USER_GUIDE.md](USER_GUIDE.md).

### Packages

| Package | Role |
|---------|------|
| `packages/control-plane/` | Express API, Fly Machines client, cron scheduler, HTTP reverse proxy, single-page UI |
| `packages/agent-runtime-worker/` | Daemon, orchestration loop, agent runner, monitor server (:4000), tool API server (:4001) |
| `packages/agent-config/` | Zod schema for team YAML; `loadTeamConfig()`, `parseTeamConfig()` |
| `packages/skills/` | Platform skills — every directory with a `SKILL.md` ships to every mission (`_platform/`); the cockpit's toggle list comes from the same directory via `GET /api/catalog`. Domain playbooks belong in a template's own `skills/` (e.g. `market-analysis-framework` under `config/teams/gold-digest/`) |

### Technology Stack

| Component | Technology |
|-----------|-----------|
| Language | TypeScript throughout |
| Linter / formatter | Biome |
| LLM provider | `@mariozechner/pi-ai` (alias of `@earendil-works/pi-ai` 1.x) — `piModels.completeSimple()`, over Anthropic and OpenRouter |
| State store | MongoDB (conversations, mailbox, llmCallLog, scheduled_messages, agentTurnStats, missionStats) |
| Process supervision | pm2 (local dev); node-cron (scheduling) |
| Browser automation | Playwright + Stagehand |
| Cloud | Fly.io (control plane always-on; execution plane on-demand machines) |
| Container isolation | Docker + Linux ACLs (`setfacl`) + sudo subprocess isolation |
| Filesystem permissions | Linux ACLs (`setfacl`) |

---

## 3. Agent Loop Architecture

### Execution model

```
runOrchestrationLoop()           ← TypeScript scheduler, no LLM calls
  │
  │  sleep on MongoDB Change Stream
  │  (mailbox or scheduled_messages collection)
  │
  │  on wake: for each agent with unread mail
  │           in supervisor-depth order (supervisors run before reports)
  │
  └─▶  runAgent(agentId, inboxMessages)
         │
         ├── load conversation history from MongoDB
         ├── run reflection if prior session was large
         │   (compacts history → cumulative summary → updated Mental Map)
         │
         └─▶  runInnerLoop()     ← LLM → tool → LLM until no tool calls
                │
                ├── build system prompt (role + Mental Map + skills)
                ├── LLM call (Claude via completeSimple)
                ├── execute tool calls (isolated subprocesses)
                ├── repeat
                └── terminate when LLM returns no tool_use blocks
```

**Cycle boundary:** the cycle ends when no agent has unread mail. The daemon then blocks on `collection.watch()` (Change Stream) and uses zero CPU until the next message arrives.

**Scheduling:** the control plane's `node-cron` heartbeat (runs every minute) queries `scheduled_messages` for documents whose `deliverAt ≤ now` and inserts them into `mailbox`, which fires the Change Stream and wakes the daemon.

**Session boundary:** each wakeup of an agent is one *session*. At the start of the next session, the prior session's raw messages are compacted into a cumulative narrative summary (see §4 — reflection). The agent always starts a new session with: system prompt (role + updated Mental Map + skills) → summary of prior sessions → new inbox messages.

### Tool execution isolation

All shell tools (`Bash`, `WriteFile`, `EditFile`) are dispatched via:
```
sudo -u <linuxUser> node dist/tool-executor.js
```
The child process receives only `PATH` and `HOME` — no `ANTHROPIC_API_KEY`, `MONGODB_URI`, or other secrets. Application-layer `checkPath` validation runs first; OS-level ACL enforcement runs in the child. Background job scripts (`magi-job`) similarly receive only the data API keys explicitly listed in `DATA_KEY_NAMES`.

### Termination

An agent turn terminates when `runInnerLoop` returns — i.e., when the LLM response contains no `tool_use` blocks. The agent is expected to call `PostMessage` before finishing if it has results to deliver. The orchestration loop then checks whether any other agent now has unread mail (from those messages) and runs them if so.

---

## 4. Mental Map

### Concept

The Mental Map is the agent's persistent working memory and planning document. It is:
- **Self-authored** — the agent writes it in whatever structure serves its role
- **Persistent** — stored in MongoDB, survives the stateless worker pattern
- **Injected as context** — included in every system prompt so the agent always has access to its current state
- **Observable** — rendered in the Mission Inbox UI so operators can see what the agent is thinking

The Mental Map is the agent's scratchpad and plan, not its deliverable. Deliverables are files in the shared mission folder (committed by the daemon at the end of each turn); fetched and uploaded documents become artifacts under `shared/artifacts/`.

### Document structure

The Mental Map is HTML in two layers. Sections, their headings and the line saying what belongs
in each carry no `id`, so the agent's tools cannot erase them and the designed structure persists.
The content inside carries the ids: a `<p id>` for a single current value, a list with an id
whose entries each have their own id, so an edit touches only what changed. The agent authors
prose content freely; machine-readable metadata is carried in `data-*` attributes on task items.

```html
<section>
  <h2>Mission context</h2>
  <p>Role, mandate, supervisor, where the work lives (fixed)</p>
  <p id="current-phase"><!-- the agent's understanding of the current phase --></p>
</section>

<section>
  <h2>Tasks</h2>
  <ol id="tasks">
    <li id="task-{id}"
        class="pending|in-progress|done|blocked"
        data-priority="{0-100}"
        data-deadline="{ISO timestamp or empty}"
        data-source="{message_id|schedule|self}">
      <!-- free-form prose: what the task is, why it matters, what context is needed -->
    </li>
  </ol>
</section>

<section>
  <h2>Working notes</h2>
  <div id="working-notes"><!-- research findings, observations, decisions, constraints --></div>
</section>

<section>
  <h2>Waiting for</h2>
  <ul id="waiting-for"><!-- teammate responses, human approvals, running programs --></ul>
</section>
```

No element that contains a heading carries an `id` (a unit test checks the shipped templates and
the mission copilot's own map).

The `data-priority` attribute (0–100 continuous scale) is set by the agent during planning. Tasks are surfaced in order of priority in the system prompt.

### Mental-map tools

Targeted by element `id` for surgical updates rather than rewriting the whole document
(adapted from MAG_v2's `Editor` tool; `mental-map.ts`):

```typescript
mental_map_update({ target_id: "tasks", mode: "replace" | "append", content: "<li ...>...</li>" })
mental_map_add({ new_id: "task-42", parent_id: "tasks", content: "<li ...>...</li>" })
mental_map_remove({ target_id: "task-17" })
```

Agents use them to add tasks from inbound messages, reprioritize, mark tasks done, record findings
and keep working notes. Daemon-managed regions (`data-managed`, e.g. `#my-objectives`) are synced
from their real source at turn start and cannot be removed by an edit. `#my-objectives` shows the
agent's owned objectives with their descriptions, its KPIs, and its open tasks with their work
orders (instructions, finish line, check, required skills; ADR-0038). Every agent's system prompt
also says what the map is for: its memory across sessions, kept short, with pointers rather than
copies and facts apart from assessments (`prompts/mental-map-pointer.md`).

An agent's config can also declare `managedRegions`: up to four regions the daemon fills, before
each turn, from a file in the mission's shared folder (`{ key, file, title?, maxBytes?,
staleAfterHours? }`). The file is read inside the shared folder without following a symlink,
capped at `maxBytes` (default 8,000, at most 20,000), HTML-escaped and shown with its age, labelled
as data generated by a job, not instructions; past `staleAfterHours` (default 48) it is marked
stale. A missing file shows "Nothing yet". Software Factory uses this to put the trace's to-do list in
each reviewer's view (`mental-map-regions.ts`). The region is part of the map, so it is saved with
every assistant message: keep `maxBytes` small.

### Persistence

The current Mental Map travels with the conversation: each assistant message saved to
`conversationMessages` carries a `mentalMapHtml` snapshot, and a session starts from the most recently
saved one (`LATEST_MENTAL_MAP_SORT`, by `savedAt` — never by turn number) or the agent's
`initialMentalMap` on its first wakeup. A new turn takes the number after the highest the agent ever
used, compacted documents included, so the counter never goes back (#102). The tools patch the in-memory copy for
the rest of the turn. No other state survives between sessions.

**Unfinished turns (ADR-0047).** A turn cut short by a crash, a deploy, a suspend, an error or a
model error is continued from what is stored, never waited for in memory:

- the dispatcher writes the turn record (`agentTurnStats`), naming the mail it consumes, in the
  same transaction that marks that mail read (`turn-records.ts` `dispatch`);
- a turn ends `complete`, `failed` (a limit, the wall clock, an operator stop) or `interrupted`
  (a shutdown, a crash found at the next start, a thrown error, a model error, an unreadable
  history), with `endedBy` saying which;
- an interrupted turn is continued before the agent's new mail: at the next start, at the next
  dispatch pass, or when a model error's cooldown ends. One transaction closes the old turn
  `continued` and starts the new one with the same mail; its task is a platform note
  (`prompts/continuation.md`) saying why the turn stopped (for a model error: its kind, the model
  and the provider's message) and what was in progress, with the mail again if it is no longer
  in the live history;
- a sub-agent (Investigate, Research, the image agent) cut off with its turn is continued from
  its own stored steps, with the same arguments and what remains of its budgets, before the
  agent's first call; a background job's sub-agent call may be named (`X-Magi-Call-Id`,
  `magi_tool` `call_id=`), so a restarted job continues it, or gets its answer at no cost;
- a turn interrupted a third time is closed `failed` and the operator is alerted;
- the control copilot's turns use the same records and the same choice of the next turn;
- the turn record is updated field by field as each step happens, and its cost is added to
  `missionStats` once, in the transaction that closes it. Turns recorded before this keep the
  status `aborted`, never continued.

Holds (a turn or job stopped by a money limit, and resumed when it lifts) are decided (ADR-0046,
branch 2b), not built.

---

## 5. Prompt Construction

### Session prompt structure

Each agent session (`runInnerLoop`) is built from a single system message followed by the conversation:

```
[System message]
  {agent.systemPrompt}          ← full role description from team YAML (includes {{mentalMap}} substituted with current HTML)
  {current-time block}          ← UTC/Unix/day-of-week (+ local time if mission.timezone is set), rounded to 5 min
  {skills block}                ← skill instructions discovered from sharedDir

[User message: prior session summary]   ← only present if prior sessions exist and were reflected
  Sessions 1..N-1: {cumulative narrative summary written by reflection}

[User message: inbox]
  {one section per new mailbox message, with sender and body — machine alerts from
   system/scheduler repeated under one subject show only the 3 most recent, the rest
   summarised in one line}
```

The agent then runs `runInnerLoop`, making LLM calls and tool calls until the LLM response
contains no `tool_use` blocks. There is no separate "outer loop" or "planning LLM" — the single
LLM call sequence handles planning, tool execution, and message sending in one uninterrupted loop.

### Context rules

1. **Mental Map is always in full.** It is injected into the system prompt via `{{mentalMap}}` substitution — never truncated. It is the agent's persistent working memory.
2. **Message history is this agent's turns only.** Prior LLM calls, tool calls, and tool results for this agent within the current session. Cross-agent messages enter only via the inbox user message.
3. **Session boundary compaction.** At the start of a new session, `reflect()` is called if the prior session was large (peak input tokens ≥ 120k). Reflection writes a cumulative summary as a `SummaryMessage` and marks the prior session's raw messages as `compacted: true`. The LLM then sees the summary in place of the raw history. `convertToLlm` also calls `pruneEphemeralResults(out, 2)` so cross-session history is lean before the inner loop starts.
4. **In-session ephemeral pruning.** After each LLM call, if `usage.input + usage.cacheRead > 100,000` tokens (50% of the 200k window), `pruneEphemeralResults(messages, 2)` stubs the `content` of all ephemeral tool results (Bash, SearchWeb, FetchUrl, BrowseWeb, InspectImage, and the copilot diagnostics tools — see `EPHEMERAL_TOOLS` in `context-utils.ts`) from every round except the two most recent, and strips `thinking` blocks from all but the most recent assistant message. MongoDB retains full content; agents can recover pruned results on demand via `AnalyzeMemories`.
5. **Skills block.** Appended to the system prompt by `formatSkillsBlock()`. Contains the content of each `SKILL.md` discovered in `sharedDir/skills/` (platform, team, and mission tiers).
6. **Current-time block.** Built by `buildTimeBlock()` (prompt.ts) and appended to every system prompt: UTC time (ISO-8601, minute precision) + day of week, Unix epoch, and — if `mission.timezone` is set in team YAML (an IANA name, e.g. `America/New_York`) — a local-time line. Rounded to the nearest 5 minutes, deliberately: the whole system prompt is sent as one cache_control block (pi-ai's Anthropic provider), and `buildSystemPrompt()` is rebuilt fresh before every LLM call in the inner loop (turn start *and* after every tool-call round), so a to-the-second timestamp would invalidate the cache on every call. 5-minute buckets keep the block genuinely current while typically staying stable across a turn's own tool-call iterations. Deliberately minimal — no derived signals like mission elapsed-time or market-hours status; a team whose domain needs that (e.g. equity research reasoning about NYSE hours) computes it from local time within its own `systemPrompt`, not the platform.

### Platform prompts

A team's agent prompts come from its config YAML. The text the platform itself sends to a model —
the mission copilot's system prompt and starting mental map, the Research sub-agent, reflection,
BrowseWeb's browser agent, the image description/OCR prompts, and the rendering note and
mental-map pointer appended to every agent's system prompt — lives as files in
`packages/agent-runtime-worker/prompts/`, loaded by `loadPrompt()` (`src/prompts.ts`). `{{name}}`
placeholders are filled in one pass by the caller; ones it does not pass (`{{mentalMap}}`,
`{{sharedDir}}`, `{{workdir}}`) are left for `buildSystemPrompt` to fill per session. Both Docker
images ship the folder, and the mission copilot can read it under `/opt/magi-src/`.

### Extended thinking

`CLAUDE_SONNET` runs with extended thinking enabled (`reasoning: "medium"`). Thinking blocks are visible in the LLM response but stripped from all but the most recent assistant message by `pruneEphemeralResults` before the next LLM call. `CLAUDE_HAIKU` (vision model) has thinking disabled — it is used for fast, cheap captioning where extended reasoning would be wasteful. OpenRouter models are silently skipped if `model.reasoning === false`.

### Image handling — description-first

Images fetched via `FetchUrl` or `BrowseWeb` are processed description-first:
1. **On fetch**: a vision LLM call (`VISION_MODEL`, default: `mistralai/ministral-14b-2512`) generates a short description and stores it in the artifact's `meta.json`.
2. **In conversation history**: images appear as text descriptions — no raw image bytes in history.
3. **On-demand analysis**: the agent calls `InspectImage(path, prompt?)` for detailed analysis of a specific image within its workdir.

Token economy: ~80% reduction versus sending all images in every LLM call.

---

## 6. Tool System

### Tool definition pattern

All tools follow pi-agent-core's `AgentTool<Schema>` interface:

```typescript
interface AgentTool<TSchema extends TSchema> {
  name: string
  description: string
  inputSchema: TSchema                    // TypeBox schema — validated before execute()
  execute(
    toolCallId: string,
    args: Static<TSchema>,
    signal?: AbortSignal,
    onPartialResult?: (partial: AgentToolResult) => void   // streaming progress
  ): Promise<AgentToolResult>
}
```

Before `execute()`, the arguments are checked against the schema (`tool-args.ts`), for an
agent's call and a background job's Tool API call alike. Unambiguous forms are converted first:
`"5"` for a number, a single value where a list is expected, and a list or object sent as a JSON
string (`'["user"]'`). A call that still doesn't match gets an error result naming the field. When
one tool fails the same way three times in a row, the loop appends a note to the result asking the
model to re-read the error rather than trust an earlier explanation of it; in a mission it also
records a soft `tool-repeated-failure` anomaly (`repeated-tool-failure.ts`).

Tools are instantiated with factory functions that receive `AclPolicy` hooks for path enforcement:

```typescript
const bashTool = createBashTool(workdir, aclPolicy);
// AclPolicy.checkPath() runs before every file operation inside the subprocess
```

### Tool library — two tiers

Tools are organised into two tiers:

```
Tier A — Standard tools (agent-runtime-worker)     selectable per-agent via disabledTools[]
├── Always on:  Bash, WriteFile, EditFile
│               PostMessage, ListMessages, ReadMessage, ListTeam, mental_map_*
│               FetchUrl, AnalyzeMemories
├── Optional:   Research, InspectImage, BrowseWeb, SearchWeb
└── Conditional: SearchWeb (needs BRAVE_SEARCH_API_KEY), BrowseWeb (needs Chromium)

Tier B — Elevated tools (control-plane, copilot only)   injected via additionalTools
└── ListMissions, GetMissionStatus, ReadMissionMailbox, ReadMentalMap, ReadMissionLog, ReadMissionFile,
    ListSchedule, ListTemplates, GetTemplate, ProposeAction
```

`runAgent` builds the full Tier A list, filters it by `agent.disabledTools`, then appends
`AgentRunContext.additionalTools` (Tier B). Tier B tools are never filtered by `disabledTools`.

### Tier A tool inventory

Every tool name is case-sensitive and can appear in `disabledTools` in the agent YAML.

| Tool name | Category | Notes | Conditional on |
|-----------|----------|-------|----------------|
| `Bash` | Shell | Command execution via `sudo -u <linuxUser>`; `AclPolicy.checkPath` validates paths | — |
| `WriteFile` | Shell | Full file write; path validated before subprocess spawn | — |
| `EditFile` | Shell | Surgical `old_string → new_string` replacement | — |
| `PostMessage` | Coordination | Send a message to one or more agents, to `"user"`, or to `"developer"` in a mission with `mission.developerMailbox` (the party outside the mission who builds the platform; it reads and answers through the control plane's admin routes) | — |
| `ListMessages` | Coordination | List inbox headers | — |
| `ReadMessage` | Coordination | Read a message body and mark as read | — |
| `ListTeam` | Coordination | List all agents: id, name, role, supervisor | — |
| `mental_map_update` / `mental_map_add` / `mental_map_remove` | Coordination | Surgical HTML patch of the agent's Mental Map by element ID | — |
| `FetchUrl` | Web/data | HTTP GET → HTML (Readability) or PDF; auto-describes images via vision LLM | — |
| `InspectImage` | Web/data | On-demand detailed analysis of an image in workdir via vision LLM | — |
| `SearchWeb` | Web/data | Brave Search API → ranked result list | `BRAVE_SEARCH_API_KEY` |
| `BrowseWeb` | Web/data | Stagehand/Playwright JS-rendered browsing; SSRF blocked | Chromium present |
| `Research` | Agentic | Nested `runInnerLoop` in isolated context; writes results to `sharedDir/research/`. 10 turns and 6 minutes, then a last step without tools in which it writes its finding from what it has and says what it could not find (ADR-0039) | — |
| `Investigate` | Agentic | One question about a codebase, put to a nested `runInnerLoop` with a clean context: the agent's own shell, a skill file, a briefing, and a JSON Schema the answer must match (one repair turn, then an error). Reads a reference copy kept by a platform task and returns its commit with the answer. Its turns, 5 minutes and money (`max_usd`, default $0.50) end in a last step without tools; an answer given there is marked `incomplete`, with what it did not finish (ADR-0039); every result carries its `cost_usd`. Also on the Tool API (`investigate`) for review pipelines run as jobs | — |
| `CreateImage` | Agentic | Image sub-agent (ADR-0035): picks a menu model, generates, critiques and refines within a budget; writes candidates, `manifest.json` and `contact-sheet.html` to `sharedDir/images/<job-id>/` | `OPENROUTER_API_KEY` |
| `AnalyzeMemories` | Memory | Searches the agent's full conversation history (incl. compacted/pruned turns) in MongoDB for a few keywords, each matched on its own: messages with all of them first, then those with most of them; recovers stubbed tool outputs | — |
| `AddTask` / `UpdateTask` | Objectives | Create or update a task in the mission's objectives store (ADR-0019); updates are limited to the task's assignee, creator, objective owner, or the operator/mission copilot. A task may be a work order (ADR-0038): `instructions`, `doneWhen`, a `check` script and required `skills`. Starting it returns the skills' text; completing it runs its check as the caller, or needs a note meeting `doneWhen`; its terms are changed only by whoever assigned it | — |
| `RecordKpi` | Objectives | Record a value for a KPI the agent owns | — |
| `Allocate` | Objectives | Explicit cost-allocation timesheet across tasks/objectives, used only when the mental map flags unattributed cost | — |

### Per-agent tool configuration

Agents opt out of specific Tier A tools via `disabledTools` in the team YAML — the same
pattern as `disabledSkills`:

```yaml
agents:
  - id: report-writer
    disabledTools:
      - Research     # writer agent doesn't need the expensive nested research loop
      - BrowseWeb    # no browser needed for formatting/writing tasks
```

Tool names must match the table above exactly (case-sensitive). Omitting `disabledTools`
gives the agent the full Tier A set (minus tools blocked by missing env/Chromium).

### Per-agent limits (Sprint 24)

Agents carry an optional `limits` block evaluated against the `StatsCollector`'s in-memory
turn/lifetime accumulators (no DB query in the hot path). Two severities:

- **Hard** (`max*`) — **opt-in, no default**. A breach throws out of the inner-loop hook and
  aborts the turn immediately (recorded as `status: 'aborted'`); useful work already done in
  the turn is preserved. Never applied unless explicitly configured, so an existing mission's
  legitimate long turn is never cut off by surprise.
- **Soft** (`warn*`) — **advisory, defaulted**. A breach is recorded as a soft `limit-breach`
  anomaly and pushed to the monitor dashboard (deduped per rule per turn) without interrupting the
  turn; the copilot sees it in its next soft-anomaly digest (below).
  Conservative built-in defaults (`warnLlmCallsPerTurn: 40`, `warnPeakContextTokens: 100000`,
  `warnToolErrorsPerTurn: 8`, `warnConsecutiveZeroOutputTurns: 3`) fire only on genuinely
  anomalous turns; set a field to `0` to disable that default.

```yaml
agents:
  - id: records-officer
    limits:
      maxLlmCallsPerTurn: 60       # hard: abort a runaway turn
      maxCostPerTurnUsd: 0.80      # hard: per-turn cost cap
      maxLifetimeCostUsd: 25       # hard: per-agent lifetime cost cap over its turns, jobs and their sub-agents (trips mid-turn; over it, no turn or job starts and its jobs' model calls are refused)
      warnLlmCallsPerTurn: 25      # soft: override the default (40) warning threshold
```

Hard limits complement the mission cost cap. The per-turn caps (`maxLlmCallsPerTurn`,
`maxCostPerTurnUsd`) end a single runaway turn. The per-agent lifetime cap (`maxLifetimeCostUsd`)
stops everything charged to the agent while it is over (`agent-spend-limit.ts`): the dispatcher
starts no turn for it, the job runner leaves its jobs queued (they start once the cap is raised),
and the Tool API refuses its jobs' model calls. The mission cap pauses the whole mission. Reaching it blocks the next dispatch (`waitForBudget`),
and every running turn and Research sub-loop waits before its next LLM call (`beforeLlmCall`)
until the cap is raised. Background jobs' LLM calls through the Tool API are charged to their
agent and refused while paused (see `docs/spend-limits.md`). The copilot assesses soft alerts and
decides whether to intervene.

**Decided, not yet built (ADR-0046 as amended, ADR-0047).** Every model call goes through one gate,
which checks every limit against the totals in `spendTotals` (the only place money is kept) before
the call. A money limit reached opens one hold per limit (`holds`), told to the operator once; the
refused call is not made, the turn stops as `held` and is continued from stored state when the
limit is raised; a background job stops as `held` and is restarted; the control copilot is held
the same way. The in-memory accumulators, `waitForBudget` and `budgetPaused` described above are
replaced.

The mission-wide cap can also be set as `mission.maxCostUsd` in team config, which takes
precedence over the `MAX_COST_USD` env var and — unlike the env var, re-derived fresh from the
execution-plane machine's env at every boot — survives a suspend/resume cycle. The mission
copilot's own limits live in a separate top-level `missionCopilotLimits` field (same shape as any
agent's `limits`), since the copilot is daemon-injected and has no `agents[]` entry to carry a
`limits` key. The cockpit's **Limits** tab reads and edits all of this — mission cap, every
agent's hard/soft limits (including the copilot's) against live consumption — via
`GET`/`PATCH /api/missions/:id/limits*` on the control plane; edits to per-agent limits (like any
team-config change) apply on the mission's next resume, not immediately, while a mission-cap edit
also applies live via the running mission's `/set-budget`.

### Tier B elevated tools (copilot only)

Tier B tools require infrastructure only available in the control plane (MongoDB `db` handle,
Fly Machines API, SSE push channel). They are constructed by `copilot-daemon.ts` and injected
into `AgentRunContext.additionalTools`. They are never available to execution-plane agents and
cannot be disabled via `disabledTools`. (The mission-copilot has its own Tier B set on the
execution plane — see below.)

| Tool name | Purpose |
|-----------|---------|
| `ListMissions` | List all missions with their current status. |
| `GetMissionStatus` | Get full status of a mission including live Fly machine state. |
| `ReadMissionMailbox` | Read recent messages from any mission's mailbox. |
| `ReadMentalMap` | Read an agent's current mental map (its durable HTML memory) — the map save_session_config's mentalMaps would replace. Read it before proposing an edit, and send back the whole map with only your section changed. |
| `ReadMissionLog` | Read the daemon log for a running mission from its monitor server. |
| `ReadMissionFile` | Browse or read files in a mission's sharedDir or an agent's workdir. |
| `ReviewObjectives` | Read a mission's objective tree with current task status, KPI values, and budget-vs-spend. |
| `AssessKpi` | Record a value for a KPI you assess (a copilot-assessment KPI). |
| `SaveObjectiveTree` | Replace a mission's objective tree (definitions + KPI definitions — not task/KPI status, which agents update themselves during the mission). |
| `CreateDraft` | Create a draft mission (blank or from a template): stored config only, no machine, no spend; the operator can review and edit it in the cockpit before `launch_draft`. |
| `ReadMissionConfig` | Read a mission's stored config (draft, running or suspended): settings, agents, team files' paths and sizes. |
| `EditDraftConfig` | Directly edit a draft mission's config — mission-level fields (a new name renames the mission), agents (add, update, or remove) and team files (paths validated). |
| `ListSchedule` | List scheduled messages, optionally filtered by mission. |
| `ListTemplates` | List available mission team config templates. |
| `GetTemplate` | Get the full config and associated files for a team config template. |
| `ProposeAction` | Propose a mutating action for operator confirmation. `launch_draft` and `save_session_config` are checked against the stored config when proposed (the same checks as at confirmation), and the copilot receives a mailbox message when the operator confirms or dismisses the card or the action fails. |
| `ListIssues` | List or search open GitHub Issues in the MAGI repository. |
| `CreateIssue` | Propose a new GitHub Issue in the MAGI repository for operator confirmation. |
| `CloseIssue` | Propose closing a GitHub Issue (optionally with a closing comment) for operator confirmation. |
| `AddIssueComment` | Propose a comment on an existing GitHub Issue for operator confirmation. |

**Mission-copilot Tier B tools.** On the execution plane the mission-copilot alone (matched on the
literal agent id `mission-copilot`, never on config data) is given extra tools from
`mission-copilot-tools.ts` through the same `additionalTools` mechanism: config, objectives,
transcripts, budget, scheduling, background-job control and the GitHub proxy (ADR-0016). It also gets
`RequestResourceUpgrade` and `EndResourceUpgrade` (ADR-0031, `resource-upgrade-tool.ts`): request a
temporary bigger machine (CPU kind, CPUs, RAM, mandatory duration ≤ 60 min) or return to the default.
The control plane performs the resize; worker agents cannot call these tools and instead ask the
mission-copilot by mailbox message (the `request-resources` skill).

The mission-copilot's full set, in the order `createMissionCopilotTools` builds it (a contract test
keeps this table and the code in step):

| Tool name | Purpose |
|-----------|---------|
| `ReadMissionConfig` | Read this mission's current team configuration — mission name/model, every agent's role/system prompt/skills — and its attached team files. |
| `SaveMissionConfig` | Patch this mission's structured team configuration. |
| `ReadMissionObjectives` | Read the mission's full objective tree — every objective, owner, status, KPIs with current values, budget vs. spend. |
| `EditObjectiveTree` | Replace the mission's objective tree (definitions + KPI definitions — not task/KPI status, which agents update themselves via AddTask/UpdateTask/RecordKpi). |
| `ReadAgentMentalMap` | Read a teammate's current mental map — what it believes it's doing right now. |
| `ListAgentSessions` | List a teammate's session/turn history with summary stats (cost, call count, duration) per turn, from the LLM call log (90 days at most); optional `since`/`until`. |
| `ReadAgentUsage` | Lightweight per-call summary for one agent — model, token counts and cost for 90 days; tool names for the last day. |
| `ReadAgentSessionDetail` | Full transcript for one turn — every message, tool call, and timing. |
| `ReadAgentLlmCall` | Full detail for one specific LLM call — system prompt, complete input messages, complete response. |
| `ReadMissionMailboxAll` | Read the mission's mailbox across every agent — and every message to/from the user — not just messages addressed to you. |
| `ReadMissionInteractions` | Message-count matrix between every pair of agents in the mission — a shape-of-coordination overview before drilling into ReadMissionMailboxAll. |
| `SearchMissionHistory` | Keyword search across every agent's conversation history in this mission (not just one agent's, unlike the standard AnalyzeMemories tool), with the same matching (`searchHistory`) — returns matching excerpts, not full messages. |
| `ReadMissionCostSeries` | Per-turn cost series for the mission, optionally filtered to one agent — the same data backing the cockpit's Trace chart, for the mission's whole life; optional `since`/`until`, and `byDay` for one row per day and agent. |
| `ReadMissionLifetimeStats` | Lifetime cost/call/turn totals per agent. |
| `SetMissionSpendCap` | Set the mission-wide hard spending cap — pauses the entire mission if exceeded (distinct from an objective's own budgetUsd, which is soft/informational and edited directly in goals.json). |
| `PauseAgent` | Halt a teammate at its next dispatch boundary. |
| `ResumeAgent` | Lift a previous pause. |
| `CreateScheduledMessage` | Schedule a one-off or recurring wakeup message to one or more teammates. |
| `CancelScheduledMessage` | Cancel a pending scheduled message. |
| `CancelBackgroundJob` | Kill a running background job (a run-background-skill job, distinct from the scheduled messages above). |
| `RestartBackgroundJob` | Re-submit a failed or cancelled job's original spec as a new job. |
| `ReadMissionLog` | Tail the daemon's own log output. |
| `ReadFileHistory` | Git provenance for a sharedDir file — which agent/turn/commit last touched it. |
| `ReadSharedFile` | Read any file (or list a directory) under the mission's shared workspace. |
| `ReadAgentWorkdirFile` | Read any file (or list a directory) under one teammate's private workspace. |
| `ListBackgroundJobs` | Structured status of async background jobs (jobs/pending\|running\|status) — a convenience over browsing sharedDir/jobs/ by hand. |
| `ListScheduledMessages` | List this mission's pending scheduled wakeups. |
| `ListGithubIssues` | Search open issues in the MAGI_V3 repo — call before filing, to avoid duplicates. |
| `ReportGithubIssue` | Propose a new GitHub issue for a genuine platform bug (not a mission-content problem). |
| `RequestResourceUpgrade` | Request a temporary upgrade to a bigger machine (CPU kind, CPUs, RAM) for a genuine compute burst. |
| `EndResourceUpgrade` | Return the mission to its default machine now, before the upgrade window ends. |

**Resource oversight (ADR-0032).** `AnomalyCategory` (`agent-config/src/stored/anomalies.ts`) has
the original values (`limit-breach`, `agent-crash`, `agent-timeout`, `llm-error`, `job-failure`,
`scheduling-failure`, `unclean-restart`) plus `disk-usage-high` (daemon sampler, soft 80%/hard
90% of the Fly Volume), `spend-cap-near`/`spend-spike` (control-plane resource-monitor tick, from
`missionStats`/`agentTurnStats`), `upgrade-cap-near`/`upgrade-cap-reached`/`upgrade-idle`
(ADR-0031 machine-upgrade dataset), `resize-failure` (a failed upgrade resize), `oom-suspected`
(a Fly machine exit consistent with an OOM kill, `fly-events.ts`), and `resume-failure` (a plain
`resume_mission`/`POST /:id/resume` failing for any reason — most commonly a drifted
`mission.volumeId`, see issue #62), and `volume-forked` (soft: a machine could not be placed on
its volume's full Fly server, so the volume was forked to another zone and the mission moved to
the fork, #103). Every category except `atlas-storage-high` goes through the
shared `AnomalyRecorder`: persisted to `missionAnomalies`; a hard one is mailed to the mission's
own copilot at once and relayed to `copilot-{userId}`; a soft one raised in the daemon is batched
into one "Soft anomalies digest" to the mission copilot at most every 6 hours
(`SOFT_ANOMALY_DIGEST_MS`, #99/#100) — soft ones raised by the control plane, already
hysteresis-gated, are still mailed at once. An anomaly about the mission copilot itself is never
mailed to it or to the operator; a hard one reaches the operator through the control-plane
copilot. `atlas-storage-high` (shared
MongoDB Atlas cluster storage, soft 70%/hard 85% of `ATLAS_STORAGE_LIMIT_MB`) has no owning
mission, so it posts directly to each `PLATFORM_ADMIN_USER_IDS` recipient's copilot mailbox
instead.

**Mission-volume-drift recovery (issue #62).** In addition to the read-only `GetMissionStatus`
line above, `ProposeAction` accepts `fix_mission_volume: { missionId }`: the server (never the
LLM) searches Fly's own volume list for the one matching the mission's existing naming convention
(`flyVolumeName()`), excluding volumes already claimed by another non-destroyed mission, and
refuses rather than guessing on an ambiguous or empty match. It writes only `mission.volumeId` in
MongoDB — it never touches Fly. `resume_mission` itself also detects when the mission's machine no
longer exists (as it wouldn't after a resume that failed this way) and falls back to
reprovisioning fresh against the volume, rather than only supporting the ordinary
suspend-then-resume case. See `config/teams/copilot/skills/mission-recovery/SKILL.md`'s failure
mode #8 for the full recovery sequence.

A control-plane copilot with a running mission also receives a **daily resource report**
(`resource-report.ts`) once `RESOURCE_REPORT_HOUR_UTC` (default 12 UTC) has passed for the day:
per-mission spend, machine tier and upgrade time, disk usage, and — for platform admins — the
Atlas breakdown, plus a computed FLAGS list (disk/spend/upgrade-cap thresholds, growth-rate
projections, a "chronic upgrade" pattern, and stale/missing resource samples). Four new
control-plane-copilot team skills (`config/teams/copilot/skills/`) handle these:
`daily-resource-report`, `disk-pressure`, `atlas-storage`, `vm-upgrade-oversight`; `cost-management`
and `mission-recovery` (same directory) and the platform `incident-triage` skill were extended
with sections for the new categories.

**Background jobs** (via Tool IPC server at `:4001`, not registered as LLM tools):

Agents submit long-running work via the `run-background` skill (`magi-job` CLI), which calls the
Tool IPC server. The server dispatches to Research, SearchWeb, FetchUrl, Bash, or BrowseWeb and
writes results to `sharedDir/jobs/`. Recurring work goes through files: the `schedule-task`
skill (`schedule.sh`, a message) and the `run-background` skill (`schedule-job.sh`, a job) write
`sharedDir/schedules/<label>.json`; the daemon imports each file within a minute into
`scheduled_messages`, attributed to the file's owner (ADR-0033 §3, `schedule-ingest.ts`); the
control plane keeps the clock, waking the mission's machine on each fire and either mailing the
message or stamping the document for the daemon to run the job.

**Interactive apps** (ADR-0037; not LLM tools): an agent serves a program for the operator to
use in a browser, in one of three kinds: `jupyter` (a folder, JupyterLab with real-time
collaboration), `gradio` (a Python file) or `site` (a folder, with optional request handlers).
It writes a request file into `sharedDir/apps/requests/` (`declare`, `start`, `stop`,
`remove`); the daemon attributes it to the file's owner as for jobs, answers in
`sharedDir/apps/answers/<id>.json`, and keeps each app's state in
`sharedDir/apps/status/<name>.json`. The daemon builds the command line for the kind and runs
the app as its owner on a loopback port (20000–20099) that only the daemon and the owner can
reach (the machine firewall, `magi-net`). At most three apps run at once (`mission.apps`);
a crashed app is restarted up to three times an hour; an app unopened for four hours is
stopped; nothing survives a daemon restart. Records live in `missionApps`. The owner sees its
app as the operator does with `serve-app`'s `look-at-app.mjs`: a headless Chromium, run as the
owner, loads the app from its loopback port only (the apps host's `/a/<capability>` prefix
stripped, every other host refused) and saves a screenshot the agent reads with `InspectImage`.

**Python environments**: agents run Python with `magi-python3`. It uses the agent's own
environment, `$WORKDIR/.venv` on the mission volume, when the agent has made one with the
`python-env` skill, and otherwise the platform's (`/opt/magi/venv`, in the image: the scientific
stack, data-factory, Jupyter, Gradio, widgets). An agent's environment is layered on the
platform's (a `.pth` line), so it holds only the packages the agent added; installs may not
replace the packages apps are served with. Background jobs (which receive `WORKDIR`) and the
agent's apps run with the same interpreter, a notebook's kernel included. Nothing is installed
under the home folder, which a resume erases; there is no environment in the shared folder.

### ACL enforcement

All file paths are validated by `AclPolicy.checkPath(path, "read"|"write")` before any filesystem
operation. The policy is derived from the agent's `AgentIdentity` (workdir, sharedDir) — agents
can read/write their private workdir and the shared mission folder; cross-agent private paths are
denied. OS-level `setfacl` ACLs provide a second enforcement layer at the subprocess level.

---

## 7. Agent Identity Model

Each agent has a resolved identity at runtime:

```typescript
interface AgentIdentity {
  workdir: string;    // $AGENT_WORKDIR/home/{linuxUser}/missions/{missionId}/
  sharedDir: string;  // $AGENT_WORKDIR/missions/{missionId}/shared/
  linuxUser: string;  // OS user this agent's tools execute as (via sudo)
}
```

`linuxUser` comes from the team YAML (`linuxUser` field, optional; defaults to `agent.id` in
production Docker). In dev, pre-existing pool users `magi-w1..magi-w5` are assigned. In
production, dedicated OS users are created per-agent at machine startup; the mission image
creates none of the pool users, and a mission whose agent names one gets it at boot like any
other agent user.

**ACL enforcement:**
1. **Application layer**: `AclPolicy.checkPath()` runs inside every tool factory before any
   filesystem call — validates the path is within the agent's permitted directories.
2. **OS layer**: `setfacl` rules set by `WorkspaceManager.provision()` enforce the same policy
   at the filesystem level, providing defence-in-depth for subprocess tool calls.

---

## 8. Mailbox / Messaging

### Message schema

The canonical type is `MailboxMessage` in `packages/agent-config/src/stored/mailbox.ts`:

```typescript
interface MailboxMessage {
  id: string
  missionId: string
  from: string        // agent id, "user" (the operator), "developer", or a system sender such as "scheduler"
  to: string[]        // every recipient: agent ids, "user", and/or "developer" (mission.developerMailbox)
  subject: string
  body: string        // markdown; may reference files in the shared folder
  timestamp: Date
  readBy: string[]    // recipients that have read it
}
```

**One document per message, not per recipient.** A message sent to several recipients is a
single document whose `to` lists all of them, and each recipient tracks its own read state
through `readBy`. Every recipient therefore sees the full recipient list:

- the new messages that open an agent's turn (`formatMessages()`, `prompt.ts`) carry a
  `To:` line with every recipient, even when there is only one;
- `ListMessages` shows `to=a,b,c` on each header, and `ReadMessage` shows `To: a, b, c`.

This is what lets agents copied on the same message recognise a shared thread and coordinate
one reply instead of answering as if privately. There is no separate `cc` field: `to` is the
whole audience. There are no message priorities, intents, statuses or role-based addressing.
Recipients are explicit ids, validated against the team roster.

### Write paths

All writes go through `MailboxRepository.post()` (`packages/agent-runtime-worker/src/mailbox.ts`),
which assigns `id`, `timestamp` and an empty `readBy`. The control plane reaches it through
`postMailbox()` (`mailbox-writer.ts`), which also de-duplicates `to`. Tripwire T12 fails any raw
insert into the collection. The writers are the agents' `PostMessage` tool, the operator's
compose bar in the cockpit, the monitor server's send route, the scheduler, and platform relays.

### MongoDB implementation

Messages are stored in the `mailbox` collection, and every repository query is scoped to its
`missionId`. The daemon sleeps on a **Change Stream** (`daemon-boot/mail-waiter.ts`) filtered to
inserts for its mission, and the orchestration loop wakes as soon as one fires. Mail that lands
between the last unread check and opening the stream is not seen by that stream, so the waiter
also wakes every 15 s as a fallback and re-checks every agent's unread mail. On a stream error
it reconnects with exponential backoff.

**Scheduled messages** are stored separately in `scheduled_messages` with a `deliverAt`
timestamp. The control plane's once-a-minute heartbeat claims each due document under a lease,
wakes the mission's machine if it is suspended, and delivers the message through `postMailbox()`
with `from: "scheduler"`. A one-shot entry is then marked `delivered`; a cron entry is
re-armed for its next occurrence. A failed delivery is retried on later ticks and, after
repeated failures, marked `failed` and recorded as an anomaly. That insert fires the Change Stream and wakes the daemon.

---

## 9. Artifact System

Artifacts are directories written to the agent's workdir or sharedDir by `FetchUrl`, `BrowseWeb`,
or directly by the agent via Bash/WriteFile:

```
artifacts/{artifact-id}/
  content.md     # extracted text (Readability/mupdf + inline vision descriptions)
  meta.json      # provenance sidecar: url, dateCreated, encodingFormat, images[]
  image-0.jpg    # images extracted from article body (if any)
  image-1.png
```

Artifact IDs are human-readable and sortable: `{slugified-hostname}-{YYYYMMDD}T{HHmmss}` for
fetched URLs, `{slugified-filename}-{timestamp}` for user uploads.

Cross-agent sharing: all fetched content written to `sharedDir/artifacts/` is visible to all
agents on the mission. Agents discover artifacts via Bash (`ls`, `cat meta.json`).

Provenance metadata in `meta.json` is mandatory. Every artifact traces back to its source URL
and the timestamp it was fetched.

---

## 10. Workspace Model

### Directory layout

All paths are rooted at `$AGENT_WORKDIR` (default: cwd in dev; `/missions` on Fly Volume in production):

```
$AGENT_WORKDIR/
  home/{linuxUser}/missions/{missionId}/       ← agent's private workdir
    artifacts/                                 fetched documents + extracted images
    uploads/                                   user-uploaded files

  missions/{missionId}/shared/                 ← shared mission folder (all agents)
    artifacts/                                 shared published artifacts
    research/                                  research index (written by Research tool)
    briefs/                                    published reports
    skills/
      _platform/                               platform skills (read-only, copied at provision)
      _team/                                   team-specific skills
      mission/                                 mission-created skills (agent-authored)
    jobs/
      pending/   status/                       job submissions; a mirror of finished jobs' status
    data-factory/                              data factory outputs (catalog, prices, news)
  missions/{missionId}/shared.git/             ← the shared folder's git history: beside shared/,
                                               daemon-owned, agents may read it (F-034)
  missions/{missionId}/jobs-private/           ← daemon-private job state (queue, running, failed)
```

### Provisioning

`WorkspaceManager.provision(agents, missionId)` is called once at daemon startup:
1. Creates `sharedDir` and each agent's private `workdir`.
2. Copies platform and team skill files from `packages/skills/` into `sharedDir/skills/`.
3. Creates `shared.git` beside `sharedDir` (`ensureSharedGitDir`); every git call goes through
   `safe-git.ts` with explicit `--git-dir`/`--work-tree`, and the daemon commits the shared folder
   at the end of every turn (agents never commit; see the `git-provenance` skill).
4. Runs `setfacl`: each agent's `linuxUser` gets read/write access to its own `workdir` only; the
   team's group, `magi-shared`, gets read/write access to `sharedDir`, as an access and a default
   entry, so what is made there is the group's and an agent added to a running mission can use it
   (ADR-0044). Every agent user is created in that group. The read-only skill tiers and team files
   are the group's read-only. Drop folders (`jobs/pending`, `schedules`, `apps/requests`) carry no
   access list, so a request can be changed only by its author, whose identity runs it.

Folders made before the group grant belong to the agents that made them, and only root can change
their access lists. Once per mission, the daemon runs the root helper `magi-admin convert` (one sudo
rule) to give the group those folders and close older request files to everyone but their author;
later boots run `magi-admin report`, which changes nothing and lists what the group cannot reach as
an anomaly. The helper never follows a link.

### Reference copies (platform tasks)

A mission can declare platform tasks (`mission.platform-task`): housekeeping its agents must not be
able to do. The kinds are code in the mission image (`/usr/local/sbin/magi-task`); the mission's
`platformTasks` (a top-level field on its document, copied from the template at creation and
otherwise changed only by the admin; `platformTasks:` in a local team YAML) chooses kind, schedule
and parameters. The daemon runs each task at boot and every `everyMinutes` (default 15), as the
`magi-platform` user, which holds no secret and belongs to no agent group.

The first kind, `git-mirror`, keeps a read-only copy of a GitHub repository for the agents:

```
/var/lib/magi/reference/{name}/        ← on the machine's own disk; rebuilt at boot
  current -> snapshots/{commit}        the files of the branch's newest commit (read these)
  snapshots/{commit}/                  the last three commits' files
  mirror.git/                          a bare mirror, for history:
                                       git -c safe.directory=$PWD/mirror.git --git-dir=mirror.git log
  status.json                          {kind, url, branch, commit, updatedAt}
```

Each `work/<slug>` branch of the repository is also kept, laid out the same way, as its own copy
`/var/lib/magi/reference/{name}--{slug}/` (its last two commits), so a change can be reviewed
before it merges; the copy of a branch deleted on GitHub is removed.

Agents (`magi-shared`) read everything there and write nothing.

### Security alerts

A mission's admin-set `securityAlerts.agents` (top-level on its document, like `platformTasks`)
names the agents that may read the repository's open code-scanning and Dependabot alerts
(`security.read-alerts`). They get a `SecurityAlerts` tool, and their jobs a `security-alerts`
Tool API name; both call the control plane (`GET /api/mission-copilot/github/alerts`), which also
requires the mission's owner to be a platform admin and reads GitHub with its own read-only
`GITHUB_ALERTS_TOKEN`. The alerts are private: never quoted in a public place. A review records the commit from
`status.json`. A failed refresh keeps the last good copy; three failures in a row raise a
`platform-task-failure` anomaly.

---

## 11. Configuration

All team configuration is in YAML files validated against the Zod schema in `packages/agent-config/`.

### Team config format (`config/teams/{name}.yaml`)

```yaml
mission:
  id: equity-research
  name: "Equity Research Team"
  timezone: America/New_York  # optional IANA name; adds a local-time line to every
                               # agent's current-time block (prompt.ts) — UTC/Unix/
                               # day-of-week are always shown regardless

agents:
  - id: lead-analyst
    name: "Alexandra"
    role: lead-analyst
    supervisor: user          # escalation target; "user" = operator
    linuxUser: magi-w1        # optional; defaults to agent id in production Docker
    systemPrompt: |
      You are Alexandra, the lead-analyst of the Equity Research Team.
      ...
      ## Your mental map
      {{mentalMap}}
      ...
    initialMentalMap: |       # seed HTML injected on first session
      <section id="mission-context"><p>...</p></section>
      <section id="tasks"><ol></ol></section>
      <section id="working-notes"><p></p></section>

  - id: data-scientist
    name: "Marcus"
    role: data-scientist
    supervisor: lead-analyst
    linuxUser: magi-w2
    systemPrompt: |
      ...
    initialMentalMap: |
      ...
```

The Zod schema validates required fields (`id`, `supervisor`, `systemPrompt`, `initialMentalMap`)
and rejects configs with duplicate agent IDs or unknown supervisor references. Unknown top-level
keys are dropped, not rejected — in particular there is no `schedules:` block: recurring wakeups
are files the agents write in `shared/schedules/` (the `schedule-task` skill, ADR-0033 §3), or
schedules the copilots create.

---

## 12. Testing Strategy

### Three tiers

**Unit tests** (`npm test`) — pure, deterministic logic only; no LLM calls, no network:

| What | Approach |
|------|---------|
| Zod config validation | Invalid YAML variants; assert exact error messages |
| ACL policy evaluation | `(linuxUser, path, operation)` → allow/deny |
| `mental_map_*` HTML patching | Assert DOM state after each operation |
| `patchMentalMap` idempotency | Same patch applied twice → same result |
| SSRF regex | Known-private hosts and Fly WireGuard ranges |
| Cost computation | `computeCost(usage, model)` for cache/non-cache variants |

**Integration tests** (`npm run test:integration`) — real LLM calls with deterministic-outcome
prompts; real MongoDB Atlas; real pool users; full stack:

- Each test creates a unique `missionId` via `randomUUID()`
- `afterEach` cleans up with `deleteMany({ missionId })` on all collections
- Prompts are chosen so the LLM outcome is deterministic (e.g., "count the words in this file;
  the answer is 12" → assert reply contains "12")
- Tests cover: multi-agent word count, skills discovery, reflection, data factory, background jobs,
  browse-web, fetch/inspect, search-web, tool API

**Evaluation tests** (`eval/`) — run on demand with real LLMs; assert structural/policy outcomes
over multiple runs; not in CI. See `eval/` directory.

Do not write tests for prompt wording, LLM tool selection choices, or report content quality.

---

## 13. Observability

**LLM call log** (`llmCallLog` MongoDB collection): every `runInnerLoop` call records model, token
counts (input, output, cache read, cache write), cost, agentId, missionId, turnNumber, and whether
it was a reflection call. Query with `npm run cli:usage`. Decided (ADR-0046, branch 2a): one row
per attempt, inserted as `sent` before the request and completed after it, in the same
transaction as the totals it moves; the full input and output of every call come with branch 2d.

Retention policy (`pruneOldLogEntries`, control plane, at start and every 30 minutes): full
entries (system prompt, message array, model response) are kept for 1 day, then `input` and
`output` are `$unset`; the remaining usage/cost row is kept 90 days, then deleted. Spend totals
never depend on this collection (`missionStats`/`agentTurnStats` hold them). The `input` and `output`
fields on `LlmCallLogEntry` are typed `optional` in TypeScript to reflect this post-pruning state.

**SSE dashboard** (monitor server, port 4000): real-time mission state streamed to the browser.
Sections: mission feed (all mailbox messages), agent tabs (sessions tree, mental map iframe, LLM
call detail), queue strip (current running agent), budget pause banner, usage bar with spending cap.
Accessible via the control plane proxy at `/missions/{missionId}/dashboard`.

**Daemon log** (`$AGENT_WORKDIR/daemon.log`): daemon stdout/stderr tee'd to this file at startup.
Accessible in the browser via `GET /missions/{missionId}/log` → "View Log" button in the UI.

**No OpenTelemetry** in the current implementation. Full distributed tracing is a planned
future capability (Sprint 20+).

---

## 14. External Dependencies and References

- **`@mariozechner/pi-ai`** (an alias of `@earendil-works/pi-ai`, pinned exactly) —
  `piModels.completeSimple(model, context)` is the LLM call used by `runInnerLoop` and
  `runReflection`; `resolveModel(id)` (`models.ts`) provides the model descriptors, from pi-ai's
  registry for OpenRouter ids. It is the only direct runtime dependency on pi (ADR-0023).
- **MAGI v2** — Mental Map design (§4), image handling strategy (§5), and the mental-map editing tools
  semantics are adapted from v2's `Editor` tool and vision pipeline.

For full details on these projects, see [docs/references.md](docs/references.md).
