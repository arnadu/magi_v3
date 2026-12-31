<!-- Generated from config/teams/software-factory/baseline.yaml by `npm run docs:baseline`. Edit the catalog, not this file. -->

# Software Factory

**Draft since 2026-12-13, awaiting the product owner's approval.** Reviews and steers the development of MAGI: its reviewers verify defects, its lead orders the work, the developer builds it, and the sponsor decides what is merged. The reasoning is in ADR-0043 and docs/plans/review-before-merge.md. Scope `mission:software-factory`: what this mission is meant to do, beyond what the platform does ([README](../README.md)). Ids not defined here are the platform's or a platform skill's.

## Actors

Who takes part: the mission's own, then the platform's. The platform's are defined in [actors.md](../actors.md).

| Id | Actor | Authority | Reaches MAGI through |
|---|---|---|---|
| `sponsor` | The sponsor, owner of the mission and of MAGI | Decides scope, dates and the order of the roadmap; approves every merge, every sprint closure and every change to the catalog; alone accepts a risk or moves a deadline | The cockpit, as the platform's operator (`OP`); conversation with the developer |
| `developer` | The developer: the coding assistant that builds MAGI, outside the mission | Builds the item the lead hands over; challenges an item with facts; recommends a merge with the lead; merges once the sponsor has approved | Mail to and from the address `developer`; commits to the repository |
| `dev-lead` | Development lead | Orders the defects: places every verified item in its line, those from GitHub issues left to it included; picks the developer's next item, between the roadmap's next deliverable and the top of its line; uses the expedite lane under its rule; recommends a merge; supervises the reviewers. Never reorders the roadmap | Agent tools; `items.py` |
| `product-manager` | Product manager | The interface between MAGI's users and the team: learns their needs, consults the technical team on feasibility and dependencies, brings strategic options to the sponsor; orders the roadmap (places every issue, orders the sprints and their deliverables), each change approved by the sponsor, and hands it to the development lead; steers the documentation by audience (users, application support, developers); answers questions of scope and acceptance; judges what was delivered against what was required | Agent tools; `roadmap.py` |
| `code-reviewer` | Code reviewer | Verifies leads about the code and owns their items (`CR-`); approves the review of a change; judges a disputed defect | Agent tools; `items.py`; the code queue |
| `appsec` | Application security architect | Verifies security leads and owns their items (`MD-`); reviews the security-relevant part of a change | Agent tools; `items.py`; alert triage |
| `documenter` | Documenter | Verifies that the documentation agrees with the code and owns its items (`DC-`); checks that each document serves its reader (users, application support, developers); drafts the documentation deliverables the product manager places | Agent tools; `items.py` |
| `qa-lead` | QA lead | Verifies that the journeys work as intended and owns its items (`QA-`) | Agent tools; `items.py` |
| `OP` | Operator: a signed-in user, owner of their missions | Everything on their own missions, within the platform's ceilings; confirms what a copilot proposes. A platform admin (`CONTROL_API_KEY`, or a user in `PLATFORM_ADMIN_USER_IDS`) is an operator with wider authority, written as rules ("ADM: …"): any mission, ceilings above the platform maximum, platform alerts | Cockpit → control-plane routes under `/api` (session or admin key); the mission's cockpit pages through the proxy to the mission machine |
| `CC` | Control copilot: the operator's assistant in the cockpit, an agent with privileged access that runs on the control plane | Reads the operator's missions; any change is a proposal the operator confirms; receives the platform's reports and alerts | Copilot tools (reads) and copilot actions (proposals, executed on confirmation); a shell in its own folder |
| `MC` | Mission copilot: an agent with privileged access that supervises one mission from inside it | Configuration, objectives, schedules and spend cap of its own mission, within the ceiling; reports each change to the operator; receives the reports and alerts about its mission | Mission-copilot tools on the mission machine, on top of every agent tool; the control plane's mission-copilot routes |
| `AG` | Agent: a team member of a mission | Its own work: files, messages, tasks, schedules and jobs it authors | Agent tools; files it writes in `shared/` (schedules, jobs) |
| `SUB` | Sub-agent: a model loop an agent's tool starts (the Research loop, CreateImage's image agent) | Acts with the calling agent's identity and budget, through a narrower set of tools; the agent sees only its answer | The tools its loop is given: Research's SearchWeb, FetchUrl, BrowseWeb and Bash; the image agent's own tools |
| `JOB` | Background job: a script an agent submitted, running as that agent | What its author could do, through scoped tools | The Tool API on the mission machine |

## How its objects relate

How its objects fit together: which is part of which, and how many of one go with one of the other.

- **What we want, and what we get.** A `deliverable` is what we want next: an intent, written by the product manager and agreed by the sponsor, with its acceptance check; it changes only by a roadmap decision. A `change` is what we get: code on a branch, a new head with every commit. The two are kept apart because the gap between them is what the reviewers measure.
- The `roadmap` holds the `sprint`s in order, and places every open `issue`.
- A `sprint` has one aim and holds the `deliverable`s that serve it, in the order they are built. Every deliverable belongs to exactly one sprint, or to the work after the planned sprints. A sprint closes when each of its deliverables is done, parked, dropped or moved to another sprint (rule `factory.sprint-ends-on-scope`).
- A `deliverable` is built through one `change` at a time: its branch `work/<deliverable-id>`, which stays the same change however many times it is returned and resubmitted. A change given up leaves its deliverable wanted, to be built again. A deliverable too large for one change is split into deliverables, not into changes.
- A `change` brings one deliverable, or one `register-item` worked in the expedite lane on a second branch `work/<item-id>`: a defect to remove is also something we want. Never more than these two changes at once. Until branches exist, a change is the commits on `main`.
- **Two orders, two owners.** The product manager orders the `roadmap`: its sprints, and the deliverables in them, with the sponsor's approval; no one else reorders it. The development lead orders the defects: every `register-item`, in its line. The lead then picks between the two: the roadmap's next deliverable, or the top of its line.
- An `issue` is placed by the product manager in a deliverable, left to the development lead, or set to be closed. An issue left to the lead is a defect: the reviewer of its kind verifies it and opens a `register-item` naming the issue, which the lead places in its line like any other. A `register-item` is worked within the change of a deliverable, in an expedite change of its own, or later.
- **The deliverable is one statement of what we want; the rest is everything that must still hold.** Each reviewer measures a change against one statement of it: the product manager against the deliverable's acceptance check (did we get what we asked for?); the code reviewer against the catalog's operations and rules and the code-quality rules (does it do what MAGI is meant to do, and stay easy to change?); the application security architect against the security rules and the threat model (is it still safe?); the documenter against the documentation (does what we say still match what we get?); the QA lead against the journeys (does each still work end to end?). Each review queue is a way to measure one kind of gap.
- A change is `reviewed` when no reviewer finds a gap at its head; it is merged on the sponsor's approval and reaches the dev installation as a `deployment` (the platform's [delivery](../delivery.md)). Its deliverable is done only when both hold: the change is merged with no gap open, and the acceptance check passes on dev. A merged change alone is not a done deliverable.

