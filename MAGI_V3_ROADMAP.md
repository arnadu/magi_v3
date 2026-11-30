# MAGI V3 Roadmap

## Objective

Build an autonomous multi-agent system where teams of AI agents run long-horizon missions — writing
and running code, browsing the web, processing data, coordinating with teammates, and publishing
work products. Primary use case: an equity research team producing daily market briefs, weekly
sector reports, and event-driven alerts with full citation lineage.

This file tracks sprint status and what's next, one line per sprint. For the full build log
(what was built, key files, design rationale, incident writeups) see
[docs/implementation-history.md](docs/implementation-history.md) — every sprint below with
detail worth reading has a matching section there. ADRs in `docs/adr/` hold individual
architectural decisions.

---

## Status

**MVP milestone hit at Sprint 27** (cockpit UI consolidation). Sprints 0–28g are done —
28e was re-scoped 2026-09-17 to isolate the two closable **High**-severity security findings from
the 2026-08-09 audit (CR-03, CR-04's job-env half). **28f** was re-scoped 2026-10-16 to remediate a
~150-finding third-party audit (`docs/review/2026-10-audit.md`, plan
`docs/plans/audit-oct26-remediation-plan.md`) and closed 2026-10-22 after the first whole-repo
`/sprint-audit`. The operational-hardening backlog that used to be 28f is now **28h**: the reliability bugs
the sprint-28f audit left open come first, the nice-to-haves are weighed against feature work.

**Plan agreed 2026-11-09** (the MAGI DEV flagship track below): **30** starts MAGI DEV now as a
read-only mission; **28h**'s reliability items follow while it runs. The two platform modules MAGI
DEV needs are then built against missions already running, one after the other: **31** the
governance engine on meteo, then **32** the external API gateway on gold-digest (reusing 31's
Cedar engine). **33** is MAGI DEV phase 1 on its own
installation, reusing both. Sprint 29 (sensitive-data encryption) moves after 33.

---

## Sprint History

| Sprint | Status | Summary |
|--------|--------|---------|
| 0 | ✅ | Architecture freeze — 6 ADRs: orchestration, agent loop, Mental Map, tool ACL, image handling, mailbox |
| 1 | ✅ | Inner loop — `runInnerLoop`, Bash/WriteFile/EditFile, MongoDB persistence, CLI, integration test |
| 2 | ✅ | Multi-agent — Zod team YAML, mailbox (PostMessage/ListMessages/ReadMessage), orchestration loop, supervisor-depth ordering |
| 3 | ✅ | Web tools — FetchUrl (HTML+PDF), InspectImage, SearchWeb (Brave); artifact folder model; `@path` uploads |
| 4 | ✅ | Identity + workspace — Linux pool users, `setfacl` ACLs, AclPolicy, WorkspaceManager, tool-executor subprocess isolation |
| 5 | ✅ | Agent skills — platform skills (skill-creator, git-provenance, inter-agent-comms); skill discovery; sharedDir git init |
| 6 | ✅ | Persistent daemon — MongoDB Change Stream sleep, conversation persistence (ADR-0008), scheduled_messages, cli:post/cli:tail |
| 7 | ✅ | BrowseWeb — Stagehand/Playwright JS rendering, session persistence, SSRF blocking |
| 8 | ✅ | Equity research MVP — 4-agent gold-digest team, schedule-task skill, daily brief + performance tracker |
| 9 | ✅ | Context management — session-boundary compaction, reflection (ADR-0009), llmCallLog, cli:usage |
| 10 | ✅ | Research tool — nested inner loop, isolated context, shared research index (ADR-0010) |
| 11 | ✅ | Dashboard UX — sessions tree, budget pause, mental map iframe, workspace persistence, cli:reset |
| 12 | ✅ | Data factory — secondary vision model, Tool IPC server (:4001), background jobs (ADR-0011) |
| 13 | ✅ | Hardening — security review, threat model (TB-1–TB-8), findings.md, quality gates |
| 14 | ✅ | Cloud infrastructure — Fly.io execution/control plane, proxy, scheduler, bootstrap.sh (ADR-0013) |
| 15 | ✅ | Developer onboarding — bootstrap.sh UX, .dockerignore, daemon log viewer, CI quality gate |
| 16 | ✅ | Model selection + templates — OpenRouter multi-LLM (ADR-0012), F-002 SSRF fix, MongoDB templates |
| 17 | ✅ | Concurrent dispatcher — fire-and-forget concurrent agent dispatch, `maxRuns`, `isAgentPaused` |
| 18 | ✅ | Dashboard UI rewrite — chat-app thread list, file browser, schedule/log/stats tabs, concurrent tracking |
| 19 | ✅ | Copilot agent — privileged control-plane assistant, 9 elevated tools, `ProposeAction` confirmation model |
| 20 | ✅ | Control plane UX — Unified Config Editor, home screen with live session cards, quick launch, skill toggles |
| 21 | ✅ | In-session context management — ephemeral tool-result pruning, thinking-block stripping, `AnalyzeMemories` recovery tool, extended thinking |
| 22 | ✅ | Copilot unification — `runAgent` for the copilot too; config-driven Tier A/B tool library, per-agent `disabledTools` |
| 23 | ✅ | **Auth + multi-user** — Firebase Auth, per-user mission scoping, per-user copilot daemons, `MONITOR_TOKEN` auth; closed F-008/009/016/019/020 |
| 24 | ✅ | **Budget hardening + alignment signals** — `StatsCollector` three-layer stats, `LimitRule` framework, OpenRouter live pricing, copilot `PauseAgent`/`ResumeAgent`/`SetMissionBudget` |
| 25 | ✅ | **File I/O + artifacts** — git-commit-on-sleep, shared `document-processor.ts`, upload/download pipeline |
| 26a | ✅ | Outcome-oriented cockpit spine — file-based `objectives` skill (tree/tasks/KPIs/budget), automatic cost attribution; superseded by 26c's MongoDB migration |
| 26b | ✅ | Cockpit SPA shipped — Objectives/Conversations/Transcripts/Files/Trace panels; cost-tracking (ADR-0017) and limit-config (ADR-0018) single-source-of-truth rewrites |
| 26c | ✅ | Closed the 24–26 alignment arc — persisted anomaly log (ADR-0020), structured mission config storage (ADR-0021), objectives → MongoDB (ADR-0019), config-editing scope (ADR-0022), OpenRouter real-cost (ADR-0023) + cache-efficiency (ADR-0024) |
| 27 | ✅ | **UI consolidation — MVP milestone.** Cockpit reaches feature parity, legacy `index.html` retired; conversation-recovery + model-switch guard (ADR-0025); copilot visibility panel (ADR-0027) |
| 28a | ✅ | Reliability fixes from 3 weeks of live usage — [#38](https://github.com/arnadu/magi_v3/issues/38)/[#41](https://github.com/arnadu/magi_v3/issues/41)/[#37](https://github.com/arnadu/magi_v3/issues/37)/[#40](https://github.com/arnadu/magi_v3/issues/40)/[#30](https://github.com/arnadu/magi_v3/issues/30)/[#25](https://github.com/arnadu/magi_v3/issues/25), F-024; [#31](https://github.com/arnadu/magi_v3/issues/31) (OOM investigation) stayed open |
| 28b | ✅ | Mission-prep v1 (draft/launch flow) + a fully separate beta deployment for a second, trusted user |
| 28c | ✅ (except CR-05) | CR-01/CR-02 security fixes; structural decomposition of `monitor-server.ts`/`daemon.ts` ([#32](https://github.com/arnadu/magi_v3/issues/32)/[#33](https://github.com/arnadu/magi_v3/issues/33), ADR-0029/ADR-0030) |
| 28d | ✅ | Live-bug fixes from mission-copilot reports — [#49](https://github.com/arnadu/magi_v3/issues/49) spend-cap ceiling (F-025 fixed), [#46](https://github.com/arnadu/magi_v3/issues/46) crash handlers, [#48](https://github.com/arnadu/magi_v3/issues/48) mid-turn dispatch gap, [#52](https://github.com/arnadu/magi_v3/issues/52) |
| 28e | ✅ | **Critical security fixes — the two pieces closable without a multi-tenant credential redesign.** **CR-03/F-002** (BrowseWeb SSRF, reopened a second time after Stagehand V3 removed the interceptor the threat model assumed still existed) fixed via a loopback egress-filtering proxy in front of Chromium, checking every request the browser makes, not just top-level navigation — caught and fixed two real bugs empirically along the way (Chromium's implicit loopback proxy-bypass; a CONNECT-tunnel socket leak that hung teardown indefinitely). **CR-04/F-030, job-env half** (background jobs got the raw `FRED_API_KEY`/`FMP_API_KEY`/`NEWSAPIORG_API_KEY` in their env, no privilege escalation needed) fixed via the same scoped-proxy pattern — job code now gets a capability through the existing ToolApiServer, never the reusable key. Both were High severity and live today, not preventive hardening. |
| **28f** | ✅ | **Third-party audit remediation** (re-scoped 2026-10-16; plan [audit-oct26-remediation-plan.md](docs/plans/audit-oct26-remediation-plan.md), per-finding record in [findings.md](docs/security/findings.md) F-032…F-078). M0 gates (verify, tripwires, structure/coverage ratchets, one Quality pipeline gating deploys); M1 every High fixed (path containment, monitor auth on every route, SSRF redo, job identity, workdir isolation, GitHub writes behind confirmation, XSS/CSP/HttpOnly session, legacy dashboard deleted); M2–M3 reliability and supply-chain fixes; M4 scheduler ingestion (ADR-0033); M5 decomposition, typed stored documents, env catalog; M6 contract tests and the [consistency-matrix re-check](docs/review/2026-10-consistency-matrix.md); follow-ups #79, #80, #82, #83, #85; CLAUDE.md split into package files and `docs/practices/`. Closed with the first whole-repo **`/sprint-audit`** (106 findings, 0 refuted): fixed F-073 (Research cache → daemon secret read, CRITICAL), F-074/F-075 (symlink-following daemon writes), F-076/F-077 (jobs metered, no mission ever uncapped, running turns pause at the cap), F-078 (control-plane copilot default cap + turn bound, managed in the cockpit), RES-1/RES-3/SCH-1, 13 LLM-text and 7 doc findings; the rest filed as [#88](https://github.com/arnadu/magi_v3/issues/88)–[#96](https://github.com/arnadu/magi_v3/issues/96). ADR-0027/0033/0034 amended. |
| **28h** | ⬜ After 30's launch | **Operational hardening — reliability first, then nice-to-haves.** *Reliability (do first):* resume strands a mission when its volume's server is full ([#103](https://github.com/arnadu/magi_v3/issues/103), ✅ fixed ahead of the sprint, 2026-11-06: in-place update, automatic volume fork); daemon hang instead of restart during a Mongo outage ([#88](https://github.com/arnadu/magi_v3/issues/88)); machine runtime never reconciled with Fly ([#89](https://github.com/arnadu/magi_v3/issues/89)); crash mid-upgrade leaves an upgraded machine running with no expiry ([#90](https://github.com/arnadu/magi_v3/issues/90)); supervisor cycles cause endless agent mail ([#95](https://github.com/arnadu/magi_v3/issues/95)); **spend-metering gaps** from the sprint-28f audit (CST-7: a hard-limit breach inside a metered tool is swallowed; CST-8: a failed call-log write loses the call's cost; CST-9: retried attempts are not metered; CST-10: reflection has no turn or per-agent limit; CST-11: BrowseWeb keeps spending after its timeout; [#93](https://github.com/arnadu/magi_v3/issues/93) reflection spend missing from usage; [#77](https://github.com/arnadu/magi_v3/issues/77) BrowseWeb metering; CST items unverified, check each first); F-022 (query length cap); **machine memory, found live 2026-11-12** (`ai-news-digest` thrashed on a 1 GB machine with several browsers open and no alert): monitor the machine's memory and pressure, not only the daemon's RSS ([#104](https://github.com/arnadu/magi_v3/issues/104)); limit concurrent browser sessions per machine and always close them, absorbing CST-11 ([#105](https://github.com/arnadu/magi_v3/issues/105)); size the machine to the team ([#106](https://github.com/arnadu/magi_v3/issues/106)); MongoDB restore runbook + RTO/RPO, rehearsed once (G-8, [#70](https://github.com/arnadu/magi_v3/issues/70)); retire the legacy objectives migration ([#97](https://github.com/arnadu/magi_v3/issues/97)). *Also in:* conversation growth ([#54](https://github.com/arnadu/magi_v3/issues/54)) and G-5 out-of-band alerting ([#3](https://github.com/arnadu/magi_v3/issues/3)/[#4](https://github.com/arnadu/magi_v3/issues/4)), both prerequisites for 33. *Scoped out 2026-11-09, to the backlog below:* the MongoDB restore runbook ([#70](https://github.com/arnadu/magi_v3/issues/70), owed before paying tenants), CR-06 remainder ([#78](https://github.com/arnadu/magi_v3/issues/78)), CR-07 remainder (F-026; the governance engine in 31 is its natural home), [#31](https://github.com/arnadu/magi_v3/issues/31) (OOM, waiting for a live `oom-suspected`), onboarding flow, usage dashboard. CR-08 (sensitive-data posture) stays blocked on Sprint 29. *Not in 28h:* [#96](https://github.com/arnadu/magi_v3/issues/96)'s stale-docs and prompt-text findings (BND-6..8, DOC-8..20, LLM-4..25) are held unfixed as a known-answer test for MAGI DEV phase 0 (sprint 30), then fixed; the rest of the audit remainder is in the backlog below. The operator steps from 28f (secret rotation, `CSP_ENFORCE`, Firebase key referrer restriction) are done |
| **28g** | ✅ | **Resource management** — temporary mission-machine upgrades ([ADR-0031](docs/adr/0031-temporary-resource-upgrades-vm-cost.md): any agent asks, the mission-copilot decides; ≤ 60 min windows, 24 h cumulative cap with operator reset in the Limits panel, runtime-by-config cockpit tab) and proactive resource oversight ([ADR-0032](docs/adr/0032-proactive-resource-oversight.md): daily report + nine anomaly categories, Change-Stream copilot waker). Closes **G-4** and the Atlas-storage gap. Live-verified end to end on dev: full upgrade/revert cycle, a real disk-fill test (soft + hard thresholds), an independently-recomputed Atlas storage figure, and a real daily-report send with an organically-occurring flag. `oom-suspected` detection shipped but not live-verified (no genuine Fly-level OOM kill occurred during testing) — [#31](https://github.com/arnadu/magi_v3/issues/31) stays open pending that. Full build log and step-by-step live-verification detail: [docs/plans/resource-management-implementation-plan.md](docs/plans/resource-management-implementation-plan.md). |
| 29 | ⬜ After 33 | **Sensitive-data encryption + tenant credential isolation** — *re-scoped 2026-11-09: under the mono-tenant assumption the per-tenant credential half is no longer needed for MAGI DEV, and credential storage moves to the gateway's broker (32), so this sprint reduces to encrypting mission data, for the household-finance mission; the text below predates that.* direction recorded in [ADR-0026](docs/adr/0026-sensitive-data-encryption-direction.md); needs a dedicated research pass (KMS choice, key custody, migration path) before implementation. Now also scoped to absorb **CR-04's harder half**: every mission machine currently gets the same cluster-wide `MONGODB_URI`/LLM API keys, so any full machine compromise (not just the CR-01 privilege-escalation path, already closed) exposes every other tenant's data — the real fix is per-tenant database isolation or a scoped Mongo/LLM gateway, not something to bolt on superficially alongside 28e's contained fixes. Also revisit the control-plane copilot's own component separation: `magi-copilot` is one OS identity shared across every user's copilot session (TB-15, TB-21), and its Mongo/Fly-API "Category B" tools run in-process with no sudo isolation (TB-16) — both already accepted, documented risks, deferred pending genuine multi-tenancy, which this sprint addresses directly. |
| **30** | 🔄 Running on dev since 2026-11-10; reviewers rebuilt 2026-11-24 to 27 | **MAGI DEV phase 0: a mission on the existing installation, read-only.** *Status 2026-11-27:* the reviews of 11-22/23 rested on invented evidence, so the reviewers were rebuilt around code-checked work ([security assurance plan](docs/plans/security-assurance-plan.md), steps 1–6): the documenter is active; appsec is back as the reader of security alerts, an hourly triage job through the review pipeline within a daily and a per-item budget ([ADR-0038](docs/adr/0038-tasks-as-work-orders.md) work orders, [ADR-0039](docs/adr/0039-sub-agent-budgets-and-records.md) bounded sub-agents, [ADR-0040](docs/adr/0040-work-queues.md) work queues); the code reviewer and QA lead stay paused. *Original scope:* Four agents under the mission copilot: an application security architect (`appsec`), a code reviewer, a documenter and a QA lead (`qa-lead`, added 2026-11-13: operator journeys, usability, acceptance scenarios). Every agent works from concrete checklists of what should exist. They clone the public repository and write reports; findings stay private (no public issues); fixes reach the Claude Code development environment through report hand-off blocks. Work: port the security commands into MAGI skills (waves 1–3), a `magi-dev` team template with `team/repositories.json`, objectives, tasks and schedules, then a supervised first run, which doubles as a known-answer test (#96's stale-docs findings). The documenter's changes are ready-to-apply diffs in its reports; its pull requests wait for 32's git proxy. No platform work. Design: [requirements, Starting small](docs/plans/magi-dev-requirements.md#starting-small-phase-0). The baselines the reviewers compare against: [ADR-0036](docs/adr/0036-product-and-architecture-baselines.md) (draft, 2026-11-15) |
| **30t** | 🔄 T1–T2 done 2026-11-16; T3 next | **Traceability for MAGI DEV** ([ADR-0036](docs/adr/0036-product-and-architecture-baselines.md), practice: [traceability.md](docs/practices/traceability.md)). The baseline catalog (operations, entities, invariants, components with layers, data stores, external systems) is typed in `packages/agent-config/src/baseline/`. **T1** ✅ every entry point declares the operation it serves, checked by `tsc` and a test. **T2** ✅ `npm run trace`: entry points, database writes and status transitions (TypeScript compiler), reach and security (CodeQL), joined to the catalog in `analysis/`; report-only CI job. **T3** deliver the reports to the MAGI DEV reviewers (a mental-map region fed from a file, a scan job) and measure a run against the known answers. **T4** ADR rules with `governs` and `enforced-by`, dependency rules checked by dependency-cruiser |
| **31** | ⬜ After 28h | **Governance engine, piloted on meteo.** Built as a general platform module; meteo's gates are its policy data, opt-in per mission (a mission without a governance policy behaves as today). Steps: (1) the decisions inbox over today's pending actions, closing [#87](https://github.com/arnadu/magi_v3/issues/87) and replacing the chat cards; (2) the Cedar engine, decision requests, forms and stage gates on objectives tasks: a chapter moves draft → content-reviewed (the editor) → approved (a pedagogue + editor committee chaired by the user) → published (the user; *published* means moving the chapter into the `textbook` folder); (3) the governance section in each agent's prompt and the managed `#governance` mental-map region; (4) committee procedure: independent votes, dissent kept, the user's brief. Design: [requirements, Governance engine](docs/plans/magi-dev-requirements.md#governance-engine-deliverable-e) |
| **32** | ⬜ After 31 | **External API gateway, piloted on gold-digest.** First, one existing data source (FRED, FMP or NewsAPI, today a hand-built Tool API proxy) moves to the generic design: the gateway as its own process under its own OS identity, `ApiCall`, a connector file, audit; when it works, its old proxy code is removed, then the other two follow. Then Cedar grants (one engine with 31, built once by whichever sprint gets there first), the egress policy for agents (H), and the credential broker once there is something to mint. The git proxy's first use: the MAGI DEV documenter's documentation pull requests (its own GitHub App, `docs/*` branches, never merging; a required path-guard check and a Cedar path policy limit it to documentation paths, not `CLAUDE.md`, `.claude/`, skills, prompts or `docs/security/`; a ruleset on `main` with the user on the bypass list; `paths-ignore` so documentation-only merges skip the deploy). Design: [requirements, External API access](docs/plans/magi-dev-requirements.md#external-api-access-deliverable-g) |
| **33** | ⬜ Planned | **MAGI DEV phase 1** on its own installation (created like the beta environment): the production Ops API's read tier, the GitHub connector, community, planning and monitoring reports; reuses 31 and 32. Prerequisites from 28h: [#54](https://github.com/arnadu/magi_v3/issues/54), [#95](https://github.com/arnadu/magi_v3/issues/95), G-5 |

---

## Flagship track — MAGI DEV (agreed 2026-11-09)

A mission that runs MAGI's own life-cycle: community, planning, design, development, security,
resilience and application support, as the flagship demonstration for a software audience.
Requirements, assumptions and phasing: [docs/plans/magi-dev-requirements.md](docs/plans/magi-dev-requirements.md).

Key assumptions: a **mono-tenant** installation (one organization, no information-security
boundary between its users), and MAGI DEV on a **separate installation** that reaches production
only through GitHub (code) and a new production Ops API (monitoring and approval-gated actions).

Platform deliverables: **A** production Ops API, **B** GitHub release control, **C** staging
installation, **D** in-VM sandbox, **E** governance engine (tollgates enforced by the platform,
plus a governance section in every agent's prompt and mental map; the user decides through a
decisions inbox), **F** mission rollout and rollback, **G** external API gateway (the one way
agents reach any external API; absorbs the post-MVP secret registry and the remaining CR-04
work), **H** egress policy for agent subprocesses.

Sequencing (sprint rows above): **30** phase 0, a read-only mission on the existing installation
(appsec, code reviewer, documenter), no platform work; **31** the governance engine (E) built on
meteo and **32** the gateway (G, H, the broker) built on gold-digest, one after the other, as general
platform modules with mission-specific policy and connectors as data; **33** phase 1 on MAGI
DEV's own installation, reusing both. Later phases add A's action tier, F, B, C and D. Under the
mono-tenant assumption, Sprint 29's per-tenant credential half is off MAGI DEV's path; at-rest
encryption stays a separate goal.

---

## Operational resilience gaps

Tracked in [docs/operational-resilience.md](docs/operational-resilience.md), not duplicated here.
Currently open: **G-5** (out-of-band alerting, 🟠, candidate 28h), **G-2** (inbox two-phase ack, 🟠,
live-hit 2026-09-22 during 28g's own testing — see `docs/operational-resilience.md`), **G-8** (the
cluster moved to M10 on 2026-10-17 and has backups; the restore runbook and RTO are still owed,
issue #70), **G-9**
(`conversationMessages` unbounded growth, 🔴, tracked as issue #54), **G-11**/**G-12** (small
copilot-daemon/resize-recovery gaps from 28g, both 🟠). **G-4** (disk monitoring) closed in 28g.

---

## Backlog: audit remainder

Left from the October 2026 audit and the sprint-28f whole-repo audit, not scheduled; none is on MAGI DEV's path. Security: [#66](https://github.com/arnadu/magi_v3/issues/66) (reflection summaries re-enter context as user messages), [#67](https://github.com/arnadu/magi_v3/issues/67) (monitor token never expires), [#75](https://github.com/arnadu/magi_v3/issues/75) (mission-id schema), F-029 (control characters in ids). Bugs: [#91](https://github.com/arnadu/magi_v3/issues/91) (slow uploads charged twice), [#92](https://github.com/arnadu/magi_v3/issues/92) (chronic-upgrade flag), [#94](https://github.com/arnadu/magi_v3/issues/94) (`save_session_config` can drop `#my-objectives`), CST-5 and CST-6 in [#96](https://github.com/arnadu/magi_v3/issues/96), the root cause of [#62](https://github.com/arnadu/magi_v3/issues/62). Engineering: [#68](https://github.com/arnadu/magi_v3/issues/68) (Express 5, firebase), [#69](https://github.com/arnadu/magi_v3/issues/69) (Python adapters), [#74](https://github.com/arnadu/magi_v3/issues/74) (shared domain package), the worker's zod 3 → 4, [#72](https://github.com/arnadu/magi_v3/issues/72) (seeded defects; MAGI DEV's known-answer test is a first step), [#44](https://github.com/arnadu/magi_v3/issues/44) (what remains). F-031 is a gate for sprint 31. Scoped out of 28h on 2026-11-09: [#70](https://github.com/arnadu/magi_v3/issues/70) (restore runbook, before paying tenants), [#78](https://github.com/arnadu/magi_v3/issues/78) (CR-06 remainder), F-026 (CR-07 remainder, likely a sprint-31 gate), [#31](https://github.com/arnadu/magi_v3/issues/31) (OOM), onboarding flow, usage dashboard.

---

## Backlog: catalog gaps (found in the catalog review, 2026-11-19)

Places where the code does not yet do what the approved catalog says ([catalog-review.md](docs/plans/catalog-review.md), [operations.md](docs/product/operations.md)). The trace reports each one until it is fixed, unless it is marked `planned`.

| Gap | Catalog | What is missing |
|---|---|---|
| **Spend for the copilots** | `spend.report` | The control copilot has no tool to see or explore a mission's spend (the trace's one open actor gap); neither copilot receives regular cost reports. One cost calculation behind every figure (header, Limits, Objectives, both copilots, account usage) |
| **Configuration changes while the mission runs** | `mission.change-config`, invariant `mental-map.edit-between-turns` | `PUT /api/missions/:id/config` refuses unless the mission is suspended, for every change. Intended: applied while it runs; only an agent whose mental map changes waits until it is paused |
| **Cockpit controls** | `agent.pause`, `agent.resume`, `file.read`, `spend.report` | No cockpit control to pause or resume an agent, to view an agent's workdir, or to see spend across all of one's missions (`GET /api/usage` has no caller). `GET /api/models` and the monitor's `GET /mailbox` have no caller either: remove them or give them one |
| **Narrow the proxy** | `sec.authenticated`, `sec.authorized` | The proxy forwards every monitor route to the mission's owner, including routes that exist only for the copilots' tools and the control plane (`/pause-agent`, `/set-budget`, `/team`, `/agents/*`, workdir reads and writes). Forward only the routes the cockpit uses; the rest become internal |
| **Keep the status in step with the machine** | `mission.reconcile` (planned), invariant `mission.status-follows-machine` | No timer reconciles a mission's stored status with its machine; only `scripts/reconcile-mission-state.mjs`, by hand. Seen again 2026-11-30: `household-economist` was recorded as suspended while its machine ran, and its recorded volume was one Fly was destroying |
| **One home for mission ownership** | `sec.authorized` | `mission-resource-routes.ts` keeps its own copy of `userFilter` (`mission-scope.ts`) |
| **Secrets kept out of records** | `sec.secrets-not-recorded` | Nothing redacts secrets before logs, conversations or model-call records are written |
| **Untrusted text in the copilots' inboxes** | `sec.untrusted-text-labelled` | Anomaly text relayed to the copilots is not marked as data (AN1) |
| **Editable templates** | `template.*` (planned) | See near-term candidates below |
| **Configuration and spend in view** (added 2026-11-27) | `platform.config-in-view`, `platform.spend-in-view` | The operator sees and edits every parameter, the platform's safety bounds included, and sees every cost against its limit. First: work-queue budgets in the mission config (no longer in the job's arguments, which the agent writes) and a "Work queues" card in the Limits tab (today's spend against the budget, the backlog, over-budget items); background-job spend as its own line. After a few days of MAGI DEV's real triage costs. Then an inventory of every parameter and cost against the two invariants |
| **The copilots' shells** | `agent.shell` (CC and MC rules) | An ADR and a threat-model update on what each copilot's shell may reach, the identity it runs as and the credential it holds, before any code (decision 7) |

---

- **`running → error` is not implemented** (found 2026-11-23): the catalog says a running mission whose machine stopped without a suspend moves to `error` with the reason, and the operator is told. AI News Digest's daemon failed at every boot for two days and the mission stayed `running`. The `machine-down` alert (`fly-events.ts`) now tells the operator; the status transition itself is still missing. Related product question: suspend is woken by the mission's own schedules by design ("a schedule falls due"), so an operator who suspends to hold a mission still gets it woken; a hold that schedules do not wake may be wanted.

## Near-term candidates (not yet sequenced)

Sized up but not yet assigned a sprint number — candidates for right after 28f/28h, ahead of the
general Post-MVP backlog below.

| Item | Notes |
|------|-------|
| **Automatic sleep for idle missions** (proposed 2026-11-30, ADR-0042) | Since ADR-0042 a suspend is the operator's hold and nothing wakes it, so a mission whose schedules must run stays running between them. A separate state, set by the platform, could stop an idle mission's machine and wake it for its schedules and mail, then stop it again: needs idle detection (no turn, job or app running), the new state in the catalog, and a wake on mail. Worth it once machine time between runs is a visible share of the bill |
| **Similarity search for agents' memory** (proposed 2026-11-29) | `AnalyzeMemories` and `SearchMissionHistory` match keywords (fixed 2026-11-29: until then they matched the whole query as one phrase, and 58 of 58 AnalyzeMemories calls found nothing). Investigate searching by meaning instead: embeddings of stored messages and a vector index (Atlas Vector Search, which the cluster already runs for `magi_v2`, or a store of our own), what to embed (assistant text and tool results, not the mental-map copies), the cost per message, and whether agents recall better with it, measured on their own past queries. Weigh against the move to Atlas Flex, whose search limits must be checked first. |
| **Image generation** (agreed 2026-11-13, next feature) | `CreateImage`: an in-process sub-agent that picks a model per job (Recraft vector for logos, FLUX.2 for illustrations, Gemini for labelled diagrams), critiques and refines within a budget, and returns candidates and a contact sheet; metered at OpenRouter's actual charge. First uses: the Houseplant logo, meteo figures. ~3–3½ days after a half-day spike; appsec reviews the ADR first. Plan: [docs/plans/image-generation-plan.md](docs/plans/image-generation-plan.md); [ADR-0035](docs/adr/0035-image-generation-sub-agent.md) |
| **Scenario test harness** (proposed 2026-11-13) | Operator stories played against the real copilots, with the test as the operator; state assertions and friction budgets (cards, replies, time, cost). Two tiers: scripted-model seam tests on every push; real-model scenarios nightly and before promote. First scenario: "Haiku Desk" mission creation. Prompted by the mission-creation bugs found live in November. Shares its runner with the evaluation harness ([#45](https://github.com/arnadu/magi_v3/issues/45)) and MAGI DEV's known-answer tests. ~7 days in 5 steps. Plan and requirements: [docs/plans/scenario-test-harness.md](docs/plans/scenario-test-harness.md) |
| **Editable templates** (agreed 2026-11-19) | Replaces drafts and reverses ADR-0021's read-only templates. Templates are kept in a database collection, and the preset templates stay as files in the repository, loaded into that collection at install. A template holds everything a mission needs, and launching one asks only for a unique mission name; once launched, the mission and its template are independent. The operator and the control copilot create templates (blank, cloned, or from a running mission: its configuration, team files and agents' mental maps, never its conversations) and edit them, including copying skills from any template or mission. All templates are visible to every operator. Needs an ADR first: the store, the install step, the migration of drafts, and whether operators may edit others' templates. Product decisions: [catalog-review.md, decision 6](docs/plans/catalog-review.md) |
| **Interactive apps** ✅ on dev 2026-11-21 | Issue [#42](https://github.com/arnadu/magi_v3/issues/42), [ADR-0037](docs/adr/0037-interactive-apps.md). Built in seven slices: (a) the machine firewall through `magi-net` (nftables; closed F-081, the private-network exposure); (b) the app supervisor and request files; (c) the monitor server's hop; (d) the apps host `magi-apps-dev` (a port per app, its own site); (e) opening from the control plane, slots on `missionApps`; (f) the cockpit's Apps tab; (g) the `serve-app` skill. Kinds: JupyterLab with collaboration, Gradio, static site. First app opened live on `houseplant-grand-hotel` (a `site`). Found on the way: the control plane ran Express 5 while its tests ran 4 (aligned, ef8dac8). Then (2026-11-22): a Gradio app (Household Economist) and a notebook (météo) used live; agents' Python environments (`python-env` skill, `$WORKDIR/.venv` layered on the platform's, used by scripts, jobs and apps); the scientific stack and widgets in the image; `daemon-apps.integration.test.ts` (J-22, A-10); live hostile checks recorded in the ADR. Remaining before #42 closes: MAGI DEV's review of the implementation (appsec, code review, docs, QA, sent 2026-11-22). Left for later: the outbound firewall (Gradio's `share=True`, tunnels) and a per-uid loopback rule (an agent's own server outside the app range is reachable by its teammates), both with security testing below; per-app memory limits; whether 1 GB is still the right default machine for missions that serve notebooks. |
| **pi-ai 1.x** (proposed 2026-11-22) | We are on `@earendil-works/pi-ai` 0.82.1 (July); 1.6.0 is current. Its generated registry is what a config's model is priced against, so every model released since July is refused unless added by hand to `PLATFORM_OPENROUTER_MODELS` (`models.ts`, first entry `tencent/hy4-flash`; a test fails when the registry ships one of its ids). A major-version jump on the path every LLM call takes: API changes, the cost patch (`patches/`) to re-port, integration tests with real calls. Alternative worth weighing: validate against OpenRouter's live catalog, which the platform already fetches for pricing. |
| **Fly access for the copilots and MAGI DEV** (raised 2026-11-23, postponed) | Prompted by AI News Digest's two-day outage (2026-11-21→23): the daemon failed at every boot, and the control copilot could not see why while Fly held the evidence. Done since: the copilot reads the last exit and the machine's log from Fly, owner-scoped (`fly-machine-diagnostics.ts`), and a `machine-down` alert. Open: should the copilots, and MAGI DEV's agents, get wider Fly access (a CLI, more read views)? It matters for resilience, but today's only token (`FLY_API_TOKEN_MACHINES`) covers every tenant's machines, reaches root shells over `flyctl ssh`, and would bypass the operator's confirmation; the control copilots share one OS identity (TB-15). Before deciding: (1) what Fly lets a token be limited to (read-only, one app, no SSH, no logs of other apps); (2) what MAGI DEV needs to see (deploy health, control-plane logs, a mission's crash, image versions); (3) the governance engine (sprint 31), for who may approve which action. A read-only Tool API proxy in the `data-*` pattern is the likely shape for MAGI DEV. |
| **Security testing and detection** (agreed 2026-11-21, after interactive apps; made concrete 2026-11-23 in [security-assurance-plan.md](docs/plans/security-assurance-plan.md), proposed: scanners, an attack matrix generated from the catalog, the mission image as a CI sandbox, and MAGI DEV's agents reduced to triage under mechanical acceptance) | A test plan from appsec, as a plan only, from the trust-boundaries table and the `sec.*` invariants: (1) read-only checks of the deployed configuration in CI (no public IPs or services on the missions apps, secrets per app, image user, sudoers, listening ports); (2) repository tests that try to defeat each guard, named by invariant; (3) scripted live probes inside our own Fly organization, run by the operator after Fly acknowledges them; (4) light outside-in checks of the public endpoints. In parallel, a list of detections per boundary (a listener beyond loopback, repeated authentication failures, refused egress, refused job files), with G-5 alerting for those that need it. Agents design and judge; they never run probes: no agent-enforced scope, a shared private network and database, Fly's acceptable-use policy, and secrets that would reach an agent. Checked 2026-11-21: the missions apps have no public IPs and no machine has public services. |

---

## Post-MVP (after Sprint 27)

| Item | Notes |
|------|-------|
| Independent auditor agent | A reviewer agent outside any mission team that periodically checks missions for behaviour inconsistent with their objectives (unexpected tools, spend, external writes, config changes by the copilot) and reports to the operator. Detection layer for prompt injection and drift that structural controls do not stop (accepted A-006..A-008). Proposed 2026-10-18 |
| Multi-tenant + billing | Per-user API key (BYOK); usage-based billing; tenant isolation beyond shared system key |
| Evaluation harness | Golden scenarios for structural/policy outcomes; CI regression suite ([#45](https://github.com/arnadu/magi_v3/issues/45)) |
| Mission builder UI | Guided copilot flow + form-based config; `DestroyMission` tool |
| `ProcessMore(artifactId)` tool | Resume document processing past the automatic limit (PDF pages beyond vision cap, nested ZIPs, chart-only sheets) |
| RAG facility | MongoDB Atlas Vector Search (`$vectorSearch`); deferred until a mission demonstrably exhausts context on its own collected data |
| Generic operator-managed secret registry | Lets a skill call any key-protected external API without the raw key ever reaching agent-authored code — generalizes 28e's CR-04 job-env proxy fix (scoped local proxy, no reusable credential in the job's env) from three hardcoded data-provider keys to an operator-editable, named-secret registry. Sequenced after Sprint 29: storing arbitrary operator secrets in MongoDB raises the same at-rest-encryption question Sprint 29 already has to answer, so this reuses that answer rather than inventing a second one. |
| Extract-before-destroy | Push git history to remote or extract to MongoDB before `destroyMission` deletes the volume, if audit requirements arise |
| Interactive HTML preview in Files | Sandboxed `<iframe srcdoc sandbox="allow-scripts">` for agent-authored dashboards — full design: [docs/implementation-history.md](docs/implementation-history.md), "Deferred design — Interactive HTML preview in Files" |

---

## Reference

The original sprint-by-sprint pre-implementation plans (including rejected designs for Temporal,
Redis, MinIO, and MockLLMProvider) are preserved at
[docs/discarded/sprint-plans.md](docs/discarded/sprint-plans.md).
