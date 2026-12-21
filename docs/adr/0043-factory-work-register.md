# ADR-0043: The Software Factory's work: one register, one ordered list, reviewed before merge

**Status:** Accepted (2026-12-07), amended 2026-12-08 (the development life cycle, below) and
2026-12-18 (what addresses an item, below).
Decided by the sponsor; not yet built (roadmap deliverables `developer-address`, `work-register`,
`review-before-merge` and `one-backlog`, sprint 30).
**Relates to:** ADR-0019 (the objectives store's events), ADR-0038 (tasks as work orders),
ADR-0040 (work queues), the governance deliverables of sprint 31. Design:
[docs/plans/factory-backlog.md](../plans/factory-backlog.md); reasoning:
[software-factory-requirements.md](../plans/software-factory-requirements.md#one-register-one-list-review-before-merge-and-dates-2026-12-07).

## Context

Walking the development lead's procedure on real data (2026-12-07) found about a dozen kinds of
record, each added for one need: leads by mail, register entries under three prefixes and in
Markdown parsed by a regular expression, official findings under a second id, dismissal files,
gate verdicts, fix-claim mails, issues with a placement table inside the roadmap, deliverables,
the pick in `next.md`, and two views that grouped findings by their own rules. The register and
the roadmap did not refer to each other, and two roles ordered the work. A map of it was too
complicated to follow. Separately, every review of a change happened after the push to `main`,
which deploys the dev installation where the sponsor's own missions run. Priorities were labels
("high", "critical") that 22 deliverables spread across seven sprints shared.

## Decision

1. **One register of work.** Findings, issues and deliverables are items with one life cycle
   (lead, verified, placed, in progress, fixed, done; or closed), recorded as **one append-only
   event log** (`reports/register/events.jsonl`, one JSON line per change, written only through
   `items.py` under a lock, checked against one schema shared with the future platform tracker).
   An item's state is the replay of its events.
2. **One ordered list, one owner of the order:** the product manager, agreed with the sponsor.
   The development lead triages (places every verified finding), and may use an **expedite lane**
   only under a written rule (a verified CRITICAL or HIGH security finding; money leaking or a
   spend limit broken; a live incident), reporting every use. The developer's next piece of work
   is the one item **in progress**; `next.md` is retired. The product manager and the lead stay
   separate roles, both reporting to the sponsor, so the trade-off between features and fixes is
   argued visibly.
3. **Every change is reviewed before it reaches `main`.** The developer pushes a review branch;
   the factory reviews it (CI, the code queue, the code reviewer, appsec for security); the
   verdict is a file in the mission; the developer's pre-push hook refuses a merge to `main`
   without a clean verdict or the sponsor's recorded override. The verdict **blocks** on
   correctness, intent and security defects from the start; other defects become register items.
   Disputes go to the code reviewer, then the sponsor; withdrawn findings are counted, and the rule
   is revisited above one false alarm in five blocks. A GitHub ruleset replaces the hook in sprint
   32.
4. **Priority is a time range.** A finding's severity is a deadline from verification (CRITICAL
   7 days, HIGH 30, MEDIUM 90, LOW 180); only the sponsor moves one. A deliverable's priority is
   `neededWithin` (1, 3, 6, 12 months, after the MVP, to assess) with the date it was judged; each
   sprint has a target end; the checker lists deliverables needed before their sprint ends. A
   forecast more than a month late is reprioritised.
5. **No finding is ignored.** A finding leaves the list only when fixed and verified, shown to be
   a mistake, no longer a finding (the code changed), a duplicate, or accepted by the sponsor for a
   stated period. There is no "not worth fixing".
6. **Ready for governance.** Who may make each move is a policy file shaped like the future
   mission policy; a pending decision is part of the item; the actor is the agent's OS identity;
   disagreement is kept.

## Alternatives considered

- **Keep three stores (register, roadmap, `next.md`) and check their links by code.** Cheaper,
  but keeps two orderings and the reconciliation the lead would do by hand.
- **Merge the product manager and the lead into one agent.** Simpler, but the feature-versus-fix
  trade-off would be settled inside one context, invisibly, and that context would carry seven
  missions' journeys and the whole register.
- **Markdown per item; JSON per item; a JSONL snapshot; SQLite.** Markdown drifts (the brief
  already needed a "register to correct" group); a file per item or a snapshot keeps history as a
  field and loses concurrent changes; SQLite is opaque to the shared folder's version history and
  needs one file writable by every agent. An event log makes the history the record and is the
  platform tasks store's own model.
- **The platform's tasks store now.** Enforced transitions and a cockpit view from day one, but
  it has no parent, order or severity, shows every task in its agent's mental map, and would start
  sprint 31's design early; about 5–7 sessions instead of 2–3. Chosen as the target: the register
  moves into it when governance is built.
- **Jira, Linear, DefectDojo, GitHub Issues.** Their practices are borrowed (workflow rules, one
  backlog, fingerprints, deadlines by severity, expiring acceptances). The products are not
  adopted: unfixed vulnerabilities would leave the mission (and the repository is public), agents
  would need credentials and egress, and the platform needs its own tracker for every mission.
- **Review after the push, as before; or a review that informs without blocking.** The code
  reviewer's benchmark of 2026-12-07 found 4 of 7 known bugs with no citation code could not
  find, and what it reported on fixed code was real: a block is unlikely to be noise, and missing
  bugs is a separate concern from blocking wrongly.

## Consequences

- Until `items.py` exists, the register stays as it is and the lead's and the product manager's
  skills describe the current records; both agents are installed only after `one-backlog`.
- While the register is files in the shared folder, its rules are checked after the fact, not
  enforced; enforcement comes with the move into the platform.
- Merges wait for the factory's review (minutes to an hour); a live incident uses the sponsor's
  override.
- The roadmap now has dates: at the recent pace the plan to sprint 37 ends in late October 2027,
  and the checker shows when a need and the order disagree.

## Amendment (2026-12-08): the development life cycle

Decided by the sponsor after a first design for decision 3 grew complicated. The life cycle and
its mechanics: [docs/plans/review-before-merge.md](../plans/review-before-merge.md).

- **The life cycle**, one deliverable from pick to done: the lead starts it; the developer works
  on a branch `work/<item-id>`, asking the product manager, the lead or the sponsor as questions
  arise; the developer signals ready; the reviewers verify and approve; defects go back until none
  is open; the lead and the developer recommend the merge and **the sponsor approves it**; on dev,
  the owner performs the acceptance check.
- **Decision 3 changed:** every defect blocks (debt, missing tests and poor quality included, not
  only correctness, intent and security), and **the code reviewer approves** its review: no
  verdict is computed by code alone, and there is no verdict file; whether a head may merge is a
  question to the register.
- **Two branches at most:** the deliverable's, and one expedite branch that merges first.
- **Sprint closure** when its scope is done, not on a date: recommended by the product manager,
  the lead and the developer, approved by the sponsor; moving deliverables to close a sprint
  sooner is a roadmap change, approved the same way.
- **The register's core is built before the branch review** (new deliverable `work-register`),
  with every current writer of the register moved to it at once; the pipelines' private state
  and leads in the register stay in `one-backlog`.
- **Cost:** tight lifetime and per-turn caps per reviewer for now; budgets by objective and task
  per period are a platform deliverable (`budgets-by-objective`), enforced at the model-call
  gate, whose design names the objective and task that pay for each call.

## Amendment (2026-12-18): what addresses an item

**Decided by the sponsor, 2026-12-18, in the Software Factory; built in the repository 2026-12-21.**

An ask (a register item, a GitHub issue, a sponsor's question) and the deliverables that answer it
are **many to many, and each link says how**: an item carries `deliverables: [{id, how}]`, the ids
of roadmap deliverables. Linking adds to the list, linking the same deliverable again changes its
`how`, and a link is removed only by name (`items.py --deliverable … --how …`, `--unlink …`).
Because the replay keeps the later value of a field, every event that changes the links carries
the whole list, which `items.py` computes; the log stays append-only.

- **Not `parent`.** `parent` keeps its meaning: the deliverable on whose work branch a defect was
  found, which holds that branch's merge. One item can have a parent and be addressed by other
  deliverables.
- **Alternative: one deliverable per item** (`parent`, or `placement` as roadmap issues have).
  Refused: an ask the sponsor raised is often answered in parts by several deliverables, and a
  single link loses the others and says nothing of how.
- **Alternative: links kept on the deliverable** (the roadmap lists the asks each answers).
  Refused for now: the deliverable belongs to the product manager's roadmap and the ask to its
  owner's register, and the lead links them when placing. The roadmap's issues and questions
  carry the same `{id, how}` shape in the mission's working copy; bringing it into
  `docs/roadmap.json` is a separate step with the product manager.
- **Consequence:** a link names a deliverable the roadmap has (`items.py check --roadmap`); an
  unknown id is reported, not refused at write time, since the roadmap may gain the deliverable
  later.

