<!-- Generated from config/teams/software-factory/baseline.yaml by `npm run docs:baseline`. Edit the catalog, not this file. -->

# Software Factory

**Draft since 2026-12-12, awaiting the product owner's approval.** Reviews and steers the development of MAGI: its reviewers verify defects, its lead orders the work, the developer builds it, and the sponsor decides what is merged. The reasoning is in ADR-0043 and docs/plans/review-before-merge.md. Scope `mission:software-factory`: what this mission is meant to do, beyond what the platform does ([README](../README.md)). Ids not defined here are the platform's or a platform skill's.

## Actors

Who takes part, beside the platform's actors ([actors.md](../actors.md)).

| Id | Actor | Authority | Reaches MAGI through |
|---|---|---|---|
| `sponsor` | The sponsor, owner of the mission and of MAGI | Decides scope, dates and the order of the roadmap; approves every merge, every sprint closure and every change to the catalog; alone accepts a risk or moves a deadline | The cockpit, as the platform's operator (`OP`); conversation with the developer |
| `developer` | The developer: the coding assistant that builds MAGI, outside the mission | Builds the item the lead hands over; challenges an item with facts; recommends a merge with the lead; merges once the sponsor has approved | Mail to and from the address `developer`; commits to the repository |
| `dev-lead` | Development lead | Places every verified item, picks the developer's next one, uses the expedite lane under its rule; recommends a merge; supervises the reviewers | Agent tools; `items.py` |
| `product-manager` | Product manager | Keeps the roadmap and its order with the sponsor; answers questions of scope and acceptance; checks a deliverable against its acceptance check | Agent tools; `roadmap.py` |
| `code-reviewer` | Code reviewer | Verifies leads about the code and owns their items (`CR-`); approves the review of a change; judges a disputed defect | Agent tools; `items.py`; the code queue |
| `appsec` | Application security architect | Verifies security leads and owns their items (`MD-`); reviews the security-relevant part of a change | Agent tools; `items.py`; alert triage |
| `documenter` | Documenter | Verifies that the documentation agrees with the code and owns its items (`DC-`) | Agent tools; `items.py` |
| `qa-lead` | QA lead | Verifies that the journeys work as intended and owns its items (`QA-`) | Agent tools; `items.py` |

## Register item (one piece of work) (`register-item`)

Stored in: `reports/register/events.jsonl` in the mission's shared folder, one event per change, written through `items.py`; the state is the replay of the item's events.

| State | Meaning |
|---|---|
| `verified` | Its owner has confirmed it by reading the code; its deadline runs from here |
| `placed` | The lead has decided when it is worked, with the reason |
| `in progress` | Handed to the developer |
| `fixed` | A commit claims to fix it; not yet confirmed |
| `done` | Its owner has read the fix and confirmed it |
| `closed` | Left the list without a fix, for one of the allowed reasons |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | open | `verified` | appsec, code-reviewer, documenter, qa-lead, MC | Of the owners, only the item's. Needs: kind, title, owner, area, severity |
| `verified` | place | `placed` | dev-lead, MC | Needs: note |
| `placed` | place | `placed` | dev-lead, MC | Needs: note |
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
- `register-item.none-ignored`: No finding is ignored. An item leaves the list only when its fix is confirmed, or closed as a mistake, no longer a finding, a duplicate, withdrawn, or a risk the sponsor accepts for a stated period, the last naming the sponsor's decision. "Not worth fixing" is not a reason. *(enforced by a test; decided in ADR-0043)*
- `register-item.owner-confirms`: A fix is a claim until the item's owner has read it and confirmed it; whoever made the fix does not end the item. *(enforced by a test; decided in ADR-0043)*
- `register-item.deadline`: A finding's severity is a deadline from the day it was verified: CRITICAL 7 days, HIGH 30, MEDIUM 90, LOW 180. Only the sponsor moves one; an item past its deadline heads the daily brief. *(enforced by a test; decided in ADR-0043)*

The transitions of `register-item` are read from [config/teams/software-factory/skills/findings-register/scripts/register-policy.json](../../../config/teams/software-factory/skills/findings-register/scripts/register-policy.json), the policy the code enforces.

## Operations

What its actors can ask for. "(planned)" marks one decided and not built yet.

