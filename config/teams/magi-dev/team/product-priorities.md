# Product priorities

<!-- Generated from product-priorities.json by product-backlog/scripts/priorities.py; edit the JSON, not this file. -->

Updated 2026-12-05 by the product manager (for now the developer, Claude Code, acting for the sponsor). Status: draft: for the sponsor to confirm, reorder or rewrite.

What MAGI should become next, as outcomes for the people who use it. Each item has a key (`P-NN`) that does not change when the order does. The development lead does not reorder the ranked items: it decides whether the first unfinished one goes ahead now, or waits behind a defect, a vulnerability or another need of the team.

## Ranked

### 1. MAGI DEV directs the developer's work (P-01)

- **Progress:** in-progress · **Concerns:** code-quality, spend · **For:** sponsor, developer
- **Problem today:** The reviewers find defects, but nobody decides which one the developer should fix next, or whether a fix should come before the product's next item. The sponsor does this by hand, from many reports.
- **Done when:** A development lead picks the developer's next item, manages the reviewers, and keeps the sponsor agreeing with the direction and its cost. The developer and the lead talk through a mail address of the developer's own.
- **Includes:** roadmap: 30; 30t; Near-term: Supervision support; Near-term: The developer's mail address · also: the development lead (designed 2026-12-05, docs/plans/magi-dev-requirements.md)
- **Size:** supervision support and the developer address: a few days each, not yet estimated
- **Why this rank:** Sprint 30 is in progress; every later item is directed by it. The lead is not launched until the platform supports supervision. (the sponsor's decision, 2026-12-05)

### 2. Every dollar is counted, capped and visible (P-02)

- **Progress:** not-started · **Concerns:** spend · **For:** sponsor, operator
- **Problem today:** Some LLM spend is not metered or not counted in usage: BrowseWeb's own calls, reflection, retried calls and a failed call-log write (the audit's CST-7 to CST-11, not yet verified). Conversation history grows without limit and drives the database bill. The operator cannot see spend across their missions in the cockpit, and the copilots cannot explore it.
- **Done when:** Every call is metered and counted against its agent's limit, storage stops growing without bound, and the operator and the copilots can see what is spent where.
- **Includes:** issues [#77](https://github.com/arnadu/magi_v3/issues/77), [#93](https://github.com/arnadu/magi_v3/issues/93), [#54](https://github.com/arnadu/magi_v3/issues/54), [#106](https://github.com/arnadu/magi_v3/issues/106) · roadmap: 28h: spend-metering gaps; Near-term: Automatic sleep for idle missions (later) · catalog gaps: Spend for the copilots; Configuration and spend in view
- **Size:** not yet estimated
- **Why this rank:** Spend is the sponsor's first concern, and #54 is a prerequisite of P-06. The roadmap spreads this work across 28h and its backlogs. (proposed, not yet decided, 2026-12-05)

### 3. Missions run unattended, and say so when they cannot (P-03)

- **Progress:** not-started · **Concerns:** adoption · **For:** operator
- **Problem today:** A mission can fail quietly: scheduled jobs lost, messages marked delivered that never arrive, a status corrected only when someone opens the mission, a daemon that hangs instead of restarting, a machine thrashing for memory with no alert. Nothing warns the operator outside the cockpit.
- **Done when:** These failures are fixed, or detected and reported, and the operator is alerted outside the cockpit when a mission needs them.
- **Includes:** issues [#88](https://github.com/arnadu/magi_v3/issues/88), [#89](https://github.com/arnadu/magi_v3/issues/89), [#90](https://github.com/arnadu/magi_v3/issues/90), [#95](https://github.com/arnadu/magi_v3/issues/95), [#97](https://github.com/arnadu/magi_v3/issues/97), [#104](https://github.com/arnadu/magi_v3/issues/104), [#105](https://github.com/arnadu/magi_v3/issues/105), [#3](https://github.com/arnadu/magi_v3/issues/3), [#4](https://github.com/arnadu/magi_v3/issues/4), [#110](https://github.com/arnadu/magi_v3/issues/110), [#111](https://github.com/arnadu/magi_v3/issues/111), [#112](https://github.com/arnadu/magi_v3/issues/112), [#113](https://github.com/arnadu/magi_v3/issues/113), [#115](https://github.com/arnadu/magi_v3/issues/115) · roadmap: 28h: reliability; Operational resilience gaps: G-5 · catalog gaps: Keep the status in step with the machine
- **Size:** not yet estimated
- **Why this rank:** The roadmap puts 28h before 31; #95 and G-5 are prerequisites of P-06. (the sponsor's decision, 2026-11-09)

### 4. One place to approve what agents ask to do (governance engine) (P-04)

- **Progress:** not-started · **Concerns:** architecture-security, adoption · **For:** operator
- **Problem today:** What agents propose reaches the operator as cards scattered across chats, and some actions need no approval at all: the mission copilot can pause agents or change the spend cap on its own (F-026).
- **Done when:** A decisions inbox gathers everything awaiting the operator, and the platform enforces gates on work. Piloted on meteo: a chapter is reviewed, approved by a committee chaired by the user, then published.
- **Includes:** issues [#87](https://github.com/arnadu/magi_v3/issues/87) · roadmap: 31 · findings: F-026
- **Depends on:** P-03 (Missions run unattended, and say so when they cannot)
- **Size:** a sprint (roadmap)
- **Why this rank:** Roadmap plan, after 28h; needed by P-06. (the sponsor's decision, 2026-11-09)

### 5. Agents use outside services without holding their keys (API gateway) (P-05)

- **Progress:** not-started · **Concerns:** architecture-security · **For:** operator, agents
- **Problem today:** Each external data source needs a hand-built proxy, and there is no egress policy for agents' programs.
- **Done when:** One gateway reaches any external API on an agent's behalf, under a policy, with an audit record; the agent never sees the key. The MAGI DEV documenter opens documentation pull requests through it.
- **Includes:** roadmap: 32; Post-MVP: Generic operator-managed secret registry
- **Depends on:** P-04 (One place to approve what agents ask to do (governance engine))
- **Size:** a sprint (roadmap)
- **Why this rank:** Roadmap plan, after 31; needed by P-06. (the sponsor's decision, 2026-11-09)

### 6. MAGI DEV on its own installation (phase 1) (P-06)

- **Progress:** not-started · **Concerns:** code-quality · **For:** sponsor
- **Problem today:** MAGI DEV only reads the repository, on the dev installation.
- **Done when:** MAGI DEV runs on its own installation and sees production through a read-only operations API and GitHub, with community, planning and monitoring reports.
- **Includes:** roadmap: 33
- **Depends on:** P-02 (Every dollar is counted, capped and visible), P-03 (Missions run unattended, and say so when they cannot), P-04 (One place to approve what agents ask to do (governance engine)), P-05 (Agents use outside services without holding their keys (API gateway))
- **Size:** a sprint (roadmap)
- **Why this rank:** Roadmap plan; depends on P-02 to P-05. (the sponsor's decision, 2026-11-09)

### 7. The operator sees and controls everything from the cockpit (P-07)

- **Progress:** not-started · **Concerns:** adoption · **For:** operator
- **Problem today:** Some things can only be done by asking a copilot, or not at all: pause or resume an agent, see an agent's private files, see every sub-agent's transcript, create a schedule by hand, inspect a draft's configuration, use the cockpit on a phone.
- **Done when:** Every operation in the catalog that an operator may ask for has a cockpit control.
- **Includes:** issues [#116](https://github.com/arnadu/magi_v3/issues/116), [#118](https://github.com/arnadu/magi_v3/issues/118), [#108](https://github.com/arnadu/magi_v3/issues/108), [#47](https://github.com/arnadu/magi_v3/issues/47), [#57](https://github.com/arnadu/magi_v3/issues/57) · catalog gaps: Cockpit controls
- **Size:** not yet estimated
- **Why this rank:** Not in the roadmap's sequence; user adoption depends on it. (proposed, not yet decided, 2026-12-05)

### 8. Editable templates (P-08)

- **Progress:** not-started · **Concerns:** adoption · **For:** operator
- **Problem today:** Templates are read-only files: an operator cannot start a mission from a running one, or share a team's setup.
- **Done when:** Operators create and edit templates (blank, cloned, or from a running mission), and launching one asks only for a name.
- **Includes:** roadmap: Near-term: Editable templates · catalog gaps: Editable templates
- **Size:** not yet estimated; an ADR first
- **Why this rank:** Agreed in the catalog review (decision 6), not yet sequenced. (the sponsor's decision, 2026-11-19)

## Not yet ranked: the sponsor to decide

### Scenario test harness, with the evaluation harness (P-09)

- **Progress:** not-started · **Concerns:** code-quality, adoption · **For:** developer
- **Problem today:** Nothing plays the operator's stories against the real copilots, and research quality is not measured.
- **Done when:** Operator stories run against the real copilots, with state assertions and friction budgets; the same runner serves the evaluation harness.
- **Includes:** issues [#45](https://github.com/arnadu/magi_v3/issues/45) · roadmap: Near-term: Scenario test harness
- **Size:** about 7 days in 5 steps (plan)

### The mission copilot edits other agents' mental maps (P-10)

- **Progress:** not-started · **Concerns:** adoption · **For:** operator
- **Problem today:** Correcting an agent's mental map needs the developer.
- **Done when:** The mission copilot can edit any agent's mental map, protected regions included, on the operator's request.
- **Includes:** issues [#114](https://github.com/arnadu/magi_v3/issues/114)

### Edit one objective without rewriting the tree (P-11)

- **Progress:** not-started · **Concerns:** adoption · **For:** operator, agents
- **Problem today:** Changing one field means sending the whole objectives tree back, and a model retyping it drifts: it has corrupted MAGI DEV's objectives twice.
- **Done when:** An EditObjective tool changes one objective's fields, and EditObjectiveTree reports what changed besides what was asked.
- **Includes:** roadmap: Near-term: Edit one objective without rewriting the tree

### Similarity search for agents' memory (P-12)

- **Progress:** not-started · **Concerns:** adoption · **For:** agents
- **Problem today:** Agents search their past by keywords only.
- **Done when:** To be defined by the investigation.
- **Includes:** roadmap: Near-term: Similarity search for agents' memory

### pi-ai 1.x (P-13)

- **Progress:** not-started · **Concerns:** adoption, code-quality · **For:** operator
- **Problem today:** Every model released since July is refused unless added to the platform by hand.
- **Done when:** MAGI runs on pi-ai 1.x, or validates models against OpenRouter's live catalog.
- **Includes:** roadmap: Near-term: pi-ai 1.x

### Fly access for the copilots and MAGI DEV (P-14)

- **Progress:** not-started · **Concerns:** architecture-security, adoption · **For:** operator, agents
- **Problem today:** The copilots cannot see why a machine fails while Fly holds the evidence.
- **Done when:** A scoped, read-only access, once tokens can be limited and approvals governed.
- **Includes:** roadmap: Near-term: Fly access for the copilots and MAGI DEV
- **Depends on:** P-04 (One place to approve what agents ask to do (governance engine))

### Security testing and detection plan (P-15)

- **Progress:** not-started · **Concerns:** architecture-security · **For:** sponsor
- **Problem today:** Guards are reviewed but not tested against attack, and few attacks would be detected.
- **Done when:** A test plan from appsec, and detections per trust boundary; agents never probe live systems.
- **Includes:** roadmap: Near-term: Security testing and detection

## Not now, and why

### Ready for paying tenants (P-16)

- **Progress:** not-started · **Concerns:** architecture-security, spend · **For:** sponsor
- **Problem today:** Data is not encrypted at rest, the restore runbook is not written or rehearsed, and there is no billing.
- **Done when:** At-rest encryption, a rehearsed restore, and multi-tenant billing.
- **Includes:** issues [#70](https://github.com/arnadu/magi_v3/issues/70) · roadmap: 29; Post-MVP: Multi-tenant + billing
- **Why not now:** Needed before paying tenants, not before: Sprint 29 comes after 33; the restore runbook was scoped out of 28h on 2026-11-09.

### Reclaiming finished and suspended missions (P-17)

- **Progress:** not-started · **Concerns:** spend · **For:** operator
- **Problem today:** Suspended missions each park a stopped machine that counts against the machine limit, and nothing archives finished missions.
- **Done when:** Finished missions can be archived, and suspended ones do not hold machines.
- **Includes:** issues [#76](https://github.com/arnadu/magi_v3/issues/76), [#71](https://github.com/arnadu/magi_v3/issues/71)
- **Why not now:** Deferred 2026-10-16.

### The rest of the post-MVP list (P-18)

- **Progress:** not-started · **Concerns:** adoption · **For:** operator
- **Problem today:** See the roadmap's post-MVP table.
- **Done when:** See the roadmap's post-MVP table.
- **Includes:** roadmap: Post-MVP: Independent auditor agent; Post-MVP: Mission builder UI; Post-MVP: RAG facility; Post-MVP: ProcessMore; Post-MVP: Extract-before-destroy; Post-MVP: Interactive HTML preview in Files
- **Why not now:** Post-MVP, not sequenced.

## Left to the development lead

Defects, security and code quality, not product features. The development lead weighs them with the findings register.

- **security:** [#66](https://github.com/arnadu/magi_v3/issues/66), [#67](https://github.com/arnadu/magi_v3/issues/67), [#75](https://github.com/arnadu/magi_v3/issues/75), [#78](https://github.com/arnadu/magi_v3/issues/78)
- **bugs:** [#91](https://github.com/arnadu/magi_v3/issues/91), [#94](https://github.com/arnadu/magi_v3/issues/94), [#62](https://github.com/arnadu/magi_v3/issues/62), [#65](https://github.com/arnadu/magi_v3/issues/65), [#31](https://github.com/arnadu/magi_v3/issues/31)
- **quality:** [#44](https://github.com/arnadu/magi_v3/issues/44), [#68](https://github.com/arnadu/magi_v3/issues/68), [#69](https://github.com/arnadu/magi_v3/issues/69), [#72](https://github.com/arnadu/magi_v3/issues/72), [#74](https://github.com/arnadu/magi_v3/issues/74), [#96](https://github.com/arnadu/magi_v3/issues/96)

## Fixed, issue still open

[#92](https://github.com/arnadu/magi_v3/issues/92), [#109](https://github.com/arnadu/magi_v3/issues/109), [#117](https://github.com/arnadu/magi_v3/issues/117), [#119](https://github.com/arnadu/magi_v3/issues/119): Fixed on main between 2026-12-02 and 12-04; closing them is a GitHub write the sponsor confirms.
