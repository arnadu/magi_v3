# Trust boundaries — who holds what, who writes what

The input for whole-repo audits (`/sprint-audit`'s boundary auditor) and the check behind
CLAUDE.md's INV-2/INV-3. `threat-model.md` has the full STRIDE analysis per boundary (TB-1..TB-22);
this page is the compact answer to one question for every privileged actor: **which of the inputs
it acts on can be written by someone less trusted?** A row where the "writable by" column names a
less-trusted actor and the "guard" column is empty is a finding.

Trust order, most to least: operator (Firebase-signed-in human, or `CONTROL_API_KEY`) · control
plane process · mission daemon (`magi-operator`) · control-plane copilot (`magi-copilot` OS user,
LLM-driven) · mission copilot (own OS user, LLM-driven, reads every teammate's output) · mission
agent (own OS user, LLM-driven) · background job (agent's OS user, agent-authored code) · tenant
(any signed-in user, as seen from another tenant's mission) · the internet (web pages, documents,
LLM providers' responses).

## Actors and the secrets they hold

| Actor | OS identity | Secrets in its environment | Can reach |
|---|---|---|---|
| Control plane (Express, Fly `magi-control-*`) | container user (`magi-operator`) | `CONTROL_API_KEY`, `MONITOR_SIGNING_KEY`, `APPS_TICKET_KEY`, `APPS_SIGNING_KEY`, `FLY_API_TOKEN_MACHINES`, `MONGODB_URI` (cluster-wide), `FIREBASE_SERVICE_ACCOUNT_KEY`, `GH_TOKEN`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, provider keys | every tenant's Mongo data; every mission machine (TB-10, TB-11); GitHub (TB-16) |
| Control-plane copilot (in-process LLM loop; its Bash via `sudo -u magi-copilot`) | `magi-copilot` — **one identity for all users' copilots** (TB-15) | none in its Bash (clean-env sudo child); its Tier B tools run in-process with the control plane's Mongo/Fly access, `userId`-scoped | its user's missions via Tier B tools; `workdir/users/copilot-<uid>` (F-036); other users' subdirectories via Bash (open, TB-15) |
| Apps host (Fly `magi-apps-*`, ADR-0037) | container user (`magi-operator`) | `APPS_TICKET_KEY`, `APPS_SIGNING_KEY` | every mission machine's port 4000 over 6PN, the `/a/` hop only (TB-25); the operator's browser on a site of its own (TB-26) |
| Mission daemon (one Fly machine per mission) | `magi-operator` (uid 999) | `MONGODB_URI` (cluster-wide, **X-TENANT2**), `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `BRAVE_SEARCH_API_KEY`, `MONITOR_TOKEN`, data-provider keys | all of Mongo; its own volume; sudo to any `%magi-shared` user (TB-3/TB-4), and to root for exactly two helpers, `magi-create-user` and `magi-net` (TB-23) |
| Mission agents (incl. the mission copilot) | own OS user per agent (`ensureAgentUsers`) | none (`sudo` child gets only `PATH`, `HOME`) | own workdir (rwx), `shared/` (rwx, TB-7), other agents' workdirs (**read** — ISO1, open), the daemon's `:4000`/`:4001` on loopback |
| Background job | the submitting agent's OS user | `MAGI_TOOL_TOKEN` (scoped, revocable) | the Tool API (TB-5) as that agent |
| Tenant (another signed-in user) | — | — | their own missions (`userFilter`); shared `scheduled_messages` via copilot actions (EA1, open) |
| Internet | — | — | agent context via FetchUrl/BrowseWeb/documents (TB-8); the daemon via SSRF (S2, open) |

## Privileged operations and who can write their inputs

"Guard" names the code that makes the less-trusted writer safe. Rows marked **open** are audit
findings scheduled in `docs/plans/audit-oct26-remediation-plan.md`; the audit itself is summarised in `docs/review/2026-10-audit.md`.

| Privileged operation (actor) | Input | Writable by | Guard |
|---|---|---|---|
| Parse team config (control plane, daemon) | `mission`/`agents`/`teamFiles` fields | tenant (`POST /api/missions`), mission copilot (`SaveMissionConfig`), control-plane copilot (`save_session_config`) | zod `TeamConfigSchema`; no env expansion (F-032); `validateTeamFiles` (F-033); reserved ids |
| Write team files to disk at boot (daemon) | `teamFiles[].path` | same three | `validateTeamFilePath` + parent realpath + `O_NOFOLLOW` (F-033) |
| Run git on the workspace (daemon) | hooks, config, filters, attributes | agents (`shared/` is rwx) | git dir outside `shared/` + `safe-git.ts` hardened env/args (F-034) |
| Create a mission (control plane) | `missionId` | tenant, control-plane copilot | `validateNewMissionId` (F-035) |
| Serve copilot files (control plane) | `?path=` | signed-in user | per-user root + realpath boundary (F-036) |
| Monitor file read/download/write/edit (daemon) | `?path=`, symlinks in `shared/` | agents; before F-042 any 6PN peer on GET | `safe-path.ts` `resolveInside` + `O_NOFOLLOW` opens, `lstat` listings, zip cap, no `.git*` writes (F-037); per-mission token on every route, constant-time, mandatory on Fly (F-042) |
| Any monitor route (daemon, binds `::`) | the request itself | every machine in the Fly app over 6PN (`<app>.internal`), i.e. every other tenant's agents | `x-monitor-token` required on every route incl. GET and `/events` (F-042); the proxy injects it, the mission copilot sends it; an empty token on Fly is a startup error. Except `/a/<capability>/`, the app hop (TB-25): its own `x-apps-token`, the mission id and a running app's capability; the monitor token does not open it, and since F-081 only ports 22 and 4000 accept inbound 6PN connections |
| `Research` context files / output path (daemon, in-process) | paths | agent | `resolveInside` against the agent’s permitted roots, `readInside`/`writeFileInside`, pseudo-fs denied (F-038) |
| `Research` cache (daemon, in-process) | `shared/research/index.json` slugs, links in `shared/research/` | agent | all cache I/O via `safe-path` relative to `sharedDir`, slug allow-list, exclusive creates, rename over (never through) `index.json` (F-073) |
| Daemon writes into `shared/` (job logs, BrowseWeb logs/profile, team files at boot) | file names (agent-chosen job id), links planted at those names | agent | `openAppendInside`/`appendFileInside`/`writeFileInside`/`mkdirInside`; ACL grants on team files through an `O_NOFOLLOW` fd (F-074, F-075) |
| Artifact / document writes (daemon) | `shared/artifacts/<id>`, zip entry names | agent (symlink plant), web content | unpredictable id, exclusive `mkdirInside`, `O_EXCL\|O_NOFOLLOW` files, `safeEntryName` (F-039) |
| Run a background job (daemon, `sudo -u`) | `jobs/pending/*.json` incl. `agentId`, `id` | any agent | owner-uid attribution (`job-runner.ts`): the job runs as the file’s owner, `agentId` must agree, symlinks/hard links/daemon-owned/unknown owners refused, name = slug = `spec.id`; daemon state in private `jobs-private/` (F-045, ADR-0033); A request file is writable only by its author: drop folders carry no access list, and older request files are closed at each boot (F-088, `safe-drop-dir.ts`, `magi-admin`). |
| Run a platform task (daemon, `sudo -u magi-platform`, TB-27) | the mission's `platformTasks` (kind, name, URL, branch, schedule) | the platform admin; the template at creation (never a config editor or an inline config) | kinds fixed in the image; schema in `agent-config/src/platform-tasks.ts`, rechecked by `magi-task`; URL only `https://github.com/<owner>/<repo>`; `magi-platform` holds no secret and is not in `magi-shared`; its output is agent-readable and agent-unwritable (sandbox PLAT-1..4) |
| Give the team's group its access to `shared/` (daemon, `sudo` → `magi-admin`, root, TB-28) | the tree under `/missions/missions/<id>/shared`: names, links, owners | any agent | opened one component at a time and entry by entry with `O_NOFOLLOW`, compared with the listing, changed by descriptor; links, hard-linked and special files skipped; only uid ≥ 1000 entries changed; a drop folder (daemon-owned, 1777) closed under any name; run once per mission, `report` afterwards; skill tiers not entered; one sudo rule, the daemon's; the mission id checked (`tests/magi_admin`) |
| Read the repository's security alerts (control plane, `GITHUB_ALERTS_TOKEN`, TB-19) | `missionId`, `agentId` on `GET /api/mission-copilot/github/alerts` | a mission's daemon (its token), on behalf of an agent | the mission token for that id; the owner in `PLATFORM_ADMIN_USER_IDS`; the agent in the admin-set `securityAlerts.agents`; 404 otherwise; read fresh on every call (`github-alerts.ts`) |
| Set the machine firewall (daemon, `sudo` → root `magi-net`) | verb, port, uid | the daemon only (its own port allocations and the app owner's uid) | the sudo rule names the one script; the script validates every argument (port in 20000–20099, uid a `magi-shared` member, never 0 or the daemon) and reads no environment; `init` at every boot (TB-23, F-081) |
| Declare, start, stop an app; run it as its owner (daemon, `sudo -u` → `magi-app`) | `shared/apps/requests/*.json`: action, name, kind, path, handlers, description | any agent | owner-uid attribution (`ownerOfRequestFile`), as for jobs; fields checked; path contained in the owner's workdir or `shared/`; acts only on the author's apps (the mission copilot on any); the command line built by the daemon per kind; `magi-app` keeps only the app variables (TB-24); A request file is writable only by its author: drop folders carry no access list, and older request files are closed at each boot (F-088, `safe-drop-dir.ts`, `magi-admin`). |
| Ingest schedules (daemon, `schedule-ingest.ts`) | `shared/schedules/*.json` → `scheduled_messages` (`kind: message\|job`, `origin: shared-schedules`) | any agent | owner-uid attribution as for jobs (`createdBy` = file owner; symlinks/hard links/daemon-owned/unknown owners refused; label = file stem, slug); a job schedule may only name its author; recipients must be on the roster; the copilot’s 5-min cron floor applies; the job spec is re-validated by `resolveJobIdentity` at run time; the daemon never follows a path from the file (ADR-0033 §3, M4); A request file is writable only by its author: drop folders carry no access list, and older request files are closed at each boot (F-088, `safe-drop-dir.ts`, `magi-admin`). |
| Skill discovery into system prompts (daemon) | `SKILL.md` frontmatter in agent-writable tiers | agents | slug names, 200-char descriptions, platform/team names cannot be shadowed, agent-authored entries labelled, excluded from the mission copilot’s prompt; tier directories not renameable (F-047) |
| Fetch a URL (daemon, in-process) | URL and every redirect hop | agent, web | `safe-http.ts` `safeGet`: every hop vetted by `resolveVetted` (all DNS answers, fail closed) and connected to the pinned address, streaming byte cap, timeout (F-043); BrowseWeb egress proxy pins the same way (F-002/F-043); **open** — in-browser `file://`/`chrome://` navigation (F-044) |
| Execute copilot `ProposeAction` (control plane) | payload | control-plane copilot (LLM), confirmed by the operator from a card showing the validated payload | typed registry: strict zod schema per action, server-computed label, re-validated at execution; `/confirm` claims atomically and runs as the proposer; ownership on every mission-scoped action incl. schedules; `file_github_issue` additionally provenance-prefixed and daily-capped (F-048, F-055) |
| File a GitHub issue from a mission (control plane proxy) | title/body/labels | mission copilot (LLM, reads teammates’ output) | becomes a `file_github_issue` pending action in the mission owner’s cockpit; forced `mission-copilot` label at execution (F-048) |
| Execute an LLM tool call (daemon, control-plane copilot) | tool arguments | agent LLM, web-influenced; background-job scripts via the Tool API | `checkToolArguments` against the tool’s TypeBox schema before `execute`, in `runInnerLoop` and the Tool API; a failure is an `isError` result / 400 (F-054) |
| Render agent output in the cockpit (browser) | markdown, file content, SVG | agents, web | text pass escapes `& < > " '` before any tag is reintroduced; link URLs parsed with `new URL()` and allow-listed (F-049); inline SVG served `attachment` + sandbox CSP (F-051); HTML previews in opaque-origin sandboxed iframes (TB-20); session cookie `HttpOnly` (F-050); page-wide CSP, enforcing by default (`CSP_ENFORCE=false` switches to report-only) |
| Deliver scheduled messages, wake machines (control plane) | `scheduled_messages` docs | mission copilot, control-plane copilot | mission-scoped; control-plane copilot create/cancel verified against the mission’s owner and roster, cancel requires a `pending` match (F-055); mission-copilot `CreateScheduledMessage` validation is M2 D5 |
| Provision / resize / destroy machines (control plane) | mission doc fields, Fly API | operator routes; mission copilot (TB-22, bounded) | `machine-lifecycle.ts` single choke point; `volumeExists` guard; `fix_mission_volume` derives ids server-side |
| Relay anomalies into copilot inboxes (daemon, control plane) | message text | agent-influenced strings (paths, errors) | **open** — AN1: unwrapped `from: "system"` text (M2) |
| Fill a mental-map region from a shared file (daemon, `mental-map-regions.ts`) | the file named by `managedRegions[].file` in `shared/` | any agent of the mission; the file's own job | the path is validated as relative and `..`-free in the schema, read with `readInside` (no symlink at the final component, contained after resolving), capped at `maxBytes` ≤ 20,000, HTML-escaped into a `data-managed` region the agent's tools cannot edit, and labelled as data, not instructions, with its age; a read failure leaves the region as it was |
| Write to the objectives store (daemon, in-process tools) | task/KPI/allocation events, goals tree | any agent of the mission; the control-plane copilot (goals) | `GoalsFileSchema` rejects duplicates/unknown parents/cycles on write and read, `foldStore` detaches cycles; task/KPI writes require ownership (assignee/creator/objective owner, or operator/mission copilot); `Allocate` targets slug-only into a null-prototype map (F-056) |
| Write a mailbox message (control plane) | from/to/subject/body | control-plane routes, resource monitor, relays | one writer, `postMailbox` → daemon `MailboxRepository.post`; tripwire T12 blocks raw inserts (F-057) |
| Parse a team config (agent roster) | agent ids, `linuxUser`, supervisors | tenant, mission copilot, control-plane copilot | `refineTeam`: unique ids, one OS user per agent, reserved ids refused, supervisors resolve, size caps; username rule = the OS helper’s (F-058) |

## Changing who can supply an input (INV-3)

The ENV1 root cause: `${VAR}` expansion was safe while config came only from the operator's disk,
and became Critical when the same parser started receiving tenant input months later, because the
diff that opened the new input path never re-read the old consumer. Rule: when a value that used to
come from the operator (a file, an env var, a template) can now come from a tenant, an agent or the
web (an API, a tool, a mailbox message), add a row here, re-review **every** consumer of that
value — not just the diff — and update `threat-model.md` in the same commit.
