# The development life cycle, and review before merge

**Status:** agreed with the sponsor on 2026-12-08 (amends
[ADR-0043](../adr/0043-factory-work-register.md)); rescoped on 2026-12-15 (below). Built:
`developer-address`, `work-register`, and `review-before-merge`: work branches in CI and in the
mirror, the code queue's review of a branch, the developer's `ready` mail
(`scripts/dev-mail.mjs ready <item-id>`), and the procedures in CLAUDE.md and the lead's
`next-item` skill. Then the model-call gate.

**The sponsor's decision of 2026-12-15.** No mechanism records or enforces the sponsor's
approvals in the meantime: the formal one is the governance engine (sprint 31). Until it exists,
the developer asks the sponsor in conversation and tells the agents by mail. So the register
gains no approval moves, and no pre-push check refuses an unapproved push; "unreviewed code
cannot reach main" moves to the governance engine.

**Learned on 2026-12-22, from this deliverable's own first review.** The first procedures sent
"ready" to the code reviewer and the lead only, and the lead recommended a merge on the code
reviewer's "no open defect": appsec, the documenter and the product manager never saw the branch,
the code queue routes Markdown away from itself, and 4 of its 16 pieces had been deferred for
budget. Each answer was true of its own part; together they read as an all-clear nobody gave. The
sponsor caught it by asking. Two invariants now say it (`factory.every-reviewer-answers`: the lead
checks that every reviewer answered at the head; `factory.review-states-coverage`: each answer
says what it did not review), and "ready" goes to every reviewer (`working-agreements`, rule 12).

## Why

A push to `main` deploys dev, where the sponsor's own missions run, and every review happened
after it. A first design for reviewing before the merge grew complicated (a verdict file, queue
files, a verdict computed by code, budgets in five layers). The sponsor stepped back and described
the life cycle as people would run it; the mechanics follow from it.

## The life cycle

One deliverable, from pick to done. Every record is an event in the one register
([factory-backlog.md](factory-backlog.md)); mail carries the signals.

| # | Step | Who | Signal and record |
|---|---|---|---|
| 1 | **Start.** Within the sprint, the lead picks the next deliverable (the top of the list, the expedite lane first) and conveys it | lead → developer | deliverable `in progress`; mail to `developer` |
| 2 | **Branch.** The developer creates `work/<item-id>` from `main` | developer | the branch name carries the item id |
| 3 | **Build.** Code, tests and docs on the branch. Scope and acceptance questions to the product manager, priority and trade-offs to the lead, decisions above them to the sponsor. A choice between alternatives is written down (a design note or an ADR, on the branch); a change of scope or date is a roadmap change, approved by the sponsor | developer ↔ PM, lead, sponsor | mail; decisions as notes on the item |
| 4 | **Ready.** Everything is on the branch and CI is green; the developer signals | developer → code reviewer, lead | mail "ready <item> at work/<item> <commit>" |
| 5 | **Verify.** CI's gates; the code reviewer reviews every changed piece (the code queue's pipeline, then its own verification) and answers with the defects open on the branch, or none; appsec the security-relevant pieces; the documenter the documentation against the code; the PM the deliverable's acceptance check where it can be shown before the merge | reviewers, PM | each defect an item linked to the deliverable (`--parent`); the answers by mail |
| 6 | **Return.** Open defects go back; the developer fixes them on the branch and signals ready again; only the changed pieces are reviewed again | lead → developer | mail listing the items; back to 4 |
| 7 | **Merge.** No open defect on the branch: the developer asks the sponsor, who approves in conversation; the developer merges to `main` (dev is deployed) and mails the lead and the reviewers | developer → sponsor → developer | the commit carries `Closes-item:`; mail |
| 8 | **Done.** On dev, the deliverable's owner performs its acceptance check; the items fixed on the way are verified by their owners | PM, reviewers | `done` |

**Every defect blocks:** debt, missing tests and poor quality as much as a wrong result (the
sponsor, 2026-12-08). A defect the developer believes wrong is disputed with evidence; its
reviewer verifies the dispute; a disagreement goes to the sponsor. Withdrawn defects are counted.