## Roadmap (what MAGI becomes, in order) (`roadmap`)

Stored in: Published: `docs/roadmap.json`, with `MAGI_V3_ROADMAP.md` generated from it. The product manager's working copy: `product/roadmap.json` in the mission's shared folder.

Holds the flagship missions' journeys, the sprints, the ordered deliverables, the placement of every open issue, the gaps between the catalog and the code, and the open questions for the sponsor. Nothing records which of the three states it is in: it shows by comparing the two copies and in the mail with the sponsor.

| State | Meaning |
|---|---|
| `published` | The working copy and the repository say the same |
| `changed` | The working copy holds changes the sponsor has not decided on |
| `agreed` | The sponsor has approved the changes; the repository does not have them yet |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | first published | `published` | developer |  |
| `published` | an issue is placed or a deliverable changes | `changed` | product-manager |  |
| `changed` | the sponsor approves the changes | `agreed` | sponsor |  |
| `agreed` | another change | `changed` | product-manager |  |
| `agreed` | copied into the repository, and the view regenerated | `published` | developer |  |

Invariants:
- `roadmap.sound`: The published roadmap passes its check: every painful or missing journey step has a deliverable, nothing is ordered before what it depends on, every document it cites exists, and its Markdown view is the one generated from it. *(enforced by a test)*
- `roadmap.proposal-said`: A change the sponsor has not decided is never presented as decided. *(enforced by review)*

## Sprint (`sprint`)

Stored in: An entry of the `roadmap`, in order; a closed one is a line of its history.

When it may close is the rule factory.sprint-ends-on-scope.

| State | Meaning |
|---|---|
| `later` | Work after the planned sprints, without a date |
| `planned` | Has an aim, an order and a target date |
| `next` | Starts when the running one closes |
| `running` | Its deliverables are the ones being built |
| `closed` (not stored distinctly) | The sponsor closed it; only its line of history remains |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | proposed with an aim | `planned` | product-manager |  |
| — | proposed without a date | `later` | product-manager |  |
| `later` | given a date | `planned` | product-manager |  |
| `planned` | it is the first after the running one | `next` | product-manager |  |
| `next` | the running sprint is closed | `running` | product-manager |  |
| `running` | the sponsor closes it | `closed` | sponsor |  |

## Deliverable (what we want next: an intent with its acceptance check) (`deliverable`)

Stored in: An entry of the `roadmap`, in the order it is to be built.

The one in hand is also written out for the developer in `reports/next/next.md`. Decided and not built yet: deliverables and issues become items of the register, so that one ordered list holds all the work (ADR-0043).

| State | Meaning |
|---|---|
| `planned` | On the list; its place is its priority |
| `in-progress` | Handed to the developer |
| `done` | Its change is merged with no gap open, and its acceptance check passed on dev |
| `parked` | Set aside with a reason; may come back |
| `dropped` | No longer wanted, with the reason |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | a need, an issue or a decision asks for it | `planned` | product-manager |  |
| `planned` | handed over | `in-progress` | dev-lead |  |
| `in-progress` | put back: blocked, or challenged with facts | `planned` | dev-lead |  |
| `in-progress` | its change is merged, and its acceptance check passes on dev | `done` | product-manager |  |
| `planned` | set aside by the sponsor's decision | `parked` | product-manager |  |
| `parked` | wanted again | `planned` | product-manager |  |
| `planned` | dropped by the sponsor's decision | `dropped` | product-manager |  |
| `parked` | dropped by the sponsor's decision | `dropped` | product-manager |  |

Invariants:
- `deliverable.justified`: A deliverable in a sprint says what is built, why, why in that place and how the sponsor checks it; a bug fix also says the harm so far. *(enforced by a test)*
- `deliverable.id-kept`: A deliverable's id never changes and is never used again: commits and mail cite it. *(enforced by review)*
- `deliverable.done-means-both`: A deliverable is done only when its change is merged with no gap open and its acceptance check passed on dev; a merged change alone does not make it done. *(enforced by review)*

## Change (what we get: code on its way to `main`, bringing one deliverable or one expedited item) (`change`)

Stored in: The branch `work/<item-id>`; each step an event of the register, with the head commit it speaks of.

Not built yet (ADR-0043, review before merge): today the developer commits to `main`. Its rules are those of the merge below (`factory.*`).

| State | Meaning |
|---|---|
| `building` (planned) | The developer is working on the branch |
| `in review` (planned) | Declared ready at a head commit, with CI green; the reviewers are reading it |
| `returned` (planned) | Has open defects; back with the developer |
| `reviewed` (planned) | Every reviewer has approved this head and no defect is open |
| `approved` (planned) | The sponsor has approved the merge of this head |
| `merged` (planned) | On `main`, which deploys the dev installation |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | the branch is created | `building` | developer |  |
| `building` | declared ready | `in review` | developer |  |
| `in review` | a reviewer opens a defect | `returned` | code-reviewer, appsec, documenter, product-manager |  |
| `returned` | declared ready again, at a new head | `in review` | developer |  |
| `in review` | the last reviewer approves | `reviewed` | code-reviewer, appsec, documenter, product-manager |  |
| `reviewed` | the merge is approved, on the lead's and the developer's recommendation | `approved` | sponsor |  |
| `reviewed` | a new commit | `building` | developer |  |
| `approved` | a new commit | `building` | developer |  |
| `approved` | merged | `merged` | developer |  |

