# Agents join a running mission: the build

Roadmap deliverable `agents-join-running-mission` (issue #121, sprint 30), the build of
[ADR-0044](../adr/0044-shared-access-by-membership.md). The ADR decides the principle; this note
decides how it is built, in what order, and the choices left to the sponsor.

**Done when** (the roadmap's check): in a mission whose shared folders already exist, an agent
added at a resume reads and writes them, the register included; a link planted in `shared/` is
never followed by the repair; `skills/_platform` and `skills/_team` stay read-only; the boot check
reports a missing grant.

## What exists already

- **Membership already follows the configuration.** Agent users are recreated at every boot from
  the mission's agents (`ensureAgentUsers`, `daemon-boot/agent-identity.ts`), each by
  `magi-create-user`, which puts it in `magi-shared`. An agent removed from the configuration is
  not recreated, so it is no longer a member. Decision 2 of the ADR needs no new code.
- **What is missing is the grant.** `applySharedAcl` (`workspace-manager.ts`) gives each agent, by
  name, an access entry and a default entry on the `shared/` root only. Folders inherit the
  default entries that existed when they were made, so access is a snapshot of the team per
  folder.
- **The privileged pattern to copy** is `magi-net`: a root-owned script, one sudo rule for the
  daemon, fixed verbs, validated arguments, no environment.

## The build, in two slices

### Slice 1: the team's group gets the tree (fixes #121)

1. **The grant at boot.** `applySharedAcl` grants the group instead of each agent: on the `shared/`
   root, `g:magi-shared:rwx` as an access entry and as a default entry. The daemon's own entries
   stay. New folders then inherit the group entry; adding an agent needs nothing more. *As built:*
   no change of owning group and no setgid bit. The daemon is not in `magi-shared`, so it cannot
   give a folder that group, and the named group entry already gives the group its access; who
   owns a file's group does not change who can use it. The read-only places (skill tiers, team
   files) get the group's `r-x`/`r--` and keep each current agent's: a named-user entry an older
   default left on a new file would otherwise outrank the group's.
2. **`magi-admin convert`, for the folders that already exist.** They belong to the agents that
   made them, so only root can change them. `magi-admin` is root-owned at
   `/usr/local/sbin/magi-admin`, run by the daemon through one new sudo rule
   (`magi-operator ALL=(root) NOPASSWD: /usr/local/sbin/magi-admin`). `convert` walks the
   mission's `shared/` and gives every directory the group's access and default entries, and
   every file the group's access entry (rw, and x where its owner has x), on entries an agent
   owns (uid 1000 and above). It leaves `skills/_platform` and
   `skills/_team` as they are (read-only tiers), and adds nothing for the agents by name; the old
   per-agent entries stay and are harmless. Idempotent: it runs at every boot, and a run cut
   short is finished by the next.
3. **`magi-admin report`, the drift check.** It lists what the group cannot reach, changing
   nothing. *As built:* `convert` runs once per mission (a record in the daemon's own folder says
   it ran), and every later boot runs `report`; what either finds becomes one soft
   `shared-access` anomaly, a failure a hard one. The security review of this change found that
   running `convert` at every boot would give back access an owner deliberately withdrew, which
   ADR-0044 leaves to the operator (`restore`, slice 2).
4. **No link is followed.** The walk opens each directory with `O_DIRECTORY | O_NOFOLLOW`
   relative to its parent's descriptor (`openat`), and changes access through the descriptor,
   never through a path. A link an agent plants between a listing and a change is skipped and
   reported, never followed. The helper takes a mission id, never a path; the `shared/` root is
   derived from a fixed prefix. It reads no environment.
5. **Tests.** Unit tests of the helper on a temporary tree (`tests/magi_admin`, in CI; as the
   tree's owner, who may set its lists, so no root is needed): a folder made by one agent is writable by an agent added
   later; a symlink, a hard link and a link swapped in mid-walk are not followed; the skill tiers
   are untouched; `report` finds a withdrawn grant; a second `convert` changes nothing. A test
   that fails if the image puts any account but `mission-copilot` in `magi-shared` (agent users
   are created at boot). Live: on
   Software Factory at the next resume, dev-lead writes `reports/register/` and `reports/next/`
   with no grant from their owners.
6. **Pool users leave the image** (below), and `magi-create-user` accepts their former uids.
7. **Found while building: request files (F-088).** The drop folders (`jobs/pending`,
   `schedules`, `apps/requests`) inherited `shared/`'s default list, and every request file with
   it, so one agent could rewrite a teammate's job or schedule, which the daemon runs as its
   file's owner. Reproduced with two pool users before the fix and refused after it. Drop folders
   now carry no access list (`ensureDropDir`), and `convert` removes every named entry from the
   request files already there; a request file is never given to the group. A drop folder is
   recognised by what it is (owned by the daemon, mode 1777), not by its name: the security review
   showed an agent could rename one, its parent being the team's, so that `convert` would give a
   teammate's request in it to the group.
8. **In the same change:** the threat model (TB-28: a new root helper and sudo rule; TB-7: the
   shared write surface now granted by group), `docs/operational-resilience.md` (the helper fails
   or is cut short at boot: the daemon starts anyway, records an anomaly, and the next boot
   finishes), the watched-guards entry for the helper and its sudo rule, `/security-review`.

### Slice 2: the two repairs, approved by the operator (dropped 2026-12-11)

`magi-admin restore <path>` (give the group back its access on a path an agent withdrew it from)
and `magi-admin adopt <agent>` (give a removed agent's files to the group), each a pending action
(`restore_shared_access`, `adopt_agent_files`) proposed by the control-plane copilot or the
operator and confirmed by the operator, executed by the control plane through a new monitor route
that runs the helper. The path argument is resolved under `shared/` by descriptor, as in the walk.
The mission copilot reports; it never asks for a repair (ADR-0044, decision 4). Two entries are
added to the operations catalog, proposed to the sponsor with the change.

Nothing needs these today: the only incident so far (dev-lead) is fixed by slice 1, and no agent
has withdrawn access or been removed with files to adopt.

**Dropped by the sponsor on 2026-12-11** (ADR-0044, "Amended"): a root repair reachable from the
control plane adds attack surface for a case that has not happened; the boot `report` shows it if
it does, and the repair is designed then.

## MD-008 alongside

The lead suggested taking MD-008 (ReadMessage reads any message of the mission by id) with this
deliverable. It is a separate change in `mailbox.ts`: `get` returns a message only to a recipient
or its sender, and `markRead` marks only messages the agent received (CR-029, the same flaw in the
next function). Its own commit, with its own tests, before slice 1.

## Pool users leave the mission image

The image creates `magi-w1..5` on every mission machine, members of `magi-shared`, used or not.
They were meant for the developer's machine only (`scripts/setup-dev.sh` keeps them there). After
this change the image creates none: a pool user exists on a mission machine only when one of that
mission's agents names it (`linuxUser`), created at boot by the daemon like any agent user. The
uid it already owns its files with is pinned on the volume (60001 for `magi-w1`), so
`magi-create-user` accepts the former pool range 60001–60010 as well as 1001–59999, and still
refuses a uid held by another account. A volume written before uids were pinned (no
`.agent-uids.json`) has its uids read from the agents' files; the pool uids now count there as
agent uids, so `magi-w1` keeps 60001 either way. One live mission uses a pool user, `meteo-textbook-20260730`
(agent `assistant` as `magi-w1`); it must boot unchanged on the new image. A test fails if a pool
user is created by the mission image.

## Decided (sponsor, 2026-12-11)

1. **The helper is written in Python**, run as `python3 -I -S` with the standard library only. It
   opens by descriptor and sets access lists by descriptor (`os.setxattr` on the
   `system.posix_acl_*` attributes), which the `setfacl` command cannot.
2. **Slice 2 follows once slice 1 works**, within this deliverable. (Superseded the same day:
   slice 2 is dropped, see above.)
3. **Pool users leave the mission image** (above). The other missions that pinned a pool user are
   to be destroyed by the sponsor; `meteo-textbook` is kept.
