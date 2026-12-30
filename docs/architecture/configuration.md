# Mission configuration: inventory, writers, ground truth, templates

Status: **the current state, 2026-12-23.** This describes the code as it is: every claim names
the file that establishes it, and nothing here is a target. The target design and the plan to
reach it are in [docs/plans/configuration-redesign.md](../plans/configuration-redesign.md),
which will lead to an ADR replacing [ADR-0021](../adr/0021-structured-mission-config-storage.md)
and [ADR-0022](../adr/0022-control-plane-mission-plane-config-editing-scope.md).

"Configuration" here means everything that shapes how a mission runs and that someone other
than the running agent sets: the mission's settings, its agents, their prompts, limits, skills
and scripts, its objectives, its schedules. Part of it is structured (models, limits, cron
specs), part is semi-structured (system prompts, mental maps, the objective tree), part is
unstructured (skill scripts). Some lives in MongoDB, some on the mission's volume.

## 1. The pieces

| Piece | Kind | Ground truth | Copies at run time | When the running mission sees a change |
|---|---|---|---|---|
| Mission settings (`name`, `model`, `visionModel`, `memoryMb`, `cpus`, `developerMailbox`, …) | structured | `missions.mission` ([stored/missions.ts](../../packages/agent-config/src/stored/missions.ts), schema in [loader.ts](../../packages/agent-config/src/loader.ts)) | the daemon's boot snapshot, handed to its modules ([daemon-boot/team-config.ts](../../packages/agent-runtime-worker/src/daemon-boot/team-config.ts)) | next boot (suspend → resume) |
| Mission spend cap `mission.maxCostUsd` | structured | `missions.mission.maxCostUsd` | none: read fresh ([mission-config.ts](../../packages/agent-runtime-worker/src/mission-config.ts), ADR-0018) | next check |
| Spend-cap ceiling `maxCostCeilingUsd` | structured | top-level field of the mission document, outside the config fields every config writer can touch ([mission-config.ts](../../packages/agent-runtime-worker/src/mission-config.ts) `readMaxCostCeiling`) | none: read fresh | next check |
| Agent roster (`id`, `name`, `role`, `supervisor`, `linuxUser`) | structured | `missions.agents[]` | boot snapshot; Linux users and workdirs made at boot ([workspace-manager.ts](../../packages/agent-runtime-worker/src/workspace-manager.ts)) | next boot |
| `agents[].systemPrompt` | semi-structured (≤ 200K) | `missions.agents[]` | boot snapshot | next boot |
| `agents[].limits`, `missionCopilotLimits` | structured | `missions` | none: read fresh ([agent-spend-limit.ts](../../packages/agent-runtime-worker/src/agent-spend-limit.ts)) | next check |
| `agents[].active` (pause) | structured | `missions.agents[].active` | none: the dispatcher reads it before each turn ([agent-switch.ts](../../packages/agent-runtime-worker/src/agent-switch.ts)) | next turn |
| `disabledSkills`, `disabledTools`, `managedRegions` | structured | `missions.agents[]` | boot snapshot | next boot |
| `agents[].initialMentalMap` | semi-structured (≤ 500K) | `missions.agents[]` | the seed of the agent's first conversation only | never after the first turn |
| Live mental map | semi-structured | `mentalMapHtml` on the agent's latest `conversationMessages` document, written by the agent's own `mental_map_*` tools each turn ([mental-map.ts](../../packages/agent-runtime-worker/src/mental-map.ts)) | in memory during a turn | — (the agent owns it) |
| Team files: team skills and their scripts, prompt files, playbooks, the objectives seed | unstructured | `missions.teamFiles[]` (`{path, content}`) | written to `teamDir` at every boot ([daemon-boot/team-files-sync.ts](../../packages/agent-runtime-worker/src/daemon-boot/team-files-sync.ts)); `skills/` then copied to `shared/skills/_team/` (read-only to agents), the rest to `shared/` (read-only) ([workspace-manager.ts](../../packages/agent-runtime-worker/src/workspace-manager.ts) `provisionSkills`, `copyTeamFilesToSharedDir`) | next boot |
| Platform skills | unstructured | the repository's `packages/skills/`, baked into the mission image | copied to `shared/skills/_platform/` (read-only) at boot | next image + boot |
| Mission and agent skill tiers | unstructured | the files agents write in `shared/skills/mission/` and their own workdir; no other store | — | immediately |
| `platformTasks`, `securityAlerts` | structured | the mission document, copied from the template at draft creation ([mission-drafts.ts](../../packages/control-plane/src/mission-drafts.ts)); admin-only | boot | next boot |
| Objective tree and KPI definitions | semi-structured | `objectivesGoals`, one document per mission, overwritten on save ([objectives/repository.ts](../../packages/agent-runtime-worker/src/objectives/repository.ts)) | none: read fresh | immediately |
| Tasks, KPI values, cost, allocations | structured events | `objectivesEvents`, append-only (same file) | none | immediately |
| Schedules written by agents | structured | the file `shared/schedules/<label>.json`; the author is the file's owner ([schedule-ingest.ts](../../packages/agent-runtime-worker/src/schedule-ingest.ts)) | `scheduled_messages`, upserted from the file every 60 s | within a minute |
| Schedules set by a copilot | structured | `scheduled_messages` (`CreateScheduledMessage`) | — | immediately |
| Apps | structured | `missionApps` and the agent's request files | — | the app host's next tick |
| Model catalog and prices | platform | the platform (`GET /api/models`) | — | — |

