# Product priorities

What MAGI should become next, most important first, as outcomes for the people who use it. The
development lead does not reorder this list: it decides whether the first unfinished item goes
ahead now, or waits behind a defect, a vulnerability or another need of the team (skill
`next-item`).

> **Draft v2 (2026-12-05), written by the developer from the roadmap (`MAGI_V3_ROADMAP.md`) and
> the 47 open GitHub issues, for the sponsor to confirm, reorder or rewrite.** Ranks 1, 3 to 6
> follow the roadmap's plan of 2026-11-09. Rank 2 (spend) is proposed: it gathers work that the
> roadmap spreads across 28h and its backlogs, and spend is the sponsor's first concern.

## Where MAGI is

MAGI reached its MVP at sprint 27. Today it runs on two installations:
- **dev:** every push to `main` deploys it. The sponsor's own missions run there (meteo,
  gold-digest, AI News Digest, MAGI DEV and others).
- **beta:** promoted by hand, for one trusted outside user.

MAGI DEV, the team of agents that reviews MAGI, is in its phase 0 (sprint 30): read-only, on the
dev installation.

## How to read an item

Each item states:
- the problem today, and for whom;
- what is true when it is done;
- what it includes: roadmap rows and issues. Each open issue appears in exactly one place in this
  file;
- its dependencies, and why it holds this rank.

## The priorities

### 1. MAGI DEV directs the developer's work

- **Problem today:** the reviewers find defects, but nobody decides which one the developer
  should fix next, or whether a fix should come before the product's next item. The sponsor does
  this by hand, from many reports.
- **Done when:** a development lead picks the developer's next item, manages the reviewers, and
  keeps the sponsor agreeing with the direction and its cost. The developer and the lead talk
  through a mail address of the developer's own.
- **Includes:**
  - the development lead (designed 2026-12-05);
  - **supervision support in the platform**: a supervisor can see its own reports' objectives,
    KPIs, tasks and spend, and a platform skill describes how a supervisor and its reports work
    together. **The lead is not launched without it** (the sponsor, 2026-12-05);
  - the `developer` mail address;
  - traceability T3 and T4 (sprint 30t).
- **Rank:** this is sprint 30, in progress. Every later item is directed by it.

### 2. Every dollar is counted, capped and visible (proposed)