## Issue (a request or a defect raised on GitHub) (`issue`)

Stored in: GitHub Issues; its placement is a row of the `roadmap`.

| State | Meaning |
|---|---|
| `unplaced` (not stored distinctly) | Open, and nobody has decided what becomes of it |
| `placed` | Open, and belongs to a deliverable, is left to the development lead, or is to be closed |
| `closed` | Closed on GitHub; its row is removed |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | opened on GitHub | `unplaced` | OP, CC, MC, developer |  |
| `unplaced` | given its row | `placed` | product-manager |  |
| `placed` | built, fixed or declined | `closed` | developer, OP |  |

Invariants:
- `issue.placed-once`: Every open issue has exactly one row in the roadmap, and a closed one has none. *(enforced by a test)*
- `issue.left-to-lead-in-register`: An issue left to the development lead is verified by the reviewer of its kind (security: appsec; bug or code quality: the code reviewer) and becomes a register item naming the issue, or is shown not to be a defect; the lead orders it with the other items. *(enforced by review)*

## Register item (one piece of work) (`register-item`)

Stored in: `reports/register/events.jsonl` in the mission's shared folder, one event per change, written through `items.py`; the state is the replay of the item's events.

| State | Meaning |
|---|---|
| `verified` | Its owner has confirmed it by reading the code; its deadline runs from here |
| `placed` | The lead has given it a place in its line of open items, with the reason; the line is in progress first, then placed in order, then verified items not placed yet |
| `in progress` | Handed to the developer |
| `fixed` | A commit claims to fix it; not yet confirmed |
| `done` | Its owner has read the fix and confirmed it |
| `closed` | Left the list without a fix, for one of the allowed reasons |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | open | `verified` | appsec, code-reviewer, documenter, qa-lead, MC | Of the owners, only the item's. Needs: kind, title, owner, area, severity |
| `verified` | place | `placed` | dev-lead, MC | Needs: note, rank |
| `placed` | place | `placed` | dev-lead, MC | Needs: note, rank |
| `placed` | start | `in progress` | dev-lead, MC | Needs: note |
| `verified` | fix | `fixed` | AG, JOB | Needs: ref |
| `placed` | fix | `fixed` | AG, JOB | Needs: ref |
| `in progress` | fix | `fixed` | AG, JOB | Needs: ref |
| `fixed` | confirm | `done` | appsec, code-reviewer, documenter, qa-lead, MC | Of the owners, only the item's. Needs: note |
| `fixed` | reopen | `placed` | appsec, code-reviewer, documenter, qa-lead, MC | Of the owners, only the item's. Needs: note |
| `verified` | close | `closed` | appsec, code-reviewer, documenter, qa-lead, MC | Of the owners, only the item's. Needs: reason, note |
| `placed` | close | `closed` | appsec, code-reviewer, documenter, qa-lead, MC | Of the owners, only the item's. Needs: reason, note |
| `in progress` | close | `closed` | appsec, code-reviewer, documenter, qa-lead, MC | Of the owners, only the item's. Needs: reason, note |
| `fixed` | close | `closed` | appsec, code-reviewer, documenter, qa-lead, MC | Of the owners, only the item's. Needs: reason, note |

Invariants:
- `register-item.verified`: An item enters the register verified: its owner has read the code and says what it read, at which commit. A lead nobody has verified is not an item. *(enforced by review; decided in ADR-0043)*
- `register-item.moves-by-policy`: Only the moves of the policy are made, each from the states it allows, by the roles it names, with what it needs; the actor is the OS user, never an argument. A refused move changes nothing. *(enforced by a test; decided in ADR-0043)*
- `register-item.history-kept`: Every change is an event appended to the log, never an edit of an earlier one; a line that breaks the schema or the policy is reported and does not count. *(enforced by a test; decided in ADR-0043)*
- `register-item.addressed-by`: An item names the roadmap deliverables that address it, each saying how; an item may be addressed by several deliverables and a deliverable may address several items. A link is added, changed or removed without losing the others, and names a deliverable of the roadmap. *(enforced by a test; decided in ADR-0043)*
- `register-item.none-ignored`: No finding is ignored. An item leaves the list only when its fix is confirmed, or closed as a mistake, no longer a finding, a duplicate, withdrawn, or a risk the sponsor accepts for a stated period, the last naming the sponsor's decision. "Not worth fixing" is not a reason. *(enforced by a test; decided in ADR-0043)*
- `register-item.owner-confirms`: A fix is a claim until the item's owner has read it and confirmed it; whoever made the fix does not end the item. *(enforced by a test; decided in ADR-0043)*
- `register-item.placed-within-a-day`: The development lead places every verified item within a day of its verification, with the reason for its place, and re-sorts the line when the sponsor's concerns, the roadmap or a severity changes. The daily brief shows the top of the line with the reasons, and every item waiting to be placed. *(enforced by review, a test; decided in ADR-0043)*
- `register-item.pick-is-top`: The developer's next item is the top of the lead's line, or the roadmap's next deliverable when that matters more; any other pick carries its reason in `reports/next/next.md`. *(enforced by review; decided in ADR-0043)*
- `register-item.deadline`: A finding's severity is a deadline from the day it was verified: CRITICAL 7 days, HIGH 30, MEDIUM 90, LOW 180. Only the sponsor moves one; an item past its deadline heads the daily brief. *(enforced by a test; decided in ADR-0043)*

The transitions of `register-item` are read from [config/teams/software-factory/skills/findings-register/scripts/register-policy.json](../../../config/teams/software-factory/skills/findings-register/scripts/register-policy.json), the policy the code enforces.

## Report (what a reviewer writes for others) (`report`)

Stored in: `reports/<area>/` in the shared folder; the gate's verdict in `reports/gate/ledger.md`.

