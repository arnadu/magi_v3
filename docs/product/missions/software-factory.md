<!-- Generated from config/teams/software-factory/baseline.yaml by `npm run docs:baseline`. Edit the catalog, not this file. -->

# Software Factory

**Draft since 2026-12-12, awaiting the product owner's approval.** Reviews and steers the development of MAGI: its reviewers verify defects, its lead orders the work, the developer builds it, and the sponsor decides what is merged. The reasoning is in ADR-0043 and docs/plans/review-before-merge.md. Scope `mission:software-factory`: what this mission is meant to do, beyond what the platform does ([README](../README.md)). Ids not defined here are the platform's or a platform skill's.

## Actors

Who takes part: the mission's own, then the platform's. The platform's are defined in [actors.md](../actors.md).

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
| `MC` | Mission copilot: an agent with privileged access that supervises one mission from inside it | Configuration, objectives, schedules and spend cap of its own mission, within the ceiling; reports each change to the operator; receives the reports and alerts about its mission | Mission-copilot tools on the mission machine, on top of every agent tool; the control plane's mission-copilot routes |
| `AG` | Agent: a team member of a mission | Its own work: files, messages, tasks, schedules and jobs it authors | Agent tools; files it writes in `shared/` (schedules, jobs) |
| `SUB` | Sub-agent: a model loop an agent's tool starts (the Research loop, CreateImage's image agent) | Acts with the calling agent's identity and budget, through a narrower set of tools; the agent sees only its answer | The tools its loop is given: Research's SearchWeb, FetchUrl, BrowseWeb and Bash; the image agent's own tools |
| `JOB` | Background job: a script an agent submitted, running as that agent | What its author could do, through scoped tools | The Tool API on the mission machine |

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
| `review.changed-code` | The code queue: ask whether each piece of code changed on `main` holds a defect. Started by `queue.run` | JOB | `team-software-factory` | Owner: the code reviewer. Items: the changed code, cut into pieces small enough for one investigation; a piece leaves the list 14 days after its last change; Changed documentation goes to the documenter and changed workflows to appsec, not into the queue; Each piece is briefed with what must hold there: the catalog's entries for its component, and the open alerts on it; The sponsor sets the limits |
| `review.alerts` | Alert triage: ask whether each open code-scanning alert, and each watched guard, is a real weakness. Started by `queue.run` | JOB | `team-software-factory` | Owner: appsec. Items: the open alerts and the watched guards, the most severe first; an alert GitHub closes leaves the list; Vulnerable dependencies and image packages are reported by code, without an investigation; The sponsor sets the limits |
| `review.commits` (planned) | The documentation queue: ask which statements of the documentation a commit made wrong. Started by `queue.run` | JOB | `team-software-factory` | Owner: the documenter. Items: the commits to `main` since its cursor; The sponsor sets the limits |
| `finding.verify` | Decide whether a lead is a defect, by reading the code, and open its item or dismiss it | code-reviewer, appsec, documenter, qa-lead | `team-software-factory` | The owner reads the code itself; the investigator's answer is a lead, never the evidence; A lead on a defect the register already holds is a duplicate, not a new item; A security defect goes to appsec, whoever found it; A dismissal is recorded with its reason |
| `report.check` | The report gate: check that what reports and register items cite exists | JOB | `team-software-factory` | Checked by code, hourly; a rejection goes to the author, who corrects or withdraws the statement; One left standing goes to the mission copilot |
| `team.supervise` | Judge how well each reviewer works, and ask for what would improve it | dev-lead | `team-software-factory` | On figures: precision, recall, cost, items open and overdue; each with its evidence; A change to a skill, a prompt or a limit is proposed to the sponsor and the developer, never made |
| `roadmap.keep` | Keep the roadmap: what is built next, for whom, by when, and how it will be checked | product-manager | `team-software-factory` | The agent keeps a working copy that a script checks; the developer puts it in the repository once the sponsor has approved |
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