- **Problem today:** some LLM spend is not metered, or not counted in usage:
  - BrowseWeb's own calls ([#77](https://github.com/arnadu/magi_v3/issues/77));
  - reflection ([#93](https://github.com/arnadu/magi_v3/issues/93));
  - retried calls, and a failed call-log write (the audit's CST-7 to CST-11, not yet verified).
  
  In addition, conversation history grows without limit and drives the database bill
  ([#54](https://github.com/arnadu/magi_v3/issues/54)). The operator cannot see spend across their
  missions in the cockpit, and the copilots cannot explore it.
- **Done when:** every call is metered and counted against its agent's limit, storage stops
  growing without bound, and the operator and the copilots can see what is spent where.
- **Includes:**
  - the spend-metering gaps listed in sprint 28h;
  - [#54](https://github.com/arnadu/magi_v3/issues/54);
  - catalog gaps "Spend for the copilots" and "Configuration and spend in view";
  - sizing the machine to the team ([#106](https://github.com/arnadu/magi_v3/issues/106)).
  - Later: automatic sleep for idle missions (near-term candidate).
- **Rank:** spend is the sponsor's first concern, and #54 is a prerequisite of item 6.

### 3. Missions run unattended, and say so when they cannot

- **Problem today:** a mission can fail quietly:
  - scheduled jobs lost ([#115](https://github.com/arnadu/magi_v3/issues/115));
  - messages marked delivered that never arrive ([#113](https://github.com/arnadu/magi_v3/issues/113));
  - a status that is only corrected when someone opens the mission ([#112](https://github.com/arnadu/magi_v3/issues/112));
  - a daemon that hangs instead of restarting ([#88](https://github.com/arnadu/magi_v3/issues/88));
  - a machine thrashing for memory with no alert ([#104](https://github.com/arnadu/magi_v3/issues/104), [#105](https://github.com/arnadu/magi_v3/issues/105)).
  
  Nothing warns the operator outside the cockpit.
- **Done when:** these failures are fixed, or detected and reported, and the operator is alerted
  outside the cockpit when a mission needs them.
- **Includes:**
  - sprint 28h's reliability list: [#88](https://github.com/arnadu/magi_v3/issues/88),
    [#89](https://github.com/arnadu/magi_v3/issues/89), [#90](https://github.com/arnadu/magi_v3/issues/90),
    [#95](https://github.com/arnadu/magi_v3/issues/95), [#97](https://github.com/arnadu/magi_v3/issues/97),
    [#104](https://github.com/arnadu/magi_v3/issues/104), [#105](https://github.com/arnadu/magi_v3/issues/105);
  - out-of-band alerting, G-5 ([#3](https://github.com/arnadu/magi_v3/issues/3), [#4](https://github.com/arnadu/magi_v3/issues/4));
  - [#110](https://github.com/arnadu/magi_v3/issues/110), [#111](https://github.com/arnadu/magi_v3/issues/111),
    [#112](https://github.com/arnadu/magi_v3/issues/112), [#113](https://github.com/arnadu/magi_v3/issues/113),
    [#115](https://github.com/arnadu/magi_v3/issues/115);
  - the catalog gap "Keep the status in step with the machine".
- **Rank:** the roadmap puts 28h before 31. [#95](https://github.com/arnadu/magi_v3/issues/95) and
  G-5 are prerequisites of item 6.

### 4. One place to approve what agents ask to do (governance engine)

- **Problem today:** what agents propose reaches the operator as cards scattered across chats,
  and some actions need no approval at all: the mission copilot can pause agents or change the
  spend cap on its own (F-026).
- **Done when:** a decisions inbox gathers everything awaiting the operator, and the platform
  enforces gates on work. Piloted on meteo: a chapter is reviewed, approved by a committee
  chaired by the user, then published.
- **Includes:** sprint 31; [#87](https://github.com/arnadu/magi_v3/issues/87); F-026's
  confirmation gates.
- **Rank:** roadmap plan of 2026-11-09, after 28h. Needed by item 6.

### 5. Agents use outside services without holding their keys (API gateway)

- **Problem today:** each external data source needs a hand-built proxy, and there is no egress
  policy for agents' programs.
- **Done when:** one gateway reaches any external API on an agent's behalf, under a policy, with
  an audit record. The agent never sees the key. The MAGI DEV documenter opens documentation pull
  requests through it.
- **Includes:** sprint 32.
- **Rank:** roadmap plan of 2026-11-09, after 31. Needed by item 6.

### 6. MAGI DEV on its own installation (phase 1)

- **Problem today:** MAGI DEV only reads the repository on the dev installation.
- **Done when:** MAGI DEV runs on its own installation and sees production through a read-only
  operations API and GitHub, with community, planning and monitoring reports.
- **Includes:** sprint 33.
- **Rank:** roadmap plan; depends on items 2 to 5.

### 7. The operator sees and controls everything from the cockpit

- **Problem today:** some things can only be done by asking a copilot, or not at all:
  - pause or resume an agent, see an agent's private files ([#116](https://github.com/arnadu/magi_v3/issues/116));
  - see every sub-agent's transcript ([#118](https://github.com/arnadu/magi_v3/issues/118));
  - create a schedule by hand ([#108](https://github.com/arnadu/magi_v3/issues/108));
  - inspect a draft's configuration ([#47](https://github.com/arnadu/magi_v3/issues/47));
  - use the cockpit on a phone ([#57](https://github.com/arnadu/magi_v3/issues/57)).
- **Done when:** every operation in the catalog that an operator may ask for has a cockpit
  control.
- **Includes:** the catalog gap "Cockpit controls", and the issues above.
- **Rank:** not on the roadmap's sequence. Proposed here because user adoption depends on it.

### 8. Editable templates

- **Problem today:** templates are read-only files. Starting a mission from a running one, or
  sharing a team's setup, is not possible.
- **Done when:** operators create and edit templates (blank, cloned, or from a running mission),
  and launching one asks only for a name.
- **Includes:** the near-term row "Editable templates"; an ADR first.
- **Rank:** agreed 2026-11-19 (catalog review, decision 6), not yet sequenced.

## Not yet ranked: the sponsor to decide

| Item | Notes |
|---|---|
| Scenario test harness, with the evaluation harness ([#45](https://github.com/arnadu/magi_v3/issues/45)) | Playing the operator's stories against the real copilots; the shared basis of the evaluation harness. Proposed 2026-11-13. |
| The mission copilot edits other agents' mental maps ([#114](https://github.com/arnadu/magi_v3/issues/114)) | |
| Edit one objective without rewriting the tree | It has corrupted MAGI DEV's objectives twice. It could join item 1 or item 4. |
| Similarity search for agents' memory | Under investigation. |
| pi-ai 1.x | New models are refused until added by hand. |
| Fly access for the copilots and MAGI DEV | Postponed until tokens can be scoped and the governance engine decides who approves what. |
| Security testing and detection plan | Agreed 2026-11-21 as a plan; no probing by agents. |

## Not now, and why

- **Before paying tenants:**
  - Sprint 29 (at-rest encryption): after 33;
  - the restore runbook ([#70](https://github.com/arnadu/magi_v3/issues/70)): scoped out
    2026-11-09;
  - multi-tenant billing (post-MVP).
- **Deferred 2026-10-16:**
  - parked machines count against the Fly machine limit ([#76](https://github.com/arnadu/magi_v3/issues/76));
  - the archive path for finished missions ([#71](https://github.com/arnadu/magi_v3/issues/71)).
- **Post-MVP list:** independent auditor agent, mission builder UI, RAG, secret registry
  (absorbed by item 5), and the others in the roadmap's table.

## Left to the development lead: defects, security and quality

These are not product features. The lead weighs them against the items above, together with the
findings register:
- **Security (audit remainder):** [#66](https://github.com/arnadu/magi_v3/issues/66),
  [#67](https://github.com/arnadu/magi_v3/issues/67), [#75](https://github.com/arnadu/magi_v3/issues/75),
  [#78](https://github.com/arnadu/magi_v3/issues/78).
- **Bugs not in an item above:** [#91](https://github.com/arnadu/magi_v3/issues/91),
  [#94](https://github.com/arnadu/magi_v3/issues/94), [#62](https://github.com/arnadu/magi_v3/issues/62)
  (root cause), [#65](https://github.com/arnadu/magi_v3/issues/65) and
  [#31](https://github.com/arnadu/magi_v3/issues/31) (both need investigation).
- **Engineering and code quality:** [#44](https://github.com/arnadu/magi_v3/issues/44),
  [#68](https://github.com/arnadu/magi_v3/issues/68), [#69](https://github.com/arnadu/magi_v3/issues/69),
  [#72](https://github.com/arnadu/magi_v3/issues/72), [#74](https://github.com/arnadu/magi_v3/issues/74).
- **[#96](https://github.com/arnadu/magi_v3/issues/96):** the audit's 65 low findings. Its stale
  statements are held unfixed on purpose as MAGI DEV's known-answer test.

## Fixed on `main`, issue still open (to close)

[#92](https://github.com/arnadu/magi_v3/issues/92), [#109](https://github.com/arnadu/magi_v3/issues/109),
[#117](https://github.com/arnadu/magi_v3/issues/117), [#119](https://github.com/arnadu/magi_v3/issues/119):
fixed between 2026-12-02 and 12-04. Closing them is a GitHub write the sponsor confirms.
