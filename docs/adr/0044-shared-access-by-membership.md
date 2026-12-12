# ADR-0044: Shared access by team membership; privileged repairs as approved, typed operations

**Status:** Accepted (2026-12-08) by the sponsor. To be built as roadmap deliverable
`agents-join-running-mission` (issue #121, sprint 30). Amended 2026-12-11 by the sponsor: the
`restore` and `adopt` repairs are not built (see "Amended" below).
**Relates to:** ADR-0011 (pool users and the sudo boundary), ADR-0041 (pinned agent uids),
ADR-0031 (resizes requested by a copilot, confirmed by the operator), the governance deliverables
of sprint 31 (tollgates). Threat model: TB-3 (sudo), TB-7 (the shared write surface).

## Context

Every agent runs as its own OS user. The mission's shared folder (`shared/`) is writable by all
agents: at every boot the daemon puts an access entry and a default entry for each agent on the
`shared/` root (`applySharedAcl`, `workspace-manager.ts`). A folder created later copies the
default entries that exist at that moment, and keeps them: **access is a snapshot of the team
taken when each folder was born**, not a rule about the team. Each file belongs to the agent that
created it, and only its owner or root may change its access. The daemon deliberately has no
root: its sudo rules run a few fixed wrappers as an agent, create agent users, and set the
firewall (`Dockerfile`, sudoers).

On 2026-12-08 the development lead was added to Software Factory at a resume. It could not
create `reports/next/` or write the register of work: those folders were created before it
joined, by other agents. Neither the daemon nor the mission copilot could repair it; the owning
agents granted it access one by one, by mail. Only the operator's root shell (`flyctl ssh`)
could have fixed it in one step, unrecorded.

The same two causes, access as a snapshot and no one with authority over the shared tree, make
other ordinary team changes impossible or unsafe after launch:

| Need | Today |
|---|---|
| Add an agent | No access to existing folders (#121) |
| Rename an agent (its id is its OS user) | A new user, no access to its own past work |
| Remove an agent | Its entries stay on every folder (its uid stays reserved, ADR-0041); no one can take over its files |
| An agent withdraws access to what it owns | Possible for any owner; only root can undo it |
| Give a role less access | Each folder keeps the access it was born with |
| Repair after an incident (permissions, a lock, a file to quarantine) | Root shell only, unrecorded |

## Decision

1. **Access by membership.** The shared tree is granted to the team's group, `magi-shared`,
   which every agent user already joins (`magi-create-user`), instead of to each agent by name:
   a group access entry and a group default entry on every directory, and the setgid bit so new
   files and folders belong to the group. Who is in the team is then checked when a file is
   opened, not copied when it is created. Adding an agent is adding a member; removing one is
   removing a member. The read-only skill tiers (`skills/_platform`, `skills/_team`) and private
   workdirs keep their own rules; the daemon keeps its own entries.
2. **The configuration decides membership; the daemon applies it.** At boot the daemon makes
   the group's membership match the mission's agents. No one asks for it and no LLM is in the
   loop: the configuration the operator approved is the request.
3. **One narrow privileged helper, `magi-admin`, with fixed actions.** A root-owned script
   behind its own sudo rule, run by the daemon only. Its actions, each checked and logged:
   - `convert`: give an existing mission's shared tree the group access of (1), once;
   - `restore`: give the group back its access on a path under `shared/` an agent withdrew;
   - `adopt`: give a removed agent's files under `shared/` to the group, so they can be moved or
     deleted;
   - `report`: list folders under `shared/` the group cannot reach.

   It works only inside the mission's `shared/` directory, never on the skill tiers or a private
   workdir, and never follows a link: it walks by file descriptor with `O_NOFOLLOW` and `openat`,
   so a link an agent plants between a listing and a change cannot redirect it. It reads no
   environment and takes no path outside a fixed root.
4. **Who may ask.** No agent and no copilot holds the privilege; requesters only ask.
   - `convert` and `report` run from the configuration, at boot (the daemon).
   - `restore` and `adopt` are requested as a pending action by the control-plane copilot (or
     the operator directly in the cockpit), confirmed by the operator, executed by the control
     plane through the daemon, the same path as a resize (ADR-0031). The mission copilot reports
     the problem; it never triggers the repair: it reads every teammate's output and is the
     agent most exposed to injected instructions.
5. **A drift check at boot.** The daemon runs `report` and raises an anomaly for every agent that
   cannot reach a shared folder, so the operator sees it instead of an agent failing silently.
6. **Privileged operations have one future home.** A privileged agent (Software Factory's
   production-support agent, journey step 9) will not receive this helper or a shell. It will
   request operations from a catalog of typed privileged operations, each with its checks and
   blast radius, through the governance engine's tollgates (sprint 31): a policy of who may
   request what, approval where the policy requires it, short-lived scoped grants, an audit
   trail of request, decision and effect, and a break-glass path reviewed afterwards. The
   actions of (3) are the first entries of that catalog; the tollgate replaces the operator's
   confirmation when it exists.

## Alternatives considered

- **Re-grant each agent on the whole tree at boot, running `setfacl` as each owner**
  (`sudo -u <owner> magi-job setfacl`): no new sudo rule, but a walk of a tree every agent can
  write, with a race between listing and changing that a planted link could use to grant access
  to a private file; and access would remain a snapshot, repaired by brute force at every boot.
- **Give the daemon root, or let the mission copilot run the repairs:** widens the blast radius
  of any daemon bug, and puts a root action one injected instruction away from the agent that
  reads all the team's output.
- **The operator's root shell as the repair path:** works today, unrecorded and unchecked; kept
  only as break-glass.

## Consequences

- Team changes after launch become configuration changes: add, remove and rename need no repair.
- One new sudo rule and one root helper (TB-3): reviewed with `/security-review`; watched guard;
  threat model (TB-3, TB-7) and resilience doc (helper fails or is interrupted mid-`convert`:
  idempotent, re-run at the next boot) in the same change.
- An owner can still change its own files' access: Linux allows it. With (5) it is seen, and
  with `restore` it is repaired through an approved operation.
- Existing missions are converted at their next boot on the new image; the per-agent entries
  they carry stay and are harmless.
- The control plane gains two pending actions (`restore_shared_access`, `adopt_agent_files`) and
  the catalog of operations two entries, proposed to the sponsor with the change.

## Settled before the build

- **Who is in `magi-shared`.** On the mission image the group holds agent users only: the agents
  the daemon creates and the mission copilot. (Amended 2026-12-11 by the sponsor: the pool users
  `magi-w1..5` are for the developer's machine only and leave the mission image; one exists on a
  mission machine only when an agent of that mission names it.) The daemon
  (`magi-operator`) and `magi-platform` are deliberately outside it. Membership already means
  "an agent": the daemon's sudo rule runs commands only as members (CR-01). The build adds a
  test that fails if a non-agent account joins the group on the mission image. (On the control
  plane's image the same group name is a different, unrelated group.)
- **Removing an agent** (sponsor, 2026-12-08): its private workdir is kept on the volume; it
  leaves the group. Agent users are recreated at every boot from the configuration, so a removed
  agent is simply not recreated: it leaves the group, and the daemon's sudo can no longer run
  anything as it, with no step from anyone. Its uid stays reserved (ADR-0041), so its workdir
  keeps its owner, and the agent gets it back if it rejoins under the same id. What it wrote in
  `shared/` stays usable by the team through the group; `adopt` is needed only for files whose
  group access it had withdrawn.
- **Renaming an agent** is a removal plus an addition: the new id starts with an empty workdir,
  and its past private work stays under the old uid. Carrying it over is not in this
  deliverable.

## Amended (sponsor, 2026-12-11): the repairs are not built

Decisions 3 and 4 named two repairs, `restore` and `adopt`. Neither is built. Neither case has
happened: the incident behind this ADR came from the grant by name and is fixed by (1) and
`convert`, and no agent has withdrawn the group's access or left a mission. An owner can undo its
own withdrawal; only a departed or uncooperative agent's files would need root. A root repair
reachable from the control plane would add attack surface for that edge case, so the helper keeps
two actions, `convert` and `report`, and the drift check of (5) shows the case if it ever
arises. Should it, the repair is designed then, for the case seen. No pending action and no
catalog entry are added.