### SF-01: Take a deliverable from pick to done

**Starts when:** The developer has no item in hand

The development life cycle (ADR-0043). An expedited item takes the same steps on its own branch and merges first; the deliverable's branch is then rebased. Until the planned steps are built, the developer commits to `main` and the reviewers review it there (SF-03 to SF-05).

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | dev-lead | Picks the next deliverable and hands it over, written so that the developer can start cold | `deliverable.hand-over`, `register.record`, `message.send` | The pick with its reason, and mail to the developer |
| 2 | developer | Creates the branch `work/<item-id>` from `main` (planned) |  | The branch |
| 3 | developer, product-manager, dev-lead, sponsor | Builds code, tests and documentation; asks the product manager about scope and acceptance, the lead about priority, the sponsor about decisions above them | `message.send` | Commits; each decision written down |
| 4 | developer | Says the branch is ready, with CI green (planned) | `deliverable.submit` | The head commit to review |
| 5 | code-reviewer, appsec, documenter, product-manager | Review the change, each for their part, and approve it or open its defects (planned) | `change.review`, `register.record` | An approval of that head, or linked items |
| 6 | dev-lead, developer | Open defects go back to the developer, who fixes them and submits again; only the pieces that changed are reviewed again (planned) | `message.send`, `deliverable.submit` | A new head |
| 7 | dev-lead, developer, sponsor | The lead and the developer recommend the merge; the sponsor approves; the developer merges, which deploys dev (planned) | `merge.approve` | The approval and the merge commit |
| 8 | product-manager, code-reviewer, appsec, documenter | The product manager performs the acceptance check on dev; the owners of the items fixed on the way confirm them (planned) | `deliverable.accept`, `register.record` | The deliverable, done |

### SF-02: Close a sprint when its scope is done

**Starts when:** The sprint's deliverables are done, or the product manager proposes to move what is left

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | product-manager, dev-lead, developer | Recommend the closure: what was delivered against the aim, what moved and why | `message.send` | The recommendation |
| 2 | sponsor | Approves it, or says what is missing (planned) | `sprint.close` | The sprint, closed |

### SF-03: Code reviewer: find the defects in what was changed

**Starts when:** Hourly, when the code queue's job runs; the agent is woken only when there is something to read

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | JOB | Cuts the code changed on `main` into pieces, briefs each, and sends changed documentation and workflows to their reviewers | `review.changed-code`, `queue.list-items` | The queue, up to date |
| 2 | JOB, SUB | Puts each piece to an investigator in a clean context, in order, until a budget runs out; investigates a share of the negatives a second time | `queue.run`, `agent.investigate` | An answer per piece; positives waiting |
| 3 | JOB | Publishes the queue's state, records the fixes that commits claim, and mails the reviewer what waits | `queue.status`, `register.record`, `message.send` | Mail, with a reminder while a lead waits |
| 4 | code-reviewer | Reads the code behind each positive, oldest first, and judges it | `finding.verify`, `queue.conclude` | A `CR-` item, a lead sent to appsec, or a dismissal with its reason |
| 5 | code-reviewer | Tells the lead at once of a CRITICAL or HIGH defect | `message.send` | Mail to the lead |
| 6 | code-reviewer | Reads each fix claimed on its items, and confirms or reopens it | `register.record` | The item, done or placed again |
| 7 | code-reviewer | Looks at what the pipeline failed on, and pins or holds pieces with a reason | `queue.status`, `queue.steer` | Pins and holds; a message when the pipeline needs repair |
| 8 | code-reviewer | Once a month, goes through its open items and closes what no longer holds | `register.record` | A register without stale items |

### SF-04: Application security architect: keep known weaknesses few and true