| State | Meaning |
|---|---|
| `unchecked` (not stored distinctly) | Written or changed since the gate last ran |
| `accepted` | Everything it cites exists; it counts |
| `rejected` | Cites a file, line, test, commit or id that does not exist; back with its author |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | written | `unchecked` | appsec, code-reviewer, documenter, qa-lead |  |
| `unchecked` | the gate finds every citation | `accepted` | JOB |  |
| `unchecked` | the gate misses a citation | `rejected` | JOB |  |
| `rejected` | corrected | `unchecked` | appsec, code-reviewer, documenter, qa-lead |  |
| `accepted` | changed | `unchecked` | appsec, code-reviewer, documenter, qa-lead |  |

Invariants:
- `report.rejection-followed-up`: A rejection reaches the author, and the mission copilot when it stands for a day or happens twice; a finding removed to pass the gate is recorded as withdrawn. *(enforced by a test)*

## Catalog (what MAGI is meant to do) (`catalog`)

Stored in: `packages/agent-config/src/baseline/` for the platform, and the `baseline.yaml` of a platform skill or of a mission; the pages in `docs/product/` are generated.

Each scope (the platform, a skill, a mission) is a catalog of its own, approved on its own (ADR-0045). A change to a few entries of an approved catalog is proposed in its commit and leaves the mark as it is; a rewrite goes back to draft. Not built yet: the reviewers' briefings do not say whether an entry is approved, so a draft is read like the rest.

| State | Meaning |
|---|---|
| `draft` | Written or rewritten, and the sponsor has not approved it; read it as a proposal |
| `approved` | The sponsor approved it: the reviewers hold the code to it |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | a scope gets its catalog | `draft` | developer |  |
| `draft` | the sponsor approves it | `approved` | sponsor |  |
| `approved` | rewritten | `draft` | developer |  |

Invariants:
- `catalog.sponsor-approves`: Every change to the catalog is put to the sponsor by whoever makes it, and no agent edits the catalog. *(enforced by review; decided in ADR-0036)*
- `catalog.intent-first`: A change in what MAGI should do changes the catalog before the code; a change in the code that makes an entry wrong proposes the new entry in the same commit. *(enforced by review; decided in ADR-0036)*
- `catalog.scopes-hold`: Ids are unique across scopes, every entry named exists, and references run only from a mission to a skill to the platform. *(enforced by a test; decided in ADR-0045)*
- `catalog.gaps-tracked`: Where the code is known not to do what the catalog says, the roadmap names the deliverable that closes the gap. *(enforced by a test; decided in ADR-0036)*

## The review queues it runs

Each is a `review-queue`, defined in a platform skill: it has that object's states, operations and rules. Below is what each has of its own.

### Code queue (`code-queue`)

A `review-queue`, owned by code-reviewer.

- **Question:** Does this piece of changed code hold a defect: does it do what the catalog says, stay easy to change, and stay secure?
- **Items:** Every function, method, script or configuration file changed on `main`, or on a work branch the developer says is ready, one piece each; a piece leaves the list 14 days after its last change. A piece judged on a branch is not judged again once merged. Changed documentation goes to the documenter and changed workflows to appsec, not into the queue
- **Briefing:** What the catalog expects of the piece's component, and the open alerts on its lines
- **Becomes:** A `CR-` item once verified; a security defect goes to appsec
- **Runs:** Hourly, within the sponsor's limits

### Alert triage (`alert-triage`)

A `review-queue`, owned by appsec.

- **Question:** Is this a real weakness here: can it be reached and exploited, and through which path?
- **Items:** Every open code-scanning alert and every watched guard, the most severe first; an alert GitHub closes leaves the list. Vulnerable dependencies and image packages are reported by code, without an investigation
- **Becomes:** An `MD-` item once verified
- **Runs:** Hourly, within the sponsor's limits

### Documentation queue (`commit-queue`) (planned)

A `review-queue`, owned by documenter.

- **Question:** Which statements of the documentation did this commit make wrong?
- **Items:** Each new commit on `main`
- **Becomes:** A `DC-` item once verified
- **Runs:** Daily, within the sponsor's limits


## The jobs it runs

Each is a `job`, defined by the platform ([entities.md](../entities.md)): it has that object's states, operations and rules. Below is what each has of its own.

### `code-queue`: the code queue's run (`code-queue-job`)

A `job`, owned by code-reviewer.

- **When:** Hourly at :20 UTC, as the code reviewer
- **Does:** Cuts the code changed on `main` since its last run into pieces and briefs each (`produce_pieces.py`), after adopting the judgements of every work branch now merged (`adopt_branch_reviews.py`); with `--branch`, started by the code reviewer when the developer says a branch is ready, does the same for the branch: what it changed since it left `main`, then the commits since its last run, one run after another until every piece is reviewed or the day's budget is spent, then mails whether the review is complete (`finish_branch_run.py`); puts the pieces to investigators, highest priority first, until the day's budget is spent (`review.py`); publishes the queue's counts for the brief (`publish_status.py`); records the fixes that commits claim on register items and mails their owners (`fix_claims.py`); mails the code reviewer when leads wait (`notify_triage.py`)
- **Leaves:** The queue's private state; `status/code-queue.json`; mail
- **Limits:** The sponsor's: $1 a day, $1 a piece, 40 investigations and 12 minutes a run

### `alert-triage`: the alert triage's run (`alert-triage-job`)

A `job`, owned by appsec.

- **When:** Hourly at :00 UTC, as the application security architect
- **Does:** Lists the open code-scanning alerts and the watched guards, and writes the report of vulnerable dependencies and image packages by code (`produce_items.py`); puts the items to investigators, the most severe first, until the day's budget is spent (`review.py`); publishes the queue's counts (`publish_status.py`); records the fixes claimed on register items and mails their owners (`fix_claims.py`); mails the architect when leads wait
- **Leaves:** The queue's private state; `status/alert-triage.json`; the dependency report; mail
- **Limits:** The sponsor's: $2 a day, $1 an alert, 40 investigations and 12 minutes a run

### `report-gate`: the report gate (`report-gate`)

A `job`, owned by documenter.

