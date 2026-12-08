# Software Factory: one register of work, one ordered list

**Status:** design agreed in principle with the sponsor on 2026-12-07; nothing is built. Roadmap
deliverable `one-backlog` (sprint 30), after `review-before-merge`.
**Relates to:** [software-factory-requirements.md](software-factory-requirements.md) (the roles),
[docs/software-factory.md](../software-factory.md) (the automation register), ADR-0038 (tasks as
work orders), `docs/roadmap.json`, the governance deliverables of sprint 31.

## Why

Walking the development lead's procedure on real data (2026-12-07) showed that the factory keeps
about a dozen kinds of record, each added for one need, with its own format, writer and script:

- a lead (a mail), then a register entry under three prefixes (MD-, CR-, DC-), sometimes also an
  official finding in `docs/security/findings.md` under a second id (MD-002 is F-026);
- dismissals in one `dismissed-<agent>.md` per reviewer, and gate verdicts in a ledger;
- fix claims as mails, then a status change in the entry;
- GitHub issues, plus a table in the roadmap saying where each one belongs;
- deliverables in the roadmap, with a `findings` field citing two ids in all;
- the pick in `next.md`, its log and the touch-base notes;
- the daily brief's own grouping of findings, and `backlog.py`'s own list.

The register and the roadmap did not refer to each other, and two roles ordered the work: the
product manager the deliverables, the lead whatever it put ahead of them. The lead would have
reconciled two lists by hand on every wake-up, and the brief called MD-002 "act now" although the
sponsor had scheduled the same work (F-026) in sprint 31.

Most of these records are one thing at different stages: **a piece of work moving through a life
cycle.** It is recorded once, in one ordered list with one owner of the order.

## Practice it follows

- **One system of record with a defined workflow**, transitions recorded with who made them.
- **One owner of the order** (Scrum's product owner, SAFe's backlog): the product manager, agreed
  with the sponsor. Others advise.
