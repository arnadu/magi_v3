# Configuration redesign: target and plan

Status: **sponsor's decisions taken, 2026-12-23; for the Software Factory's critical review.** Everything here is a **target**, not the code as it is. The current state, with the
code that establishes each claim, is
[docs/architecture/configuration.md](../architecture/configuration.md); its section 5 lists the
gaps this plan addresses. Once decided, this becomes an ADR replacing
[ADR-0021](../adr/0021-structured-mission-config-storage.md) and
[ADR-0022](../adr/0022-control-plane-mission-plane-config-editing-scope.md).

Roadmap entries this plan absorbs: `config-changes-while-running` (28i), `truncation-fix` (CR-047),
`shared-skills-change-adr`, `editable-templates` (34), the per-agent model, and the job runner's
check on scripts (`sec.own-authority`). It depends on `decisions-inbox` (31) for approvals made
outside the cockpit's chat (section 5).

## 1. Principles

1. **One author per piece, and the author decides where it lives.** Every piece is in one of
   four classes:
   - *platform*: shipped in the image, the same for every mission;
   - *configuration*: set by the operator, a copilot or the developer;
   - *agent state*: written by an agent while it works (mental map, tasks, KPI values, its
     schedules, the skills it writes);
   - *mission work*: what the mission produces (reports, the register, apps' data).
2. **One truth per piece.** A copy is *derived*: it lives in a separate read-only place, is
   rebuilt whole (deleted and rewritten, never patched) and is never edited.
3. **Nothing lives only in the daemon's memory.** Every change the daemon or an agent makes is
   persisted when it is made, at the latest at the end of the loop iteration that made it. Every
   value the daemon acts on (a limit, a switch, a prompt, a tool list) is read from its store when
   it acts, or from a cache that knows the store's version and is refreshed when it changes. A
   crash, a restart or a second process never sees an older truth than the store holds.
4. **One configuration service.** Every read and every write of configuration, whoever asks
   (cockpit, control copilot, mission copilot, developer, scheduler), goes through it. Entry
   points add only who may ask and how the answer is shown ("one operation, one home").
5. **A template is a configuration not bound to a mission.** *Sponsor's decision, 2026-12-23*:
   draft and template are one concept. Creating a mission is choosing a configuration, editing
   it, keeping it for reuse, and launching a copy. Saving a running mission's configuration as a
   new template is the same operation in the other direction. The two paths of today (templates
   as YAML on disk, drafts as `missions` documents with status `draft`) come from a journey
   analysis that looked at launching and not at reuse.
6. **The catalog lists every piece, and the code reads that list.** A piece the catalog does not
   name cannot be stored; a piece it names cannot go without a store, a validator and its rules.
7. **Fewer tools, more skills.** *Sponsor's preference, 2026-12-23*: where an action can be done
   safely through a skill and a script, it is not a tool. Safety comes from the service behind
   the script (identity, permissions, validation, versions), never from the script itself.

## 2. Where each piece lives

| Piece | Class | Truth | Derived copy | Takes effect |
|---|---|---|---|---|
| Mission settings: name, models, machine shape, mailbox options | configuration | `configurations`, node `mission` | — | machine shape: next boot; the rest: next turn |
| Spend cap | configuration | node `mission/maxCostUsd` | — | next check (read fresh) |
| Spend-cap ceiling | platform admin | `missions.maxCostCeilingUsd`, outside the configuration so no configuration writer can raise it | — | next check |
| Roster: id, name, role, supervisor, Linux user | configuration | node `agents/<id>` | Linux users and ACLs on the machine's disk | adding or removing an agent: next boot; the rest: next turn |
| System prompt, tools, skills on/off, managed regions, model per agent (new) | configuration | node `agents/<id>/…` | — | the agent's next turn |
| Limits, `active` | configuration | node `agents/<id>/limits`, `agents/<id>/active` | — | next check (read fresh, as today) |
| Initial mental map | configuration | node `agents/<id>/initialMentalMap` | — | the agent's first turn only |
| Team files: team skills, their scripts, prompt files, playbooks | configuration | `configurationFiles`, one document per file and version | `/missions/config/v<N>/` on the volume, `current` pointing to the latest | new turns and new jobs use the new version; a running job keeps its own |
| Objective tree and KPI definitions | configuration | node `objectives` | — | immediately |
| `platformTasks`, `securityAlerts` | configuration, admin nodes | nodes `admin/…` | — | next boot |
| Live mental map | agent state | `conversationMessages.mentalMapHtml`, written by the tool call that changes it | — | — |
| Tasks, KPI values, allocations | agent state | `objectivesEvents` (append-only) | — | — |
| Agent schedules | agent state | the agent's file `shared/schedules/<label>.json`, written with the `schedule-task` skill | `scheduled_messages` | within a minute |
| Copilot and operator schedules | mission state | `scheduled_messages`, fired by the platform's scheduler | — | — |
| Skills agents write | agent state | `shared/skills/mission/`, the agent's own `skills/` | — | immediately |
| Agent lifetime cost | mission state | `agentTurnStats`/`missionStats`, updated with every model call | — | next check |
| Platform skills | platform | the image, `/app/packages/skills/`, read in place | none (no more copy) | next image |
| Model registry and prices | platform | the image | — | next image |

Schedules keep the design they have today (*sponsor, 2026-12-23*): agents use the `schedule-task`
skill, which writes a file the daemon imports; the platform's scheduler fires
`scheduled_messages`. The only change is that the catalog marks `scheduled_messages` as derived
for agent schedules.

**Storage shape (an engineering choice, not the sponsor's).** A configuration is one document in
`configurations`: `{configurationId, kind: "template" | "mission", missionId?, name, version,
nodes}`. Each team file is its own document in `configurationFiles`
(`{configurationId, path, version, content}`): a file's history is then a query, a single large
file cannot push the configuration past MongoDB's 16 MB document limit, and an apply that
changes one script writes one small document. Every apply appends one document to
`configurationRevisions` (the nodes and files changed, who, when, the version before and after).
A mission document keeps its lifecycle (status, machine, volume) and points at its configuration.

## 3. The configuration service

One module, used by the control plane and by the daemon.

- `read(target, paths?)` returns the nodes asked for, with the configuration's `version`. No path
  returns an index (node names, sizes, file list), never the whole content.
- `apply(target, changes, by, expectedVersion)`, in one MongoDB transaction (the database is
  Atlas, a replica set, so transactions are available; none is used yet):
  1. refuses if `expectedVersion` is not the current version;
  2. checks each change against its node's catalog entry: may `by` write it, in the target's
     current phase (section 4), and does it need approval (section 5)?
  3. validates each changed node with its schema, then the whole configuration;
  4. writes the nodes and the files, bumps the version, appends one revision;
  5. returns, per node, when it takes effect (now, next check, next turn, next boot).
- `propose(target, changes, by, expectedVersion)` records a change that needs approval, with the
  same checks, and writes nothing else; `approve(proposalId, by)` applies it if its version is
  still current, and otherwise asks for a new proposal.
- `launch(template, missionId)` copies a template into a new mission configuration and starts the
  mission; `saveAsTemplate(mission, name)` is the reverse copy.

**The copilots use a skill, not tools** (principle 7). A platform skill `mission-config` with one
command, `magi-config`:

- `magi-config ls [path]` lists nodes and files with sizes and the current version;
- `magi-config export <target> <dir> [paths…]` writes the nodes as files (YAML for structured
  nodes, plain text for prompts, maps and scripts) with a `.version` file;
- `magi-config diff <dir>` shows what the copilot changed;
- `magi-config apply <dir> [--note …]` sends the changes with the exported version; a change that
  needs approval becomes a proposal and the command says so;
- the same for objectives (`magi-config export <target> objectives`) and for an agent's mental map
  or tasks (section 4).

The command holds no rule: it sends the changes and its caller's identity, and the service
decides (section 3a says how each copilot reaches it). Tools this replaces for the
mission copilot: `ReadMissionConfig`, `SaveMissionConfig`, `ReadMissionObjectives`,
`EditObjectiveTree`, `ReadAgentMentalMap`; for the control copilot: `ReadMissionConfig`,
`EditDraftConfig`, `SaveObjectiveTree` and the `save_session_config` action (its confirmations
become approvals of proposals). Tools that stay: those that act rather than configure, such as
`PauseAgent` and `SetMissionSpendCap`, until each is reviewed on its own.

## 3a. How each part uses the service

The service is a library in `agent-config`, not a new server: the control plane and the daemon
both import it, and it reads and writes MongoDB directly. Every caller goes through its `read`
and `apply` (or `propose`); what differs is only how the caller reaches them.

**The daemon** keeps its internal structures. Its modules still receive the `TeamConfig` type
they use today; what changes is where it comes from and when:

```ts
// today (daemon-boot/team-config.ts): one read at boot, handed to ~32 modules
const doc = await missions.findOne({ missionId });
const teamConfig = parseTeamConfig({ mission: doc.mission, agents: doc.agents, … });

// target: one reader per daemon, asked at the start of each turn
const config = configService.reader(missionId);
const { version, teamConfig } = await config.current(); // reads the version; re-reads only when it changed
runTurn(agent, teamConfig, …);
```

The work is in the modules that hold their own copy from boot: each takes the configuration as an
argument or a getter instead (step 6). The daemon writes no configuration. What it writes is
agent state (mental map, tasks, KPI values, costs), through its own repositories, when the change
is made (principle 3); no version check or approval applies to an agent's own state.

**Limits.** Checking a limit already reads fresh today (`spendLimitFor`,
`daemon-boot/repositories.ts`); in the target it reads only the nodes it needs through the same
reader (`config.read(["mission.maxCostUsd", "agents.<id>.limits"])`). Changing one is a single
`apply`, whoever asks:

```ts
await configService.apply(
  { mission: missionId },
  [{ path: "mission.maxCostUsd", value: 350 }],
  { actor: "OP", user },   // who asks
  expectedVersion,         // the version they saw
);
// refused if the version moved, if this actor may not write the node, or above the ceiling
// otherwise written with its revision: { "mission.maxCostUsd": "next check" }
```

`writeMissionCap` and its read-modify-write go away.

**The cockpit.** Routes keep only authentication and the shape of the answer:

```
GET /api/configurations/<id>?paths=agents.dev-lead   → read, with the version
PUT /api/configurations/<id> {changes, version}      → apply
    200 {version, takesEffect}  ·  409 changed since you opened it  ·  202 {proposal}
```

**The copilots** export what they need to a scratch folder, edit it with ordinary tools, and
apply it back:

```console
$ magi-config ls                              # an index with sizes and the version, never the content
$ magi-config export cfg agents/dev-lead team-files/skills/next-item
$ sed -i 's/maxCostUsd: 60/maxCostUsd: 70/' cfg/agents/dev-lead/settings.yaml
$ magi-config diff cfg
agents/dev-lead/settings.yaml: limits.maxCostUsd 60 → 70
$ magi-config apply cfg --note "dev-lead ran out mid-review"
proposal P-17 recorded: raising an agent's cap needs the operator's approval
```

The folder is never a truth: `apply` sends the exported version, and a change made meanwhile by
anyone else makes it refuse, so the copilot exports again. Each copilot reaches the service by
its own channel, and the caller's actor comes from that channel's credential, never from the
request:

- **mission copilot** (on the mission machine): the command calls the daemon's Tool API with the
  copilot's own token; the daemon resolves the token to `MC` and calls the service;
- **control copilot** (in the control-plane container, with its own Bash as `magi-copilot`):
  there is no Tool API there. The command calls a control-plane endpoint on loopback,
  authenticated by a token issued for the copilot's session, which carries `CC` and the operator
  the session belongs to;
- **cockpit**: the operator's session gives `OP`; **developer**: the admin key gives `DEV`
  (section 5); **admin**: `ADM`.

Proposals are stored in MongoDB (`configurationProposals`) and approved in the cockpit (section 5).

## 4. Rules while a mission runs

| What | Template | Running | Suspended |
|---|---|---|---|
| Settings, prompts, tools, skills, team files | operator, control copilot | operator, mission copilot | operator, both copilots, developer |
| Objective tree and KPI definitions | operator, control copilot | operator, mission copilot (agents never write them, so no pause is needed) | same |
| Limits, cap, `active` | operator, control copilot | operator, both copilots, within the ceiling | same |
| Machine shape, adding or removing an agent | operator, control copilot | refused: suspend first | operator, both copilots |
| Admin nodes, ceiling | admin | admin | admin |
| An agent's live mental map | — | **only while that agent is paused** (*sponsor, 2026-12-23*), by the operator or a copilot | operator, copilots |
| An agent's tasks and KPI values | — | the agent itself; the operator or a copilot **while that agent is paused** (*sponsor*) | operator, copilots |

A paused agent starts no turn, so nothing it does can race the edit; the service checks the
agent's switch and its turn lock before writing, and refuses otherwise. Editing tasks for an
operator or a copilot means appending events (a task added, changed, closed), as agents do, so
the history stays whole.

Because the daemon reads configuration at each turn (principle 3), most changes no longer wait
for a suspend and resume. A team-file change writes a new `/missions/config/v<N>/` and switches
`current` with one rename, so a job that started on version N−1 finishes on it.

## 5. Changes that need approval

*Approved by the sponsor, 2026-12-23.* "Approval" means the change is recorded as a proposal and applied only when a higher authority
accepts it. The authorities, from the top: the platform admin; the operator (the mission's
owner, the sponsor); the copilots; the agents. A change made directly by the operator needs no
approval; the developer's changes reach a mission only through the operator's approval.

**The admin key does not bypass these rules.** The service applies the rules of the actor the
key carries (`DEV` for the developer, `ADM` for the admin), not an exemption. `DEV` may apply
directly only what a commit in `main` contains, which review-before-merge has reviewed (a
template's content carried into a mission, the service checking the content against that
commit); any other change from `DEV` is a proposal the operator approves. Without this, the
developer's path would keep gap 8 open.

| Change | Proposed by | Approved by | Why |
|---|---|---|---|
| A team script, or any file a job or a skill executes | copilot, developer | operator | it runs with an agent's authority (`sec.own-authority`) |
| A team skill's instructions (`SKILL.md`) or a prompt file | copilot, developer | operator | it steers what agents do |
| An agent's system prompt | copilot | operator | same |
| An agent gains a tool or a skill (`disabledTools`, `disabledSkills` shrink) | copilot | operator | it widens what the agent can do |
| Adding or removing an agent; changing a supervisor | copilot | operator | the team's shape and authority |
| A model change, mission-wide or per agent | copilot | operator | quality and cost |
| Raising a spend cap or an agent's limit | copilot | operator | money; lowering needs no approval |
| Adding or removing an objective, changing a KPI's target | copilot | operator | what the mission is for |
| Editing a paused agent's mental map or tasks | copilot | operator | it rewrites the agent's memory |
| A ceiling or an admin node | operator | admin | the platform's limits |
| Carrying a template change into a running mission | developer | operator | as today, now through the service |

No approval: pausing and resuming an agent (a safety action must be immediate), lowering a cap
or a limit, disabling a tool or a skill, reading anything, copilot schedules within the cron
floor, an agent's own state.

Where approvals happen: in the cockpit for every actor. The control copilot's confirmation cards
(`ProposeAction`) already work this way; a mission copilot's or the developer's proposals need a
place the operator sees them, which is what `decisions-inbox` (sprint 31) is for. Until it
exists, the mission copilot's proposals show in the cockpit's configuration panel.

## 6. What changes in the daemon (principle 3)

| Today | Target |
|---|---|
| The configuration is read once at boot and handed to ~32 modules | read at each turn through the service, by version; the boot read only for what needs a boot (Linux users, machine shape) |
| A mental-map change is stored with the *next* model reply: a crash in between loses it | stored by the tool call that makes it |
| An agent's lifetime cost is added at the end of its turn; the running turn's cost exists only in memory | added with every model call |
| Team files are overwritten into `shared/`; removed files stay | rebuilt into a new `/missions/config/v<N>/`; an old version is deleted once no job uses it |
| Platform skills copied into `shared/skills/_platform/` | read in place from the image |

**When a change takes effect within a turn.** A change that narrows what an agent may do
(pausing it, lowering a cap or a limit, disabling a tool or a skill) applies at the next check,
even in the middle of a turn. A change that widens it (a tool or a skill enabled, a limit raised,
a model changed, a prompt or a team script changed) applies only from the next turn's start: the
turn reads its configuration once, when it starts, and keeps it until it ends. Every widening
needs the operator's approval (section 5), so nothing widens an agent mid-turn, and nothing an
agent writes can widen itself.

## 7. Catalog changes (draft)

**A new section, `configuration`**, in `packages/agent-config/src/baseline/configuration.ts`,
rendered to `docs/product/configuration.md`. One entry per node:

```ts
interface ConfigurationNode {
  id: string;                 // "agents/*/systemPrompt", "team/**", "mission/maxCostUsd"
  name: string;
  class: "configuration" | "admin";
  entity: EntityId;           // mission, agent, configuration, skill, objective, …
  store: { kind: "node" } | { kind: "file" } | { kind: "field"; collection: CollectionKey; field: string };
  schema: string;             // the Zod schema that validates it
  editable: Record<"template" | "running" | "suspended", readonly ActorId[]>;
  approval?: { proposedBy: readonly ActorId[]; approvedBy: ActorId; except?: string };
  pauseRequired?: true;       // live mental map, tasks
  takesEffect: "now" | "next-check" | "next-turn" | "next-boot";
}
```

and one entry per place agent state, mission work and derived copies live (the volume paths of
section 2), with `class: "agent-state" | "mission-work" | "derived"` and, for a derived copy,
what it is derived from.

**Entities.** `template` becomes `configuration`, with `kind: template | mission`, stored in
`configurations`; `template.decoupled` stays. `mission` loses its `draft` state: a mission begins
at launch.

**Operations.** `mission.create-draft` and `mission.edit-draft` are removed; `template.create`
and `template.edit` (planned today) take their place. New: `template.save-from-mission`,
`config.propose`, `config.approve`. `mission.change-config` and `mission.read-config` keep their
ids; their home becomes `config-service`; the developer is added to their actors.

**Actors.** `actors.ts` has `OP`, `CC`, `MC`, `AG`, `SUB`, `JOB`, `PLT`. Two new actors of their
own (*sponsor, 2026-12-23*): `DEV`, the developer, who works through the control plane's admin
key and today rewrites a mission's configuration without appearing in the catalog; and `ADM`,
the platform administrator, who alone sets a ceiling or an admin node.

**Stores.** New: `configurations`, `configurationFiles`, `configurationRevisions`,
`configurationProposals`, owner `config-service`. Retired after migration:
`missionConfigRevisions`, and the fields `missions.mission`, `missions.agents`,
`missions.missionCopilotLimits`, `missions.teamFiles`, `missions.platformTasks`,
`missions.securityAlerts`.

**Component.** `config-service`, layer 1 beside `mm-state`, home of every configuration read and
write.

**Invariants**

| Id | Text | Enforced by |
|---|---|---|
| `config.inventoried` | Every stored configuration field and every volume root the platform creates is a node or a place in the catalog. | test |
| `config.one-writer` | Only `config-service` writes the configuration stores. | scan (the trace's store-owner check) and a tripwire |
| `config.no-lost-update` | A write names the version it was based on and is refused when that version is no longer current. | test |
| `config.atomic` | One apply is one transaction and one revision, files included. | test |
| `config.editable-by-rule` | A change is accepted only from an actor, in a phase, that the node's rule allows. | test per rule row, runtime |
| `config.approved` | A change whose node needs approval is applied only after its approver accepted it, at the version it was proposed on. | test, runtime |
| `config.paused-to-edit` | Another actor edits an agent's mental map or tasks only while that agent is paused. | test, runtime |
| `config.effect-reported` | Every apply says, per node, when it takes effect; the cockpit shows what is pending. | test |
| `config.derived-rebuilt` | A derived copy is rebuilt whole from its truth, read-only to agents, never edited. | runtime (ownership, ACLs), test |
| `daemon.persist-first` | No state lives only in the daemon's memory: a change is persisted when made, at the latest at the end of its loop iteration, and a value acted on is read from its store at its current version. | test (crash after a mental-map tool call; cost after N calls equals the sum of the calls), review |

## 8. What code enforces, and how

1. **The catalog drives the service.** The service's node table is built from the catalog's
   `configuration` section: a node without a handler fails `tsc`; a write to a path no node
   matches is refused at run time.
2. **Inventory test.** It compares the catalog with the stored configuration type's fields and
   with every directory the workspace manager creates; one with no entry fails the test.
3. **Single writer.** The trace's store-owner check reports a write to a store from a component
   that does not own it. A tripwire forbids a direct update of the configuration stores outside
   the service, so a regression fails `npm run verify` before the trace runs.
4. **Versions, atomicity, approvals.** Unit tests on the service: a stale version is refused; a
   failure in the middle of an apply leaves nothing written; a change needing approval writes
   only a proposal; an approval on a stale version is refused.
5. **Rules per node.** One test per row of sections 4 and 5, generated from the catalog's
   entries, so a rule changed in the catalog changes its test.
6. **Derived copies.** A test that a rebuild deletes a file removed from the configuration; at run
   time the daemon owns `/missions/config/` and agents can only read it.
7. **Persist-first.** Crash tests in the daemon (mental map, turn cost) and a question in
   `docs/practices/operational-resilience.md` for every new piece of state: "where is this
   persisted, and when?"
8. **Review only**: whether a new piece is configuration or agent state; the wording of prompts.

## 9. The cockpit

Today's screens (about 2,600 lines in `packages/cockpit/src/`): `ConfigPanel`,
`ConfigMissionFields`, `ConfigAgentForm`, `use-mission-config-editor`, `MentalMapEditor`,
`MentalMapSection`, `CopilotConfigView`, `LimitsPanel`, `CopilotLimitsPanel`,
`UpgradeLimitsSection`, `TemplatesPanel`, `DraftEditor`, `DraftMissionFields`, `DraftAgentForm`,
`use-draft-state`, `use-draft-save-launch`, `ObjectivesPanel`.

| Change | Screens |
|---|---|
| One configuration editor for templates and missions; drafts disappear | `TemplatesPanel`, `DraftEditor`, `Draft*` and `Config*` merge |
| "Save as template" from a mission; "New mission from template" | the same editor |
| A seed template (from the repository) offers only "save as", under a new name | the same editor |
| The version on every edit; a conflict shown as "changed since you opened it", with a reload | `use-mission-config-editor` |
| What is pending and when it takes effect (next turn, next boot) | configuration panel |
| Team files: browse, view, edit, history and diff per file | new (no team-file view exists today) |
| Revision history of the configuration, with who and why | new |
| Proposals to approve or reject (until `decisions-inbox`) | configuration panel |
| Objectives: edit the tree and KPI definitions; edit a paused agent's tasks | `ObjectivesPanel`, read-only today |
| Mental map: editable only while the agent is paused, with a "pause to edit" action | `MentalMapEditor` |
| Per-agent model | `ConfigAgentForm` |

## 10. Migrating what exists

What exists on dev today: 17 missions not destroyed (3 running, 14 suspended), 10 destroyed,
6 templates in `config/teams/`, and the drafts among the suspended ones (to be counted in the
dry run). Every migration step below has a dry run that reports what it would change, a backup of
what it rewrites (a copy of each `missions` document before it is changed), a verification by
re-reading, and is idempotent so it can be run again.

1. **Templates.** The 6 repository templates are loaded into `configurations` (`kind: template`,
   `origin: repository`). *Sponsor's decision, 2026-12-23*: the repository keeps seed templates
   for every new deployment of the platform, and every deploy reloads them. A seed template
   cannot be changed in place: an operator's change to one is saved as a new template under a
   new name (`origin: operator`), so the next deploy never overwrites it. The service refuses an
   `apply` to a template with `origin: repository` from anyone but the deploy's loader, and the
   cockpit offers "save as" instead of "save" on one.
2. **Drafts.** Each mission with status `draft` becomes a template named after it; its
   `missions` document is removed once the template is verified.
3. **Missions.** Each mission's `mission`, `agents`, `missionCopilotLimits`, `teamFiles`,
   `platformTasks`, `securityAlerts` are copied into a `configurations` document and
   `configurationFiles`; `missionConfigRevisions` is copied into `configurationRevisions`; the
   old fields stay until every mission runs an image that reads the new store (step 5 below).
4. **Volumes.** At the first boot on the new image, the daemon builds `/missions/config/v1/` and
   removes `shared/skills/_platform/` and `shared/skills/_team/`. For one release it leaves
   symbolic links at the old paths, read-only, so prompts, mental maps and scripts that name the
   old paths keep working while they are updated.
5. **Retiring the old fields** once no running or suspended mission uses an older image. The
   mission document does not record which image its machine runs today; step 3 adds that field
   (the daemon writes its image version at boot), so this condition can be checked.

**Versions in flight.** The control plane deploys on every push; a mission's machine runs the image
it last booted. So for a while a new control plane serves old daemons. Until step 5, the service
writes both the new store and the old fields, and old daemons keep reading the old fields. This is
the main source of risk, and the reason for the order in section 12.

## 11. Documentation and tests

**Documentation to change** (about 32 files mention the current paths or concepts today):
- a new ADR replacing ADR-0021 and ADR-0022, and notes in ADR-0018, ADR-0019, ADR-0033;
- `MAGI_V3_SPEC.md`: configuration, skills tiers, the mission copilot's tools;
- the threat model: the new `magi-config` paths (the Tool API for the mission copilot, the
  control plane's loopback endpoint for the control copilot), the caller's actor taken from each
  credential, approvals and who can forge or approve a proposal, the admin key under the rules,
  when a change takes effect within a turn, the derived directory, the change to ACLs;
- `docs/env.md` (generated): any variable the service or the derived copies add or retire;
- `docs/deployment.md`: the volume layout, the ACLs, the seed templates reloaded at each deploy,
  and the migration's steps;
- `docs/operational-resilience.md`: transactions, version-based reads, the rebuild of derived
  copies, the migration;
- `docs/architecture/configuration.md` rewritten to the new current state when the work closes;
- the catalog's rendered views (`docs/product/`, `docs/architecture/components.md`), generated;
- `USER_GUIDE.md`, the `CLAUDE.md` files (root: "Updating the running mission"; `agent-config`:
  the collections; `control-plane`), `docs/code-structure.md`, `docs/software-factory.md`;
- prompts and skills that name `skills/_team/` or `skills/_platform/` (41 files in templates,
  platform skills and the daemon), checked by the contract test on paths agents read.

**Tests.** About 20 existing test files exercise today's writers and paths and will change. New:
the service (versions, atomicity, rules, approvals, effect reports), one test per catalog rule,
the inventory test, the crash tests, the migration (dry run, idempotence, verification, the
mixed-version period), the `magi-config` command, the cockpit's editor and conflict handling,
and one integration test of the whole journey: template → edit → launch → change while running →
approve → save as template.

## 12. Order of work

The order is chosen for safety, not for any single item: each step ships on its own, leaves the
platform working, and can be stopped after. Steps 1 to 3 change no stored data.

| # | Step | Why here | Data migration | Cockpit | Risk |
|---|---|---|---|---|---|
| 1 | **Catalog section and inventory test**, describing today's pieces | sets the guard before anything moves | none | none | low |
| 2 | **Daemon persist-first**: mental map at the tool call, cost at each model call | independent, small, closes two real losses | none | none | low |
| 3 | **The service over today's stores**: `read` with an index, `apply` with versions, one transaction, revisions including team files; every writer rerouted, one by one | closes lost updates and partial writes without moving data; old daemons unaffected | none | version and conflict handling | medium |
| 4 | **Rules and approvals**: the editable rules, pause-to-edit, proposals and approvals | needs step 3's single entry point | `configurationProposals` (new) | proposals; pause-to-edit; objectives and tasks editing | medium |
| 5 | **The `magi-config` skill**, then retiring the copilots' configuration tools | needs steps 3 and 4 so the script inherits every rule | none | none | low |
| 6 | **Daemon reads configuration per turn** | needs step 3; ends most suspend-to-change | none | "takes effect" display | medium |
| 7 | **Templates and drafts merged**: templates in `configurations`, drafts migrated, `saveAsTemplate`, launch from a template | the first data move, on the smallest data | templates, drafts | one editor, save as template | medium |
| 8 | **Missions' configuration moved** to `configurations` and `configurationFiles`, double-written while old images run | the largest data move, done once everything reads through the service | missions, revisions | team-file history and diff | high |
| 9 | **Derived copies**: `/missions/config/v<N>/`, platform skills read in place, old paths as links for one release | touches every running mission's volume and the paths in prompts | volumes (at boot) | none | high |
| 10 | **New nodes under the new rules**: the per-agent model first (needs a model library that knows the model) | proves the rules on a new piece | none | per-agent model | low |
| 11 | **Retire the old fields** and `missionConfigRevisions`; rewrite `configuration.md` | only when no mission runs an old image | removal | none | low |

Each step goes through review-before-merge on its own branch. Steps 8 and 9 each get a rehearsal on
a copy of a dev mission before they touch `magi-dev-1`.

## 13. Decisions

Taken by the sponsor on 2026-12-23:
- draft and template are one concept (principle 5);
- another actor edits an agent's mental map only while that agent is paused;
- the operator and the copilots see and edit objectives and tasks; editing an agent's tasks may
  require pausing it;
- fewer tools: the copilots work through a skill and a script, safely (principle 7);
- schedules keep today's design (the `schedule-task` skill and the platform's scheduler);
- the approval list of section 5, as proposed;
- `DEV` and `ADM` are actors of their own in the catalog;
- the repository keeps seed templates for every new deployment; each deploy reloads them; an
  operator's change to a seed template is saved under a new name, never overwritten (section 10).

Nothing is open for the sponsor. Open for the Software Factory's review: everything else.