- **When:** Hourly at :15 UTC, as the documenter, whose clone it brings up to date
- **Does:** Checks every new or changed report and register item against the repository: each file, line and commit it cites must exist; a rejection goes back to the author. No model takes part
- **Leaves:** `reports/gate/ledger.md` and `state.json`; mail to the authors

### `daily-brief`: the sponsor's daily brief (`daily-brief`)

A `job`, owned by MC.

- **When:** At 22:00 and 23:00 UTC, as the mission copilot; sends once a day, at 18:00 New York time
- **Does:** Builds the brief from the records, by code: the lead's pick, the recommended actions, new and resolved register items, the backlog of each queue, the gate's verdicts, the spend. No model writes any of it
- **Leaves:** The brief, mailed to the sponsor


## The schedules it runs

Each is a `schedule`, defined by the platform ([entities.md](../entities.md)): it has that object's states, operations and rules. Below is what each has of its own.

### `dev-lead-daily`: the lead's morning (`dev-lead-daily`)

A `schedule`, owned by dev-lead.

- **When:** Weekdays at 06:00 UTC
- **Wakes:** The development lead, to review the order and confirm or change the pick (SF-03)

### `copilot-alignment-review`: the copilot's daily review (`copilot-alignment-review`)

A `schedule`, owned by MC.

- **When:** Daily at 10:00 UTC
- **Wakes:** The mission copilot, to compare the team's work with the mission's objectives (SF-12)

### `docs-check`, `docs-sweep`, `docs-monthly`: the documenter's rounds (`documenter-rounds`)

A `schedule`, owned by documenter.

- **When:** Daily at 05:00 UTC (the new commits); Wednesdays at 06:00 (a sweep); the 4th of each month at 10:00 (coverage)
- **Wakes:** The documenter (SF-08)

### `appsec-weekly`, `appsec-monthly`: the architect's rounds (`appsec-rounds`)

A `schedule`, owned by appsec.

- **When:** Mondays at 07:00 UTC (the weekly summary); the 1st of each month at 08:00 (the register)
- **Wakes:** The application security architect (SF-07)


## Operations

What its actors can ask for. "(planned)" marks one decided and not built yet.

| Id | Intent | Actors | Home | Rules that hold for every actor |
|---|---|---|---|---|
| `finding.verify` | Decide whether a lead is a defect, by reading the code, and open its item or dismiss it | code-reviewer, appsec, documenter, qa-lead | `team-software-factory` | The owner reads the code itself; the investigator's answer is a lead, never the evidence; A lead on a defect the register already holds is a duplicate, not a new item; A security defect goes to appsec, whoever found it; A dismissal is recorded with its reason |
| `report.check` | The report gate: check that what reports and register items cite exists | JOB | `team-software-factory` | Checked by code, hourly; a rejection goes to the author, who corrects or withdraws the statement; One left standing goes to the mission copilot |
| `team.supervise` | Judge how well each reviewer works, and ask for what would improve it | dev-lead | `team-software-factory` | On figures: precision, recall, cost, items open and overdue; each with its evidence; A change to a skill, a prompt or a limit is proposed to the sponsor and the developer, never made |
| `roadmap.keep` | Keep the roadmap: what is built next, for whom, by when, and how it will be checked | product-manager | `team-software-factory` | The agent keeps a working copy that a script checks; the developer puts it in the repository once the sponsor has approved |
| `roadmap.agree` | Decide on the changes the product manager proposes to the roadmap | sponsor | `team-software-factory` | Scope, order, sprints and dates are the sponsor's alone |
| `roadmap.publish` | Make the agreed roadmap the one everybody works from | developer | `team-software-factory` | It passes `roadmap.py check`, and its view is regenerated in the same commit |
| `catalog.propose` | Write down what MAGI is meant to do, or propose to change it | developer | `team-software-factory` | In the same commit as the code it concerns, which says so; a change of intent comes before the code; The reviewers ask for a change by mail or in an item; they do not edit the catalog; What is decided and not built is marked planned; a rule nothing checks says so |
| `catalog.approve` | Accept a catalog as what MAGI is meant to do | sponsor | `team-software-factory` | Per scope, with the date |
| `brief.publish` | Tell the sponsor once a day what changed, what is late and what waits for their decision | JOB | `team-software-factory` | Built by code from the register, the queues and the spend; it says which source it could not read |
| `register.record` | Open an item of work, or move it through its life | appsec, code-reviewer, documenter, qa-lead, dev-lead, MC, JOB | `team-software-factory` | Written only through `items.py`, under a lock, so that writers never interleave; A refused move says which rule refused it; A commit's `Fixes-finding` trailer records the fix and mails the item's owner |
| `deliverable.hand-over` | Give the developer the one item to work on next | dev-lead | `team-software-factory` | The next deliverable in the roadmap's order, unless an item in the expedite lane or a need the lead can justify comes first; One item at a time, written so that the developer can start cold; The developer may challenge it with facts; the lead answers, and the sponsor settles a disagreement |
| `deliverable.submit` (planned) | Say that a deliverable's branch is ready for review | developer | `team-software-factory` | The branch is `work/<item-id>`, from `main`, with its code, tests and documentation, and CI is green; Recorded in the register with the head commit it speaks of |
| `change.review` (planned) | Review a change before it is merged, and approve it or return its defects | code-reviewer, appsec, documenter, product-manager | `team-software-factory` | The code reviewer: every changed piece; appsec: the security-relevant ones; the documenter: the documentation against the code; the product manager: the acceptance check, where it can be shown before the merge; Each defect is a register item linked to the deliverable and the head commit; each approval is recorded for that head; After a return, only the pieces that changed are reviewed again |
| `merge.approve` (planned) | Decide that a reviewed change is merged to `main` | sponsor | `team-software-factory` | On the recommendation of both the lead and the developer; The approval names the head commit, and is recorded; A push to `main` is refused without it, and refused when the register cannot be read; A live incident: the sponsor's override, recorded and named in the commit |
| `deliverable.accept` (planned) | Check a merged deliverable on the dev installation against its acceptance check | product-manager | `team-software-factory` | The deliverable is done only when its check has been performed; The items fixed on the way are confirmed by their owners |
| `sprint.close` (planned) | Close a sprint | sponsor | `team-software-factory` | On the recommendation of the product manager, the lead and the developer, saying what was delivered against the aim, what moved and why |