A first observation: **the "config" a person thinks of as one thing is spread over at least
seven stores** (three fields groups of `missions`, `teamFiles`, `objectivesGoals`/`Events`,
`conversationMessages`, `scheduled_messages`, files on the volume) **with three different
refresh rules** (read fresh, next boot, owned by the agent).

## 1b. Where each piece is persisted

Four places hold something. "Truth" is the copy every other one is made from; "derived" is
rebuilt from the truth and must never be edited in place.

**MongoDB** (database of the environment; collection names from
[stored/collections.ts](../../packages/agent-config/src/stored/collections.ts))

| Collection | Field | Piece | Role |
|---|---|---|---|
| `missions` (one document per mission, key `missionId`) | `mission` | mission settings and the spend cap | truth |
| | `agents[]` | roster, `systemPrompt`, `initialMentalMap`, `limits`, `active`, `disabledSkills`, `disabledTools`, `managedRegions` | truth |
| | `missionCopilotLimits` | the mission copilot's limits | truth |
| | `maxCostCeilingUsd` | spend-cap ceiling | truth |
| | `teamFiles[]` (`{path, content}`) | team skills, scripts, prompt files, playbooks, the objectives seed | truth |
| | `platformTasks`, `securityAlerts` | admin-only tasks and alert rules | truth |
| | `teamConfig` | the template the mission was created from (provenance only) | record |
| | `status`, machine and volume ids, `upgrade` | lifecycle, not configuration | state |
| `missionConfigRevisions` | whole snapshot | history of `mission`, `agents`, `missionCopilotLimits` (not `teamFiles`) | history |
| `objectivesGoals` (one per mission) | `goals` | objective tree and KPI definitions | truth |
| `objectivesEvents` | one per event | tasks, KPI values, cost, allocations | truth (append-only) |
| `conversationMessages` | `mentalMapHtml` on the agent's latest document | live mental map | truth |
| `scheduled_messages` | one per schedule | copilot schedules: truth; agent schedules: derived from their file | both |
| `missionApps` | one per app | declared apps and their state | truth |

**The mission's volume**, mounted at `/missions` ([fly-machines.ts](../../packages/control-plane/src/fly-machines.ts) `mounts`; `AGENT_WORKDIR=/missions`; layout in [workspace-manager.ts](../../packages/agent-runtime-worker/src/workspace-manager.ts) and [daemon-boot/team-config.ts](../../packages/agent-runtime-worker/src/daemon-boot/team-config.ts))