**Starts when:** Hourly, when alert triage runs; weekly for the summary; monthly for the register

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | JOB | Lists the open alerts and the watched guards, and writes the report of vulnerable dependencies and image packages | `review.alerts`, `security.read-alerts`, `queue.list-items` | The queue, up to date; the dependency report |
| 2 | JOB, SUB | Puts each to an investigator: can it be exploited here, through which path? | `queue.run`, `agent.investigate` | An answer per alert; positives waiting |
| 3 | appsec | Reads the code behind each positive, and the leads the code reviewer and the changed workflows bring | `finding.verify`, `queue.conclude` | An `MD-` item with its severity, or a dismissal with its reason |
| 4 | appsec | Tells the lead and the sponsor at once of a CRITICAL or HIGH weakness, without publishing it | `message.send` | Mail; nothing in public places |
| 5 | appsec | Reads each fix claimed on its items, and confirms or reopens it | `register.record` | The item, done or placed again |
| 6 | appsec | Weekly, reports the state of security: open and overdue items, the queue's backlog, what changed | `queue.status`, `kpi.record`, `file.write`, `message.send` | The weekly summary and its KPIs |
| 7 | appsec | Monthly, reviews its items against the code and the official findings | `register.record` | A register without stale items |

### SF-05: Documenter: keep the documentation true to the code

**Starts when:** Daily for the new commits; weekly for a sweep; monthly for coverage

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | JOB, SUB | Puts each new commit to an investigator: which statements did it make wrong? (planned) | `review.commits`, `queue.run`, `agent.investigate` | An answer per commit; positives waiting |
| 2 | documenter | Daily, reads the commits since its cursor, finds the statements they touch, and compares each with the code | `finding.verify`, `file.write` | A report with the exact edits; the cursor, moved |
| 3 | documenter | Opens an item for each statement that is wrong | `register.record` | `DC-` items |
| 4 | documenter | Weekly, checks part of the standing documentation against the code, whatever changed | `finding.verify`, `file.write` | The sweep's report |
| 5 | documenter | Monthly, looks for what the code does and no document says | `file.write` | The coverage report |
| 6 | documenter | Reads each fix claimed on its items, and confirms or reopens it | `register.record` | The item, done or placed again |

### SF-06: QA lead: check that the journeys work and that tests would catch a break

**Starts when:** Weekly for a journey; monthly for the tests

Paused: the agent has no schedule today, and works only when it is asked.

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | qa-lead | Weekly, walks one journey of the catalog through the code and its tests: does each step do what it should? | `finding.verify`, `file.write` | The journey's review; `QA-` items |
| 2 | qa-lead | Writes the scenarios a person or a test can follow to accept a deliverable | `file.write` | Acceptance scenarios |
| 3 | qa-lead | Monthly, compares where bugs are found with where tests are, and says which layer should have caught them | `file.write`, `message.send` | Where to add tests |
| 4 | qa-lead | Reads each fix claimed on its items, and confirms or reopens it | `register.record` | The item, done or placed again |

### SF-07: Development lead: keep one right item in the developer's hands

**Starts when:** Each weekday morning, and when mail changes the order

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | dev-lead | Reads the register, the roadmap and the mail, and places each newly verified item: when it is worked and why | `register.record` | Every verified item, placed |
| 2 | dev-lead | Decides the one next item, or confirms yesterday's | `deliverable.hand-over`, `file.write` | The pick, its reason and the log of past picks |
| 3 | dev-lead | Tells the developer when it changes, and the sponsor what needs a decision; answers challenges | `message.send` | Mail |
| 4 | dev-lead | Weekly, checks in with the reviewers on what is stuck, and touches base with the sponsor on what matters next | `message.send`, `register.record` | What was agreed, on the items it concerns |

### SF-08: Development lead: know how good the reviews are, and react when they get worse

**Starts when:** Monthly, and when a defect is found that a review had cleared