## Journeys

The goals of its actors, end to end.

### SF-01: Plan the sprints: keep the roadmap true and agreed

**Starts when:** At the agent's own pace, when an issue is opened, a deliverable ends or the sponsor writes

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | product-manager | Learns what users need: the GitHub issues, touchpoints with the sponsor, what the other agents hear | `issue.track`, `message.send` | Each need, with its source and date |
| 2 | product-manager, dev-lead, code-reviewer, appsec, qa-lead, developer, sponsor | Frames each need as an enhancement and consults the technical team on feasibility, options and dependencies; brings the strategic options to the sponsor | `message.send` | Candidate enhancements, with the team's view and the sponsor's decision |
| 3 | product-manager | Reads the new issues and proposes where each belongs: a deliverable, part of one, left to the development lead as a defect, or not planned | `issue.track`, `roadmap.keep` | Each issue, placed or declined with a reason |
| 4 | product-manager | Orders the deliverables in its copy of the roadmap and has the script check it: order, sizes, dates, acceptance checks | `roadmap.keep` | A roadmap that passes its check |
| 5 | product-manager, sponsor | Agrees every change of scope, sprint or date with the sponsor | `message.send`, `roadmap.agree` | The sponsor's decision |
| 6 | developer | Puts the approved roadmap in the repository | `roadmap.publish` | The published roadmap |
| 7 | product-manager, qa-lead, dev-lead | At a milestone or near a sprint's end, judges what was delivered against what was required, on the QA lead's evidence; discusses each gap with the team, then reports the gaps to the sponsor (planned) | `deliverable.accept`, `file.write` | The result of each check |

### SF-02: Close a sprint when its scope is done

**Starts when:** The sprint's deliverables are done, or the product manager proposes to move what is left

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | product-manager, dev-lead, developer | Recommend the closure: what was delivered against the aim, what moved and why | `message.send` | The recommendation |
| 2 | sponsor | Approves it, or says what is missing (planned) | `sprint.close` | The sprint, closed |

### SF-03: Development lead: keep one right item in the developer's hands

**Starts when:** Weekdays at 06:00 UTC (`dev-lead-daily`), and when mail changes the order

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | dev-lead | Reads the register, the roadmap and the mail, and gives each newly verified item its place in the line, with the reason | `register.record` | Every verified item, placed |
| 2 | dev-lead | Decides the one next item, or confirms yesterday's | `deliverable.hand-over`, `file.write` | The pick, its reason and the log of past picks |
| 3 | dev-lead | Tells the developer when it changes, and the sponsor what needs a decision; answers challenges | `message.send` | Mail |
| 4 | dev-lead | Weekly, checks in with the reviewers on what is stuck, and touches base with the sponsor on what matters next | `message.send`, `register.record` | What was agreed, on the items it concerns |

### SF-04: Take a deliverable from pick to done

**Starts when:** The developer has no item in hand

The development life cycle (ADR-0043), from the deliverable's side; its change is SF-05. An expedited register item takes the same steps through a change of its own, which merges first.

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | dev-lead | Picks the next deliverable and hands it over, written so that the developer can start cold | `deliverable.hand-over`, `register.record`, `message.send` | The pick with its reason, and mail to the developer |
| 2 | developer, product-manager, dev-lead, sponsor | Builds it through its change (SF-05); asks the product manager about scope and acceptance, the lead about priority, the sponsor about decisions above them | `message.send` | The change, merged; each decision written down |
| 3 | product-manager, code-reviewer, appsec, documenter | The product manager performs the acceptance check on dev; the owners of the items fixed on the way confirm them (planned) | `deliverable.accept`, `register.record` | The deliverable, done |

### SF-05: Take a change from branch to merge

**Starts when:** A deliverable, or an expedited register item, is handed to the developer

Until the planned steps are built, the developer commits to `main` and the reviewers review it there (SF-06 to SF-08). The expedite change merges first; the deliverable's branch is then rebased, and only its changed pieces are reviewed again.

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | developer | Creates the branch `work/<item-id>` from `main` (planned) |  | The branch |
| 2 | developer | Commits code, tests and documentation to the branch (planned) |  | Commits |
| 3 | developer | Says the branch is ready, with CI green (planned) | `deliverable.submit` | The head commit to review |
| 4 | JOB, code-reviewer, appsec, documenter, product-manager | The `code-queue` and `alert-triage` jobs put the change's pieces to investigators; the reviewers verify what they find and read the rest of the change, each for their part, and answer with the defects they open on it, or none (planned) | `change.review`, `register.record` | Items linked to the deliverable, and each reviewer's answer |
| 5 | dev-lead, developer | Open defects go back to the developer, who fixes them and submits again; only the pieces that changed are reviewed again (planned) | `message.send`, `deliverable.submit` | A new head |
| 6 | dev-lead, developer, sponsor | With no defect open on the branch, the developer asks the sponsor, who approves in conversation (recorded by the governance engine once it exists); the developer merges, which deploys dev, and tells the lead and the reviewers (planned) | `merge.approve` | The merge commit and the mail |

### SF-06: Code reviewer: find the defects in what was changed