| Path | Piece | Role |
|---|---|---|
| `/missions/team/` | every team file, written from `missions.teamFiles` at each boot | derived |
| `/missions/missions/<id>/shared/skills/_platform/` | platform skills, copied from the image | derived |
| `/missions/missions/<id>/shared/skills/_team/` | team skills, copied from `/missions/team/skills/` | derived |
| `/missions/missions/<id>/shared/<path>` (each non-skill team file, e.g. playbooks) | copied from `/missions/team/` | derived |
| `/missions/missions/<id>/shared/skills/mission/` | skills agents write for the whole team | truth |
| `/missions/missions/<id>/shared/schedules/<label>.json` | agent schedules | truth |
| `/missions/missions/<id>/shared/` (everything else: reports, the register, apps' files) | the mission's work | truth (data, not configuration) |
| `/missions/home/<linuxUser>/missions/<id>/` | an agent's private workdir, including its own `skills/` tier and `.venv` | truth |

**The image** holds the platform: code, `/app/packages/skills/` (platform skills), the mission
copilot's prompt and seed objectives (in code), the model registry the model check uses.

**The machine's own disk** (lost when the machine is recreated at each resume) holds what boot
rebuilds from the roster: Linux users, file ACLs, the sudo rules.

### Why files are copied at boot

Three copies are made at every boot, each for a different reason:

1. **`missions.teamFiles` → `/missions/team/`.** Team files are edited in MongoDB because the
   people who edit them (the cockpit, both copilots, the developer) work through the control
   plane, and a suspended mission has no machine: nobody can write to its volume. MongoDB is the
   truth; the daemon materializes it when it starts.
2. **The image → `shared/skills/_platform/`.** Platform skills ship with the image. They are
   copied so every skill tier sits under one path the agents know, with read-only ACLs. Nothing
   requires the copy: they could be read in place from the image, which is read-only already.
3. **`/missions/team/` → `shared/skills/_team/` and `shared/`.** A second copy of the first, so
   team skills join the other tiers and other team files appear where prompts name them.

The debt is not the copying itself but that **derived copies and truths sit side by side in the
same tree** (`shared/skills/_team/` next to `shared/skills/mission/`, a playbook next to a
report), are refreshed by overwriting rather than rebuilt (a removed file stays), and nothing
marks which is which.

## 2. Who changes what

### 2.1 Writers of `mission`, `agents`, `missionCopilotLimits`

All go through `createMongoMissionConfigWriter(db).write(missionId, snapshot, by)`
([mission-config-revisions.ts](../../packages/agent-runtime-worker/src/mission-config-revisions.ts)),
which keeps the cap within its ceiling and appends a `missionConfigRevisions` document. It does
**not** validate (each caller does), does **not** compare-and-set, and writes the fields and the
revision as two separate operations.

| Entry point | Who | When allowed | Validation | Concurrency check | Note |
|---|---|---|---|---|---|
| `PUT /api/missions/:id/config` ([mission-routes-config.ts](../../packages/control-plane/src/mission-routes-config.ts)) — the cockpit config editor | operator | **suspended only** (409 otherwise) | `parseTeamConfig`, `validateTeamFiles` | `expectedUpdatedAt` | also edits live mental maps, guarding managed regions (ADR-0022 addendum) |
| `PUT /api/missions/:id/draft` (same file) | operator | draft only | permissive | — | a draft may be invalid until launch |
| `EditDraftConfig` ([copilot-draft-tools.ts](../../packages/control-plane/src/copilot-draft-tools.ts)) | control copilot | draft only | per tool | — | the copilot cannot read the draft back in full (#47) |
| `save_session_config` ([copilot-action-handlers.ts](../../packages/control-plane/src/copilot-action-handlers.ts)) | control copilot, after the operator confirms | suspended only | `validateSessionConfigPatch` | — | |
| `SaveMissionConfig` ([mission-copilot-config-tools.ts](../../packages/agent-runtime-worker/src/mission-copilot-config-tools.ts)) | mission copilot | **while running**, no status check | `parseTeamConfig`, `validateTeamFiles` | — | shallow-merges `mission`, upserts agents by id from the copilot's copy; most fields apply at the next boot; posts an audit message |
| Limits routes ([mission-limits.ts](../../packages/control-plane/src/mission-limits.ts)), `SetMissionSpendCap` | operator, both copilots | any time | `LimitsSchema`, ceiling | — | read-modify-write of the whole config ([mission-config.ts](../../packages/agent-runtime-worker/src/mission-config.ts) `writeMissionCap`) |
| `agent.pause` / `agent.resume` ([monitor-routes/pause-resume.ts](../../packages/agent-runtime-worker/src/monitor-routes/pause-resume.ts)) | operator, both copilots | running | roster check | — | `writeAgentActive`, a revision by its caller |
| Draft creation ([mission-drafts.ts](../../packages/control-plane/src/mission-drafts.ts)) | operator, control copilot | — | `validateNewMissionId` | unique id | copies a template |
| Ceiling | admin | any time | — | — | the only path outside the config fields |

### 2.2 Writers of `teamFiles`

Five places write `teamFiles` directly with `$set`, **separately from the config write above**
and with **no revision**: `copilot-draft-tools.ts`, `mission-routes-config.ts` (two routes),
`copilot-action-handlers.ts`, `mission-copilot-config-tools.ts`. The developer's own path to a
running mission is `PUT /:id/config` while it is suspended (CLAUDE.md, "Updating the running
mission").

### 2.3 Writers of the other pieces

| Piece | Writers |
|---|---|
| Objective tree | mission copilot `EditObjectiveTree` ([mission-copilot-objectives-tools.ts](../../packages/agent-runtime-worker/src/mission-copilot-objectives-tools.ts)); the copilot's own seed at boot ([mission-copilot.ts](../../packages/agent-runtime-worker/src/mission-copilot.ts) `seedMissionCopilotObjectives`); the one-time migration of a template's `objectives/` files ([objectives/migrate-legacy-store.ts](../../packages/agent-runtime-worker/src/objectives/migrate-legacy-store.ts)); control copilot `SaveObjectiveTree` on a draft |
| Tasks, KPIs, allocations | agents (`AddTask`, `UpdateTask`, `RecordKpi`, `Allocate`) as events |
| Live mental map | the agent itself; the operator through `PUT /:id/config` while suspended |
| Agent schedules | the agent, by writing or deleting its file; an operator's cancel holds until the file is removed |
| Copilot schedules | both copilots |
| Mission and agent skill tiers, shared files | agents, under the file ACLs |

**No agent can write `missions` itself.** Its reach into configuration is its own mental map,
objective events, its schedule files, the writable skill tiers and shared files. The mission
copilot is the exception: it holds `SaveMissionConfig`.

## 3. Ground truth and how a mission enforces it

- **Two refresh rules for one document.** Limits, the cap, the ceiling and `active` are read
  fresh on every check; everything else in `mission` and `agents` is read once at boot and
  handed to some 32 modules (roadmap `config-changes-while-running`). The stored document and
  the running mission therefore differ whenever someone saved since the last boot, and
  `SaveMissionConfig` makes that the normal case: it saves while the mission runs.
- **The disk copies are rewritten at each boot, never pruned.** `syncTeamFiles` writes every
  stored file and `cpSync` copies over the tier, but a file removed from `teamFiles` stays on
  the volume until the volume is rebuilt.
- **The read-only tiers are enforced by ACLs**, set at boot (`provisionSkills`). That is what
  stopped agents editing `_team` scripts (#123/#124), and it is the base of `sec.own-authority`.
- **History is partial.** `missionConfigRevisions` holds `mission`, `agents` and
  `missionCopilotLimits`, not `teamFiles`. Mental maps have their history in
  `conversationMessages`, objectives in `objectivesEvents`, agent schedules nowhere but the
  volume's git history if any.
- **A template change never reaches a running mission by itself**: the mission holds its own
  copy from the day it was created. Today the developer carries it across by hand.

## 4. How a template becomes a mission

1. **Authoring.** A template is `config/teams/<id>.yaml` plus its folder `config/teams/<id>/`
   in the repository. It changes by commit, so under review-before-merge.
2. **Loading.** The control plane parses every template at startup
   ([templates.ts](../../packages/control-plane/src/templates.ts) `loadTemplates`); `collectFiles`
   turns the folder into `teamFiles`. A template change reaches the control plane by a deploy.
3. **Draft.** `createDraftMission` copies the template's `mission`, `agents`,
   `missionCopilotLimits`, `teamFiles`, `platformTasks`, `securityAlerts` into a new mission
   document with status `draft`, adding a default cap and the platform ceiling.
4. **Editing the draft** through the cockpit (permissive) or the control copilot.
5. **Launch** ([mission-routes-launch.ts](../../packages/control-plane/src/mission-routes-launch.ts)):
   `parseTeamConfig` and `assertKnownModels` on the config (team files are not re-validated
   here), a compare-and-set `draft → provisioning`, provisioning, `running`.
6. **Boot.** The daemon reads the config, writes the team files, provisions the skill tiers,
   migrates the objectives seed once, ingests schedules.
7. **Afterwards** the mission and its template are independent. `editable-templates`
   (sprint 34) plans a template store, so templates could be edited without a deploy.

A draft is already "a template with a mission id": the same fields, the same validators, edited
through mostly the same routes. The difference is where it is stored and when it is checked.

The sponsor has decided that draft and template are one concept (the plan, section 1).

## 5. Gaps

### Gaps found

1. **One concept, many writers.** Five callers of the config writer and five separate
   `teamFiles` writers, each with its own validation and status rule. This is against the
   "one operation, one home" rule: `mission.change-config` has at least four homes.
2. **Lost updates.** `SaveMissionConfig` writes whole agent objects from the copilot's earlier
   read, with no compare-and-set: a pause, a limit or a cap set between its read and its save is
   silently undone. `writeMissionCap` is a read-modify-write of the whole config with the same
   exposure. Only `PUT /:id/config` checks `expectedUpdatedAt`.
3. **Not atomic.** The config fields, the revision and `teamFiles` are three separate writes; a
   crash between them leaves a config without its revision, or new prompts with old scripts.
4. **Team files have no history** and removed files are never deleted from the volume.
5. **Saved is not applied.** Nothing tells the operator or the copilot which saved fields are
   waiting for the next boot.
6. **The read surface does not fit a model's window.** `ReadMissionConfig` returns the whole
   configuration, 234K characters on the Software Factory, through a 20K truncation (CR-047,
   `truncation-fix`).
7. **No rule per piece for edits while running.** The mental map is protected by
   suspended-only editing; other pieces have no stated owner while the mission runs.
8. **Changes to a mission's configuration go through no review.** Code goes through
   review-before-merge; a template change does too, because it is in the repository; but the
   same change made to a running mission's `teamFiles` (by the mission copilot, or by the
   developer copying the template in) is reviewed by no one. For the Software Factory, whose
   own skills are team files, this is where the two subjects meet.

What to do about them: [docs/plans/configuration-redesign.md](../plans/configuration-redesign.md).
