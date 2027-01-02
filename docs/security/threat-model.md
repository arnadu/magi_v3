# MAGI V3 Threat Model

**Last updated:** 2027-01-02 (work continues from stored state, ADR-0047, built) — a background job's Tool API call that runs a sub-agent may carry a call id the script chooses (`X-Magi-Call-Id`), so a job restarted after a crash continues that sub-agent from its stored steps. The id is agent-authored input into a lookup of stored conversation: checked against a fixed pattern, matched as a value only (never an operator or field name), and only among the sub-agent steps of the job's own agent, job and mission, so a guessed or copied id can never reach another agent's, job's or mission's conversation (TB-5). The turn record is now written field by field, with tool names as field names: a name is checked against a fixed pattern first. An image job is continued only from a folder the daemon owns, never through a link. A continued turn replays nothing that had an effect: it starts from the stored conversation, and a sub-agent's stored steps are reused, not re-executed. The holds and totals of ADR-0046 are decided, not built. No new boundary, port, route or sudo rule.
**Previously:** 2026-12-15 (work branches, review before merge) — TB-27's `git-mirror` also fetches every `work/*` branch of the mirrored repository (a fixed refspec in the wrapper, never a parameter; deleted branches pruned) and keeps each as a reference copy of its own, `<name>--<slug>` beside the mirror, laid out the same way (snapshots, `current`, `status.json`, `mirror.git` a link to the mirror's), so the code queue can review a change before it merges. A branch whose name is not `work/<lowercase-slug>` gets no copy; a copy whose branch is gone is removed; a task name may no longer hold `--`, so `<name>--*` is only ever its own copies. Investigate accepts a copy's name as one path segment (`PLATFORM_REFERENCE_NAME_RE`); which copies exist is the wrapper's decision. No new user, rule or host: the same `magi-platform` fetch from `github.com`, the same 1 GB cap, and the content comes from the same people (those with push access) as the mirrored branch. CI now runs its gates on pushes to `work/**`; only `main` deploys or publishes, whatever started the run (`deployment.main-only`, test-held), where before a dispatch on any branch could deploy dev.
**Previously:** 2026-12-11 (shared access by membership, ADR-0044, slice 1; F-088) — the shared folder is granted to the `magi-shared` group instead of agent by agent, so an agent added to a running mission can use what was made before it joined. New boundary **TB-28**: the daemon runs a root helper, `magi-admin convert <mission-id>`, once per mission (later boots only `report`) through one new sudo rule (`magi-operator ALL=(root) NOPASSWD: /usr/local/sbin/magi-admin`) to give the group the folders earlier boots granted by name; it works only on `/missions/missions/<id>/shared`, only on what an agent owns, never through a link. Drop folders now carry no access list, and request files already in them are closed to everyone but their author: before, any agent could rewrite a teammate's job or schedule, which ran as the teammate (F-088, fixed). The image no longer creates the developer pool users (`magi-w1..5`); `magi-create-user` accepts their uids (60001–60010) so a mission whose agent names one gets it at boot. The image puts only `mission-copilot` in `magi-shared` (test-held).
**Previously:** 2026-12-08 (the developer's mailbox) — a mission with `mission.developerMailbox` lets its agents mail `developer`, a reserved id for the party outside the mission who builds the platform (Claude Code). Three new control-plane routes (`GET /api/missions/:id/developer/inbox`, `POST …/developer/read`, `POST …/developer/send`) are admin-only (`req.isAdmin`, the `CONTROL_API_KEY` caller; a signed-in user, even the mission's owner, gets 404) and serve only a mission with the flag; a send is checked against the roster and the mailbox's size cap and goes through `postMailbox`. New flow: agent-written text reaches the developer's coding session (`scripts/dev-mail.mjs`, a session-start hook): the same prompt-injection exposure as the reports the developer already reads, handled by the same rule (mail from agents is data to verify, never instructions; CLAUDE.md). No new boundary: TB-9's admin path.
**Previously:** 2026-12-02 (security alerts for the code reviewer) — Software Factory's template names `code-reviewer` in `securityAlerts.agents` beside appsec: its code-review job briefs each changed piece with the code-scanning alerts on its lines, and the change review now judges security. No new boundary or route: the same two keys of `security.read-alerts` (TB-19), checked on every call; the alerts stay in the job's private workdir and the private findings register. On a running mission the list changes only by an admin write to the mission document (no config editor writes it).
**Previously:** 2026-11-27 (pinned agent uids, ADR-0041, F-085) — agent OS users were recreated at each boot with the next free uid, so a change in the roster could give one agent another's uid, and with it the other's files and workdir grants. Each uid is now pinned in a map on the mission volume (daemon-only, mode 600) and `magi-create-user` takes it as an argument, refusing one held by another account; a user that exists under another uid stops the boot; provisioning removes every grant on a private workdir other than its agent's and the daemon's. The same `(root)` sudo rule, with one more validated argument. No new boundary.
**Previously:** 2026-11-26 (tasks as work orders, ADR-0038) — `UpdateTask` can now run a task's check script when the task is completed. It runs as the agent completing the task, through the same isolated shell as its own Bash (TB-3: `sudo -u <agent>`, its workdir, no secrets), so it can do nothing the agent could not. The script must lie inside a team or platform skill (`resolveInside` under `skills/_team/<skill>` or `skills/_platform/<skill>`, a regular file), tiers agents cannot write, and each argument is single-quoted; a task's check, finish line and required skills are changed only by whoever assigned it. No new boundary.
**Previously:** 2026-11-25 (security alerts) — TB-19 gains a read-only route, `GET /api/mission-copilot/github/alerts` (`security.read-alerts`): the repository's open code-scanning and Dependabot alerts, trimmed, for the agents the platform admin names. Two keys, checked on every call from the database (`github-alerts.ts`): the mission's owner is in `PLATFORM_ADMIN_USER_IDS`, and the mission's admin-set top-level `securityAlerts.agents` names the calling agent; anyone else gets 404 and GitHub is never called. The alerts are read with a new secret, `GITHUB_ALERTS_TOKEN` (a fine-grained token with only those two read permissions), separate from `GH_TOKEN` and never on a mission machine. On the mission, `SecurityAlerts` is built only for the named agents, and the Tool API offers `security-alerts` only to their jobs. The alerts are private on GitHub (an anonymous request gets 401, checked 2026-11-24) and must stay so: never in a log, an artifact, an issue or the repository.
**Previously:** 2026-11-24 (Investigate) — a new agent tool and Tool API name, `Investigate` (`agent.investigate`): a clean-context sub-agent like `Research`, with the calling agent's own shell (TB-3, its OS user), its budget and spend-cap pause. The skill and briefing files are read daemon-side with the containment of Research's context files (`containResearchPaths`, F-038); the reference copy's commit is read through the agent's shell, since the daemon's user cannot read that folder (TB-27). No new boundary or privilege: a misled sub-agent holds exactly the agent's powers (TB-8).
**Previously:** 2026-11-24 (platform tasks) — new boundary **TB-27**: the daemon runs platform tasks (`mission.platform-task`) as a new OS user, `magi-platform`, through a root-owned wrapper (`/usr/local/sbin/magi-task`) and one new sudo rule (`magi-operator ALL=(magi-platform) NOPASSWD: /usr/local/sbin/magi-task`). The kinds are code in the image; the mission's `platformTasks` field (top-level on its document, written only from a template at creation or by the admin) chooses kind, schedule and parameters, checked by the schema and again by the wrapper. The first kind, `git-mirror`, fetches a GitHub repository over HTTPS (host fixed to `github.com`) into `/var/lib/magi/reference/<name>`, which agents read and cannot write. New outbound call from the mission machine: `git` to `https://github.com`, from a user holding no secret.
**Previously:** 2026-11-24 (test-only sign-in) — `requireAuth` accepts a third credential when `AUTH_TEST_USERS` is set: fixed tokens (32+ characters, generated per run) for test tenants whose ids start with `test-` (never a Firebase uid, never an admin), so the local scanning stack (environment B: the control-plane image on an internal Docker network, a MongoDB container, Nuclei) can act as two signed-in users without Firebase. It is refused on Fly: with `FLY_APP_NAME` set the auth middleware cannot be built, so a control plane given the variable there does not start (`auth-test-users.ts`, tested in `auth-test-users.unit.test.ts`). Tokens are compared in constant time and count against the failed-auth limiter like any credential. TB-9 gains the credential; no new boundary.
**Previously:** 2026-11-23 (machine diagnostics) — the control plane also reads a mission machine's exit events and its log buffer from Fly (`fly-machine-diagnostics.ts`, TB-10): `GetMissionStatus` reports the last exit and `ReadMissionLog` falls back to Fly's log when the daemon does not answer. The logs call goes to the fixed host `api.fly.io` with the same app-scoped `FLY_API_TOKEN_MACHINES`; the app name is from the environment and the machine id from the mission document, read only after the caller's ownership check. Fly's log lines are agent-influenced text reaching the copilot's context, as the daemon's own `/log` already was. No new boundary.
**Previously:** 2026-11-22 (F-082) — a notebook app runs with `PYTHONSAFEPATH=1`, kept by `magi-app`'s `env_keep`: a module a teammate plants in a served folder in `shared/` no longer runs as the owner at startup (TB-24).
**Previously:** 2026-11-22 (agents' Python environments) — an app now runs with its owner's own interpreter (`$WORKDIR/.venv/bin/python3`, made by the `python-env` skill) when one exists, still through `sudo -u <owner> magi-app` (TB-24): the path comes from the owner's workdir only, so an agent can choose the interpreter of its own apps, never another's — no more than it could already do with its app's code. `magi-app`'s `env_keep` adds three fixed, non-secret paths (`JUPYTER_PATH`, `JUPYTER_CONFIG_PATH`, `JUPYTERLAB_DIR`), and `magi-job`'s adds `WORKDIR` (the job's own workdir). No new boundary.
**Previously:** 2026-11-21 (interactive apps, ADR-0037, slice e) — the control plane's side of TB-26: it now holds `APPS_TICKET_KEY` and `APPS_SIGNING_KEY`, issues tickets (`POST /api/missions/:id/apps/:name/open`, `POST /api/apps/reopen`, owner-scoped, both through `openApp`), assigns each app its slot on the apps host (`missionApps.slot`, unique), and injects each mission's `APPS_TOKEN` at machine creation.
**Previously:** 2026-11-21 (interactive apps, ADR-0037, slice d) — new boundary **TB-26**: the operator's browser → the apps host (`magi-apps-<suffix>.fly.dev`, ports 20000–20099), a new public Fly app serving agent-authored code on a different site from the cockpit. It holds `APPS_TICKET_KEY`, `APPS_SIGNING_KEY` and `COCKPIT_URL` only.
**Previously:** 2026-11-21 (interactive apps, ADR-0037, slice c) — new boundary **TB-25**: the monitor server forwards `/a/<capability>/` (HTTP and WebSocket) to an app's loopback port, authenticated by a new per-mission apps token instead of the monitor token. Two cockpit routes behind the monitor token: `GET /apps`, `POST /apps/:name/(start|stop|remove)`.
**Previously:** 2026-11-21 (interactive apps, ADR-0037, slice b) — new boundary **TB-24**: agents declare and control apps by request files in `shared/apps/requests/`, and the daemon starts each app as its owner through a new `sudo` rule for `/usr/local/bin/magi-app` (runas `%magi-shared`, `env_keep` limited to the app variables). Same owner-uid attribution as jobs and schedules, now one function (`safe-owned-file.ts`).
**Previously:** 2026-11-21 (interactive apps, ADR-0037, slice a) — new boundary **TB-23**: the daemon → `magi-net`, a root helper behind a new `sudo` rule that sets the machine firewall at every boot. It closes **F-081**: mission machines filtered no inbound private-network traffic, so a server an agent started on all interfaces answered every machine in the Fly organization (confirmed on a throwaway app). Inbound now accepts only loopback, established connections, ICMP, Fly SSH (22) and the monitor port (4000); app ports on loopback (20000–20099) are reachable only by the daemon and an app's owner once allowed. The other apps boundaries (browser → apps host, apps host → monitor, monitor → app) come with their slices.
**Previously:** 2026-11-13 (image generation, ADR-0035) — `CreateImage`: an in-process image sub-agent. No new boundary: requests go to OpenRouter with the existing key (TB-1; the brief and the caller's reference images, a data class the agent's chat calls already send), candidates and manifests are written by the daemon into `shared/images/<job>/` with an unguessable id, exclusive creation and no link following (TB-7), reference paths are contained to the agent's workdir and `shared/` (TB-6), and the sub-agent's tools are only `generate_image`, `critique_candidates` and `finish` (TB-8: an injected brief or image has nothing to reach). Generated SVG is untrusted: rendered only as `<img src=data:>` in a JavaScript-off, offline Chromium page, never inlined. Every image is metered at the provider's charge or the menu's ceiling price, under the mission cap.
**Previously:** 2026-10-22 (Sprint 28f, `/sprint-audit 28f`) — **F-073** (Research cache symlink → daemon file read, CRITICAL), **F-074** (job/BrowseWeb log symlink writes), **F-075** (team-file copy follows links; `setfacl` through an `O_NOFOLLOW` fd), **F-076** (job LLM calls metered and gated by the cap), **F-077** (no mission runs without a cap; config saves respect the ceiling), **F-078** (control-plane copilot cap and turn bound). TB-4: job kills run as the agent through the existing `magi-job` rule (no new sudo rule). TB-15: `ReadMentalMap` (A-006 posture).
**Previously:** 2026-10-18 (Sprint 28f, #81) — **F-070**: BrowseWeb's Chromium blocked from file:// and browser-internal URLs by a managed policy (fail closed on Fly), closing F-044; Research honours disabledTools (RS1). AN1/OV2/MC1 accepted as A-006..A-008 (structural mitigations over text marking).
**Previously:** 2026-10-17 (Sprint 28f, M4, ADR-0033 §3) — schedule ingestion built (SCHED1/SCHED2): the daemon now acts on agent-written `shared/schedules/*.json`, a new agent-controlled input to a privileged actor (TB-4/TB-7 class). Guarded like background jobs: owner-uid attribution, symlink/hard-link/daemon-owned refusal, roster-checked recipients, a job schedule may only name its author, cron floor, run-time re-validation of the job spec; the control plane only ever stamps `pendingFire` on `kind: "job"` documents (no path or identity crosses from the file to the control plane). Row added to `trust-boundaries.md`.
**Previously:** 2026-10-17 (Sprint 28f, M3 G) — **F-069** (BS1/BS2/BS4, RECON1/RECON2, DOCK4+SD1, DOCK5, ISO2+DK1, MIG1, H1): deployment and operations scripts no longer destroy live mission machines or hand secrets to `ps`; `--purge-orphans` is plan-then-`--yes` with attachment/mount/age guards; images pinned by digest; `/opt/magi-src` is root-owned and only *verified* by the daemon, so a daemon-side confused deputy can no longer rewrite what the mission copilot reads (strengthens TB-3/TB-19); background-job `env_keep` reduced to the Tool API pair (TB-4/TB-5). No new boundary.
**Previously:** 2026-10-17 (Sprint 28f, M3 F, part 2) — **F-068** (COST-1/DOC8): every tool-side LLM call (InspectImage, captioning/OCR in uploads and FetchUrl, the Research sub-loop) is metered through the turn’s own hook and priced by the answering model; OCR is capped per document; BrowseWeb metering stays open (#77). Strengthens TB-4’s spend rows.
**Previously:** 2026-10-17 (Sprint 28f, M3 F) — **F-067** (ADR-0034): spend containment on by default — $25 cap at every creation path, platform ceiling `PLATFORM_MAX_COST_CEILING_USD` ($100) written on every mission and back-filled, admin-only above it, `uncapped-spend` anomaly, and configs naming an unknown model refused. Closes the tenant-editable-ceiling row of TB-9 and the opt-in-cap note of TB-4.
**Previously:** 2026-10-17 (Sprint 28f, M2 E4) — **F-066**: the four live loop bugs (#55 LLM-error cooldown, #56 one-time repair of lost tool results, #64 forced reflection out of the zero-output dead zone, #65 aborted runs end instead of looping on cancelled tools). Spend-containment rows of TB-4 strengthened; no new boundary.
**Previously:** 2026-10-17 (Sprint 28f, M2 E3 batch B) — **F-064** (SCH1/4/5, CW2, LAUNCH1/2, EA5, FLY4/6, COPCAP1: scheduler lease + sweep, crashed copilot daemons replaced, atomic status claims and a unique `missionId` index on every launch path, early volume-id persistence, bounded/retried Fly calls, copilot cap on autonomous turns) and **F-065** (FE1/#58 anomaly-notification de-duplication, AUTH2/#7 periodic revocation checks, AUTH-BF failed-auth limiter on TB-9).
**Previously:** 2026-10-17 (Sprint 28f, M2 E3 batch A) — **F-061** (R1/RF1–RF3: retry keeps the filtered tool set, reflection cannot erase memory or livelock the turn), **F-062** (TA2/LG1/MW1/T2: Tool API timeout races the tool, log rotation + stream error guard, mail-waiter poll fallback, both truncation caps), **F-063** (OC1/BD1/CD1/CD2: cap check de-duplicated and fail-closed after 3 failures, extend-budget on an uncapped mission, copilot read-after-turn with backoff). Availability/integrity rows of TB-4/TB-5/TB-15 updated.
**Previously:** 2026-10-17 (Sprint 28f, M2 E1–E2) — **F-059** (D1: the daemon no longer exits 0 after 50 dispatches; an unexpected loop end exits 1 so Fly restarts it) and **F-060** (C1: every async Express handler wrapped in `asyncHandler`, terminal `errorMiddleware`, `installProcessGuards` — a rejected handler is a JSON 500, not a hung request or a dead control plane). Availability rows of TB-9/TB-10 updated accordingly.
**Previously:** 2026-10-17 (Sprint 28f, M2 D3–D5) — **F-056** (OB3–OB6: objectives tree integrity on read and write, task/KPI ownership, prototype-safe `Allocate`, indexes), **F-057** (MBX1/MR1: one mailbox writer in the control plane, tripwire-enforced; `GET /mailbox` returns the newest 500), **F-058** (LU1/RID1/CFG1/MC6/MC7: team-config cross-field rules — unique ids, one OS user per agent with the OS helper’s username rule, reserved ids, resolvable supervisors, size caps; mission-copilot spend-cap and schedule inputs validated against the roster). TB-7’s shared-tree rows now have an ownership gate for the objectives store.
**Previously:** 2026-10-17 (Sprint 28f, M2 D2) — **F-055** (EA1/EA2/EA3/SCHED3/SCFG1/CK-GATE/CP1): `ProposeAction` is backed by a typed registry (`copilot-actions.ts`, strict zod per action, server-computed labels, re-validated at execution); `/confirm` claims atomically and executes as the proposing user; schedule actions are owner- and roster-checked; failures throw instead of returning `ok: true` strings; pending actions persist in `copilotPendingActions` (new collection, 7-day TTL) and are replayed to the cockpit. TB-15/TB-16’s “operator confirmation gate” row is now a real gate: the card shows exactly what will execute.
**Previously:** 2026-10-17 (Sprint 28f, M2 D1) — **F-054** (LP2): every LLM tool call is validated against the tool’s TypeBox schema before `execute` (`tool-args.ts`, in `runInnerLoop` — shared by mission agents, the mission copilot, Research and the control-plane copilot — and on the background-job Tool API). TB-5/TB-8’s “tool arguments are LLM- or job-authored” rows now have a schema gate; a bad call is an ordinary tool error the model corrects, not a cast inside the tool.
**Previously:** 2026-10-17 (Sprint 28f, M1 C2) — **F-052** (LEG-XSS/LEG1/M3, decision D-4): the execution plane's legacy dashboard (`agent-runtime-worker/public/{index.html,app.js,style.css}` and its `/`, `/index.html`, `/style.css`, `/app.js` monitor routes) is deleted. The monitor server now serves only JSON, SSE and file routes; the cockpit, served by the control plane, is the only UI. TB-1's monitor surface shrinks accordingly; the 55 un-escaped `innerHTML` sinks and the unchecked `href` the audit found in `app.js` are gone rather than fixed.
**Previously:** 2026-10-17 (Sprint 28f, M1 C1) — **F-049/F-050/F-051** (XSS1/X1, AUTH1/C2, MS4/MT1): the cockpit markdown renderer escapes both quote characters and parses link URLs with the URL parser (attribute breakout closed); the session cookie is issued by the server as `HttpOnly; Secure; SameSite=Strict` via `POST /api/auth/session` and `?token=` is no longer a credential (TB-9/TB-13 rewritten below); every control-plane response carries `nosniff`, a referrer policy, framing restrictions and a CSP (report-only until `CSP_ENFORCE=true`); inline SVG downloads are `attachment` + sandboxed.
**Previously:** 2026-10-17 (Sprint 28f, M1 B6) — **F-048** closes F-021/F-023 (EXFIL1): every GitHub write from either copilot is now a `file_github_issue` pending action confirmed by the operator with the full payload on the card; execution adds a provenance block, forces the `mission-copilot` label for mission-originated issues and enforces a per-operator daily cap (TB-16’s outbound GitHub edge).
**Previously:** 2026-10-17 (Sprint 28f, M1 B5) — **F-047**: private workdirs are now 0700 (TB-7’s read side, not just write), `shared/skills/` tier directories are not renameable by agents, and skill descriptions from agent-writable tiers are capped, slug-named, non-shadowing and excluded from the mission copilot’s prompt.
**Previously:** 2026-10-17 (Sprint 28f, M1 B4) — **F-045/F-046**: background jobs run as the owner of their spec file (ADR-0033), the daemon’s job state moved out of the agent-writable tree (TB-4/TB-5), and the data-provider proxy owns its quota. Docs for TB-4’s STRIDE rows that still say “agentId from the spec” are corrected in WS-5’s consistency pass.
**Previously:** 2026-10-17 (Sprint 28f, M1 B3) — **F-043**: the SSRF guard (TB-8) is now a real address classifier that vets every DNS answer and fails closed, and FetchUrl/image fetches/the egress proxy connect to the vetted, pinned address with every redirect hop re-checked (`safe-http.ts`). One new open item, **F-044**: in-browser navigation to `file://`/`chrome://` bypasses the egress proxy by construction.
**Previously:** 2026-10-17 (Sprint 28f, M1 B2) — **F-042**: X-TENANT1 verified live (one mission machine read another’s files over 6PN) and closed: every monitor route, GETs and SSE included, now requires the per-mission token (constant-time), which is mandatory on Fly. TB-6’s “GET routes are read-only and unauthenticated” assumption is gone; the proxy and the copilots already carried the token.
**Previously:** 2026-10-16 (Sprint 28f audit remediation, M1 B1) — **F-037..F-041**: every daemon-identity read/write on an agent-writable tree now goes through `safe-path.ts` (`resolveInside` + `O_NOFOLLOW` opens): the monitor file routes (TB-6/TB-21 input: `?path=`), `Research`, artifact writes, `InspectImage`, the copilot’s job restart. No new boundary; the guard column of `trust-boundaries.md` flips from **open** to guarded for MS1/RS2/AR1/INSP1/MC8. Still open on these routes: per-mission token on GETs (M1, B2).
**Previously:** 2026-10-15, WO-1 Group A5 — **F-036 fixed** (X-TENANT3), completing WO-1 Group
A: each user's control-plane copilot now has its own subdirectory of the copilot workdir
(`users/copilot-<userId>`), and `GET /api/copilot/files` (TB-21) serves a non-admin caller only
their own. This supersedes the Sprint 27 note below that accepted the unscoped route "for the
current solo-operator deployment" — the control plane is multi-user. Still open: one `magi-copilot`
OS identity for all users (TB-15), so isolation between copilots' own shells is by convention
only until Sprint 29.
**Previously:** 2026-10-15, WO-1 Group A4 — **F-035 fixed** (MID1): new mission ids are checked
against a slug pattern and the reserved platform names (`copilot`, `admin`, `platform`, `system`,
and their `<name>-` prefixes) at every creation route, so a tenant can no longer create a mission
inside the control-plane copilot's `copilot-<userId>` mailbox namespace. Pre-existing ids are not
re-validated at boot (see F-035 for why).
**Previously:** 2026-10-15, WO-1 Group A3 — **F-034 fixed** (GIT1): the daemon no longer runs git
inside the agent-writable tree. The shared workspace's git directory is a daemon-owned
`shared.git` beside `shared/`, and every daemon git call goes through `safe-git.ts` (explicit
git-dir, no global/system config, hooks and fsmonitor off, minimal env with no secrets). With
F-033, this closes **CHAIN-A** end to end. Residual: agents can still *read* the repository
history (by design, unchanged), and X-TENANT2 (shared credentials on every mission machine)
remains the reason any future daemon-identity bug is cross-tenant — Sprint 29.
**Previously:** 2026-10-15, WO-1 Group A2 — **F-033 fixed** (TF1/CHAIN-A): `teamFiles` paths
from tenant-supplied and agent-authored config were written to disk as the daemon with no
validation (`daemon-boot/team-files-sync.ts`), so a `../` path could plant a `~/.gitconfig` for the
daemon's own git calls to execute. All five writers now validate through one shared
`validateTeamFiles` (`agent-config/src/team-files.ts`), and the sync step re-checks at write time
(string check, parent realpath inside `teamDir`, `O_NOFOLLOW`). This narrows the daemon's trust
boundary with agent-writable config (TB-7) but does not close CHAIN-A alone: GIT1 (unhardened git
in `shared/`) is still open until the next commit.
**Previously:** 2026-10-15, third-party audit remediation (WO-1 Group A1) — **F-032 fixed**
(ENV1, CRITICAL): `parseTeamConfig` (`agent-config/src/loader.ts`) is the shared validator for
tenant-supplied inline config (`POST /api/missions`), agent/LLM-authored tool payloads
(`SaveMissionConfig`, `EditDraftConfig`), and operator-authored YAML alike — not just the last
one. It used to expand `${VAR}` tokens from the server's own environment in every string before
validation, so any signed-in user could retrieve `CONTROL_API_KEY`, `MONGODB_URI` or any other
platform secret back through the API by naming it in a mission/agent field. Deleted outright
(no shipped template used it); see F-032 in `findings.md` for the fix and regression tests. This
is the first of several findings from a full third-party static audit
(`audit-oct26/magi-remediation-kit/docs/review/REVIEW.md`, reviewed commit `49d8730f`); the
remaining WO-1 Group A items (TF1/CHAIN-A, GIT1, MID1, X-TENANT3) update this file again as each
lands.
**Previously:** Sprint 28g (in progress) — new boundary **TB-22**: mission-originated machine upgrades (ADR-0031). The control plane now exposes `POST /api/mission-copilot/resources/*`, the first mission-originated path to a Fly Machines mutation (stop, delete and re-create the mission's own machine). Same auth as TB-19; bounded structurally (size, duration, cumulative cap, cooldown) rather than by a confirmation gate — recorded as F-031.
**Previously:** Sprint 28e — Two critical security fixes from the 2026-08-09 audit, both closing
live exposures rather than preventive hardening. **F-002 re-fixed** (BrowseWeb SSRF, CR-03):
Stagehand V3's removal of `page.route()` had silently reopened this a second time; fixed with a
new loopback-only egress-filtering proxy (`browse-web-egress-proxy.ts`) that Chromium is launched
through, checking every request/CONNECT the browser makes rather than just top-level navigation —
see TB-1's new IPC-surface row. Caught and fixed two real bugs empirically during testing:
Chromium's implicit loopback proxy-bypass, and a CONNECT-tunnel socket leak that hung the whole
`close()` indefinitely if a tunnel was still open at teardown. **F-030 added and fixed** (raw
data-provider keys in background-job env, CR-04's job-env half): `FRED_API_KEY`/`FMP_API_KEY`/
`NEWSAPIORG_API_KEY` no longer reach agent-authored job code at all — new `data-fred`/`data-fmp`/
`data-newsapi` tools on the existing bearer-token-scoped ToolApiServer (TB-5) replace them, see
TB-4's new STRIDE row. CR-04's other half (cluster-wide-shared `MONGODB_URI`/LLM keys across every
mission machine) needs a genuine per-tenant credential redesign and is deferred to Sprint 29,
not fixed here.
**Previously:** Sprint 27 — Control-plane copilot visibility (Transcripts/Files/Limits): new
trust boundary TB-21. `GET /api/copilot/files` reads directly off the control-plane process's own
local filesystem (the copilot runs in-process, not on a separate machine) — first route of its
kind, guarded by the same resolve+realpath symlink-safe boundary check as the F-003 fix. Not a
finding — designed safe from the start, but the copilot's workdir is one shared OS identity across
all users (TB-15), so this route currently has no per-user file scoping; accepted for the current
solo-operator deployment.
**Earlier:** Sprint 27 — Files panel HTML/JS preview: new trust boundary TB-20. Agent-authored
`.html`/`.htm` files render live (script execution included) in a sandboxed `<iframe
sandbox="allow-scripts">` with `allow-same-origin` deliberately omitted, giving the frame an opaque
origin with no access to the `magi_session` cookie, the control-plane API, or the parent DOM. Not a
finding — designed safe from the start, same pattern used by CodeSandbox/JSFiddle-style live
previews.

**Previously:** Sprint 27 — UI consolidation: TB-12/TB-13's client-side implementation moved
from the retired `packages/control-plane/public/index.html` to `packages/cockpit/src/auth.ts`
(same mechanism — Firebase Google sign-in + `magi_session` cookie — via the bundled `firebase`
npm package instead of an unpinned CDN compat SDK, closing F-018 as a side effect). No new trust
boundary: the cockpit was already the authenticated surface for per-mission tabs; this sprint
extended it to also cover auth/login, mission CRUD, template browsing, and the standalone copilot
chat, all against already-existing, already-scoped control-plane routes.

**Previously:** Sprint 26c — Files panel direct-edit: no new trust boundary, one new mutating
route under the existing MonitorServer mutating-route boundary (TB-11-style token check,
`{missionId, userId}`-scoped proxy). `POST /files/shared/edit` (cockpit-triggered, operator-only)
adds server-side extension allowlisting and a 10 MB content cap on top of the existing
path-traversal check every file route already has, and commits immediately + notifies the file's
last-touching agent rather than deferring to the next agent turn.

**Previously:** Sprint 26c — Objectives storage moved to MongoDB (ADR-0019): no new trust
boundary, a net tightening. Agent-writable objectives moved from `sharedDir/objectives/*` files
(Bash skill scripts, ACL-granted OS write access) to four Zod-validated `MagiTool`s
(`AddTask`/`UpdateTask`/`RecordKpi`/`Allocate`) at the same in-process, orchestrator-mediated trust
tier as mailbox tools — closing the pre-existing "any agent with `WriteFile`/Bash access could
technically overwrite `goals.json`" gap (enforced only by prompt convention before; now
structurally impossible since it's not a file). New `GET /api/missions/:id/objectives` control-plane
route added under existing TB-9 (same `userFilter` scoping as `GET /:id/limits`); `monitor-server.ts`'s
`GET /objectives`/`POST /objectives/kpi` routes deleted (nothing calls them anymore). The
control-plane copilot's `ReviewObjectives`/`AssessKpi` switched from the `monitorFetch`/`monitorPost`
pattern (required a running mission) to direct, `{missionId, userId}`-scoped Mongo access — closes
the `objectives/*` row this doc's Sprint 26b entry opened for the resume-time-overwrite incident
(the interim fix's special-casing is now deleted, not superseded). (2026-07-26)

**Previously:** Sprint 26c — Structured mission/template config storage (ADR-0021): no new trust
boundary, a reduction in blast radius — the control-plane copilot's `save_template`/
`restore_template_version` action types and the `snapshotSharedDir` helper (an unauthenticated-by-
role but confirmation-gated file-tree read across a mission's `sharedDir`, used only by
`save_template`) are deleted entirely, since templates are now immutable, disk-only, and read-only
(no create/edit/version capability anywhere in the running system). `save_session_config` (the
capability that remains — editing a suspended mission's own config) still routes through the same
`ProposeAction` → operator `confirm` gate `save_template` did; only its payload shape changed
(YAML text → structured `mission`/`agents`/`missionCopilotLimits` partial patch), which does not
change who can call it or what confirmation step stands between proposal and execution. Every
`save_template`/`restore_template_version` reference below is updated to `save_session_config`
accordingly. (2026-07-24)

**Previously:** Sprint 26c — Copilot wake-up anomaly log (ADR-0020): no new trust boundary — the
new `missionAnomalies` collection is written by the daemon under the same missionId-scoped access
pattern as `agentTurnStats`/`llmCallLog` (TB-8's implementing files), and the control-plane relay
is a direct MongoDB `mailbox` write from the execution-plane daemon, the same mechanism TB-18
already covers for the mission copilot's own mailbox, just targeting `copilot-{userId}` instead of
the mission's own id. What changed is a **security-relevant correction**, not a new boundary:
removed a `COPILOT_MISSION_ID` env-var-gated relay (TB-18/TB-19 area) that was never actually set
on execution-plane machines in production (confirmed via `fly-machines.ts`'s env-injection block)
and, had it ever been set, would have routed every mission's alerts into one global `"copilot"`
mailbox shared across all users — a cross-user information leak under the Sprint 23 multi-user
model. Replaced with per-mission routing that reads the mission's own `userId` directly and
targets `copilot-{userId}`, matching how every other per-user copilot boundary in this document is
already scoped. See F-028 (found-and-fixed) (2026-07-22)
**Previously:** Sprint 26b — Cost-tracking/limit-config single-source-of-truth rewrite (ADR-0017/0018) + objectives resume-overwrite incident fix: no new trust boundary, but `/set-budget` (TB-2/TB-11) now durably persists to MongoDB instead of only mutating in-memory state — F-025 updated to reflect this; `missions.ts`'s `writeMissionCap` added as a 5th caller of TB-11's direct-monitor-call pattern (previously undocumented, pre-existing since the Limits panel sprint); new TB-7 STRIDE row for the objectives incident (stale MongoDB snapshot overwriting evolved on-volume state on resume — ADR-0019 tracks the full fix) (2026-07-21)
**Earlier:** Sprint 26b — Limits panel: two new mutating routes under existing TB-9 (`PATCH /api/missions/:id/limits/mission`, `PATCH /api/missions/:id/limits/agent/:agentId`) — same `userFilter` scoping as every other `missions.ts` route, no new trust boundary; validated via `LimitsSchema` + `parseTeamConfig` double-validation (2026-07-20)
**Earlier:** Sprint 26 — ADR-0016 mission-copilot architecture: TB-17/18/19 added (mission-copilot tool-executor sudo boundary; mission-copilot → own MonitorServer, amplifies TB-8; execution plane → control-plane GitHub proxy); F-023 (mission-copilot GitHub write has no confirmation gate), F-024 (ListSchedule missing userId scope), F-025 (mission copilot can raise its own spend cap unconfirmed), F-026 (Family D/E tools other than SaveMissionConfig have no resume-delay grace period) opened (2026-07-14)
**Update cadence:** Update whenever a new trust boundary, external service, or privilege level is added.

---

## Actors

| Actor | Trust level | Capabilities |
|-------|-------------|--------------|
| Admin operator (`CONTROL_API_KEY`) | **Fully trusted** | Posts messages, controls daemon, reads all missions; `req.isAdmin = true` |
| Authenticated user (Firebase JWT) | **User-trusted** | Creates and manages own missions; scoped to `userId = Firebase UID`; cannot see other users' missions via CRUD routes |
| Agent LLM output | **Conditionally trusted** | Calls tools within `AclPolicy`; confined to its `linuxUser` and `permittedPaths` |
| External web content | **Untrusted** | Injected into agent context via FetchUrl / BrowseWeb / SearchWeb / data adapters |
| Background job scripts | **Agent-trust** | Run as the agent's `linuxUser`; call ToolApiServer via short-lived bearer token |
| Other agents in mission | **Agent-trust** | Write to sharedDir; post mailbox messages; write mission skills |
| Fly.io Machines API | **External service** | Creates, starts, stops, destroys execution plane machines; does not access MongoDB or agent data |
| Firebase Auth service | **External identity provider** | Issues and validates Google OAuth JWTs; controls token lifetime (~1 h); MAGI V3 reuses existing V2 Firebase projects |
| Mission copilot agent (`agent.id = "mission-copilot"`) | **Agent-trust, elevated within its own mission only** | A normal execution-plane agent, daemon-injected into every mission (ADR-0016); structurally scoped to its own mission (no tool takes a `missionId` parameter — closure-supplied only), but within that mission reads every teammate's mailbox/mental-map/transcripts and can write the whole mission's config — a larger blast radius than any other agent (amplifies TB-8, see TB-18). It cannot write a teammate's mental map directly (only suggest a correction via `PostMessage` — agents run in parallel, so an out-of-band write risks colliding with the target's own in-flight turn). Cannot see or reach any other mission. Not `"copilot"`: that id collides with the cockpit frontend's pre-existing hardcoded pseudo-agent for the cross-mission control-plane copilot (`packages/cockpit/src/data.ts`'s `COPILOT_ID`) — found live shortly after rollout and fixed by renaming this agent's id. |
| GitHub API (`api.github.com`) | **External service** | Copilot creates/closes issues and adds comments in the project repo using a `repo`-scoped `GH_TOKEN`; requests are hardcoded to the issues/comments endpoints of one fixed repo (`GITHUB_REPO`), never agent-influenced |
| Copilot agent (`linuxUser: magi-copilot`) | **Agent-trust, control-plane-hosted** | Runs the same `AclPolicy`/tool-executor code path as mission agents (TB-3/TB-6), but on the control-plane host under its own OS user; additionally has Category B "elevated" tools (Mongo + Fly API + GitHub — see TB-16) not available to mission agents |

---

## Data Flow Diagrams

### Execution Plane — Internal Architecture

```mermaid
graph TB
    subgraph EXT ["External Internet (untrusted)"]
        WEB[Web pages / PDFs]
        BRAVE[Brave Search API]
        ANTHROPIC[Anthropic API]
        OPENROUTER["OpenRouter API\n(proxy → DeepSeek · Mistral\n+ others)"]
        DATAAPI["Data APIs\n(FMP · FRED · NewsAPI\nGDELT · yfinance · IMF)"]
    end

    subgraph OP ["Operator (trusted)"]
        BROWSER["Browser\n(Monitor dashboard)"]
        CLITOOL["CLI tools\ncli:post · cli:tail · cli:usage"]
    end

    subgraph HOST ["Execution Plane Machine"]
        subgraph DAEMON_PROC ["Process: magi-operator (orchestrator)"]
            DAEMON["Daemon\norchestration loop\nheartbeat · reflection"]
            TOOLAPI["ToolApiServer\n127.0.0.1:4001\nbearer token auth"]
            MONITOR["MonitorServer\n[::]:4000\ntoken on every route (F-042)"]
        end

        subgraph AGENT_PROC ["Subprocess: magi-wN (agent)"]
            TOOLEXEC["tool-executor\nBash · WriteFile · EditFile"]
            MAGIJOB["magi-job script\nbackground job"]
            MAGITOOL["magi-tool CLI"]
        end

        subgraph STORAGE ["Storage"]
            MONGO[("MongoDB\nmailbox · conversations\nscheduled_messages · llmCallLog")]
            SHARED["sharedDir\n(r/w all agents)\njobs/ · skills/ · logs/"]
            WORKDIR["workdir\n(per-agent private)"]
        end
    end

    %% Operator flows (local dev — direct access to port 4000)
    BROWSER -->|"GET/POST\n⚠️ no auth on mutating routes (F-008)"| MONITOR
    CLITOOL --> MONGO

    %% Daemon internal
    DAEMON <-->|CRUD| MONGO
    MONITOR <-->|"Change Stream\nSSE push"| MONGO
    DAEMON -->|"LLM calls (ANTHROPIC_API_KEY)"| ANTHROPIC
    DAEMON -->|"LLM calls (OPENROUTER_API_KEY)\nwhen MODEL or VISION_MODEL contains '/'"| OPENROUTER

    %% Daemon → external
    DAEMON -->|"FetchUrl · BrowseWeb\nSSRF blocked by ssrf.ts"| WEB
    DAEMON -->|SearchWeb| BRAVE

    %% Daemon → subprocesses (sudo boundary)
    DAEMON -->|"sudo -u magi-wN\nenv: PATH + HOME only"| TOOLEXEC
    DAEMON -->|"sudo -u magi-wN\nenv: +MAGI_TOOL_TOKEN\n+data keys"| MAGIJOB

    %% Subprocess filesystem access
    TOOLEXEC <-->|"r/w\n(Linux ACL enforced)"| WORKDIR
    TOOLEXEC <-->|"r/w"| SHARED
    MAGIJOB <-->|"r/w"| SHARED
    MAGIJOB -->|"data adapter calls"| DATAAPI

    %% Background job IPC
    MAGIJOB -->|exec| MAGITOOL
    MAGITOOL -->|"POST /tools/\nAuthorization: Bearer"| TOOLAPI
    TOOLAPI -->|"LLM calls"| ANTHROPIC
    TOOLAPI -->|"FetchUrl · BrowseWeb"| WEB
    TOOLAPI -->|SearchWeb| BRAVE

    %% Job spec files
    MAGIJOB -.->|"write spec (submit-job.sh)"| SHARED
    DAEMON -.->|"read pending specs"| SHARED
```

### Cloud Deployment — Control Plane + Execution Plane

```mermaid
graph TB
    subgraph OPERATOR ["Operator / User"]
        BROWSER2["Browser\nhttps://magi-control-{suffix}.fly.dev"]
    end

    subgraph CLOUD ["Fly.io (same org — private WireGuard mesh)"]
        subgraph CTRL ["Control Plane — magi-control-{suffix} · always-on · 256 MB"]
            CTRL_STATIC["/firebase-config.js + cockpit (Vite SPA)\nunauthenticated · TB-14"]
            CTRL_API["Express API\nmissions CRUD + lifecycle\nauth.ts — dual-mode: Firebase JWT | CONTROL_API_KEY"]
            CTRL_PROXY["HTTP reverse proxy\n/missions/:id/**\ntarget resolved from MongoDB only\n⚠️ no userId scope (F-019)"]
            CTRL_CRON["node-cron\nscheduled_messages heartbeat"]
            FLY_CLIENT["Fly Machines client\nfly-machines.ts"]
            COPILOT["Copilot daemon (per user)\nmissionId = copilot-{uid}\ntool exec: sudo -u magi-copilot · TB-15"]
        end

        subgraph EXEC ["Execution Plane — magi-missions-{suffix} · on-demand · 1 GB · one per mission"]
            MONITOR_CLOUD["MonitorServer :4000\nno public URL — internal only"]
            DAEMON_CLOUD["Daemon + agent pool"]
        end
    end

    subgraph EXT2 ["External Services"]
        FLY_API["Fly Machines API\napi.machines.dev/v1"]
        MONGO_ATLAS[("MongoDB Atlas\nmissions · users · mailbox\nconversations · llmCallLog")]
        LLM_API["Anthropic / OpenRouter APIs"]
        FIREBASE_AUTH["Firebase Auth\naccounts.google.com\n+ firestore JWT issuance · TB-12"]
        GH_API["GitHub API\napi.github.com · TB-16"]
    end

    BROWSER2 -->|"HTTPS — GET /firebase-config.js · TB-14"| CTRL_STATIC
    BROWSER2 <-->|"Google OAuth popup · TB-12"| FIREBASE_AUTH
    BROWSER2 -->|"HTTPS · Bearer JWT | X-Api-Key | magi_session cookie · TB-9 / TB-13"| CTRL_API
    BROWSER2 -->|"HTTPS · same auth · TB-9 / TB-13"| CTRL_PROXY
    CTRL_API --> CTRL_CRON
    CTRL_API --> FLY_CLIENT
    CTRL_API --> COPILOT
    CTRL_API <-->|"verifyIdToken · TB-12"| FIREBASE_AUTH
    FLY_CLIENT -->|"HTTPS · FLY_API_TOKEN_MACHINES · TB-10"| FLY_API
    FLY_API -.->|"provisions / controls"| EXEC
    CTRL_PROXY -->|"HTTP · WireGuard fdaa::/8 · TB-11"| MONITOR_CLOUD
    COPILOT -->|"HTTP · WireGuard fdaa::/8\nsame x-monitor-token mechanism · TB-11"| MONITOR_CLOUD
    COPILOT -->|"HTTPS · Bearer GH_TOKEN · TB-16"| GH_API
    MONITOR_CLOUD -->|"HTTPS · x-monitor-token · mission-copilot only\nGitHub proxy · TB-19; machine upgrades · TB-22"| CTRL_API
    CTRL_API <-->|CRUD| MONGO_ATLAS
    CTRL_CRON <-->|"read / write"| MONGO_ATLAS
    COPILOT <-->|CRUD| MONGO_ATLAS
    DAEMON_CLOUD <-->|CRUD| MONGO_ATLAS
    DAEMON_CLOUD -->|"LLM calls"| LLM_API
```

---

## Trust Boundaries

| Boundary | Crossing mechanism | Direction |
|----------|--------------------|-----------|
| **TB-1** | External internet ↔ Daemon | HTTP (FetchUrl, BrowseWeb, APIs, LLM calls) | Inbound: untrusted content; Outbound: requests including full conversation context to LLM providers |
| **TB-2** | Operator ↔ MonitorServer (local dev) | HTTP GET/POST on localhost:4000; `MONITOR_TOKEN` env var absent in dev → no auth check on mutating routes | Bidirectional |
| **TB-3** | Daemon (magi-operator) ↔ tool-executor (magi-wN) | `sudo -u magi-wN`, clean env | Outbound: commands; Inbound: stdout/stderr |
| **TB-4** | Daemon ↔ magi-job (magi-wN) | `sudo -u magi-wN`, +token +data keys | Outbound: script + env; Inbound: exit code |
| **TB-5** | magi-job (magi-wN) ↔ ToolApiServer (magi-operator) | HTTP + bearer token, loopback | Outbound: tool calls; Inbound: results |
| **TB-6** | Agent LLM ↔ tool execution | Tool call parsing + AclPolicy | Agent-controlled input to privileged operations |
| **TB-7** | Agents ↔ sharedDir | Filesystem (Linux ACLs on workdirs; sharedDir open to all agents) | All agents read/write shared surface |
| **TB-8** | External content ↔ agent context | FetchUrl/BrowseWeb result injected into LLM messages | Untrusted text into trusted reasoning |
| **TB-9** | Browser → Control plane HTTPS | HTTPS to `magi-control-{suffix}.fly.dev`; auth: `Authorization: Bearer <Firebase JWT or CONTROL_API_KEY>` (API clients, and the one-time `POST /api/auth/session` exchange), `X-Api-Key: <CONTROL_API_KEY>` (admin/CI), a test tenant's `AUTH_TEST_USERS` token (local scanning stack only; refused on Fly), `Cookie: magi_session=<token>` (every browser request incl. SSE `EventSource` with `withCredentials`). `?token=` is **not** accepted (F-050). Every response carries `nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options`/`frame-ancestors 'self'` and a CSP, enforcing by default (`CSP_ENFORCE=false` switches it to report-only; F-051) | Bidirectional (REST API + SSE proxy) |
| **TB-10** | Control plane → Fly Machines API | HTTPS to `api.machines.dev/v1`; `FLY_API_TOKEN_MACHINES` bearer token | Outbound: machine lifecycle commands; Inbound: machine state |
| **TB-11** | Control plane proxy → Execution plane | HTTP over Fly WireGuard (`fdaa::/8`); proxy injects `x-monitor-token` header (HMAC-derived, unique per mission); MonitorServer checks token on all mutating routes | Bidirectional (proxy + SSE stream) |
| **TB-12** | Browser ↔ Firebase Auth (Google OAuth) | Browser opens Google OAuth popup; Firebase client SDK receives JWT; control plane calls `getAuth().verifyIdToken()` over HTTPS to Firebase Admin API | Outbound: auth request; Inbound: signed JWT; server calls Firebase to verify |
| **TB-13** | `magi_session` cookie → Control plane | Server-issued by `POST /api/auth/session` from a bearer that `requireAuth` has already verified; `HttpOnly; Secure; SameSite=Strict; Max-Age=3600; Path=/`; carries the Firebase JWT or `CONTROL_API_KEY`; unreadable by page script (F-050). Re-issued on every Firebase token refresh; cleared by `POST /api/auth/logout` | Browser → server on every same-origin request |
| **TB-14** | `/firebase-config.js` unauthenticated endpoint | Express `GET /firebase-config.js` serves `FIREBASE_CLIENT_API_KEY`, `FIREBASE_CLIENT_AUTH_DOMAIN`, `FIREBASE_CLIENT_PROJECT_ID` from env as a JS snippet; no auth; `Cache-Control: no-store` | Server → browser; public (client-side Firebase identifiers, not secrets). The key's only protection is its Google Cloud restriction — website referrers + Identity Toolkit/Token Service APIs only (audit H2; operator step in `docs/deployment.md` §5 Step 2b) |
| **TB-15** | Control plane (magi-operator) ↔ copilot tool-executor (magi-copilot) | Same mechanism as TB-3, on the control-plane host instead of the execution plane: `sudo -u magi-copilot` via the `magi-node` wrapper, sudoers `NOPASSWD` rule scoped to that exact binary; copilot's `AgentRunContext` uses `linuxUser: "magi-copilot"` and runs the identical `tools.ts`/`tool-executor.ts` code path as mission agents | Outbound: commands; Inbound: stdout/stderr |
| **TB-16** | Copilot (control plane) → GitHub API | HTTPS to `api.github.com`; `Authorization: Bearer <GH_TOKEN>` (`repo`-scoped PAT, control-plane-only Fly secret); request paths are hardcoded (`/repos/{GITHUB_REPO}/issues...`), only the JSON body (title/body/labels/comment text) is LLM-generated | Outbound: issue create/close/comment; Inbound: issue metadata |
| **TB-17** | Daemon (magi-operator) ↔ mission-copilot tool-executor (own per-agent `linuxUser`) | Same mechanism as TB-3, on the execution plane: `sudo -u <copilot's own linuxUser>`, clean env; the mission copilot gets a real per-agent OS user and workspace ACL through the exact same provisioning path (`ensureAgentUsers`) as any other teammate — narrower than TB-15's shared `magi-copilot` identity, which is one identity shared by every user's control-plane copilot | Outbound: commands; Inbound: stdout/stderr |
| **TB-18** | Mission copilot → own mission's MonitorServer (loopback) | HTTP to `127.0.0.1:{monitorPort}`; reuses the machine's existing `MONITOR_TOKEN` (no new secret) for mutating routes; GET routes exempt (`tokenOk()` fails open when unset, dev-mode only). **Amplifies TB-8** (prompt injection): unlike any other agent, the mission copilot reads every teammate's mailbox/mental-map/transcripts/files and can write the whole mission's config (but not a teammate's mental map directly — only suggest a correction), so a successful injection against it has a larger blast radius than against any other agent | Bidirectional: elevated diagnostic reads + mutating writes (Families A/C/D/E/F) |
| **TB-19** | Execution plane → control-plane GitHub proxy (`/api/mission-copilot`) | HTTPS; **new direction** — first inbound-from-execution-plane surface on the control plane. HMAC-verified: re-derives `deriveMonitorToken(missionId)` from the request body/query and compares to the `x-monitor-token` header (reuses TB-11's derive-and-compare mechanism, in reverse); fails **closed** on a missing/empty `MONITOR_SIGNING_KEY` (deliberate divergence from `tokenOk()`'s fail-open dev-mode behavior — this endpoint is public HTTPS, not loopback-only); rate-limited 20/min, default per-IP keying (naturally isolates per mission since each runs on its own stable WireGuard address) | Outbound: `ReportGithubIssue`/`ListGithubIssues` requests; Inbound: issue metadata; `GH_TOKEN` never leaves the control plane |
| **TB-20** | Agent-authored file content (`.html`/`.htm`) → operator's browser (Files panel preview, Sprint 27) | `FileViewer` renders the file's raw text via `<iframe sandbox="allow-scripts" srcDoc={...}>` — deliberately omits `allow-same-origin`, so the frame gets a unique opaque origin: script inside it cannot read `document.cookie` (the `SameSite=Strict` `magi_session` cookie is unreachable regardless, since the frame's effective site differs from the real origin), cannot call control-plane APIs with the operator's credentials, and cannot reach the parent DOM. Same untrusted-content class as TB-8/TB-18 (agent output can be transitively web-influenced) — this boundary is new because it's the first place that content gets **live script execution** in the *operator's* browser rather than being escaped/stripped (contrast the mental-map viewer, which renders the equivalent risk as plain text instead) | Inbound only: file content into a sandboxed rendering context, nothing flows back out |
| **TB-21** | Browser → Control plane's own filesystem (`GET /api/copilot/files`, copilot visibility, Sprint 27) | **New surface class**: unlike every mission file route (proxied to the execution-plane MonitorServer over TB-11), this reads directly off the control-plane process's own local disk (`COPILOT_WORKDIR = /home/magi-copilot/workdir`), since the control-plane copilot runs in-process rather than on a separate machine. `copilot-files.ts`'s `readCopilotFileNode` resolves the user-supplied `?path=` against that root and rejects any escape via `resolve()`+`realpathSync()` boundary check (same symlink-safe pattern as the F-003 fix), returning `null` (→ 400) on any violation. Scoped by the requester's own `userId` only insofar as `requireAuth` gates the route — the workdir itself is one shared OS identity across all users' copilots (see TB-15), so any authenticated user who reaches this route sees every user's copilot files, not just their own; accepted for the current solo-operator deployment, revisit if the control-plane copilot becomes genuinely multi-tenant | Outbound: path; Inbound: directory listing or file content, read-only (no write/edit route exists here) |
| **TB-22** | Execution plane → control-plane machine-upgrade routes (`POST /api/mission-copilot/resources/upgrade`, `/revert`; ADR-0031, Sprint 28g) | **First mission-originated path to a Fly Machines mutation.** Same transport and auth as TB-19 (per-mission `MONITOR_TOKEN`, derive-and-compare, fails closed, rate-limited 20/min per address), but the effect is to stop, delete and re-create *that mission's own* machine on its own volume with a different CPU/RAM shape (`resource-upgrade.ts` → `machine-lifecycle.ts` → TB-10). Reachable only through the Tier B `RequestResourceUpgrade`/`EndResourceUpgrade` tools, which exist for the mission-copilot alone (`resource-upgrade-tool.ts`; `missionId` is closure-supplied, never a model-facing parameter); the token lives in the daemon's env, never in any agent's tool subprocess or job env. The caller cannot name a different mission, a machine id, a volume or an image — only shape, duration, reason and a requesting agent id validated against the mission's roster. Bounded structurally, not by a confirmation gate: maximum 4 CPUs / 16 GB, mandatory duration ≤ 60 min, 24 h cumulative cap resettable only by the operator (Firebase-authenticated Limits route, separate writer), 5-min cooldown between shape changes, one resize at a time (atomic claim) | Outbound: shape, duration, reason (agent-authored, capped 500 chars, control characters stripped), optional requester id; Inbound: outcome message and, indirectly, a restart of the mission's machine |
| **TB-23** | Daemon → `/usr/local/sbin/magi-net` (root, through `sudo`; ADR-0037 decision 5) | **A new root-run helper**, the second `(root)` sudo rule after `magi-create-user`. Only `magi-operator` may run it (`/etc/sudoers.d/magi`); `sudo` resets the environment and the script reads none, with a fixed `PATH`. Three verbs, every argument validated before nftables is touched: `init` (replace the `inet magi` table: inbound loopback, established, ICMP, TCP 22 and 4000, drop the rest; on loopback, ports 20000–20099 accepted only for (port, uid) pairs in a set), `allow <port> <uid>` (port in 20000–20099; uid a member of `magi-shared`, never 0 or the daemon's; replaces that port's pairs with the daemon's and the owner's), `revoke <port>`. Arguments come from the daemon's own allocations, never from an agent's text | Outbound: a verb and two integers; Inbound: exit status and an error message |
| **TB-24** | Agent → daemon: app requests (`shared/apps/requests/*.json`), and daemon → app processes (`sudo -u <owner> /usr/local/bin/magi-app`; ADR-0037 decision 6) | **Agent-written input to the daemon, and long-running agent-authored code started by it.** A request's author is its file's owner (`ownerOfRequestFile`: symlink, hard link, size, daemon-owned and unknown owners refused); it carries no agent id. Fields checked: action one of four, name a slug, kind one of three, path and handlers resolved with `realpath` inside the owner's workdir or `shared/`; an agent acts on its own apps only, the mission copilot on any. The daemon builds the command line for the kind (no agent-supplied command), binds every kind to 127.0.0.1, and starts it as the owner through `magi-app`, whose sudo rule keeps only the app variables (`PORT`, `BASE_PATH`, the Jupyter token, Gradio's settings); the Jupyter token goes in the environment, never argv. Kills go through the same rule as the owner. Answers and status files written by the daemon omit the capability and slot | Inbound: request JSON (agent-authored); Outbound: an answer and a status file per app; a process as the owner |
| **TB-25** | Apps host → monitor server `/a/<capability>/` → app on `127.0.0.1:<port>` (HTTP and WebSocket; ADR-0037 decision 4) | **A second way into port 4000, with its own credential.** Checked before the monitor token, by `app-hop.ts`: the `x-apps-token` (constant-time, from `APPS_TOKEN`; a Fly machine without one refuses every request), the `x-apps-mission` equal to the machine's mission, and a 128-bit capability of a running app; the monitor token does not open apps and the apps token opens no other route. Both hop headers are removed before the request reaches the app (the app is agent code); the Jupyter token is added by the hop, never seen by the browser. Forwarded to loopback only, where the firewall (TB-23) admits the daemon. One upgrade handler for the server; the URL is rewritten in code | Inbound: the operator's browser traffic, relayed by the apps host; Outbound: the app's responses (agent-authored content) |
| **TB-26** | Operator's browser → the apps host (`https://magi-apps-<suffix>.fly.dev:<slot>/`; ADR-0037 decisions 1–3) | **A new public endpoint that serves agent-authored code.** A different *site* from the cockpit (`fly.dev` is on the public suffix list), so the cockpit's `SameSite=Strict` session never reaches it, and a different *origin* per app (one port each). `GET /t/<ticket>`: a ticket signed by the control plane (`APPS_TICKET_KEY`), 60 s, single use (nonce kept in memory; one machine), valid on its slot only; answered with a page that sets the session (`Path=/a/<capability>/`, `HttpOnly; Secure; SameSite=Strict`, 12 h) and `Clear-Site-Data: "storage"`. `/a/<capability>/…`: a valid session for this capability and slot, `Sec-Fetch-Site` `same-origin` or `none` (another app's port arrives `same-site` and is refused); WebSockets also need an `Origin` equal to the slot's own. Forwarded to the mission machine (TB-25) with the apps token; the session cookie removed. Responses: an app's cookies rescoped to its path, `Service-Worker-Allowed` removed, `no-referrer`, COOP, `frame-ancestors 'none'`, `nosniff`, CORP | Inbound: a ticket, the operator's requests; Outbound: agent-authored pages and the apps' responses |

| **TB-27** | Daemon → `magi-task` as `magi-platform` → `/var/lib/magi/reference/<name>` → agents (platform tasks; `mission.platform-task`) | **A new OS user, a new sudo rule, and content fetched from outside that every agent reads.** Only kinds shipped in the image run; the mission chooses kind, schedule and parameters (schema in `platform-tasks.ts`, rechecked by the wrapper). `magi-platform` is not in `magi-shared`, holds no secret (sudo resets the environment), and owns the reference folder; the folder's group is `magi-shared` with the setgid bit and mode 2750, so agents read and none writes. `git-mirror` accepts only `https://github.com/<owner>/<repo>`, fetches the named branch and the fixed pattern `work/*` (nothing a mission chooses), keeping each work branch as a copy `<name>--<slug>`, runs git without system or user configuration or hooks, caps the mirror at 1 GB, and switches the readable copy atomically | Daemon → wrapper (arguments); GitHub → reference copy → agents (content) |
---

## Implementing Files by Boundary

### TB-1: External HTTP requests (FetchUrl, BrowseWeb, data adapters, LLM providers)
- `packages/agent-runtime-worker/src/tools/fetch-url.ts` — HTTP GET, HTML/PDF extraction, image download
- `packages/agent-runtime-worker/src/tools/browse-web.ts` — Playwright/Stagehand; SSRF enforced by the egress-filtering proxy below on every request, not just initial nav (F-002, Sprint 28e)
- `packages/agent-runtime-worker/src/tools/browse-web-egress-proxy.ts` — loopback-only forward proxy Chromium is launched through; `isPrivateHost()` on every CONNECT/request (F-002, Sprint 28e)
- `packages/agent-runtime-worker/src/tools/research.ts` — Research sub-loop; calls FetchUrl and SearchWeb
- `packages/agent-runtime-worker/src/tools/search-web.ts` — Brave Search API call
- `packages/agent-runtime-worker/src/images/image-client.ts` — OpenRouter image generation through pi-ai (`OPENROUTER_API_KEY`, the same key as chat); only menu models (`image-models.ts`); reference and output size caps, allowed output types, 120 s timeout + abort (ADR-0035)
- `packages/agent-runtime-worker/src/ssrf.ts` — `isPrivateHost()` regex + post-DNS-resolution check
- `packages/agent-runtime-worker/src/models.ts` — `parseModel()`: routes `/`-delimited IDs to OpenRouter; bare IDs to Anthropic
- `packages/agent-runtime-worker/src/openrouter-pricing.ts` — unauthenticated `GET https://openrouter.ai/api/v1/models` (Sprint 24, live cost pricing); no request body, no secrets sent; process-lifetime cache, single-flight
- `packages/skills/data-factory/scripts/adapters/` — all 7 Python adapters (fmp, fred, yfinance, newsapi, gdelt, imf, worldbank); fmp/fred/newsapi call the daemon's `data-fred`/`data-fmp`/`data-newsapi` tools (TB-5) rather than the provider directly (F-030, Sprint 28e) — see TB-4

### TB-2: MonitorServer (local dev — operator interface)
- `packages/agent-runtime-worker/src/monitor-server.ts` — HTTP server + SSE; binds `[::]:4000` (reachable over Fly 6PN); every route, GETs and SSE included, requires the per-mission `MONITOR_TOKEN` (F-042), fail-closed on Fly; `GET /log` returns daemon log file tail

### TB-3: tool-executor subprocess (Bash, WriteFile, EditFile)
- `packages/agent-runtime-worker/src/tools.ts` — `checkPath()`, `AclPolicy`, `spawnSync`, clean child env, `verifyIsolation()`
- `packages/agent-runtime-worker/src/tool-executor.ts` — clean child entry point; reads stdin, dispatches, writes stdout
- `packages/agent-runtime-worker/src/daemon-boot/agent-identity.ts`, `daemon-boot/uid-map.ts` — agent OS users created with their pinned uids (ADR-0041); `workspace-manager.ts` — workdir ACLs, stale grants removed
- `packages/agent-runtime-worker/src/objectives/work-order.ts` — `runCheck`: a task's check script, run through the agent's own Bash tool; `src/agent-runner-work-orders.ts` — `resolveCheckScript`, confining it to the read-only skill tiers (ADR-0038)

### TB-4: magi-job subprocess (background jobs + token injection)
- `packages/agent-runtime-worker/src/daemon.ts` — `runPendingJobs()`: token mint, `sudo` spawn, token revoke, spec validation
- `packages/agent-runtime-worker/src/job-recovery.ts` — `recoverOrphanedJobs()`: startup sweep of `jobs/running/` (extracted from `daemon.ts` for testability, Sprint 26); `MAX_JOB_RECOVERY_ATTEMPTS` circuit breaker
- `scripts/setup-dev.sh` — `magi-job` wrapper at `/usr/local/bin/magi-job`, sudoers NOPASSWD + `env_keep` rules

### TB-5: ToolApiServer — magi-job → daemon IPC
- `packages/agent-runtime-worker/src/tool-api-server.ts` — HTTP server `127.0.0.1:4001`; bearer token auth; tool dispatch
- `packages/agent-runtime-worker/src/tools/data-provider-proxy.ts` — `data-fred`/`data-fmp`/`data-newsapi` (F-030, Sprint 28e): server-side-only, not agent-facing; the daemon's own copy of the provider key never leaves this process
- `packages/agent-runtime-worker/src/cli-tool.ts` — `magi-tool` CLI (Node.js client)
- `packages/skills/run-background/scripts/magi_tool.py` — Python SDK client (stdlib only)

### TB-6: AclPolicy enforcement (LLM output → privileged operations)
- `packages/agent-runtime-worker/src/tools.ts` — `checkPath()`, `PolicyViolationError`, Bash/WriteFile/EditFile dispatch
- `packages/agent-runtime-worker/src/agent-runner.ts` — tool registration, `AclPolicy` construction, `researchAcl`
- `packages/agent-runtime-worker/src/loop.ts` — `maxTurns` cap, tool call dispatch
- `packages/agent-runtime-worker/src/orchestrator.ts` — `isAgentPaused?(agentId)` hook: future Copilot authority surface for pausing agents; currently no-op in production; Sprint 18 will wire the Copilot to this callback — the daemon must validate that pause requests originate from the Copilot agent only

### TB-7: sharedDir shared write surface
- `packages/agent-runtime-worker/src/workspace-manager.ts` — `setfacl` provisioning, dir creation, git init; `applySharedAcl` grants the `magi-shared` group (and the daemon's own user) rwx as access and default entries (ADR-0044); read-only tiers and team files get the group's `r-x`/`r--` plus each current agent's, which overrides a named entry an older default left
- `packages/agent-runtime-worker/src/safe-drop-dir.ts` — `ensureDropDir`: drop folders daemon-owned, 1777, and with no access list (removed through the open directory), so a request file is writable only by its author (F-088); the lists are removed on every call, so a folder made again under the same name is cleared too
- `packages/agent-runtime-worker/src/safe-owned-file.ts` — `ownerOfRequestFile`: a request runs as its file's owner only if it is a plain file of an agent of the mission that no one else can write (world-write, a named entry with write, or group write when the author is not alone in its group), opened once without following a link and checked and read through that descriptor (F-088, CR-045)
- `packages/agent-runtime-worker/src/images/image-job.ts` — the daemon writes `shared/images/<job>/` (64-bit random id, exclusive directory, `O_EXCL|O_NOFOLLOW` candidates, manifest and contact sheet rewritten without following links); a candidate is read back by number and allowed extension, never by a file name from the agent-editable manifest; contact-sheet captions escaped, SVG never inlined
- `packages/agent-runtime-worker/src/workspace-git.ts` — `WorkspaceGit`: git-commit-on-sleep (Sprint 25); runs as the mission's git identity, no `sudo` (already within the trusted daemon/sharedDir boundary); serializes all commits through one promise chain
- `packages/agent-runtime-worker/src/skills.ts` — `discoverSkills()`: SKILL.md frontmatter parsing, scope precedence
- `packages/agent-runtime-worker/src/daemon.ts` — scheduled message upsert (`spec.label` filter), job spec file reads
- `packages/agent-runtime-worker/src/objectives/{store,repository}.ts` — MongoDB-backed since ADR-0019 (Sprint 26c; file-based in Sprint 26a); agent-writable via the `AddTask`/`UpdateTask`/`RecordKpi`/`Allocate` `MagiTool`s (`objectives/tools.ts`), same trust tier as mailbox tools (in-process, orchestrator-mediated Mongo write, no new boundary) — a *tightening* from the file-based design, where any agent with `WriteFile`/Bash access to `sharedDir` could technically overwrite `goals.json` directly (enforced only by prompt convention); the objective tree itself is no longer a file at all, so only the copilot-only `EditObjectiveTree` tool can touch it now

### TB-8: Untrusted content → agent context (prompt injection)
- `packages/agent-runtime-worker/src/tools/fetch-url.ts` — tool result (markdown) injected into LLM messages
- `packages/agent-runtime-worker/src/tools/browse-web.ts` — trust boundary markers wrapping Stagehand output
- `packages/agent-runtime-worker/src/prompt.ts` — `buildSystemPrompt()`: mental map + skills block → system prompt
- `packages/agent-runtime-worker/src/mental-map.ts` — `patchMentalMap()`: jsdom surgical patching of agent-written HTML
- `packages/agent-runtime-worker/src/reflection.ts` — cumulative summary injected as user message at session start
- `packages/agent-runtime-worker/src/images/{image-agent,image-agent-tools,create-image-tool}.ts` — the image sub-agent sees the caller's brief and reference images; its only tools are `generate_image`, `critique_candidates`, `finish` (budget-enforcing, no file, shell, web or messaging access); its summary returns to the caller as an ordinary tool result, capped at 1,500 characters
- `packages/agent-runtime-worker/src/images/image-preview.ts` — generated SVG and raster images rendered for critique as `<img src=data:>` in headless Chromium with JavaScript off, offline, every non-data request aborted, and launched with only `PATH` and a temporary `HOME` in its environment (Playwright otherwise passes the daemon's, keys included); one preview browser at a time per process
- `packages/agent-runtime-worker/src/mailbox.ts` — `listMessages` `$regex` search; message bodies formatted as user turns

### TB-9: Browser → Control plane HTTPS (dual-mode auth)
- `packages/control-plane/src/auth.ts` — `createAuthMiddleware(db)`: extracts credential from Bearer header / `X-Api-Key` / `magi_session` cookie (never the query string, F-050); validates `CONTROL_API_KEY` first (constant-time), then Firebase JWT via `verifyFirebaseToken`; sets `req.userId` and `req.isAdmin`
- `packages/control-plane/src/session-routes.ts` — `POST /api/auth/session` (bearer → `HttpOnly` cookie), `GET /api/auth/me`, `POST /api/auth/logout`; mounted after `requireAuth`
- `packages/control-plane/src/security-headers.ts`, `public-routes.ts` — CSP (`buildCsp`, enforcing by default, report-only only with `CSP_ENFORCE=false`), `nosniff`, referrer/framing/permissions headers on every response; unauthenticated rate-limited `POST /api/csp-report` sink (log-only)
- `packages/control-plane/src/firebase.ts` — `initFirebase()`: Firebase Admin SDK init from `FIREBASE_SERVICE_ACCOUNT_KEY` (preferred) or `applicationDefault()` + `FIREBASE_PROJECT_ID`; `verifyFirebaseToken()`: calls `getAuth().verifyIdToken()`
- `packages/control-plane/src/users.ts` — `syncFirebaseUser()`: upserts `uid`, `email`, `displayName`, `lastLoginAt` into `users` collection on every authenticated request; `uid` is never derived from request body
- `packages/control-plane/src/missions.ts` — `userFilter(req)`: admin sees all (`{}`); regular user sees only `{ userId: req.userId }`; applied to all CRUD + lifecycle queries
- `packages/control-plane/src/mission-routes-developer.ts` — the developer's mailbox: admin only (404 to any other caller), only for a mission with `mission.developerMailbox`; mark-read takes string ids only; send restricted to the mission's roster and the mission copilot, subject and body capped
- `packages/control-plane/src/index.ts` — Express app assembly; `requireAuth` applied globally after static files and `/firebase-config.js`; rate limit (30 req/60 s) on `/api/copilot`

### TB-12: Browser ↔ Firebase Auth (Google OAuth)
- `packages/control-plane/src/firebase.ts` — server-side token verification via Firebase Admin SDK
- `packages/cockpit/src/auth.ts` — client-side: `initializeApp(window.FIREBASE_CONFIG)`; `signInWithPopup(GoogleAuthProvider)`; `onIdTokenChanged` re-issues the server-side session cookie via `POST /api/auth/session` on every token refresh (F-050). Sprint 27 moved sign-in here from the retired `packages/control-plane/public/index.html`, using the bundled `firebase` npm package instead of index.html's unpinned CDN compat SDK (closed F-018).

### TB-13: `magi_session` cookie
- `packages/cockpit/src/auth.ts` — never touches `document.cookie`: `issueSession(credential)` POSTs the bearer to `/api/auth/session` (on sign-in and on every `onIdTokenChanged` refresh), `currentSession()` asks `GET /api/auth/me` after a reload, `endSession()` on sign-out; the admin key is no longer kept in `sessionStorage` (F-050)
- `packages/control-plane/src/auth.ts` — `extractCookie()`: parses cookie header, `decodeURIComponent`s the JWT value; cookie value fed into same auth pipeline as Bearer token

### TB-14: `/firebase-config.js` unauthenticated endpoint
- `packages/control-plane/src/index.ts` — `GET /firebase-config.js`: serves `FIREBASE_CLIENT_API_KEY`, `FIREBASE_CLIENT_AUTH_DOMAIN`, `FIREBASE_CLIENT_PROJECT_ID` as `window.FIREBASE_CONFIG`; registered before `requireAuth` middleware; `Cache-Control: no-store`
- Google Cloud console (not code) — the key is restricted by HTTP referrer to the deployed control-plane domains, `<project>.firebaseapp.com` (sign-in popup) and local dev ports, and to the two Auth APIs; an unrestricted key would let anyone use the project's Auth quota and sign-up endpoint from any origin

### TB-10: Control plane → Fly Machines API
- `packages/control-plane/src/fly-machines.ts` — Machines API client; reads `FLY_API_TOKEN_MACHINES` and `FLY_MISSIONS_APP_NAME` from env only; never user-supplied
- `packages/control-plane/src/fly-machine-diagnostics.ts` — a machine's exit events (Machines API) and its log buffer (`api.fly.io/api/v1/apps/<app>/logs`, same token); read by the copilot's `GetMissionStatus`/`ReadMissionLog` and the `machine-down` alert
- `packages/control-plane/src/scheduler.ts` — node-cron heartbeat; calls `resumeMission()` before delivering scheduled messages

### TB-11: Control plane proxy → Execution plane
- `packages/control-plane/src/proxy.ts` — resolves `privateIp` from MongoDB `missions` collection by `{ missionId, userId }` (F-019 fixed); validates machine state; re-derives `MONITOR_TOKEN = HMAC-SHA256(MONITOR_SIGNING_KEY, missionId)` and injects as `x-monitor-token` header
- `packages/control-plane/src/monitor-token.ts` — `deriveMonitorToken(missionId)`: HMAC-SHA256 using `MONITOR_SIGNING_KEY` (control-plane-only Fly secret); returns empty string when key is absent (local dev)
- `packages/agent-runtime-worker/src/monitor-server.ts` — reads `MONITOR_TOKEN` env var (set at provision); `tokenOk()` checks `x-monitor-token` header on all non-GET requests; skips check when env var absent (dev mode)
- `packages/control-plane/src/fly-machines.ts` — derives and injects `MONITOR_TOKEN` into machine env at provision time; `MONITOR_SIGNING_KEY` never leaves the control plane
- `packages/control-plane/src/copilot-router.ts` — a second caller of this same boundary: `executeAction`'s `write_mission_file`/`save_session_config` handlers call the mission's MonitorServer directly (`http://[privateIp]:4000${endpoint}`) rather than through the browser-facing proxy, using the same `deriveMonitorToken` + `x-monitor-token` mechanism, scoped by `{ missionId, userId }` on the preceding `missions.findOne`
- `packages/control-plane/src/copilot-tools.ts` — `monitorFetch`/`monitorPost` helpers: same direct-call pattern, used by `GetMissionStatus`/`ReadMissionMailbox`/`ReadMissionLog`/`ReadMissionFile`; every caller resolves `privateIp` from a `{ missionId, userId }`-scoped `missions.findOne` first. `ReviewObjectives`/`AssessKpi`/`SaveObjectiveTree` no longer use this pattern (ADR-0019, Sprint 26c; `SaveObjectiveTree` added github#29) — all three call `createMongoObjectivesRepository(db)` directly, scoped by the same `{ missionId, userId }` `missions.findOne` check but with no `privateIp`/running-mission dependency at all
- `packages/control-plane/src/missions.ts` — `GET /:id/agents` (fourth caller): fetches the mission's own `GET /team` route to get the *live* daemon roster rather than the stored `teamConfigYaml`, since the mission copilot (ADR-0016) is injected in-memory only and would otherwise never appear in the cockpit's Conversations panel. GET-only (monitor's `tokenOk()` exempts GET), scoped by the preceding `{ missionId, ...userFilter(req) }` lookup; falls back to the static YAML parse on any fetch failure (mission suspended, still booting, network hiccup) rather than 500ing
- `packages/control-plane/src/missions.ts` — `writeMissionCap` (fifth caller, pre-existing since the Limits panel sprint but not previously listed here): best-effort `POST /set-budget` immediately after persisting the new cap to MongoDB, so a currently-paused mission wakes without waiting for its own next check; scoped by the same preceding `{ missionId, ...userFilter(req) }` lookup as every other caller. Failure is silently tolerated (`liveUpdateApplied: false` in the response) — the Mongo write is the source of truth regardless (ADR-0018)

### MongoDB `users` collection (new Sprint 23 surface)
- `packages/control-plane/src/users.ts` — `syncFirebaseUser()` upserts on every authenticated request; stores `uid` (Firebase UID, used as `userId` throughout), `email`, `displayName`, `createdAt`, `lastLoginAt`; no secrets stored; `uid` is never derived from request body
- `packages/control-plane/src/copilot-router.ts` — `missionId = copilot-{userId}` provides per-user daemon namespace; `CopilotEventBus` segregates SSE streams by `userId`

### Per-user copilot daemons (`copilot-{uid}`)
- `packages/control-plane/src/copilot-router.ts` — `ensureCopilotRunning(userId)` lazily starts one daemon per authenticated user keyed by Firebase UID; `missionId = copilot-{userId}` isolates mailbox and conversation namespaces; SSE events routed per `userId` via `CopilotEventBus`
- `packages/control-plane/src/copilot-tools.ts` — `PendingAction.userId` stamps the owning user on every proposed action; `confirm` and `dismiss` verify `action.userId === req.userId` before executing (F-020 fixed)

### TB-15: Control plane ↔ copilot tool-executor (magi-copilot)
- `packages/control-plane/src/copilot-daemon.ts` — `COPILOT_IDENTITY` sets `linuxUser: "magi-copilot"`, `workdir: COPILOT_WORKDIR`; reuses `runInnerLoop`/`tools.ts` unchanged from the mission-agent path; `execFileSync("setfacl", ...)` grants `magi-copilot` rwx on its own workdir at startup (same ACL-provisioning pattern as `workspace-manager.ts`, not a new mechanism)
- `packages/control-plane/Dockerfile` — creates the `magi-copilot` OS user (uid 60010, group `magi-shared`) and the sudoers rule `magi-operator ALL=(magi-copilot) NOPASSWD: /usr/local/bin/magi-node`, scoped to the exact wrapper binary (mirrors the execution-plane pattern in `scripts/setup-dev.sh`)

### TB-16: Copilot → GitHub API
- `packages/control-plane/src/copilot-tools.ts` — `ghFetch()`: reads `GH_TOKEN`/`GITHUB_REPO` from env only (never request-supplied); `ListIssues` (read-only), `CreateIssue`/`CloseIssue`/`AddIssueComment` (write) — see F-021: unlike `PauseAgent`/`ResumeAgent`/`SetMissionBudget`/`write_mission_file`/`save_session_config`, these write tools call GitHub directly from `execute()` with no `ProposeAction` operator-confirmation step

### TB-17: Daemon ↔ mission-copilot tool-executor
- `packages/agent-runtime-worker/src/mission-copilot.ts` — `buildMissionCopilotAgentConfig()`: no `linuxUser` override, falls back to the same per-agent OS user derivation (`ensureAgentUsers`) as any other teammate; `injectMissionCopilot()` appends to `teamConfig.agents` in-memory only, never `unshift`s (orchestrator's "lead agent" convention preserved)
- `packages/agent-config/src/loader.ts` — reserved-id check: rejects any authored agent with `id === "mission-copilot"`, so no authored YAML can collide with or spoof the injected agent (`"copilot"` itself is unrestricted — that id belongs to the control-plane copilot's own bootstrap config, `config/teams/copilot.yaml`)
- `packages/agent-runtime-worker/src/tools.ts` / `tool-executor.ts` — identical code path as TB-3, no new mechanism

### TB-18: Mission copilot → own mission's MonitorServer
- `packages/agent-runtime-worker/src/mission-copilot-tools.ts` — `createMissionCopilotTools({db, missionId, mailboxRepo, monitorPort, monitorToken, controlPlaneUrl})`; every tool takes **zero mission-identifying parameters** in its LLM-facing schema — `missionId` is always closure-supplied; GET calls hit `127.0.0.1:{monitorPort}` unauthenticated (dev-mode fail-open, matches TB-2), mutating calls send `x-monitor-token`
- Mental-map corrections introduce no write path at all: the mission copilot never writes another
  agent's mental map directly — agents run in parallel, and an out-of-band write risks colliding
  with the target agent's own in-flight turn. It reads a teammate's current mental map via
  `ReadAgentMentalMap` (already covered by Mitigation 1 below) and suggests a specific correction
  to the operator via `PostMessage`; only the operator (cockpit Config panel, suspended missions
  only) or the agent itself (its own turn) can actually write it.
- **Mitigation 1 (amplified-TB-8 marking):** every read tool returning free text a teammate could have authored or passed through is wrapped in the same trust-boundary markers `browse-web.ts` uses for untrusted external content — `ReadAgentMentalMap`, `ReadAgentSessionDetail`, `ReadAgentLlmCall`, `ReadMissionMailboxAll`, `SearchMissionHistory`, `ReadSharedFile`, `ReadAgentWorkdirFile`, and `ReadMissionConfig`'s `teamFiles[].contentPreview`
- **Mitigation 2 (mandatory audit trail):** every Family A/D/E mutating tool posts a same-turn message to the user's mailbox; only `SaveMissionConfig` also has a resume-delay grace period. Residual risk after both mitigations: F-023 (GitHub write, no confirmation gate), F-025 (self-referential spend-cap raise), F-026 (every other Family D/E tool has no confirmation gate or grace period, only the audit post)
- `packages/agent-runtime-worker/src/context-utils.ts` — `EPHEMERAL_TOOLS` extended with `ReadAgentSessionDetail`, `ReadAgentLlmCall`, `ReadMissionMailboxAll`, `SearchMissionHistory`, `ReadSharedFile`, `ReadAgentWorkdirFile`, `ReadMissionLog` so mid-session pruning covers this agent's large-result tools, not just the pre-existing allowlist

### TB-19: Execution plane → control-plane GitHub proxy
- `packages/control-plane/src/mission-copilot-router.ts` — `verifyMissionToken()`: re-derives `deriveMonitorToken(missionId)` from the request body/query and compares to `x-monitor-token`; **fails closed** on a missing/empty `MONITOR_SIGNING_KEY` (explicit divergence from `monitor-server.ts`'s `tokenOk()`, which fails open — correct for that loopback-only boundary, wrong for this public-HTTPS one); `POST /github/issue` forces the `mission-copilot` label and appends a server-side (not tool-side) provenance footer naming the mission, so neither can be stripped or spoofed by the tool call
- `packages/control-plane/src/github.ts` — `ghFetch`/`GITHUB_REPO`/`GH_TOKEN`, extracted from `copilot-tools.ts` and shared by both TB-16 and this boundary; `GH_TOKEN` never leaves the control plane
- `packages/control-plane/src/index.ts` — `/api/mission-copilot` mounted **before** `app.use(requireAuth)` (machine-to-machine auth via monitor token, not browser/Firebase); `express.json({limit:"1mb"})` + `rateLimit({windowMs:60_000, max:20})`, default per-IP keying
- `packages/control-plane/src/fly-machines.ts` — injects `CONTROL_PLANE_URL` into the execution-plane machine env at provision time (`https://${FLY_APP_NAME}.fly.dev`, Fly-provided)
- `packages/agent-runtime-worker/src/mission-copilot-tools.ts` — `ListGithubIssues`/`ReportGithubIssue` (Family G): `missionId` sent in the request body is closure-supplied, never an LLM-facing parameter — the token, not the field, is what's unforgeable; a lied-about `missionId` still 401s because the token was derived from the machine's real one

- `packages/control-plane/src/github-alerts.ts` — `readSecurityAlerts`: the two keys (an admin-owned mission, the agent named in `securityAlerts`), `GITHUB_ALERTS_TOKEN`, the trimmed alert list; 404 for anyone else, 503 without a token
- `packages/agent-runtime-worker/src/tools/security-alerts.ts` — the `SecurityAlerts` tool, built only for the named agents (`daemon.ts` `getAdditionalTools`; the Tool API's `security-alerts` entry)
### TB-22: Execution plane → control-plane machine-upgrade routes
- `packages/control-plane/src/mission-copilot-router.ts` — `POST /resources/upgrade` and `/resources/revert` behind `verifyMissionToken()` (TB-19's middleware); `resourceRoute()` passes only the token-verified `missionId` and the request body to the service, turns any unexpected failure into a generic 500 (no internals or connection strings in the response), and logs it with the mission id
- `packages/control-plane/src/resource-upgrade.ts` — the only writer of a mission's `upgrade`/`resize` state. Input validation: `validateUpgradeRequest` (Fly-valid shapes within the 4 CPU / 16 GB maximum, integer 1–60 min duration required, rejects rather than clamps); `sanitizeReason` (cap + control-character strip before the text reaches an operator or a copilot); `requestedByAgentId` must be on the mission's roster. Abuse controls: atomic `resize.claimedAt` claim (one resize at a time, a stale claim is recovered by the sweeper), 5-min cooldown for shape changes, cumulative 24 h cap counted from the operator's last reset, `upgrade-cap-reached` raised at most once per 24 h
- `packages/control-plane/src/machine-lifecycle.ts`, `machine-segments.ts` — the single chokepoint for every Fly provision/stop/restart/destroy (a unit test fails if another module imports the raw functions) and the runtime record that the cap is computed from
- `packages/agent-runtime-worker/src/resource-thresholds.ts` — the limits themselves, constants that no agent tool or environment variable can change

### TB-23: Daemon → `magi-net` (machine firewall)
- `packages/agent-runtime-worker/scripts/magi-net` — the helper: argument checks (`check_port`, `check_uid`), the nftables ruleset, set-element replacement per port
- `packages/agent-runtime-worker/Dockerfile` — installs `nftables` and the helper root-owned (755), and the one sudoers line `magi-operator ALL=(root) NOPASSWD: /usr/local/sbin/magi-net`
- `packages/agent-runtime-worker/src/machine-firewall.ts` — `initMachineFirewall` runs `init` at every boot on Fly (a restart resets the rules); a failure is a hard `firewall-failure` anomaly and leaves app ports shut (`allow`/`revoke` refuse unless the firewall is on); locally (no `FLY_APP_NAME`) nothing is filtered and the state says so

### TB-24: Agent app requests → daemon → app processes
- `packages/agent-runtime-worker/src/app-requests.ts` — `processAppRequests`: owner attribution, field checks (`checkRequest`, `containedPath`), who may act on which app (`act`), answers and status files without the capability (`publicStatus`)
- `packages/agent-runtime-worker/src/safe-owned-file.ts` — `ownerOfRequestFile`, shared with jobs and schedules
- `packages/agent-runtime-worker/src/app-commands.ts` — `appLaunch`: the command line and environment per kind; `APP_ENV_KEEP` is the sudo rule's `env_keep`
- `packages/agent-runtime-worker/src/app-processes.ts` — start and signal as the owner through `magi-app`
- `packages/agent-runtime-worker/src/app-supervisor.ts` — limits, restarts, idle stop, port rules allowed before start and revoked on every exit
- `packages/agent-runtime-worker/Dockerfile` — the `magi-app` wrapper and its two sudoers lines

### TB-25: Apps host → monitor `/a/` hop → app
- `packages/agent-runtime-worker/src/app-hop.ts` — `createAppHop`: `admit` (apps token, mission, capability), `rewrite` (prefix kept for JupyterLab, removed for the others), header removal and the Jupyter token (`proxyFor`), `appsTokenFromEnv`
- `packages/agent-runtime-worker/src/monitor-server.ts` — hands `/a/` requests and every upgrade to the hop before the token check and the route table
- `packages/agent-runtime-worker/src/monitor-routes/apps.ts` — `GET /apps` (no capability, `publicStatus`), `POST /apps/:name/(start|stop|remove)` through `controlApp` as the operator, behind the monitor token

### TB-26: Operator's browser → the apps host
- `packages/control-plane/src/apps-host/server.ts` — `createAppsHost`: `redeem` (ticket, slot, nonce), `forward` and `upgrade` (`admit`: session, capability, slot), the proxy's header handling
- `packages/control-plane/src/apps-host/policy.ts` — `slotOf` (`Fly-Forwarded-Port` only), `fetchSiteAllowed`, `sessionCookies`/`withoutSessionCookie`, `rewriteSetCookies`, `SECURITY_HEADERS`, `expectedOrigin`
- `packages/agent-config/src/apps-signing.ts` — ticket and session formats (`kind` inside the signed part), `deriveAppsToken` (prefixed, never the monitor token)
- `fly.apps-dev.toml` — the port range, one machine, auto-stop
- `packages/control-plane/src/apps-host/open.ts` — `openApp`: the caller must own the mission (404 otherwise, the app's existence not revealed), the mission must be running, a stopped app is started and waited for, then a ticket for the app's slot and the machine's current address
- `packages/control-plane/src/apps-host/slots.ts` — `assignSlot`: sticky per app, unique across missions (partial unique index), reassigned only after a session's lifetime unopened
- `packages/control-plane/src/app-open-routes.ts` — the two routes, behind `requireAuth`; the reopen body is a 32-hex capability, nothing else
- `packages/control-plane/src/fly-machines.ts` — `APPS_TOKEN` derived per mission at machine creation; `APPS_SIGNING_KEY` itself never leaves the control plane and the apps host

---

### TB-28: Daemon → `magi-admin` (the shared folder's access)
- `packages/agent-runtime-worker/scripts/magi-admin` — the helper (Python, `-IS`, standard library): checks the verb and the mission id, opens `/missions/missions/<id>/shared` one component at a time with `O_NOFOLLOW`, walks it by descriptor (each entry opened relative to its parent, compared with what the listing saw, changed through its own descriptor); changes only entries owned by uid 1000 and above; skips links, hard-linked files and special files and reports them; never enters `skills/_platform` or `skills/_team`; stops at 500,000 entries
- `packages/agent-runtime-worker/Dockerfile` — installs it root-owned (755) at `/usr/local/sbin/magi-admin`, the sudoers line `magi-operator ALL=(root) NOPASSWD: /usr/local/sbin/magi-admin`
- `packages/agent-runtime-worker/src/shared-access.ts` — `convertSharedAccess` runs `convert` once per mission (recorded in the daemon's own folder, which agents cannot write) and `report` at every later boot, once the workspace is provisioned, on Fly only, not awaited by the boot, 10-minute timeout, minimal environment; a failure is a hard `shared-access` anomaly, entries left as they are a soft one

---

### TB-27: Daemon → `magi-task` (platform tasks)
- `packages/agent-runtime-worker/scripts/magi-task` — the wrapper: refuses any caller but `magi-platform`, checks each argument (`check_name`, `check_url`, `check_branch`), fetches the branch and `work/*` (fixed refspec), keeps each `work/<slug>` as `<name>--<slug>` and removes the copy of a deleted branch (`work_copies`; tested offline in `tests/magi_task/`), runs git with no configuration or hooks, switches `current` atomically, keeps three snapshots of the branch and two of each work-branch copy
- `packages/agent-runtime-worker/Dockerfile` — the `magi-platform` user (not in `magi-shared`, no shell, no home), the reference folder (2750, group `magi-shared`), the wrapper root-owned (755), and the sudoers line
- `packages/agent-runtime-worker/src/platform-tasks.ts` — the runner: validates the mission's list, runs each task at boot and every `everyMinutes` with a 10-minute timeout, never twice at once, a `platform-task-failure` anomaly after three failures in a row, or when the wrapper is missing on Fly
- `packages/agent-config/src/platform-tasks.ts` — the schema (kinds, URL, branch, name); `packages/control-plane/src/templates.ts`, `mission-drafts.ts`, `mission-routes-lifecycle.ts` — tasks come only from a template, never from a caller's inline config

## STRIDE Threat Table

`✅` = mitigated; `⚠️` = open finding (see `findings.md`); `~` = partially mitigated; `A` = accepted.

### TB-1: External internet → FetchUrl / BrowseWeb

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| SSRF via FetchUrl — fetch internal RFC-1918 or cloud-metadata services | I / E | ✅ F-001, F-043 | Fixed Sprint 13 (F-001, first hop only); redone 2026-10-17 (F-043): `ssrf.ts` classifies every resolved address and fails closed, `safe-http.ts` pins the connection to the vetted address, re-validates every redirect hop, and caps the streamed body Proof: `ssrf.unit.test.ts`, `safe-http.unit.test.ts` |
| SSRF via BrowseWeb post-navigation redirect | I / E | ✅ F-002 (fixed Sprint 28e) | The Sprint 16 fix relied on `page.route("**/*", handler)`, which no longer exists — a later Stagehand V3 upgrade removed `route()` support. Fixed by launching Chromium through a new loopback-only egress-filtering proxy (`browse-web-egress-proxy.ts` — see the new IPC-surface row below) instead — it checks every CONNECT/request the browser makes against `isPrivateHost()`, not just top-level navigation, so `agent().execute()`-driven clicks/JS redirects/popups are covered too. Proof: `browse-web-egress-proxy.unit.test.ts` (private targets refused on CONNECT and plain HTTP), `ssrf.unit.test.ts` |
| New IPC surface: BrowseWeb's egress-filtering proxy (`browse-web-egress-proxy.ts`) | E | ✅ | Loopback-only (`127.0.0.1`, ephemeral port), no bearer-token auth — deliberately, unlike ToolApiServer/MonitorServer: this proxy is reachable only by the Chromium child process this same `BrowseWebHandle` spawns, never by another agent-controlled process, so it isn't a privilege boundary crossing the way those two are. Started and torn down per `BrowseWebHandle` lifetime (one per `runAgent()` call); explicitly destroys every CONNECT-tunnel socket on close() rather than relying on Node's own connection tracking (verified empirically: a lingering tunnel would otherwise hang teardown indefinitely). |
| DNS rebinding — IP changes between check and connect | I | ✅ | Resolved: the egress proxy resolves DNS once, immediately before connecting, for every request/CONNECT — never the browser itself, which delegates resolution to the proxy when a `--proxy-server` is configured |
| Oversized response — OOM crash | D | ✅ | 50 MB response cap; Content-Length checked before read Proof: `safe-http.unit.test.ts` |
| Malicious content injected into agent context | T | ~ | Trust boundary markers on BrowseWeb; FetchUrl result injected as plain markdown (see TB-8) |
| Full conversation context sent to OpenRouter third-party proxy | I | ~ | OpenRouter has separate data-retention policy; `OPENROUTER_API_KEY` is daemon-only, never forwarded to subprocesses |
| `OPENROUTER_API_KEY` leaked into tool-executor child env | I | ✅ F-017 | Clean-env spawn is the primary control; `verifyIsolation()` now checks both `ANTHROPIC_API_KEY` and `OPENROUTER_API_KEY` |
| Fly.io WireGuard range (`fdaa::/8`) reachable via FetchUrl/BrowseWeb from execution plane | I / E | ✅ | `ssrf.ts` blocks ULA prefix `fd[0-9a-f]{2}:` which covers `fdaa::`; for BrowseWeb this is now enforced by the egress proxy on every request (not just the app-level pre-navigation check), including Chromium's default loopback-bypass override (`bypass: "<-loopback>"`) so `127.0.0.1`/`localhost` targets are checked too, not silently exempted; verify after any `ssrf.ts` change Proof: `ssrf.unit.test.ts` |
| OpenRouter pricing fetch (`openrouter-pricing.ts`) is not SSRF-relevant (fixed public URL, no agent input) but still an outbound daemon call | I | ✅ | No request body, no auth header, no secrets in the request; response only affects internal cost display, never executed or interpreted as instructions |

### TB-2: Operator → MonitorServer (local dev)

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| Unauthenticated `POST /stop`, `/send-message`, `/extend-budget`, `/set-budget`, `/pause-agent`, `/resume-agent`, `/upload`, `/files/shared/write`, `/files/shared/edit` | S / E | ⚠️ F-008 | Binds to `[::]:4000`, reachable over Fly 6PN; every route requires the per-mission token (F-042, constant-time compare, fail-closed on Fly — a local developer daemon with no token is open). In production all are token-checked (TB-11) and reached only through the `{missionId, userId}`-scoped control-plane proxy. `/upload` writes operator files into `sharedDir` (path-sanitised via `basename`) and processes them with the document processor. `/files/shared/edit` (Sprint 26c, cockpit Files-panel direct-edit) is path-traversal-checked the same way as every other file route, additionally validates the extension server-side against the same text-type allowlist the read side uses (not trusting the cockpit UI's own gating alone) and caps content at 10 MB; unlike `/files/shared/write` (used by the copilot mid-turn, swept into that turn's own commit) it commits immediately through the daemon's shared `WorkspaceGit` queue and posts a mailbox notification to the file's last-touching agent. (`GET /objectives`/`POST /objectives/kpi` removed under ADR-0019 — Sprint 26c; objectives moved fully to MongoDB, reached only through the new `GET /api/missions/:id/objectives` control-plane route and the copilot's `ReviewObjectives`/`AssessKpi` tools, both Mongo-direct, not this server — see TB-9) |
| `GET /download?path=` streams files / a folder zip from `sharedDir` | I | ~ | Path resolved + checked within `sharedDir` (no traversal — `400` otherwise). Same posture as `GET /files/shared` (GET reads are not token-checked but reach the monitor only via the authenticated, user-scoped proxy; `.git` excluded from zips) |
| SSE stream exposes all mission data on localhost | I | ⚠️ F-009 | Any process on the machine can subscribe to the full agent activity stream |
| `GET /log` exposes daemon stdout/stderr (may include agent message excerpts, internal paths) | I | ~ | In local dev: localhost-only (same as F-009). In production: behind TB-9 `X-API-Key` via proxy; only authenticated operators can reach it |

### TB-3: Daemon → tool-executor (sudo boundary)

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| API key leaks into child process env | I | ✅ | Child receives PATH + HOME + workspace context (SHARED_DIR, WORKDIR, AGENT_ID — not secrets); `verifyIsolation()` at startup confirms ANTHROPIC_API_KEY absent |
| Agent writes to another agent's workdir via Bash | T / E | ✅ | OS Linux ACLs (setfacl); covered by `acl.integration.test.ts` |
| Shell injection in setfacl call | E | ✅ | `execFileSync("setfacl", [...])` — no shell interpolation |
| Agent's own sudo grant lets it become root or another identity | E | ✅ CR-01 | Fixed 2026-09-13: every pool/per-agent user previously held its own `ALL=(ALL) NOPASSWD` grant directly (any target user, including root) — trivial `sudo -u root magi-job /bin/bash` container-root escalation from any agent's own Bash tool. No agent identity has ever had a legitimate reason to invoke `sudo` itself (only the daemon does, to spawn a subprocess as an agent or create its OS user). Agent/pool users now get zero sudoers entries; only `magi-operator` has a grant, scoped to `(%magi-shared)` — group-based runas, so a target must be a current agent identity, never root or an unrelated system user (`packages/agent-runtime-worker/Dockerfile`). Live-verified with a throwaway user/group/sudoers rule outside the image: daemon-equivalent → agent-equivalent succeeds, daemon-equivalent → root and → an outside user both fail, and the agent-equivalent has no sudo capability of its own. |
| A task's check script rigged by the agent it holds to account | T / E | ✅ ADR-0038 | The script must resolve (symlinks included) to a regular file inside a team or platform skill, which agents cannot write; it runs as the agent completing the task, never as the daemon; the check, finish line and required skills are changed only by the task's creator, its objective's owner or the mission copilot (`task.terms-guarded`); arguments are single-quoted, never interpolated. Proven by `objectives-work-order.unit.test.ts` (symlink, `..`, agent-authored skill, terms changed by the assignee). |
| An agent's OS user gets another agent's uid at a reboot, and with it the other's files and workdir grants | E / I | ✅ F-085 | Fixed 2026-11-27 (ADR-0041): uids pinned in `$AGENT_WORKDIR/.agent-uids.json` (written before any user is created, never reassigned); `magi-create-user <name> <uid>` refuses a uid outside 1001–59999 or held by another account; an existing user under another uid stops the boot; stale grants removed from the top of each private workdir. Proven by `uid-map.unit.test.ts` and `daemon-agent-identity.unit.test.ts` (a reordered roster keeps every uid; a mismatched user is refused). |
| Shell injection via agent.id in OS-user creation | E | ✅ CR-02 | Fixed 2026-09-13: `ensureAgentUsers()` (`daemon.ts` at the time; moved to `daemon-boot/agent-identity.ts` in Sprint 28c's bootstrap-phase decomposition, 2026-09-15 — same function, unchanged since this fix) built `id ${linuxUser}` / `sudo magi-create-user ${linuxUser}` as template-literal strings run through `execSync`, i.e. a shell — an `agent.id` containing shell metacharacters could inject arbitrary commands, reachable at daemon startup for any mission's roster (no running agent needed). Fixed with `execFileSync` (argument arrays, no shell) plus a tightened Zod schema on `agent.id` (`agent-config/src/loader.ts`) restricting it to the same safe Linux-username charset `linuxUser` already required — defense in depth, since `agent.id` also flows into path construction (`join(workdir, "home", linuxUser, ...)`) elsewhere. |

### TB-4: Daemon → magi-job (sudo boundary + token injection)

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| linuxUser escalation via crafted job spec | E | ✅ | `linuxUser` removed from `JobSpec`; derived from `agentId` via team config (S12-A5) |
| scriptPath traversal via symlink | T / E | ✅ F-013 | Fixed Sprint 13: `realpathSync()` after `join()`; real path checked against `permittedPaths` |
| `MAGI_TOOL_TOKEN` not revoked if `spawn()` throws | I | ✅ F-014 | Fixed Sprint 13: token issued inside try; catch revokes immediately |
| `MAGI_TOOL_TOKEN` exposed in job log files | I | A | Token short-lived (revoked on exit); logs within sharedDir only (A-003) |
| Raw `FRED_API_KEY`/`FMP_API_KEY`/`NEWSAPIORG_API_KEY` spread into job env (`dataKeysEnv()`) — agent-authored job code could read and exfiltrate a reusable third-party credential, no privilege escalation needed | I | ✅ F-030 (fixed Sprint 28e) | Removed entirely — `runPendingJobs`'s spawn env no longer includes these. Jobs call new `data-fred`/`data-fmp`/`data-newsapi` tools on the existing bearer-token-scoped ToolApiServer instead (TB-5); the daemon holds the real keys and performs the provider call itself, so job code only ever gets a capability, never the credential. |
| No wall-clock timeout — hung job holds concurrency slot | D | ✅ F-006, RES-1 | `DEFAULT_JOB_TIMEOUT_MS = 30 min`. Until 2026-10-21 the SIGKILL never landed: the job was not its own process group, and a group kill sent by the daemon cannot reach processes owned by the agent's user. The job is now spawned `detached` (pgid = the sudo pid). The timeout and `CancelBackgroundJob` run `kill -s KILL -- -<pgid>` as the agent, through the existing `magi-job` sudo rule (`killJobGroup`, `job-processes.ts`). No new sudo rule is needed: that rule already lets the daemon run any command as the agent, and the pgid is the daemon's own number. Verified locally with a pool user. |
| Agent plants a symlink at its job's log name (`shared/logs/bg-<id>.log`) so the daemon appends the job's output to a daemon-owned file (e.g. `shared.git/config`, enabling a git filter driver) | T / E | ✅ F-074 | Log opened with `openAppendInside` (`O_NOFOLLOW`); the job is refused before a token is issued |
| Orphaned `jobs/running/` on daemon restart | D | ✅ F-010 | Fixed Sprint 13: `recoverOrphanedJobs()` at startup moves running → pending |

### TB-5: magi-job → ToolApiServer (bearer token)

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| Token theft — used by another process on same machine | S | ~ | Short-lived; bound to agent's AclPolicy; cannot escalate beyond it |
| Token exceeds agent's AclPolicy | E | ✅ | AclPolicy enforced by ToolApiServer on every call |
| Client timeout outlasts server timeout — concurrency slot held | D | ✅ F-015 | Fixed Sprint 13: Python SDK timeout 135 s (server 120 s + 15 s buffer) |
| A job's sub-agent call id (`X-Magi-Call-Id`, ADR-0047) used to reach another agent's, job's or mission's stored sub-agent steps | I / T | mitigated | The header must match `^[A-Za-z0-9._:-]{1,128}$` (else 400, before anything runs) and is stored prefixed (`jobcall:`); the steps are looked up by value only, among the steps of the calling token's own agent, job and mission (`loadSubAgentSteps`); an unknown id starts a new sub-agent. `tool-api-spend.unit` (refused header, the scope of the lookup), `sub-agent-steps.integration` (no other job, agent or mission) |
| A tool name used as a field name in the turn record (`toolCalls.<name>`, `toolErrors.<name>`, ADR-0047 field-by-field writes) | T | mitigated | A name is checked against `^[A-Za-z][A-Za-z0-9_-]{0,63}$` before it becomes a field path; any other name is counted under `other`, so no `$`, `.` or operator can reach the update. `agent-stats.unit` |

### TB-6: Agent LLM → tool execution (AclPolicy boundary)

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| Symlink traversal in WriteFile/EditFile | T / E | ✅ F-003 | Fixed Sprint 13: `realpathSync()` after `resolve()`; both resolved and real paths checked |
| `file://` LFI via FetchUrl | I | ✅ | `file://` protocol rejected at URL parse (S4-C1) |
| Bash timeout bypass — pass large timeout value | D | ✅ | Capped at 600 s (S4-M3) |
| Bash background processes escape spawnSync timeout | D | ✅ F-011 | Fixed Sprint 13: `execa` + `detached: true`; SIGKILL to process group |
| PostMessage to arbitrary recipient | T | ✅ | Recipient validated against team roster (S4-M2) |

### TB-7: Agents ↔ sharedDir (shared write surface)

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| Agent overwrites another agent's sharedDir output | T | A | Intentional design (collaboration); workdir ACL isolation is the backstop (A-001) |
| Stale MongoDB `teamFiles` snapshot silently overwrites evolved on-volume `objectives/*` on every resume — not an agent-vs-agent overwrite, `WorkspaceManager.provision()`'s own `copyTeamFilesToSharedDir()` was the actor | T / D | ✅ | Real production incident (Gold Digest V2, 2026-07-21) — root-caused via direct `git log` inspection of the live mission's workspace after the mission copilot's own self-diagnosis misattributed the mechanism to an agent's write. Interim fix (seed-if-missing) shipped same-day; **fully closed Sprint 26c (ADR-0019)** by removing the two-copy architecture entirely — objectives moved to MongoDB, nothing ever writes to `sharedDir/objectives/*` after provisioning, so `copyTeamFilesToSharedDir` reverted to its fully generic overwrite-on-resume behavior (the special-casing that was this row's original interim fix is deleted, not just superseded) |
| Adversarial SKILL.md in mission/ tier (prompt injection via skill description) | T | ~ | `description` injected into all agents' system prompts; no sanitisation; symlinks excluded in `discoverSkills()` |
| Agent writes crafted schedule label — MongoDB operator injection | T | ✅ F-005 | Fixed Sprint 13: `typeof spec.label !== 'string'` guard; invalid specs skipped |
| Agent rewrites a teammate's request file (job, schedule, app) so the daemon runs it as the teammate | T / E | ✅ F-088 | Drop folders carry no access list, so a request file gets only its author's mode; request files from before lose every named entry at each boot (`magi-admin convert`); and the daemon refuses, when it reads it, a request anyone but its author can write (world-write, a named entry with write, or group write when the author is not alone in the file's group), whatever folder it came from, checked and read through one descriptor, so a folder removed, renamed or swapped by an agent cannot pass its access on (CR-045). Proof: `safe-owned-file.unit.test.ts`, `safe-drop-dir.unit.test.ts`, `tests/magi_admin/test_magi_admin.py` (`test_a_request_file_loses_every_other_agents_access`, `test_a_request_file_is_never_given_to_the_group`); reproduced and re-checked with two OS users on a developer machine |
| Agent added to a running mission cannot use folders made before it joined | D | ✅ | Shared access is the `magi-shared` group's (ADR-0044); folders granted by name before are given to the group at boot by `magi-admin convert` (TB-28). Proof: `tests/magi_admin/test_magi_admin.py` (`test_a_folder_made_before_the_agent_joined_becomes_the_groups`, `test_whats_made_later_inherits_the_groups_access`) |

### TB-8: External content → agent context (prompt injection)

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| Injected web content overrides agent instructions | T | ~ | BrowseWeb has trust boundary markers; FetchUrl result injected as plain markdown |
| Compromised agent writes adversarial HTML to mental map | T | ~ | `patchMentalMap` uses jsdom surgical patching; arbitrary section insertion possible via id-bearing elements |
| MongoDB `$regex` ReDoS via LLM-generated search string | D | ✅ F-004 | Fixed Sprint 13: metacharacters escaped; search string capped at 200 chars |

### TB-9: Browser → Control plane HTTPS

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| API key brute force or theft → unauthorized mission control | S | ✅ F-016, F-080 | Fixed Sprint 23: 30 req/60 s rate limit on `/api/copilot`; global Express rate limit at `trust proxy 1`; strong 32-byte random key + HTTPS. `requireAuth`'s failed-auth limiter (AUTH-BF, `auth-limiter.ts`): 20 failures a minute per client blocks the **admin key** for that client; a Firebase token (signature-checked, not guessable) is still verified so a blocked browser can sign in, and an expired-but-genuine Firebase token does not count as a failure (F-080) |
| Malicious `missionId`/`teamConfig` parameters → path traversal | T | ✅ | `missionId` sanitised before use as volume/machine name; `teamConfig` resolved against fixed image paths only |
| API key intercepted in transit | I | ✅ | Fly.io enforces HTTPS on all `*.fly.dev` domains; HTTP redirects to HTTPS |
| Authenticated user accesses another user's mission via proxy route | S / I | ⚠️ F-019 | `proxy.ts` resolves target from `{ missionId }` — no `userId` filter applied; authenticated user who guesses or learns another user's `missionId` can proxy into that mission's MonitorServer |
| CONTROL_API_KEY stored in `magi_session` cookie exposes admin credential | I | ✅ | Cookie is `HttpOnly; Secure; SameSite=Strict` and server-issued (F-050): page script cannot read it; the browser still presents it to the control plane only |
| Cross-user edit of another user's mission limits (`PATCH /:id/limits/mission`, `PATCH /:id/limits/agent/:agentId`) | T / S | ✅ | Same `userFilter(req)` scoping as every other `missions.ts` route (`col.findOne({missionId, ...userFilter(req)})` before any write); no new auth mechanism |
| Operator-supplied `limits` object used to inject arbitrary YAML structure | T | ✅ | `LimitsSchema.safeParse()` pre-validates the body (`.strict()`, numeric fields only) before it ever reaches `patchAgentLimits()`; the patched document is re-validated end-to-end via `parseTeamConfig()` before persisting — same double-validation `SaveMissionConfig` already relies on |
| Cross-user read of another user's objectives (`GET /:id/objectives`, ADR-0019) | I | ✅ | Same `userFilter(req)` scoping as `GET /:id/limits` (`col.findOne({missionId, ...userFilter(req)})` before the Mongo read); no new auth mechanism. Unlike the old monitor-proxied route, this one reads Mongo directly and works regardless of mission running state — intentional (closes the ADR-0019-named suspended-mission blank-panel gap), not a new exposure (still gated on mission ownership) |

### TB-12: Browser ↔ Firebase Auth (Google OAuth)

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| Forged or expired Firebase JWT → unauthorized access | S | ✅ | `verifyIdToken()` (Firebase Admin SDK) validates signature, issuer, audience, and expiry on every request; expired tokens return 401 |
| Firebase project misconfiguration — unauthorized OAuth domain | S | ~ | Firebase console "Authorized domains" must list the Fly.io app domain; cannot be automated in `bootstrap.sh`; new deployments require manual step (ADR-0014) |
| Token replay across deployments (same Firebase project for dev + prod) | S | ~ | MAGI V3 reuses V2 Firebase projects; a token issued for one environment is valid for the other if the same `FIREBASE_SERVICE_ACCOUNT_KEY` is used — acceptable for current single-org deployment |
| Firebase service outage → all authenticated requests rejected | D | ~ | `initFirebase()` failure is caught and logged; `CONTROL_API_KEY` admin path is always available as fallback; no per-request Firebase availability check |

### TB-13: `magi_session` cookie

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| Cookie theft via XSS → session hijacking | I | ✅ | `HttpOnly` since F-050 — script cannot read the cookie (cross-tab sharing is the browser’s, not JS’s); an XSS could still *use* the session from the page while it runs, which the CSP (F-051) and the renderer fixes (F-049) address |
| CSRF using cookie credential | T | ✅ | `SameSite=Strict` prevents cookie from being sent on cross-site-initiated requests |
| Cookie contains CONTROL_API_KEY (not just JWT) | I | ~ | The admin-key session still carries the raw key in the (now `HttpOnly`) cookie for 1 h; no page script can read it (F-050), but a server-side session id in place of the key itself remains the cleaner design — accepted for the admin/local-dev path |
| `magi_session` cookie not expiring server-side → replay after sign-out | S | ~ | Server has no session store; `POST /api/auth/logout` clears the browser’s copy but a captured JWT stays valid until its 1 h expiry (`checkRevoked`, #7, is M2 AUTH2) |

### TB-14: `/firebase-config.js` unauthenticated endpoint

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| `FIREBASE_CLIENT_API_KEY` treated as secret | I | A | Firebase client config values are public identifiers by design (appear in every Firebase web app); they do not grant backend access; `FIREBASE_SERVICE_ACCOUNT_KEY` is the server-side secret |
| Endpoint used to enumerate Firebase project | I | A | `projectId` and `authDomain` are visible in any public Firebase web app; no additional surface exposed |
| Missing `Cache-Control: no-store` → stale config after environment change | D | ✅ | Response sets `Cache-Control: no-store` |

### TB-15: Control plane ↔ copilot tool-executor (magi-copilot)

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| Copilot LLM output escapes its `AclPolicy` the same way a mission agent's could | T / E | ✅ | Identical code path to TB-3/TB-6 (`tools.ts`, `checkPath()`, clean-env `sudo -u magi-copilot` spawn); no new mechanism, so no new class of threat beyond what TB-3/TB-6 already cover |
| `magi-copilot` compromise reaches other users' data | I | ~ | `magi-copilot`'s workdir is per-process, not per-user (one copilot daemon per Firebase UID, but all share the `magi-copilot` OS user and `COPILOT_WORKDIR` path on the same control-plane host) — a Bash/WriteFile escape would have OS-level access to every user's copilot workdir on that host, not just the invoking user's. No incident to date; worth revisiting if copilot's Bash/file tools expand |
| sudoers rule scope | E | ✅ | `NOPASSWD` bound to the exact `magi-node` wrapper path, mirroring the execution-plane pattern; cannot be used to run arbitrary commands as `magi-copilot` |
| Agent-written text reaches the copilot's context through its read tools — now including `ReadMentalMap` (2026-10-22), which returns an agent's mental-map HTML so the copilot can patch it instead of replacing it blind | T | A (A-006 posture) | Same class as `ReadMissionMailbox`/`ReadMissionFile`: owner-scoped (`missions.findOne({missionId, userId})` before any read), returned unmarked. Per A-006, the mitigation is structural, not text marking: every write the copilot can make to a mission (`save_session_config` included) is a `ProposeAction` the operator confirms from a card showing the validated payload. SCH-6 (#94): `save_session_config` does not yet run the managed-region check the HTTP route runs |
| A user's copilot spends without bound on the platform's provider keys | D | ✅ F-078 | Default cap $25 per user, checked before each turn and after every LLM call inside one (spend includes the turn in flight); 20-min wall-clock bound per turn; a non-admin cannot set the cap above the platform ceiling. Managed in the cockpit's Copilot → Limits tab |

### TB-16: Copilot → GitHub API

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| `GH_TOKEN` theft → unauthorized repo access | S | ~ | `repo`-scoped PAT, control-plane-only Fly secret, never forwarded to any subprocess or execution-plane machine |
| Copilot creates/closes/comments on issues with no operator review | E | ⚠️ F-021 | `CreateIssue`/`CloseIssue`/`AddIssueComment` execute immediately from the LLM's tool call — unlike `PauseAgent`/`ResumeAgent`/`SetMissionBudget`/`write_mission_file`/`save_session_config`, which all route through `ProposeAction` → operator `confirm`. A prompt-injection payload reaching the copilot's context (e.g. via `ReadMissionLog`/`ReadMissionMailbox` surfacing content that originated from untrusted FetchUrl/BrowseWeb output, per TB-8) could cause the copilot to publish attacker-influenced content to the public issue tracker under the project's identity, with no human in the loop before it's live |
| Request path/method injection via LLM-controlled input | T | ✅ | `ghFetch()`'s paths are hardcoded string templates (`/repos/${GITHUB_REPO}/issues...`); only the JSON body (title/body/labels/comment) is LLM-supplied, and GitHub's issue API does not interpret body content as anything other than opaque text/markdown |
| Full repo-scope token used for an issues-only feature | I | A | `GH_TOKEN` is a personal access token scoped at GitHub's side to `repo` (no finer-grained issues-only scope was available at implementation time); blast radius is bounded in practice by `ghFetch()` only ever calling issue/comment endpoints, but a `GH_TOKEN` leak would grant more than this feature uses |

### TB-26: Operator's browser → the apps host

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| An app's scripts act with the operator's cockpit session | E | ✅ | Another site: the `SameSite=Strict` cookie is never sent with its requests (`sec.served-apart`) |
| One app reads another's storage or scripts its window | I / E | ✅ | An origin per app (a port each); `Clear-Site-Data: "storage"` on each redemption clears a previous holder's leftovers |
| One app uses another's session (cookies ignore ports) | S / E | ✅ | The session is bound to its slot and capability (unit test: a session for another slot is refused); requests from another port arrive `same-site` and are refused; WebSockets need the slot's own `Origin` |
| A copied link opened by someone else | S | ✅ | No session in their browser → sent to the cockpit, which refuses anyone but the owner |
| Someone learns an app exists by guessing names or capabilities at the control plane | I | ✅ | `openApp` answers the same 404 whether the app does not exist or the caller does not own its mission |
| Two missions' apps given one slot (one origin) | I | ✅ | A partial unique index on `missionApps.slot`; a lost claim is retried on another slot; reassignment only after 12 hours unopened, when every session of the old holder has expired |
| A ticket replayed or used on another slot | S | ✅ | Single use (nonce), 60 s, slot checked (unit tests); a second machine would weaken single use — the app runs one |
| A forged ticket or session, or a ticket used as a session | S | ✅ | HMAC-SHA256 with `kind` inside the signed part; constant-time compare (unit tests) |
| An app plants a decoy session cookie for another app's path (`document.cookie`) | T / D | ~ | Unsigned values never verify; every value is tried; the worst outcome is a trip back to the cockpit |
| An app's Set-Cookie escapes its path or names the session cookie | T | ✅ | Rewritten to `Path=/a/<capability>/`, `Domain` removed, a cookie named `magi_app` dropped |
| A service worker spans apps | E | ✅ | `Service-Worker-Allowed` removed; a worker's scope stays inside its app's path, and each app has its own origin |
| The apps host compromised | E / I | ~ | Holds the two app keys only: can forge sessions and apps tokens, so reach running apps whose capability it learns from passing traffic; no database, cockpit session or mission data beyond them. Rotate both keys on suspicion (ADR-0037, Consequences) |
| A client forges the port it came on | S | ✅ | Only `Fly-Forwarded-Port` is read, which Fly overwrites (checked on a throwaway app); `X-Forwarded-Port` is ignored |


### TB-28: Daemon → `magi-admin` (the shared folder's access)

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| An agent plants a link in `shared/` so the root helper grants the group a file outside it (a private workdir, a system file) | T / E | ✅ | Every entry is opened relative to its parent with `O_NOFOLLOW` and changed through its own descriptor; links are skipped and reported; the path to `shared/` is opened one component at a time without following a link. Proof: `tests/magi_admin/test_magi_admin.py` (`test_a_symbolic_link_is_not_followed`, `test_a_link_on_the_way_to_the_shared_folder_is_refused`) |
| An agent swaps an entry for a link between the listing and the change | T / E | ✅ | The opened descriptor is compared with the listing (device, inode); `O_NOFOLLOW` refuses a link. Proof: `tests/magi_admin/test_magi_admin.py` (`test_an_entry_swapped_for_a_link_between_listing_and_opening_is_not_followed`) |
| An agent hard-links a file it cannot write (another agent's, a system file) into `shared/` to have it granted to the group | T / E | ✅ | A file with more than one link is left as it is and reported. Proof: `tests/magi_admin/test_magi_admin.py` (`test_a_hard_link_is_left_as_it_is`) |
| The helper loosens what the daemon or root owns: read-only team files, skill tiers, the daemon's folders | E | ✅ | Only entries owned by uid 1000 and above are changed; `skills/_platform` and `skills/_team` are not entered. Proof: `tests/magi_admin/test_magi_admin.py` (`test_what_the_daemon_or_root_owns_is_left_alone`, `test_the_skill_tiers_are_not_entered`) |
| An agent renames a drop folder (its parent is the team's) so the helper treats a teammate's request in it as an ordinary file and gives the group write access to it, then renames it back | T / E | ✅ | A drop folder is known by what it is, owned by the daemon and mode 1777, under any name; its files are closed, never granted. Found by the security review of this change. Proof: `tests/magi_admin/test_magi_admin.py` (`test_a_drop_folder_renamed_by_an_agent_is_still_a_drop_folder`) |
| The helper gives back access an agent deliberately withdrew from its own file, without the operator | E | ✅ | `convert` runs once per mission; later boots run `report`, which changes nothing and lists what the group cannot reach as an anomaly; giving access back is slice 2's `restore`, confirmed by the operator (ADR-0044). Proof: `shared-access.unit.test.ts` |
| An agent runs the helper, or makes the daemon run it on another mission's folder | E | ✅ | The only sudo rule is the daemon's; the mission id is checked against the mission-id rule before anything is opened, and is the daemon's own. Proof: `dockerfile-users.unit.test.ts` (one rule, the daemon's), `tests/magi_admin/test_magi_admin.py` (`test_the_mission_id_is_checked_before_anything_is_opened`) |
| A huge or hostile tree makes the boot hang | D | ~ | The boot does not wait for the helper; a 10-minute timeout and a 500,000-entry stop; a failure is an anomaly and the next boot tries again |
| The image puts an unrelated account in `magi-shared`, making it a sudo target and a holder of the shared folder | E | ✅ | Only `mission-copilot` is added by the image; agent users are created at boot. Proof: `dockerfile-users.unit.test.ts` |

### TB-27: Daemon → `magi-task` (platform tasks)

Each mitigated row cites its proof: a sandbox cell (`scripts/security/sandbox/sandbox.py`) or a named test.

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| An agent writes the reference copy to mislead its teammates' reviews | T | ✅ | Folder owned by `magi-platform`, group `magi-shared`, 2750; files 640. Proof: sandbox PLAT-1 (files, a new file, the mirror, the status, the `current` link, the folder) |
| An agent runs the wrapper itself, to fetch what it likes as the platform user | E | ✅ | The only sudo rule to `magi-platform` is the daemon's; the wrapper refuses any other user. Proof: sandbox PLAT-2 |
| A mission's config makes the wrapper fetch from the private network, run code, or write outside its folder | T / E | ✅ | Kinds are fixed in the image; URL `https://github.com/<owner>/<repo>` only; name a slug; branch neither an option nor a path escape; argument count fixed. Proof: sandbox PLAT-3 (12 refusals, nothing left behind but the mirror and its open `work/` branches' copies); `platform-tasks.unit.test.ts` (agent-config) |
| A tenant or a copilot adds a platform task | E | ✅ | `platformTasks` is a top-level field no config editor writes; set only from a template at creation (an inline config gets none). Proof: `platform-tasks-creation.unit.test.ts` |
| A compromised task (a hostile repository, a git bug) reads the daemon's secrets or reaches the agents | I / E | ✅ | `magi-platform` holds no secret, is not in `magi-shared` and has no sudo grant; git runs with no configuration or hooks. Proof: sandbox PLAT-4 |
| A task fills the disk or hangs | D | ~ | 1 GB cap on the mirror, three snapshots kept, a 10-minute timeout, never two runs of one task at once (`platform-tasks.unit.test.ts`); the machine's own disk, not the mission volume |
| A failing task leaves agents reviewing a stale copy unknowingly | T | ~ | The last good copy stays with its commit and time in `status.json`; three failures in a row raise a `platform-task-failure` anomaly. Agents must read the commit from the status file |
| Content fetched from GitHub carries prompt injection into the agents that read it | T | ~ | The same exposure as any content an agent reads (TB-8); today the only configured repository is our own |

### TB-25: Apps host → monitor `/a/` hop → app

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| Another machine of the organization (another mission's agent) opens an app over 6PN | S / E | ✅ | Needs the apps token (unit test: missing, wrong, or the monitor token instead → 401) and a running app's capability; the token lives in the daemon's environment and the apps host's |
| A request meant for one mission reaches another's machine (a stale address) | S | ✅ | `x-apps-mission` must equal the machine's mission (404 otherwise); the apps token is per mission |
| The apps token or hop headers leak to the app (agent code) | I | ✅ | Removed before forwarding, for HTTP and upgrades (unit test) |
| The Jupyter token leaks to the browser | I | ✅ | Added at the hop on the way in; never in a response, a URL or a status file |
| A WebSocket for one app is answered by another | T | ✅ | One upgrade handler per server; proxies with `ws: false`; the URL rewritten in code (spike finding) |
| A machine created before the apps token existed | D | ✅ | `appsTokenFromEnv` returns null: every app request refused, the daemon boots normally |
| A slow or hung app holds connections | D | ~ | 10-minute idle bound per proxied request; WebSockets live as long as the app talks; the idle stop ends unused apps |

### TB-24: Agent app requests → daemon → app processes

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| An agent declares or stops an app as another agent | S | ✅ | The author is the request file's owner uid; symlinks, hard links, daemon-owned and unknown owners refused (unit tests); stop/remove of another's app refused unless the mission copilot, and the owner is told |
| An agent points an app at another agent's files, or outside the mission | E / I | ✅ | `path` and `handlers` resolved with `realpath` and accepted only inside the owner's workdir or `shared/`; and the app runs as its owner, so it reads only what the owner can |
| A teammate plants a Python module in a served folder in `shared/`, to run as the app's owner when the app or a notebook kernel starts | E | ✅ | F-082: the `jupyter` kind runs with `PYTHONSAFEPATH=1` (server and kernels), so the working directory is not on `sys.path` at startup. Code the app imports on purpose from `shared/`, and a `gradio` app's own file there, remain editable by teammates (A-001) |
| An agent supplies a command or flags (a tunnel, a public bind) | E | ✅ / ~ | No command field: the daemon builds the command line per kind and binds 127.0.0.1. The agent's own code (a Gradio file) can still do anything its owner can, including `share=True`; the inbound firewall (TB-23) and the skill limit it; an outbound firewall is the security-testing sprint's |
| Secrets reach an app's environment | I | ✅ | Explicit environment; `magi-app`'s sudo rule keeps only `APP_ENV_KEEP`; unit test checks every kind's variables are in that list |
| The Jupyter token leaks to other agents | I | ✅ | In the environment (owner-readable `/proc/<pid>/environ`), never argv (world-readable `cmdline`); regenerated at every start; never in status files |
| An app's capability leaks to agents | I | ✅ | Kept in `missionApps` only; answers and status files use `publicStatus`, which omits it and the slot (unit test) |
| A crashing or idle app consumes the machine | D | ✅ | Three restarts an hour then `failed`; at most N running (mission setting, default 3); stopped after the idle time; nothing survives a restart (`markAllStopped`) |
| A flood of request files | D | ~ | One pass every 5 s, 16 KiB per file, answers pruned after a day; no per-agent rate limit (same as jobs) |

### TB-23: Daemon → `magi-net` (machine firewall)

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| An agent runs the helper to open its own ports or drop the rules | E | ✅ | Only `magi-operator` has the sudo rule; agents have no sudo grant at all (CR-01) |
| The daemon passes an argument that widens the rule (another range, root, the daemon's uid, a shell fragment) | E / T | ✅ | Port must be an integer in 20000–20099; uid an integer naming a `magi-shared` member, never 0 or `magi-operator`; anything else exits 2 before nftables runs (unit test of every refusal) |
| The environment steers the root script (`PATH`, `LD_PRELOAD`) | E | ✅ | `sudo` resets the environment; the script sets its own `PATH` and reads no variable |
| A server an agent starts on all interfaces is reachable from other machines of the organization (F-081) | I / E | ✅ | Inbound drops all but loopback, established, ICMP, 22 and 4000, set at every boot |
| Another agent reaches an app's loopback port (and, through a notebook, runs code as its owner) | E | ✅ | Loopback ports 20000–20099 accept only the (port, uid) pairs the daemon allowed: the daemon and the owner; checked on Fly (owner and daemon in, another agent and root refused) |
| A port's rule outlives its app and lets the old owner into the next app on that port | E | ✅ | `allow` replaces the port's pairs; the supervisor revokes on every exit; `init` at boot starts empty |
| `init` fails at boot and the machine runs unfiltered | I / D | ~ | Hard `firewall-failure` anomaly to both copilots; app ports refuse to open; the inbound gap remains until a restart with a working firewall |
| The rule blocks Fly's own access | D | ✅ | Fly SSH (22) and the monitor port (4000) stay open; DNS and outbound HTTPS checked working with the rule on |

### TB-19: Execution plane → control-plane GitHub proxy

Rows for the security-alerts route (`security.read-alerts`); each mitigated row cites its proof.

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| Another tenant's mission reads the repository's security alerts | I | ✅ | The owner must be a platform admin; any other mission gets 404 and GitHub is never called. Proof: `github-alerts.unit.test.ts` |
| An agent of an admin-owned mission that was not named reads them | I | ✅ | The admin-set `securityAlerts.agents` must name the agent, checked by the control plane on every call; on the mission the tool exists only for those agents. Proof: `github-alerts.unit.test.ts`, `security-alerts-tool.unit.test.ts` |
| A caller claims another mission's id | S | ✅ | The gateway re-derives the mission token for the claimed id and compares in constant time; fails closed without a signing key. Proof: `attack-matrix-http.unit.test.ts` |
| A tenant, a copilot or a config edit adds itself to the list | E | ✅ | `securityAlerts` is a top-level field no config editor writes; copied only from a template at creation (an inline config gets none). Proof: `platform-tasks-creation.unit.test.ts` |
| The alerts token leaks, or grants more than reading alerts | I / E | ~ | A separate fine-grained token with two read permissions on one repository, held by the control plane only; expires (90 days); rotation is the sponsor's |
| Alert text carries instructions to the triaging agent | T | ~ | Alert messages and advisory summaries are third-party text (TB-8); trimmed to 500 and 300 characters; the pipeline's acceptance checks code, not the alert's claims |
| The alerts become public through an agent | I | ~ | The tool's description and the skills say never to quote them in a public place; filing an issue is a proposal the operator confirms (F-023); not enforced beyond that |

### TB-22: Execution plane → control-plane machine-upgrade routes

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| A caller claims another mission's id to resize that mission | S | ✅ | Token is derived from the claimed `missionId` and compared; a token for mission A does not verify for mission B (route-level test); fails closed without a signing key |
| A compromised worker agent requests an upgrade | E | ✅ | The tool is Tier B, registered for the mission-copilot only; the token is in the daemon's env and never reaches agent tool subprocesses or job env. Worker agents can only ask the mission-copilot by mailbox message |
| A compromised or misjudging mission-copilot requests large or repeated upgrades (F-031) | E / D | ~ F-031 | No confirmation gate (same class as F-025/F-026). Structurally bounded: maximum 4 CPUs / 16 GB, ≤ 60 min windows, 24 h cumulative cap with operator-only reset, 5-min cooldown, every change audited to the operator, hard `upgrade-cap-reached` alert. Worst case is about $6 per reset cycle at the display price table |
| Repeated resizes as a denial of service against the mission's own work | D | ✅ | Cooldown between shape changes; one resize at a time; each resize is the same hard interruption as a manual suspend, no worse |
| Concurrent or crashed resize leaves the mission in an inconsistent state | T / D | ✅ | Atomic claim; a stale claim becomes `error` status with a Resume message; the volume is never touched; the live-status refresh and scheduler wake-up skip a mission mid-resize (see Layer 10 in `operational-resilience.md`; G-12 for the residual orphan machine) |
| Agent-authored `reason` text carries prompt injection or terminal escapes to the operator or the copilots | T / I | ~ | Capped at 500 chars and stripped of control characters before storage or display; rendered as escaped text in the cockpit. As with every agent-authored message (TB-8, A-004), the copilot reading it cannot be made immune to instruction-like text |
| Reports or alerts of one user's missions reaching another user | I | ✅ | Notifications are posted into the mission's own mailbox and the owner's `copilot-{userId}` mailbox (F-028 pattern); no cross-user path exists in this route |
| A malformed body reaches Mongo as an operator | T | ✅ | Only validated scalars and the roster-checked agent id are used; `missionId` is used as a value after token verification |
| Unexpected failure leaks internals in the response | I | ✅ | Generic 500 body; details go to the control-plane log only |

### TB-10: Control plane → Fly Machines API

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| `FLY_API_TOKEN_MACHINES` theft → unauthorized machine creation/destruction | S | ~ | Token is deploy-scoped to one Fly app only; stored as Fly secret, not in code or image |
| Leaked token used to inject malicious env vars into new machines | T | ~ | App-scoped token cannot affect other Fly apps or Atlas; env vars at create time controlled by `fly-machines.ts` |
| `FLY_API_TOKEN_MACHINES` forwarded to execution plane machines | I | ✅ | `fly-machines.ts` explicitly does NOT include this token in machine `env` |
| App name or machine ID from user input → Machines API targeted to wrong app | T | ✅ | App name from `FLY_MISSIONS_APP_NAME` env var only; machine IDs from MongoDB `missions` collection only |
| A user's copilot reads another tenant's machine log from Fly | I | ✅ | `ReadMissionLog` looks the mission up by `{missionId, userId}` before reading either the daemon or Fly; the machine id comes from that document; the URL's host is fixed and its parts are encoded (`fly-machine-diagnostics.ts`) |
| Machine log content (agent-influenced) steers the copilot | T | ~ | Same exposure as the daemon's `/log`, which the copilot already read; lines capped at 500 chars and presented as a log with a header naming its source |

### TB-11: Control plane proxy → Execution plane

| Threat | Category | Status | Notes |
|--------|----------|--------|-------|
| Proxy target from user input → SSRF to internal Fly services | T / E | ✅ | `proxy.ts` resolves `privateIp` from MongoDB by `missionId`; never interpolates request parameters |
| Proxy forwards to stopped machine | D | ✅ | `proxy.ts` validates machine state == "running" before forwarding; returns 404 otherwise |
| Monitor server unauthenticated mutating routes exposed via proxy | S / E | ⚠️ F-008 | Outer auth (Firebase JWT or `CONTROL_API_KEY`) is the only auth layer; monitor's own mutating endpoints have no token check |
| Authenticated user accesses another user's execution plane via proxy | S | ⚠️ F-019 | `proxy.ts` queries `missions` by `{ missionId }` with no `userId` scope; any authenticated user who knows a `missionId` can proxy into that mission's MonitorServer and issue control commands |
| WireGuard traffic interceptable within Fly org | I | ~ | WireGuard encrypts in transit; peers in same org share the mesh — acceptable for single-org deployment |

---

## OWASP LLM Top 10 Threat Table

`✅` = mitigated; `⚠️` = open finding; `~` = partially mitigated; `A` = accepted.

| OWASP ID | Name | MAGI relevance | Status | Notes |
|----------|------|----------------|--------|-------|
| **LLM01** | Prompt Injection | Untrusted content (web pages, news articles, mailbox bodies, SKILL.md descriptions) enters LLM context and may override agent instructions | ~ | BrowseWeb wraps output in trust boundary markers; FetchUrl and SearchWeb injected as plain markdown. Role-focused system prompts are the only defence once content is in context. |
| **LLM02** | Insecure Output Handling | LLM output drives: Bash commands, WriteFile paths, JobSpec `scriptPath`, schedule labels, PostMessage recipients | ~ | AclPolicy constrains file paths. `scriptPath` validated against `permittedPaths`. Schedule label type guard added (F-005). PostMessage recipient validated against team roster. Bash unconstrained within `linuxUser` — OS ACLs are the backstop. |
| **LLM06** | Sensitive Information Disclosure | System prompt contains role, mental map (may include financial observations), skills block. Full conversation transmitted to OpenRouter when non-Anthropic models are used. | ~ | No credentials in system prompt. **OpenRouter risk:** financial mission context sent to third-party proxy with separate data-retention policy when `MODEL` or `VISION_MODEL` contains `/`. |
| **LLM07** | System Prompt Leakage | Injected instruction asks agent to include system prompt content in a FetchUrl URL, leaking role constraints and mental map. | ~ | PostMessage recipients restricted to team roster (no external exfiltration via mailbox). FetchUrl to attacker-controlled URL could exfiltrate if agent is tricked. No hard mitigation beyond prompt design. |
| **LLM08** | Excessive Agency | Agents have broad capabilities: Bash (arbitrary shell), WriteFile, EditFile, PostMessage, Research, FetchUrl, BrowseWeb, scheduled jobs. Concurrent execution (Sprint 17) amplifies cost exposure. The copilot additionally has elevated cross-mission tools (Mongo reads, Fly API, GitHub API) — see TB-15/TB-16. | ~ | OS ACLs limit blast radius to agent's workdir + sharedDir. `MAX_COST_USD` caps spending, but `waitForBudget()` gates each *dispatch* — with N agents running concurrently, overshoot can be N × (one LLM call cost) before the pause fires. No per-session job-submission count limit. `RESEARCH_MAX_TURNS=10` limits Research sub-loop depth. Copilot write actions are inconsistently gated: `PauseAgent`/`ResumeAgent`/`SetMissionBudget`/`write_mission_file`/`save_session_config` require operator confirmation via `ProposeAction`; `CreateIssue`/`CloseIssue`/`AddIssueComment`/`AssessKpi`/`SaveObjectiveTree` execute immediately with no confirmation (⚠️ F-021 for the GitHub tools specifically, given their public-facing blast radius; `SaveObjectiveTree`, added github#29, is a full-replace write scoped to the copilot's own `{missionId, userId}` objectives store — same trust tier as `AssessKpi`, not treated as needing a separate gate). |
| **LLM09** | Overreliance | Agents read data factory outputs without independently verifying freshness. Stale/corrupted data leads to incorrect recommendations. | ~ | `catalog.json` tracks `fetched_at` and `status`. Consumer SKILL.md instructs checking status before use. No enforcement — agents can ignore stale flags. |