**Starts when:** Hourly at :20 UTC, when the `code-queue` job runs; the code reviewer is woken only by its mail, when there is something to read

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | JOB | The `code-queue` job cuts the code changed on `main` since its last run into pieces, briefs each with what the catalog expects of it, and sends changed documentation and workflows to their reviewers | `queue.list-items` | The queue, up to date |
| 2 | JOB, SUB | The same job puts each piece to an investigator in a clean context, highest priority first, until the day's budget is spent; investigates a share of the negatives a second time | `queue.run`, `agent.investigate` | An answer per piece; positives waiting |
| 3 | JOB | The same job publishes the queue's counts, records the fixes that commits claim on register items and mails their owners, and mails the code reviewer what waits | `queue.status`, `register.record`, `message.send` | Mail, with a reminder while a lead waits |
| 4 | code-reviewer | Reads the code behind each positive, oldest first, and judges it | `finding.verify`, `queue.conclude` | A `CR-` item, a lead sent to appsec, or a dismissal with its reason |
| 5 | code-reviewer | Tells the lead at once of a CRITICAL or HIGH defect | `message.send` | Mail to the lead |
| 6 | code-reviewer | Reads each fix claimed on its items, and confirms or reopens it | `register.record` | The item, done or placed again |
| 7 | code-reviewer | Looks at what the pipeline failed on, and pins or holds pieces with a reason | `queue.status`, `queue.steer` | Pins and holds; a message when the pipeline needs repair |
| 8 | code-reviewer | Once a month, goes through its open items and closes what no longer holds | `register.record` | A register without stale items |

### SF-07: Application security architect: keep known weaknesses few and true

**Starts when:** Hourly at :00 UTC, when the `alert-triage` job runs; Mondays at 07:00 for the summary and the 1st of the month for the register (`appsec-weekly`, `appsec-monthly`)

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | JOB | The `alert-triage` job lists the open code-scanning alerts and the watched guards, and writes the report of vulnerable dependencies and image packages by code | `security.read-alerts`, `queue.list-items` | The queue, up to date; the dependency report |
| 2 | JOB, SUB | The same job puts each item to an investigator, the most severe first, until the day's budget is spent: can it be exploited here, through which path? | `queue.run`, `agent.investigate` | An answer per alert; positives waiting |
| 3 | JOB | The same job publishes the queue's counts, records the fixes claimed on register items and mails their owners, and mails the architect what waits | `queue.status`, `register.record`, `message.send` | Mail, when there is work |
| 4 | appsec | Reads the code behind each positive, and the leads the code reviewer and the changed workflows bring | `finding.verify`, `queue.conclude` | An `MD-` item with its severity, or a dismissal with its reason |
| 5 | appsec | Tells the lead and the sponsor at once of a CRITICAL or HIGH weakness, without publishing it | `message.send` | Mail; nothing in public places |
| 6 | appsec | Reads each fix claimed on its items, and confirms or reopens it | `register.record` | The item, done or placed again |
| 7 | appsec | Weekly, reports the state of security: open and overdue items, the queue's backlog, what changed | `queue.status`, `kpi.record`, `file.write`, `message.send` | The weekly summary and its KPIs |
| 8 | appsec | Monthly, reviews its items against the code and the official findings | `register.record` | A register without stale items |

### SF-08: Documenter: keep the documentation true to the code

**Starts when:** Daily at 05:00 UTC for the new commits (`docs-check`); Wednesdays at 06:00 for a sweep (`docs-sweep`); the 4th of the month for coverage (`docs-monthly`)

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | JOB, SUB | A job for the `commit-queue` puts each new commit to an investigator: which statements did it make wrong? (planned) | `queue.list-items`, `queue.run`, `agent.investigate` | An answer per commit; positives waiting |
| 2 | documenter | Daily, reads the commits since its cursor, finds the statements they touch, and compares each with the code | `finding.verify`, `file.write` | A report with the exact edits; the cursor, moved |
| 3 | documenter | Opens an item for each statement that is wrong | `register.record` | `DC-` items |
| 4 | documenter | Weekly, checks part of the standing documentation against the code, whatever changed | `finding.verify`, `file.write` | The sweep's report |
| 5 | documenter | Monthly, looks for what the code does and no document says | `file.write` | The coverage report |
| 6 | documenter | Reads each fix claimed on its items, and confirms or reopens it | `register.record` | The item, done or placed again |

### SF-09: QA lead: check that the journeys work and that tests would catch a break

**Starts when:** Weekly for a journey; monthly for the tests (no schedule today)

Paused: the agent has no schedule today, and works only when it is asked.

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | qa-lead | Weekly, walks one journey of the catalog through the code and its tests: does each step do what it should? | `finding.verify`, `file.write` | The journey's review; `QA-` items |
| 2 | qa-lead | Writes the scenarios a person or a test can follow to accept a deliverable | `file.write` | Acceptance scenarios |
| 3 | qa-lead | Monthly, compares where bugs are found with where tests are, and says which layer should have caught them | `file.write`, `message.send` | Where to add tests |
| 4 | qa-lead | Reads each fix claimed on its items, and confirms or reopens it | `register.record` | The item, done or placed again |

### SF-10: Follow a finding from lead to confirmed fix

**Starts when:** A queue, a reviewer's own reading, or anyone in the mission raises a suspicion

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | code-reviewer, appsec, documenter, qa-lead | Its owner reads the code: an item, a duplicate, or dismissed | `finding.verify`, `register.record` | The item `verified`; its deadline runs |
| 2 | dev-lead | Gives it its place in the line, with the reason: in the expedite lane, with a deliverable, or later | `register.record` | `placed`, with the reason |
| 3 | dev-lead | Hands it to the developer | `deliverable.hand-over`, `register.record` | `in progress` |
| 4 | developer | Reads the code; fixes it, or challenges it with facts | `message.send` | A commit with `Fixes-finding: <id>`, or the challenge |
| 5 | JOB | Within the hour, the `code-queue` or `alert-triage` job reads the trailer, records the claimed fix and mails the owner | `register.record`, `message.send` | `fixed` |
| 6 | code-reviewer, appsec, documenter, qa-lead | Its owner reads the fix: confirms it, or reopens it with what is missing | `register.record` | `done`, or `placed` again |
| 7 | sponsor | Alone may move a deadline or accept the risk for a stated period | `register.record` | The decision, on the item |

### SF-11: Development lead: know how good the reviews are, and react when they get worse

**Starts when:** Monthly, and when a defect is found that a review had cleared