| Id | Intent | Actors | Home | Rules that hold for every actor |
|---|---|---|---|---|
| `register.record` | Open an item of work, or move it through its life | appsec, code-reviewer, documenter, qa-lead, dev-lead, MC | `team-software-factory` | Written only through `items.py`, under a lock, so that writers never interleave; A refused move says which rule refused it; A commit's `Fixes-finding` trailer records the fix and mails the item's owner |
| `deliverable.hand-over` | Give the developer the one item to work on next | dev-lead | `team-software-factory` | The next deliverable in the roadmap's order, unless an item in the expedite lane or a need the lead can justify comes first; One item at a time, written so that the developer can start cold; The developer may challenge it with facts; the lead answers, and the sponsor settles a disagreement |
| `deliverable.submit` (planned) | Say that a deliverable's branch is ready for review | developer | `team-software-factory` | The branch is `work/<item-id>`, from `main`, with its code, tests and documentation, and CI is green; Recorded in the register with the head commit it speaks of |
| `change.review` (planned) | Review a change before it is merged, and approve it or return its defects | code-reviewer, appsec, documenter, product-manager | `team-software-factory` | The code reviewer: every changed piece; appsec: the security-relevant ones; the documenter: the documentation against the code; the product manager: the acceptance check, where it can be shown before the merge; Each defect is a register item linked to the deliverable and the head commit; each approval is recorded for that head; After a return, only the pieces that changed are reviewed again |
| `merge.approve` (planned) | Decide that a reviewed change is merged to `main` | sponsor | `team-software-factory` | On the recommendation of both the lead and the developer; The approval names the head commit, and is recorded; A push to `main` is refused without it, and refused when the register cannot be read; A live incident: the sponsor's override, recorded and named in the commit |
| `deliverable.accept` (planned) | Check a merged deliverable on the dev installation against its acceptance check | product-manager | `team-software-factory` | The deliverable is done only when its check has been performed; The items fixed on the way are confirmed by their owners |
| `sprint.close` (planned) | Close a sprint | sponsor | `team-software-factory` | On the recommendation of the product manager, the lead and the developer, saying what was delivered against the aim, what moved and why |

## Journeys

The goals of its actors, end to end.

| Id | Journey | Actors | Operations | Note |
|---|---|---|---|---|
| SF-01 | Take a deliverable from pick to done | dev-lead, developer, product-manager, code-reviewer, appsec, documenter, sponsor | `deliverable.hand-over`, `message.send`, `deliverable.submit`, `change.review`, `register.record`, `merge.approve`, `deliverable.accept` | The development life cycle (ADR-0043). 1 Start: the lead hands it over. 2 Branch. 3 Build: the developer asks the product manager about scope, the lead about priority, the sponsor about decisions above them. 4 Ready. 5 Verify. 6 Return: open defects go back to the developer, then 4 again. 7 Merge: recommended, approved, merged. 8 Done: accepted on dev. An expedited item takes the same steps on its own branch and merges first; the deliverable's branch is then rebased |
| SF-02 | Close a sprint when its scope is done | product-manager, dev-lead, developer, sponsor | `message.send`, `sprint.close` |  |

## Rules that always hold

What must be true at every moment, whoever acts.

- `factory.every-defect-blocks`: No change is merged while a defect found in it is open, whatever its kind: debt, a missing test and poor quality as much as a wrong result. A disputed defect is judged by its reviewer, then by the sponsor; withdrawn defects are counted. *(not yet enforced; decided in ADR-0043)*
- `factory.reviewer-approves`: The code reviewer approves the review of a change; no verdict on a change is computed by code alone. *(not yet enforced; decided in ADR-0043)*
- `factory.sponsor-approves-merge`: Nothing reaches `main` without the sponsor's approval of that exact head, or the sponsor's recorded override in a live incident. *(not yet enforced; decided in ADR-0043)*
- `factory.two-branches`: At most two branches are open: the deliverable's, and one for an expedited item. *(not yet enforced; decided in ADR-0043)*
- `factory.expedite-by-rule`: An item takes the expedite lane only when it is a verified CRITICAL or HIGH security finding, money leaking or a spend limit broken, or a live incident; the lead reports every use. *(enforced by review; decided in ADR-0043)*
- `factory.sponsor-decides-scope`: A change of a deliverable's scope, sprint or date is a change of the roadmap, and only the sponsor approves one. *(enforced by review; decided in ADR-0043)*
- `factory.sprint-ends-on-scope`: A sprint ends when its scope is done, not on a date, and only the sponsor closes it. *(enforced by review; decided in ADR-0043)*

## Component

Where its operations have their home.

- `team-software-factory`: What the mission Software Factory adds to the platform: its skills with their scripts, its team files and its catalog. Root `config/teams/software-factory`.