**Expedite.** An item in the expedite lane runs the same steps on a second branch from `main`. It
merges first; `main` is then merged into the deliverable's branch (never a rebase: the reviewed
commits stay as they are, and the code queue adopts a branch's judgements only for a commit that
reaches `main`), and only its changed pieces are reviewed again. Never more than these two branches.

**Sprint closure.** A sprint ends when its scope is done, not on a date. The product manager, the
lead and the developer recommend closing it (what was delivered against the aim, what moved and
why); the sponsor approves. Moving deliverables between sprints to close one sooner is a roadmap
change, approved the same way.

**Until the agents exist** (the lead and the product manager are installed after the register),
the sponsor plays their parts in conversation, and the developer records the events.

## What this asks of the platform

- **CI** runs its gates on `work/**`; only `main` deploys or publishes, whatever started the run
  (`deployment.main-only`, test-held).
- **The mirror** also fetches `work/*` (a fixed pattern in the root-owned `magi-task` wrapper,
  never a mission parameter) and keeps each branch as a reference copy of its own,
  `magi-v3--<slug>`, so a branch is investigated exactly as `main` is.
- **The code queue** reviews a ready branch (`run_code_review.sh --branch work/<slug>`, started by
  the code reviewer on the developer's mail): first everything since it left `main`, then the
  commits since its last run, in a state of its own. A run is bounded at 12 minutes (about 17
  pieces), so it submits the next one itself until every piece is reviewed or the day's budget is
  spent; its last mail says whether the review is complete (2026-12-31: `model-call-gate-1` had
  been answered "none open" with 23 of 40 pieces never examined). Once the branch is in `main`, the next main
  run adopts its judgements, so its pieces are not reviewed twice.

## Who writes the register

Every writer moves with the register, in the same step, so no two formats live side by side.

| Today | Then |
|---|---|
| appsec, the code reviewer and the documenter write MD-, CR-, DC- Markdown entries by hand (skill `findings-register`), and `dismissed-<agent>.md` | they call `items.py`: open, verify, close with a reason, verify a fix; no hand edits |
| appsec imports official `F-NNN` rows from `docs/security/findings.md` | an alias on the item |
| `fix_claims.py` edits an entry to "fixed (claimed)" and mails the owner | appends a `fixed` event from the commit trailer; mails as before |
| the report gate checks entries' citations and records rejections and withdrawals in its ledger | checks each item's evidence; a rejection or a withdrawal is an event on the item |
| the daily brief, `backlog.py` and `publish_status.py` parse Markdown headings | read the replayed items through `items.py` |
| the two pipelines mail leads and keep them in a private `findings.json` | unchanged for now; leads enter the register, and each job's state becomes one queue file, in `one-backlog` |

## Cost

**Now: tight limits per reviewer.** What exists: a per-turn cap and a lifetime cap per agent
(`limits.maxCostPerTurnUsd`, `maxLifetimeCostUsd`, which also covers the agent's jobs and their
sub-agents), the mission's cap, and each review job's daily and per-item budgets. None is per
period: a monthly cap is a lifetime cap raised each month. Each reviewer gets a lifetime cap of
about one month's expected spend and a per-turn cap; the brief shows spend against each cap.
Reaching one stops that reviewer and goes to the sponsor; merges wait.

**Later: a platform layer** (deliverable `budgets-by-objective`): daily, weekly or monthly
budgets on objectives and tasks, enforced at the model-call gate, for every mission. Each turn's
cost is already attributed to tasks and objectives (ADR-0019), and both carry a `budgetUsd` that
agents see but nothing enforces; the gate's design names, for every call, the objective and task
that pay, so the budgets follow without reworking it.

## Build order

1. **The developer's address** (`developer-address`): agents mail `developer`; admin-only
   control-plane routes read that mailbox and post from it; `scripts/dev-mail.mjs`; a
   session-start hook shows unread mail.
2. **The register's core** (`work-register`): the event schema, `items.py`, the policy file, the
   conversion of today's findings, and every writer and reader above.
3. **Branch review** (`review-before-merge`): the mirror and CI on `work/*`, the code queue on a
   ready branch (built); the procedures (CLAUDE.md, the code reviewer's and the lead's skills);
   the reviewers' limits, written at the suspend that installs it.

The first deliverable to go through the whole life cycle is the model-call gate, with the sponsor
playing the lead and the product manager.