How A-12 is carried out here: the development lead, not each queue's owner, is responsible for the figures, so that no reviewer grades itself.

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | JOB | A job puts known defects through the queues and computes each queue's precision and recall (planned) | `queue.test-recall`, `queue.status` | Both figures for each queue, dated |
| 2 | dev-lead | Compares them with the sponsor's thresholds; reads the misses and the dismissals behind a fall (planned) | `team.supervise` | The cause, with examples |
| 3 | dev-lead | Reviews each reviewer's month: what it found, what it dismissed, what it cost, what is overdue | `team.supervise`, `spend.report`, `file.write` | The monthly supervision note |
| 4 | dev-lead | Asks the developer for a change to a question, a producer or a skill, and the sponsor for a change to a limit or a model | `message.send` | The proposal with its evidence |
| 5 | sponsor | Decides the limits, the thresholds and the models (planned) | `queue.set-limits` | New limits |

### SF-12: Keep the sponsor informed, with claims that hold

**Starts when:** Hourly at :15 UTC for the `report-gate` job; daily at 10:00 UTC for the copilot (`copilot-alignment-review`); at 18:00 New York time for the `daily-brief` job

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | JOB | The `report-gate` job checks every new or changed report and register item: each file, line and commit it cites must exist; it sends back what does not | `report.check`, `message.send` | Rejections, to their authors |
| 2 | MC | Takes up the rejections and the failed jobs nobody has dealt with | `message.send`, `job.control` | The failure, repaired or reported to the sponsor |
| 3 | JOB | The `daily-brief` job builds the brief from the records, by code, and mails it | `brief.publish` | Overdue items first, decisions waiting, what changed, what it cost |
| 4 | MC | Daily, compares the team's work with the mission's objectives | `objectives.progress`, `message.send` | Corrections to the agents; what the sponsor should know |
| 5 | sponsor | Reads the brief, and decides what waits | `message.send` | Decisions, as mail or in conversation |

### SF-13: Change what MAGI is meant to do, and find where it does something else

**Starts when:** A decision of the sponsor changes the intent, or the code and the catalog disagree

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | sponsor, developer, product-manager | Agree what should be true, and write down the decision between alternatives (an ADR) | `message.send` | The decision |
| 2 | developer | Proposes the entries: objects and their states, operations, journeys, rules; regenerates the pages | `catalog.propose` | A page, marked draft when it is new or rewritten |
| 3 | sponsor | Reads the page and approves it, or says what is wrong or missing | `catalog.approve` | The approval, with its date |
| 4 | product-manager | Gives each difference between the catalog and the code a deliverable | `roadmap.keep` | The gap, in the roadmap |
| 5 | JOB, code-reviewer | The `code-queue` job briefs every changed piece of code with the entries that concern it; the code reviewer verifies what its investigators find | `queue.run`, `finding.verify` | A `CR-` item where the code does something else |

### SF-14: Steer the documentation to what its readers need

**Starts when:** A reader could not find what they needed, the documenter finds a document that fails its reader, or the product manager reviews the documentation map

Three audiences: users (drawn in, and succeeding at a first mission), application support (keeping an installation running, answering operators), developers.

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | product-manager | Keeps the documentation map: for each audience, what exists, what is missing, what is planned; reviews it with the sponsor | `file.write`, `message.send` | The map, `product/documentation-map.md` |
| 2 | product-manager, sponsor | Places a documentation need in the roadmap as a deliverable, with an acceptance check written from the reader's side | `roadmap.keep`, `roadmap.agree` | The deliverable, in its place |
| 3 | documenter | Drafts it for its reader, true to the code, as ready-to-apply text | `file.write` | The draft, `reports/docs/drafts/<deliverable>.md` |
| 4 | product-manager | Judges whether the draft serves its reader; asks for changes, or hands it on | `deliverable.accept`, `message.send` | The judgement |
| 5 | developer | Applies it to the repository, as the deliverable's change (SF-04, SF-05) |  | The document, published |


## Rules that always hold

What must be true at every moment, whoever acts.

- `factory.every-defect-blocks`: No change is merged while a defect found in it is open, whatever its kind: debt, a missing test and poor quality as much as a wrong result. A disputed defect is judged by its reviewer, then by the sponsor; withdrawn defects are counted. *(not yet enforced; decided in ADR-0043)*
- `factory.every-reviewer-answers`: A change is reviewed only when every reviewer whose part it touches has answered at its head: the code reviewer for its code, appsec for its security-relevant changes, the documenter for its documentation, the product manager for the deliverable's acceptance where it can be shown before the merge. The development lead checks that each has answered before recommending the merge. *(enforced by review, a test; decided in ADR-0043)*
- `factory.review-states-coverage`: A reviewer's answer on a change says what it reviewed and what it did not, and why (deferred for budget, set aside, outside its part); "no open defect" speaks only for what was reviewed, and a part left unreviewed keeps the change from being reviewed until it is covered or the sponsor accepts the gap. *(enforced by review; decided in ADR-0043)*
- `factory.reviewer-approves`: The code reviewer approves the review of a change; no verdict on a change is computed by code alone. *(not yet enforced; decided in ADR-0043)*
- `factory.sponsor-approves-merge`: Nothing reaches `main` without the sponsor's approval of that exact head, or the sponsor's recorded override in a live incident. *(not yet enforced; decided in ADR-0043)*
- `factory.two-branches`: At most two branches are open: the deliverable's, and one for an expedited item. *(not yet enforced; decided in ADR-0043)*
- `factory.expedite-by-rule`: An item takes the expedite lane only when it is a verified CRITICAL or HIGH security finding, money leaking or a spend limit broken, or a live incident; the lead reports every use. *(enforced by review; decided in ADR-0043)*
- `factory.sponsor-decides-scope`: A change of a deliverable's scope, sprint or date is a change of the roadmap, and only the sponsor approves one. *(enforced by review; decided in ADR-0043)*
- `factory.sprint-ends-on-scope`: A sprint ends when its scope is done, not on a date, and only the sponsor closes it. *(enforced by review; decided in ADR-0043)*
- `factory.reviews-measured`: Each review queue's precision and recall are measured at least monthly by someone other than its owner; the development lead acts when one crosses the threshold the sponsor set. *(not yet enforced)*

## Component

Where its operations have their home.

- `team-software-factory`: What the mission Software Factory adds to the platform: its skills with their scripts, its team files and its catalog. Root `config/teams/software-factory`.