- **An expedite lane with a written rule** (Kanban's classes of service) for what cannot wait.
- **Separation of duties:** the developer fixes, the item's owner verifies, code checks evidence;
  every change is reviewed before it reaches main (deliverable `review-before-merge`).
- **Accountable risk acceptance with an expiry**, and **time limits by severity** with ageing
  shown (vulnerability-management practice).
- **Work in progress limited to one**, and **traceability** from finding to commit to verification
  and from deliverable to a mission's journey.
- **Flow measures** from the items' histories: time to fix, ageing, reopen rate, findings that
  escaped review.

## The records

| Record | Holds | Owner |
|---|---|---|
| **The register** (`reports/register/events.jsonl`, private to the mission) | every item, as an append-only log of its events: deliverables, findings, issues; their state, parent, place in the order | each item's owner; the order: the product manager |
| **The roadmap** (`product/roadmap.json`, published as `docs/roadmap.json`) | the product story: vision, strategy, the missions' journeys, the sprints | the product manager, with the sponsor |
| **Queues** (`status/*.json`, leads by mail) | the review pipeline's working state: alerts and changed pieces waiting, leads waiting for their reviewer | the jobs |

Reports stay as the evidence items cite. Everything else is a view built by code: the developer's
current item, the lead's list, the daily brief, the roadmap page (deliverables and public issues
only: the repository is public, so no finding's detail is published).

## The item: an append-only event log

The register is one file, `reports/register/events.jsonl`: one JSON line per change, only ever
appended, written only through `items.py`. An item's current state is the replay of its events in
order. Not Markdown: the register's entries were parsed by a regular expression on their title
line, and the daily brief needed a "register to correct" group for entries agents had formatted
wrongly. Not a file per item, nor a snapshot rewritten on each change: the history would be a
field someone has to keep, and concurrent rewrites lose each other's changes.

```jsonl
{"at":"2026-12-05T00:20:37Z","by":"code-reviewer","id":"CR-017","move":"lead","kind":"finding","title":"a pending job over its agent's cap is deleted, not held","owner":"code-reviewer","severity":"MEDIUM","where":[{"file":"packages/agent-runtime-worker/src/job-runner.ts","line":358}],"evidence":"claimPending moves the spec to running/ ... (prose; Markdown allowed)"}
{"at":"2026-12-05T09:12:03Z","by":"code-reviewer","id":"CR-017","move":"verified","note":"read job-runner.ts:181-237, 343-357 at 2754eb8"}
{"at":"2026-12-07T18:02:11Z","by":"dev-lead","id":"CR-017","move":"placed","parent":null,"rank":3,"lane":"expedite","due":"2027-01-04","note":"spend: a job is lost at the cap; small"}
```

- **An event** carries who, when, which item, the move, the fields it sets (any field present
  overrides the earlier value) and a note. The first event of an item carries its kind, title,
  owner, severity, location and evidence.
- **The history is the record itself**, and the moves the policy file governs are the events'
  `move` values. Time to fix, ageing and reopen rate come straight from the lines.
- **It is the platform's own model:** the tasks store keeps task events in MongoDB and folds them
  to current state (ADR-0019; it began as `tasks.jsonl` in the shared folder). Moving the
  register into the platform later copies events rather than converting records.
- **Appends take a lock.** Several agents write, and a line carrying long evidence can exceed
  what the system appends atomically: `items.py` holds a file lock for each append.
- **A line that fails the schema** is reported and skipped, never trusted; the hourly check also
  reports any change to the file other than an append (the shared folder's version history
  records the agent and turn of every write).
- **One schema definition:** a Zod shape in `packages/agent-config`, generated as a JSON Schema
  for the Python scripts, and reused by the platform tracker.
- **Reading is through the script and the views:** `items.py show CR-017`, the brief, the lead's
  list, a register page.
- Not SQLite: transactions and queries, but opaque to the folder's version history, and every
  agent's OS user would need write access to one binary file.
- **Deliverables** carry the roadmap's fields (built, why, check, sprint, journey steps fixed);
  `roadmap.py` checks them and renders the roadmap page from the register plus the product story.
- **Issues** are imported from GitHub by code when they open and closed when they close; their
  discussion stays on GitHub.
- **Ids** are kept (commits cite them). An official finding's `F-NNN` and an issue's number are
  aliases, so one piece of work has one record.

## The life cycle

```
verified ──► placed ──► in progress ──► fixed ──► done
   │           │                          │
   │           │                          └─► placed  (the owner finds the fix incomplete)
   └───────────┴──► closed (a mistake · no longer applies · accepted risk until <date> · not worth fixing* · duplicate)

   * never for a vulnerability; see below
```

| Move | Who | Records |
|---|---|---|
| → verified | the reviewer that read the code (a deliverable: the product manager, agreed with the sponsor) | the evidence |
| verified → placed | the development lead: into a deliverable (`parent`), or into the list as a top-level item | where, and why |
| place in the list (`rank`) | the product manager; the lead proposes | the reason |
| → expedite lane | the development lead, under the expedite rule; reported to the sponsor | which clause of the rule |
| placed → in progress | the development lead, only when no other item is in progress | the notes for the developer |
| in progress → fixed | code, from a commit's `Fixes-finding:` or `Closes-item:` trailer, once the change is merged after review | the commit |
| fixed → done | the owner, after reading the fix in what is deployed | what it checked |
| fixed → placed | the owner | what is still open |
| reclassified | the owner, with evidence; the lead agrees | the new kind or severity, and why (a vulnerability that is not one becomes a code finding with its own time range) |
| → closed | the owner with the lead; an accepted risk: the sponsor, with an expiry | the reason |

**Criticality is a time range** (the sponsor, 2026-12-07: the best way to ground it). Each
severity means a deadline, and every item shows both, for example "HIGH: fix within 30 days, by
2027-01-06":

| Severity | Fixed within |
|---|---|
| CRITICAL | 7 days |
| HIGH | 30 days |
| MEDIUM | 90 days |
| LOW | 180 days |

The clock starts when the item is verified. An item past its date is shown to the sponsor in the
brief with the lead's reason and new date; only the sponsor may move a deadline. Reclassifying an
item to a lower severity restarts nothing: its date becomes the earlier of the old date and the
new range.

**The expedite rule** (agreed 2026-12-07): a verified CRITICAL or HIGH security finding; a defect
that leaks money or breaks a spend limit; a live incident on a mission. Nothing else jumps the
order.

**A vulnerability is never ignored** (the sponsor, 2026-12-07), whatever its severity. It leaves
the list only when:
- it is **fixed** and its owner has verified the fix;
- it was **a mistake**: the finding was wrong (closed as a false positive, with the evidence);
- it is **no longer a vulnerability**: the code it concerned is gone (closed, citing the commit),
  or its owner shows that nobody less trusted controls the input or reaches the use, and it is
  reclassified as an ordinary code finding with its own time range;
- the sponsor **accepts the risk** for a stated period, after which it returns to the sponsor.

"Not worth fixing" is a reason only for findings that are not vulnerabilities (documentation,
maintainability, tests): at its deadline such an item is fixed, or closed by its owner and the
lead with the reason.

## The roles

- **Reviewers** (appsec, code reviewer, documenter) create findings once verified, verify fixes,
  reclassify with evidence, and propose closing a mistake or, for non-vulnerabilities, what is not
  worth fixing.
- **The product manager** owns the one list's order with the sponsor, and the deliverables in it.
  Reports to the sponsor.
- **The development lead** triages: places every verified finding, uses the expedite lane under
  its rule, moves the top item to "in progress" with notes for the developer, runs the reviewers.
  Reports to the sponsor. It stays separate from the product manager (sponsor, 2026-12-07) so that
  the trade-off between features and fixes is argued between two roles, visibly.
- **The developer** (Claude Code) works on the one item in progress, through a review branch, and
  cites it in its commits. It never moves an item.
- **The sponsor** agrees the order, sets the expedite rule and time limits, moves a deadline,
  accepts risks, and
  sees everything in the daily brief.

## Ready for governance

The governance sprint (31) will take over the decisions in the life cycle. To make that a
conversion rather than a redesign:

1. **The rules are data.** The table of moves is a policy file in the shape of the future mission
   policy (action, who decides, who approves), read by `items.py`.
2. **A pending decision belongs to the item:** the question, the options, the recommendation,
   whose answer is needed. The brief lists them; the decisions inbox takes them over.
3. **Who acted is the agent's identity**, from the OS user that ran `items.py`, never a name
   passed as an argument (the lesson of CR-014).
4. **Disagreement is kept** in the history, as committee decisions will keep dissent.
5. **Changes to the order and to the roadmap** are pending decisions too, in the same channel.

While items are files in the shared folder, any agent can write them: the rules are checked after
the fact (the hourly job flags a move that broke the policy), not enforced. Enforcement needs the
items inside the platform, where the policy engine runs; the fields are chosen so that the move
into the platform's tasks (ADR-0038, once they have a parent, an order and a quieter display) is a
conversion.

## The review queues

Each hourly job (alert triage, code queue) kept about eleven files of working state, one per
feature: `items.jsonl`, `verdicts.json`, `ledger.jsonl`, `runs/<run>/findings.json` and
`summary.json`, `seen.json`, `priorities.json`, `spend.json`, and the producer's and fix claims'
cursors. They become:

- **one private queue file per job**, one record per item: first seen, priority and any override
  with its reason, the last verdict with its commit and dependencies, cost, a short history of
  investigations, and the two cursors;
- **leads in the register**, in a first state `lead` (unverified, owned by the reviewer), instead
  of `findings.json` and the "leads waiting" mail: a lead can no longer be stranded where only
  one agent sees it;
- **spend read from the database** (`llmCallLog`, where every Investigate call is already
  logged with its job), not `spend.json`, once the model-call gate exists (28h); the job stops if
  the database cannot be read;
- **fix claims run in one place**, not in both jobs;
- one shared file of counts per job for the brief, as today.

This changes the platform's review-pipeline skill (an amendment to ADR-0040).

## Technology

Decided with the sponsor on 2026-12-07: **files now, the platform later.** Practice is borrowed,
not products: a tracker's workflow rules (the policy file), a vulnerability manager's
fingerprints, time limits and expiring acceptances (the item's fields), one ordered backlog.
External trackers (Jira, Linear, DefectDojo) were set aside: unfixed vulnerabilities would leave
the mission, agents would need credentials and egress, and the platform needs its own tracker
for every mission anyway.

| Store | Now | Target (governance, sprint 31) |
|---|---|---|
| Register | one append-only event log (`events.jsonl`) in the shared folder, through `items.py` | the platform's tasks store, extended into a work tracker with enforced transitions and a cockpit view |
| Roadmap | the product story as JSON in the repository ("roadmap as code") | unchanged |
| Queues | one private file per job | unchanged at this volume |
| Spend, sub-agent steps | MongoDB | through the model-call gate |

## Migration

1. **Format and script.** `items.py` (read, validate, move, list) and the policy file, with
   tests; the 71 register files and `dismissed-*.md` converted into opening events (and closing events for the dismissed), ids unchanged. A
   write to the mission's shared folder: dry run, then the sponsor's approval.
2. **Deliverables and issues.** The roadmap's deliverables and its issue table become items;
   `roadmap.json` keeps the product story; `roadmap.py` checks and renders from both.
3. **Views.** The lead's list, the daily brief and the roadmap page rewritten on items; the gate
   and the fix-claims check read the new fields.
4. **A first placement pass** of the open findings and issues, by Claude Code with the sponsor,
   so the lead starts from a placed list.
5. **The agents.** The reviewers' `findings-register` skill, the product manager's and the lead's
   prompts and skills; then the product manager and the lead installed at the next suspend.

## Open question for the sponsor

1. Deliverables carry a criticality too. Should it also be a time range, with a scale of its own
   (for example critical: within the current sprint; high: within two sprints; medium: within
   the quarter; low: when it comes up), so that the roadmap and the register speak the same way?