How A-12 is carried out here: the development lead, not each queue's owner, is responsible for the figures, so that no reviewer grades itself.

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | JOB | Puts known defects through the queues and computes each queue's precision and recall (planned) | `queue.test-recall`, `queue.status` | Both figures for each queue, dated |
| 2 | dev-lead | Compares them with the sponsor's thresholds; reads the misses and the dismissals behind a fall (planned) | `team.supervise` | The cause, with examples |
| 3 | dev-lead | Reviews each reviewer's month: what it found, what it dismissed, what it cost, what is overdue | `team.supervise`, `spend.report`, `file.write` | The monthly supervision note |
| 4 | dev-lead | Asks the developer for a change to a question, a producer or a skill, and the sponsor for a change to a limit or a model | `message.send` | The proposal with its evidence |
| 5 | sponsor | Decides the limits, the thresholds and the models (planned) | `queue.set-limits` | New limits |

### SF-09: Product manager: keep the roadmap true and agreed

**Starts when:** At the agent's own pace, when an issue is opened, a deliverable ends or the sponsor writes

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | product-manager | Reads the new issues and proposes where each belongs: a deliverable, part of one, or not planned | `issue.track`, `roadmap.keep` | Each issue, placed or declined with a reason |
| 2 | product-manager | Updates its copy of the roadmap and has the script check it: order, sizes, dates, acceptance checks | `roadmap.keep` | A roadmap that passes its check |
| 3 | product-manager, sponsor | Agrees every change of scope, sprint or date with the sponsor | `message.send` | The sponsor's decision |
| 4 | developer | Puts the approved roadmap in the repository |  | The published roadmap |
| 5 | product-manager | Checks finished deliverables against their acceptance check, and the flagship journeys against what users need (planned) | `deliverable.accept`, `file.write` | The result of each check |

### SF-10: Follow a finding from lead to confirmed fix

**Starts when:** A queue, a reviewer's own reading, or anyone in the mission raises a suspicion

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | code-reviewer, appsec, documenter, qa-lead | Its owner reads the code: an item, a duplicate, or dismissed | `finding.verify`, `register.record` | The item `verified`; its deadline runs |
| 2 | dev-lead | Decides when it is worked: in the expedite lane, with a deliverable, or later | `register.record` | `placed`, with the reason |
| 3 | dev-lead | Hands it to the developer | `deliverable.hand-over`, `register.record` | `in progress` |
| 4 | developer | Reads the code; fixes it, or challenges it with facts | `message.send` | A commit with `Fixes-finding: <id>`, or the challenge |
| 5 | JOB | Records the claimed fix and mails the owner | `register.record`, `message.send` | `fixed` |
| 6 | code-reviewer, appsec, documenter, qa-lead | Its owner reads the fix: confirms it, or reopens it with what is missing | `register.record` | `done`, or `placed` again |
| 7 | sponsor | Alone may move a deadline or accept the risk for a stated period | `register.record` | The decision, on the item |

### SF-11: Keep the sponsor informed, with claims that hold

**Starts when:** Daily; hourly for the report gate

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | JOB | Checks what the reports and the register cite, and sends back what does not exist | `report.check`, `message.send` | Rejections, to their authors |
| 2 | MC | Takes up the rejections and the failed jobs nobody has dealt with | `message.send`, `job.control` | The failure, repaired or reported to the sponsor |
| 3 | JOB | Builds the daily brief | `brief.publish` | Overdue items first, decisions waiting, what changed, what it cost |
| 4 | MC | Daily, compares the team's work with the mission's objectives | `objectives.progress`, `message.send` | Corrections to the agents; what the sponsor should know |
| 5 | sponsor | Reads the brief, and decides what waits | `message.send` | Decisions, as mail or in conversation |


## Rules that always hold

What must be true at every moment, whoever acts.

- `factory.every-defect-blocks`: No change is merged while a defect found in it is open, whatever its kind: debt, a missing test and poor quality as much as a wrong result. A disputed defect is judged by its reviewer, then by the sponsor; withdrawn defects are counted. *(not yet enforced; decided in ADR-0043)*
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
