# MAGI V3 Roadmap

<!-- Generated from docs/roadmap.json by config/teams/magi-dev/skills/product-roadmap/scripts/roadmap.py; edit the JSON, not this file. -->

Updated 2026-12-05 by the product manager (for now the developer, Claude Code, acting for the sponsor). Status: draft: restructured from MAGI_V3_ROADMAP.md on 2026-12-05, for the sponsor to review.

## Vision

Teams of AI agents that run long-horizon missions on their own: writing and running code, browsing the web, processing data, coordinating with each other and publishing work products, within limits and approvals the operator controls. The flagship mission is MAGI DEV, a team that runs MAGI's own development; the first use case was an equity research team producing market briefs and sector reports with full citations.

## How to read this

Work is grouped in **themes**, and each theme holds **deliverables**: outcomes a user would notice, with an id that never changes (`GOV-1`, and `GOV-1.2` for a part). **Priorities** rank the deliverables to do next; the development lead decides whether the first one goes ahead or waits behind a fix. Each issue is placed once: in a deliverable or in the issue triage. Status: ⬜ planned · 🔄 in progress · ✅ done · ⏸ parked · ✖ dropped. What each past sprint built: [docs/implementation-history.md](docs/implementation-history.md).

## Priorities

1. **DEV-1** MAGI DEV directs the developer's work (phase 0) (🔄 in-progress). Sprint 30 is in progress; every later item is directed by it. The lead is not launched until the platform supports supervision. *(the sponsor's decision, 2026-12-05)*
2. **SPEND-1** Every dollar is counted, capped and visible (⬜ planned). Spend is the sponsor's first concern, and #54 is a prerequisite of DEV-2. The old roadmap spread this work across 28h and its backlogs. *(proposed, not yet decided, 2026-12-05)*
3. **RUN-1** Missions run unattended, and say so when they cannot (⬜ planned). The plan of 2026-11-09 puts 28h before 31; #95 and G-5 are prerequisites of DEV-2. *(the sponsor's decision, 2026-11-09)*
4. **GOV-1** One place to approve what agents ask to do (governance engine) (⬜ planned). The plan of 2026-11-09, after 28h; needed by DEV-2. *(the sponsor's decision, 2026-11-09)*
5. **GOV-2** Agents use outside services without holding their keys (API gateway) (⬜ planned). The plan of 2026-11-09, after 31; needed by DEV-2. *(the sponsor's decision, 2026-11-09)*
6. **DEV-2** MAGI DEV on its own installation (phase 1) (⬜ planned). The plan of 2026-11-09; depends on SPEND-1, RUN-1, GOV-1 and GOV-2. *(the sponsor's decision, 2026-11-09)*
7. **OPS-1** The operator sees and controls everything from the cockpit (⬜ planned). Not in the old roadmap's sequence; user adoption depends on it. *(proposed, not yet decided, 2026-12-05)*
8. **OPS-2** Editable templates (⬜ planned). Agreed in the catalog review (decision 6), not yet sequenced. *(the sponsor's decision, 2026-11-19)*

## Questions for the sponsor

- **Q-1** (2026-12-05): The old objective named the equity research team as the primary use case; since 2026-11-09 the flagship is MAGI DEV. Is the vision above right?
- **Q-2** (2026-12-05): Ranks 2 (SPEND-1) and 7 (OPS-1) are proposals. Keep them?
- **Q-3** (2026-12-05): Sprint 28c was closed 'except CR-05'. What is CR-05, and is it still open?
- **Q-4** (2026-12-05): The post-MVP 'interactive HTML preview in Files' looks done (HTML previews in sandboxed iframes, TB-20). Can it be dropped?
- **Q-5** (2026-12-05): Traceability T3: does the code queue's catalog briefing (2026-12-02) count as part of it, or is T3 still owed as written?
- **Q-6** (2026-12-05): Onboarding and the usage dashboard (OPS-4): still wanted, and for whom?

## Themes and deliverables

### DEV · MAGI DEV: the software factory

A team of agents runs MAGI's own life cycle, from triage to direction of the developer, and later on its own installation.

#### DEV-1 · MAGI DEV directs the developer's work (phase 0)

- 🔄 **in-progress** · sprint 30 · for sponsor, developer · concerns: code-quality, spend
- **Problem today:** The reviewers find defects, but nobody decides which one the developer should fix next, or whether a fix should come before the product's next item. The sponsor does this by hand, from many reports.
- **Done when:** A product manager keeps the roadmap and the priorities with the sponsor; a development lead picks the developer's next item, manages the reviewers, and keeps the sponsor agreeing with the direction and its cost.
- **Includes:** docs [magi-dev-requirements.md](docs/plans/magi-dev-requirements.md), [security-assurance-plan.md](docs/plans/security-assurance-plan.md)
- **Parts:**
  - ✅ **DEV-1.1** Reviewers that check what they claim: appsec triages security alerts and the code reviewer every change through the review pipeline, within budgets; the documenter checks documentation; findings go to one register; a citation gate rejects references that do not exist; fixes are claimed in commits and verified by the finding's owner.
  - 🔄 **DEV-1.2** Traceability: the code checked against the product catalog: T3: the trace's reports reach the reviewers and a run is measured against known answers. T4: ADR rules with what they govern and what enforces them, and dependency rules checked by dependency-cruiser.
  - ⬜ **DEV-1.3** Supervision support in the platform: A supervisor reads its own reports' objectives, KPIs, tasks, spend and mental maps (agents whose supervisor field names it), and a platform skill describes how a supervisor and its reports work together.
  - ⬜ **DEV-1.4** The developer's mail address: Agents mail `developer`; the developer reads that mailbox and posts from it through admin-only control-plane routes, with a script and a session-start hook. A future coding agent can take the same id.
  - ⬜ **DEV-1.5** The product manager: An agent keeps the roadmap (this file) and the open issues' triage with the sponsor, in the mission; the developer transcribes its version into the repository.
  - ⬜ **DEV-1.6** The development lead (after DEV-1.3, DEV-1.4, DEV-1.5): The lead picks the developer's next item, manages the reviewers, and touches base with the sponsor.

#### DEV-2 · MAGI DEV on its own installation (phase 1)

- ⬜ **planned** · sprint 33 · for sponsor · concerns: code-quality
- **Problem today:** MAGI DEV only reads the repository, on the dev installation.
- **Done when:** MAGI DEV runs on its own installation and sees production through a read-only operations API and GitHub, with community, planning and monitoring reports.
- **Includes:** docs [magi-dev-requirements.md](docs/plans/magi-dev-requirements.md)
- **Depends on:** SPEND-1, RUN-1, GOV-1, GOV-2

#### DEV-3 · MAGI DEV's later phases

- ⬜ **planned** · for sponsor · concerns: code-quality, architecture-security
- **Problem today:** MAGI DEV cannot act on production, release, or test changes in isolation.
- **Done when:** The production Ops API's action tier (A), mission rollout and rollback (F), GitHub release control (B), a staging installation (C) and an in-VM sandbox (D).
- **Includes:** docs [magi-dev-requirements.md](docs/plans/magi-dev-requirements.md)
- **Depends on:** DEV-2

### SPEND · Spend under control

Every cost is counted, capped and visible, and nothing is paid for that does no work.

#### SPEND-1 · Every dollar is counted, capped and visible

- ⬜ **planned** · for sponsor, operator · concerns: spend
- **Problem today:** Some LLM spend is not metered or not counted in usage: BrowseWeb's own calls, reflection, retried calls and a failed call-log write. Conversation history grows without limit and drives the database bill. The operator cannot see spend across missions, and the copilots cannot explore it.
- **Done when:** Every call is metered and counted against its agent's limit, storage stops growing without bound, and the operator and the copilots see what is spent where, against its limit.
- **Includes:** issues [#77](https://github.com/arnadu/magi_v3/issues/77), [#93](https://github.com/arnadu/magi_v3/issues/93), [#54](https://github.com/arnadu/magi_v3/issues/54), [#106](https://github.com/arnadu/magi_v3/issues/106) · findings: CST-7 to CST-11 (sprint-28f audit, not yet verified)

#### SPEND-2 · Idle missions sleep

- ⬜ **planned** · for sponsor, operator · concerns: spend
- **Problem today:** Since ADR-0042 a suspend is the operator's hold and nothing wakes it, so a mission whose schedules must run stays running, and paid for, between them.
- **Done when:** The platform stops an idle mission's machine and wakes it for its schedules and mail.
- **Includes:** docs [0042-suspend-holds.md](docs/adr/0042-suspend-holds.md)
- **Notes:** Worth it once machine time between runs is a visible share of the bill.

#### SPEND-3 · Finished and suspended missions release their resources

- ⏸ **parked** · for operator · concerns: spend
- **Problem today:** Each suspended mission parks a stopped machine that counts against the machine limit, and nothing archives finished missions.
- **Done when:** Finished missions can be archived, and suspended ones do not hold machines.
- **Includes:** issues [#76](https://github.com/arnadu/magi_v3/issues/76), [#71](https://github.com/arnadu/magi_v3/issues/71)
- **Why parked:** Deferred 2026-10-16.

### RUN · Missions run unattended

Missions keep running without supervision, and say so when they cannot.

#### RUN-1 · Missions run unattended, and say so when they cannot

- ⬜ **planned** · sprint 28h · for operator · concerns: adoption
- **Problem today:** A mission can fail quietly: scheduled jobs lost, messages marked delivered that never arrive, a status corrected only when someone opens the mission, a stopped machine still shown as running, a daemon that hangs instead of restarting, a machine thrashing for memory with no alert. Nothing warns the operator outside the cockpit.
- **Done when:** These failures are fixed, or detected and reported, and the operator is alerted outside the cockpit when a mission needs them.
- **Includes:** issues [#88](https://github.com/arnadu/magi_v3/issues/88), [#89](https://github.com/arnadu/magi_v3/issues/89), [#90](https://github.com/arnadu/magi_v3/issues/90), [#95](https://github.com/arnadu/magi_v3/issues/95), [#97](https://github.com/arnadu/magi_v3/issues/97), [#104](https://github.com/arnadu/magi_v3/issues/104), [#105](https://github.com/arnadu/magi_v3/issues/105), [#3](https://github.com/arnadu/magi_v3/issues/3), [#4](https://github.com/arnadu/magi_v3/issues/4), [#110](https://github.com/arnadu/magi_v3/issues/110), [#111](https://github.com/arnadu/magi_v3/issues/111), [#112](https://github.com/arnadu/magi_v3/issues/112), [#113](https://github.com/arnadu/magi_v3/issues/113), [#115](https://github.com/arnadu/magi_v3/issues/115) · docs [operational-resilience.md](docs/operational-resilience.md) · also: resilience gaps G-5, G-2, G-11, G-12; running → error is not implemented (found 2026-11-23)

### GOV · Governance and security architecture

What agents may do is decided by policy and approval, not by trust, and the architecture has no flaw that only a redesign could fix.

#### GOV-1 · One place to approve what agents ask to do (governance engine)

- ⬜ **planned** · sprint 31 · for operator · concerns: architecture-security, adoption
- **Problem today:** What agents propose reaches the operator as cards scattered across chats, and some actions need no approval at all: the mission copilot can pause agents or change the spend cap on its own.
- **Done when:** A decisions inbox gathers everything awaiting the operator, and the platform enforces gates on work, as a general module piloted on meteo; a mission without a policy behaves as today.
- **Includes:** issues [#87](https://github.com/arnadu/magi_v3/issues/87) · docs [magi-dev-requirements.md#governance-engine-deliverable-e](docs/plans/magi-dev-requirements.md#governance-engine-deliverable-e) · findings: F-026; F-031 (a gate for this sprint)
- **Depends on:** RUN-1
- **Parts:**
  - ⬜ **GOV-1.1** The decisions inbox: One inbox over today's pending actions replaces the chat cards.
  - ⬜ **GOV-1.2** Policy engine, decision requests and stage gates (after GOV-1.1): Cedar policies, decision requests, forms and stage gates on tasks: on meteo, a chapter moves draft → content-reviewed → approved by a committee chaired by the user → published.
  - ⬜ **GOV-1.3** Governance in every agent's prompt and mental map (after GOV-1.2): A governance section in each agent's prompt and a managed #governance mental-map region.
  - ⬜ **GOV-1.4** Committee procedure (after GOV-1.2): Independent votes, dissent kept, and a brief for the user.

#### GOV-2 · Agents use outside services without holding their keys (API gateway)

- ⬜ **planned** · sprint 32 · for operator, agents · concerns: architecture-security
- **Problem today:** Each external data source needs a hand-built proxy, and agents' programs have no egress policy.
- **Done when:** One gateway reaches any external API on an agent's behalf, under a policy, with an audit record, and the agent never sees the key; as a general module piloted on gold-digest.
- **Includes:** docs [magi-dev-requirements.md#external-api-access-deliverable-g](docs/plans/magi-dev-requirements.md#external-api-access-deliverable-g) · also: absorbs the post-MVP 'generic operator-managed secret registry'
- **Depends on:** GOV-1
- **Parts:**
  - ⬜ **GOV-2.1** The first data source through the gateway: One of them goes through the gateway (its own process and OS identity, ApiCall, a connector file, audit) and its old proxy code is removed; then the other two.
  - ⬜ **GOV-2.2** Grants and the egress policy (after GOV-2.1): Cedar grants (one engine with GOV-1.2) and an egress policy for agents' programs (H).
  - ⬜ **GOV-2.3** The credential broker (after GOV-2.2): Short-lived credentials minted per use, once something needs minting (MAGI DEV's GitHub App tokens, or per-job OpenRouter keys).
  - ⬜ **GOV-2.4** The documenter's pull requests through the git proxy (after GOV-2.1): It opens documentation pull requests through its own GitHub App, limited to documentation paths, never merging.

#### GOV-3 · Close the security gaps the catalog names

- ⬜ **planned** · for operator · concerns: architecture-security
- **Problem today:** The code does not yet do what the catalog's security invariants say: the proxy forwards routes only copilots need, ownership has two homes, secrets are not redacted from records, anomaly text reaches the copilots unmarked, and the copilots' shells have no settled reach.
- **Done when:** Each security catalog gap below is closed or its invariant changed by decision.
- **Notes:** The development lead may pick any of them as a fix.

#### GOV-4 · Every change records who asked for it

- ⬜ **planned** · for operator · concerns: architecture-security
- **Problem today:** Every pause and resume is recorded as 'operator', whether the cockpit, the control copilot or the mission copilot asked.
- **Done when:** The caller's identity reaches the route and is recorded.
- **Includes:** findings: CR-014

#### GOV-5 · Security testing and detection plan

- ⬜ **planned** · for sponsor · concerns: architecture-security
- **Problem today:** Guards are reviewed but not tested against attack, and few attacks would be detected.
- **Done when:** A test plan from appsec (configuration checks in CI, repository tests that try to defeat each guard, scripted probes run by the operator) and detections per trust boundary. Agents never probe live systems.
- **Includes:** docs [security-assurance-plan.md](docs/plans/security-assurance-plan.md)

#### GOV-6 · Fly access for the copilots and MAGI DEV

- ⬜ **planned** · for operator, agents · concerns: architecture-security, adoption
- **Problem today:** The copilots cannot see why a machine fails while Fly holds the evidence, but the only token reaches every tenant's machines and root shells.
- **Done when:** Read-only access scoped below that token, once tokens can be limited and approvals governed.
- **Depends on:** GOV-1

#### GOV-7 · An independent auditor agent

- ⏸ **parked** · for operator · concerns: architecture-security
- **Problem today:** Prompt injection and drift that structural controls do not stop go unnoticed (accepted A-006 to A-008).
- **Done when:** An agent outside any mission team checks missions for behaviour inconsistent with their objectives and reports to the operator.
- **Why parked:** Post-MVP.

### OPS · Operator experience

An operator sees and controls everything from the cockpit, and starts missions easily.

#### OPS-1 · The operator sees and controls everything from the cockpit

- ⬜ **planned** · for operator · concerns: adoption
- **Problem today:** Some things can only be done by asking a copilot, or not at all: pause or resume an agent, see an agent's private files, see every sub-agent's transcript, create a schedule by hand, inspect a draft's configuration, use the cockpit on a phone.
- **Done when:** Every operation in the catalog that an operator may ask for has a cockpit control.
- **Includes:** issues [#116](https://github.com/arnadu/magi_v3/issues/116), [#118](https://github.com/arnadu/magi_v3/issues/118), [#108](https://github.com/arnadu/magi_v3/issues/108), [#47](https://github.com/arnadu/magi_v3/issues/47), [#57](https://github.com/arnadu/magi_v3/issues/57)

#### OPS-2 · Editable templates

- ⬜ **planned** · for operator · concerns: adoption
- **Problem today:** Templates are read-only files: an operator cannot start a mission from a running one, or share a team's setup.
- **Done when:** Operators create and edit templates (blank, cloned, or from a running mission), and launching one asks only for a name.
- **Includes:** docs [catalog-review.md](docs/plans/catalog-review.md)
- **Notes:** Agreed 2026-11-19 (catalog review, decision 6); an ADR first.

#### OPS-3 · Configuration changes while the mission runs

- ⬜ **planned** · for operator · concerns: adoption
- **Problem today:** Every configuration change needs the mission suspended.
- **Done when:** Changes apply while the mission runs; only an agent whose mental map changes waits until it is paused.

#### OPS-4 · Onboarding and a usage dashboard

- ⬜ **planned** · for operator · concerns: adoption
- **Problem today:** A new operator has no guided start, and no dashboard of their usage.
- **Done when:** To be defined.
- **Notes:** Scoped out of 28h on 2026-11-09.

#### OPS-5 · Mission builder

- ⏸ **parked** · for operator · concerns: adoption
- **Problem today:** Building a mission means writing its configuration with a copilot.
- **Done when:** A guided copilot flow with a form-based configuration, and a DestroyMission tool.
- **Why parked:** Post-MVP.

### AGENT · What agents can do

Agents' tools and memory make them more capable and more reliable.

#### AGENT-1 · Edit one objective without rewriting the tree

- ⬜ **planned** · for operator, agents · concerns: adoption
- **Problem today:** Changing one field means sending the whole objectives tree back, and a model retyping it drifts: it has corrupted MAGI DEV's objectives twice.
- **Done when:** An EditObjective tool changes one objective's fields, and EditObjectiveTree reports what changed besides what was asked.

#### AGENT-2 · The mission copilot edits other agents' mental maps

- ⬜ **planned** · for operator · concerns: adoption
- **Problem today:** Correcting an agent's mental map needs the developer.
- **Done when:** The mission copilot can edit any agent's mental map, protected regions included, on the operator's request.
- **Includes:** issues [#114](https://github.com/arnadu/magi_v3/issues/114)

#### AGENT-3 · Agents recall by meaning

- ⬜ **planned** · for agents · concerns: adoption
- **Problem today:** Agents search their past by keywords only.
- **Done when:** To be defined by an investigation: embeddings and a vector index, what to embed, the cost per message, and whether recall improves on agents' own past queries. A RAG facility over a mission's collected data later, when a mission runs out of context on it.

#### AGENT-4 · New models without hand-made entries (pi-ai 1.x)

- ⬜ **planned** · for operator · concerns: adoption, code-quality
- **Problem today:** Every model released since July is refused unless added to the platform by hand.
- **Done when:** MAGI runs on pi-ai 1.x, or validates models against OpenRouter's live catalog.

#### AGENT-5 · Interactive apps: what was left for later

- ⬜ **planned** · for operator, agents · concerns: architecture-security
- **Problem today:** Apps have no outbound firewall (Gradio's share, tunnels), an agent's own server outside the app range is reachable by its teammates, and apps have no memory limits.
- **Done when:** An outbound firewall for apps, a per-user loopback rule, and per-app memory limits.
- **Includes:** docs [0037-interactive-apps.md](docs/adr/0037-interactive-apps.md)

#### AGENT-6 · Process documents past the automatic limit

- ⏸ **parked** · for agents · concerns: adoption
- **Problem today:** Document processing stops at fixed limits: PDF pages beyond the vision cap, nested ZIPs, chart-only sheets.
- **Done when:** A ProcessMore(artifactId) tool resumes past the limit.
- **Why parked:** Post-MVP.

### QUAL · Engineering quality

Behaviour is tested the way operators use it, and research quality is measured.

#### QUAL-1 · Operator stories played against the real copilots, and research quality measured

- ⬜ **planned** · for developer · concerns: code-quality, adoption
- **Problem today:** Nothing plays the operator's stories against the real copilots, and research quality is not measured.
- **Done when:** Scripted-model seam tests on every push and real-model scenarios nightly, with state assertions and friction budgets; the same runner serves the evaluation harness and MAGI DEV's known-answer tests.
- **Includes:** issues [#45](https://github.com/arnadu/magi_v3/issues/45) · docs [scenario-test-harness.md](docs/plans/scenario-test-harness.md)
- **Size:** about 7 days in 5 steps (plan)

### TENANT · Ready for paying tenants

What must exist before anyone pays: encrypted data, a rehearsed restore, billing.

#### TENANT-1 · Mission data encrypted at rest

- ⏸ **parked** · sprint 29 · for operator · concerns: architecture-security
- **Problem today:** Fly and MongoDB can read mission data at rest.
- **Done when:** Application-level encryption of mission data, and LLM routing that limits provider retention.
- **Includes:** docs [0026-sensitive-data-encryption-direction.md](docs/adr/0026-sensitive-data-encryption-direction.md)
- **Why parked:** After DEV-2 (sprint 33); needs a research pass first (key management, key custody, migration).
- **Notes:** Re-scoped 2026-11-09: under the single-tenant assumption the per-tenant credential half is no longer needed, and credential storage moves to the gateway's broker (GOV-2.3).

#### TENANT-2 · A rehearsed database restore

- ⏸ **parked** · for operator · concerns: architecture-security
- **Problem today:** The cluster has backups, but no restore runbook, and no recovery time measured.
- **Done when:** A written runbook with recovery targets, rehearsed once.
- **Includes:** issues [#70](https://github.com/arnadu/magi_v3/issues/70)
- **Why parked:** Scoped out of 28h on 2026-11-09: owed before paying tenants.

#### TENANT-3 · Multi-tenant billing

- ⏸ **parked** · for operator · concerns: spend
- **Problem today:** All missions run on the platform's own keys, with no billing.
- **Done when:** Per-user keys or usage-based billing, and tenant isolation beyond a shared key.
- **Depends on:** TENANT-1
- **Why parked:** Post-MVP.

#### TENANT-4 · Keep a mission's history when it is destroyed

- ⏸ **parked** · for operator · concerns: architecture-security
- **Problem today:** Destroying a mission deletes its volume and its git history.
- **Done when:** The history is pushed to a remote or extracted before the volume is deleted.
- **Why parked:** Post-MVP, if audit requirements arise.

## Backlog: catalog gaps

Where the code does not yet do what the approved catalog says ([operations.md](docs/product/operations.md)). The trace reports each one until it is fixed, unless the catalog marks it `planned`.

| Gap | Catalog | Deliverable | What is missing |
|---|---|---|---|
| Spend for the copilots | `spend.report` | SPEND-1 | The control copilot has no tool to see or explore a mission's spend; neither copilot receives regular cost reports. One cost calculation behind every figure. |
| Configuration and spend in view | `platform.config-in-view, platform.spend-in-view` | SPEND-1 | The operator sees and edits every parameter, the platform's safety bounds included, and sees every cost against its limit: first work-queue budgets in the mission config and a Work queues card, background-job spend as its own line. |
| Keep the status in step with the machine | `mission.reconcile (planned), invariant mission.status-follows-machine` | RUN-1 | No timer reconciles a mission's stored status with its machine; only scripts/reconcile-mission-state.mjs, by hand. |
| Cockpit controls | `agent.pause, agent.resume, file.read, spend.report` | OPS-1 | No cockpit control to pause or resume an agent, to view an agent's workdir, or to see spend across one's missions (GET /api/usage has no caller); GET /api/models and the monitor's GET /mailbox have no caller either. |
| Configuration changes while the mission runs | `mission.change-config, invariant mental-map.edit-between-turns` | OPS-3 | PUT /api/missions/:id/config refuses unless the mission is suspended. |
| Editable templates | `template.* (planned)` | OPS-2 | See OPS-2. |
| Narrow the proxy | `sec.authenticated, sec.authorized` | GOV-3 | The proxy forwards every monitor route to the mission's owner, including routes that exist only for the copilots' tools and the control plane. |
| One home for mission ownership | `sec.authorized` | GOV-3 | mission-resource-routes.ts keeps its own copy of userFilter (mission-scope.ts). |
| Secrets kept out of records | `sec.secrets-not-recorded` | GOV-3 | Nothing redacts secrets before logs, conversations or model-call records are written. |
| Untrusted text in the copilots' inboxes | `sec.untrusted-text-labelled` | GOV-3 | Anomaly text relayed to the copilots is not marked as data (AN1). |
| The copilots' shells | `agent.shell (CC and MC rules)` | GOV-3 | An ADR and a threat-model update on what each copilot's shell may reach, its identity and its credential, before any code (decision 7). |

## Open issues outside the deliverables

Defects, security and code quality rather than product: the development lead weighs them with the findings register.

- **security:** [#66](https://github.com/arnadu/magi_v3/issues/66), [#67](https://github.com/arnadu/magi_v3/issues/67), [#75](https://github.com/arnadu/magi_v3/issues/75), [#78](https://github.com/arnadu/magi_v3/issues/78)
- **bugs:** [#91](https://github.com/arnadu/magi_v3/issues/91), [#94](https://github.com/arnadu/magi_v3/issues/94), [#62](https://github.com/arnadu/magi_v3/issues/62), [#65](https://github.com/arnadu/magi_v3/issues/65), [#31](https://github.com/arnadu/magi_v3/issues/31)
- **quality:** [#44](https://github.com/arnadu/magi_v3/issues/44), [#68](https://github.com/arnadu/magi_v3/issues/68), [#69](https://github.com/arnadu/magi_v3/issues/69), [#72](https://github.com/arnadu/magi_v3/issues/72), [#74](https://github.com/arnadu/magi_v3/issues/74), [#96](https://github.com/arnadu/magi_v3/issues/96)

Fixed, issue still open: [#92](https://github.com/arnadu/magi_v3/issues/92), [#109](https://github.com/arnadu/magi_v3/issues/109), [#117](https://github.com/arnadu/magi_v3/issues/117), [#119](https://github.com/arnadu/magi_v3/issues/119). Fixed on main between 2026-12-02 and 12-04; closing them is a GitHub write the sponsor confirms.

## History

| Sprint | What it built |
|---|---|
| 0 | Architecture freeze: six ADRs |
| 1 | Inner loop, persistence, CLI |
| 2 | Multi-agent: team config, mailbox, orchestration |
| 3 | Web tools: FetchUrl, InspectImage, SearchWeb; artifacts |
| 4 | Identity and workspace: OS users, ACLs, subprocess isolation |
| 5 | Agent skills |
| 6 | Persistent daemon, scheduled messages |
| 7 | BrowseWeb |
| 8 | Equity research MVP (gold-digest) |
| 9 | Context management: compaction, reflection, call log |
| 10 | Research tool |
| 11 | Dashboard UX |
| 12 | Data factory: Tool API, background jobs |
| 13 | Hardening: threat model, findings tracker, quality gates |
| 14 | Cloud: Fly.io execution and control planes |
| 15 | Developer onboarding, CI quality gate |
| 16 | Model selection (OpenRouter), templates |
| 17 | Concurrent dispatcher |
| 18 | Dashboard UI rewrite |
| 19 | Control-plane copilot, confirmed actions |
| 20 | Control plane UX: config editor, home screen, quick launch |
| 21 | In-session context management |
| 22 | Copilot unification, per-agent tool lists |
| 23 | Authentication and multi-user |
| 24 | Budget hardening and alignment signals |
| 25 | File I/O and artifacts |
| 26a-c | Outcome-oriented cockpit: objectives, cost tracking, structured config |
| 27 | UI consolidation: the MVP milestone |
| 28a | Reliability fixes from live use |
| 28b | Mission preparation, and a separate beta installation |
| 28c | Security fixes CR-01 and CR-02, daemon decomposition (CR-05 left open) |
| 28d | Live-bug fixes: spend cap, crash handlers, dispatch gap |
| 28e | Critical security fixes: BrowseWeb SSRF, keys out of jobs |
| 28f | Third-party audit remediation |
| 28g | Resource management: temporary upgrades, resource oversight |
| between | Image generation (ADR-0035), interactive apps (ADR-0037), agents' Python environments, one spend limit per agent covering its jobs |

The original pre-implementation sprint plans, including rejected designs, are in [docs/discarded/sprint-plans.md](docs/discarded/sprint-plans.md).
