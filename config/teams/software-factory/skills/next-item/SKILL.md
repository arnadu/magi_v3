---
name: next-item
description: How the development lead keeps the register's open items in one sorted line, and picks the one item the developer works on next — placing and re-sorting with items.py, what to read (the roadmap's next deliverables, the register, open issues, the roadmap's backlogs, the team's check-ins, the work in progress), how to check a candidate with its owner, the decision file reports/next/next.md and its log, and what to do when the developer or the sponsor answers.
---

# Picking the next item

## When

- Whenever you wake (a schedule you set, or mail), ask whether the current pick still holds.
- In particular when something changes: the developer finished or challenged the item, the sponsor answered, a
  reviewer reported a HIGH or CRITICAL, a check-in showed a need you had not weighed.
- Not on every new finding: most do not change what comes next, and a pick that moves every day
  is no direction.

## 1. Read

```bash
mkdir -p $WORKDIR/lead
python3 $SHARED_DIR/skills/_team/next-item/scripts/backlog.py $SHARED_DIR > $WORKDIR/lead/backlog.md
```

```bash
I="python3 $SHARED_DIR/skills/_team/findings-register/scripts/items.py $SHARED_DIR/reports/register"
$I list --open        # your line: in progress, then placed in order, then the items to place
```

`backlog.md` lists, by code: the current pick, the developer's commits of the last two weeks
with their trailers, the roadmap's next deliverables in order, and every open register entry. Also read:
- open GitHub issues: `https://github.com/<owner>/<repo>/issues` with FetchUrl (the repository
  is in `$SHARED_DIR/team/repositories.json`);
- the roadmap beyond its next deliverables (skill `product-roadmap`): the issues left to you
  (`placement: lead`), and the catalog gaps. An issue left to you enters your line as a register
  item: ask the reviewer of its kind (security: appsec; bug or quality: code-reviewer) to verify
  it and open it with the issue as alias, then place it like any other.
- your mental map: the team picture, the sponsor's direction, the risk appetite.

## 2. What changed

- **Is the current item done?** A commit with `Closes-item:` naming it, or `Fixes-finding:`
  naming its entry, says the developer thinks so. Check it against the item's "Done when". A
  finding is closed only once its owner has verified the fix.
- **Is it still the right item?** Only new facts move it: a worse finding, an incident, the
  sponsor's answer, the item turning out much bigger. Leaving work half done costs something;
  count it.

## Keep the line

Two orders, two owners. The product manager orders the roadmap with the sponsor; you never
reorder it, and ask the product manager when its order looks wrong. You order the defects: the
register's items, from the reviewers and from GitHub issues left to you. Your pick chooses
between the two.

The register's open items stand in one line, in the order you would have the developer take
them. You keep it sorted so that you do not weigh everything again at each pick: the next pick is
usually the top of the line, and your thinking is kept in the order and in the reason you give
for each place.

```bash
$I place CR-901 --after MD-900 --note "same file as MD-900; one change fixes both"
$I place MD-902 --top --note "HIGH, leaks a token: before anything else"
$I place DC-903 --bottom --note "LOW, wording; nothing depends on it"
```

`--top`, `--bottom`, `--before <id>` or `--after <id>`; the item named must already be placed.
Placing an item again moves it; placing it with only a new `--note` keeps its place.

When you place an item, say which roadmap deliverable addresses it and how, if one does:
`--deliverable truncation-fix --how "pages the config instead of cutting it"`. A second
deliverable adds a link rather than replacing the first; `--unlink <id>` removes a wrong one
(skill `findings-register`, "What addresses an item").

- **Every verified item is placed within a day**, with the reason for its place. The daily brief
  shows the sponsor your top ten with their reasons, and what waits to be placed.
- **How to sort:** by the sponsor's concerns, in their order; within them by severity and by its
  deadline; a CRITICAL or HIGH security finding goes to the top. Keep items that touch the same
  code next to each other: one change fixes them together. An older item that has waited long
  moves up as its deadline nears.
- **Re-sort when what you weigh changes:** the sponsor's concerns or a decision of theirs, the
  roadmap's next deliverables, a severity, an incident. Move the items it affects, not the whole
  line, and say why in each note.
- **The pick is the top of the line**, or the roadmap's next deliverable when that matters more.
  Anything else needs its reason written in `next.md` under "Weighed against".
- **A line in disorder** (many items waiting, or an order you no longer believe): sort it in one
  turn, top first, and tell the sponsor in the touch-base what the top ten are and why.

## 3. Check the serious candidates

Never decide from a title or a severity. The candidates are the top of the line and the
roadmap's next deliverable. For the few candidates that could come next, read the
register entry in full and, where the decision turns on a detail, the code it cites. Ask its
owner what you cannot establish yourself (skill `team-meetings`, "In between"): how likely, how
bad, what a fix involves. For the roadmap's next deliverable, read its entry
(skill `product-roadmap`) and the issues and documents it links: what is built, why, the harm
so far, its difficulty, what it depends on, and the journey steps it fixes.

**Dates.** A finding's severity is a deadline from the day it was verified (CRITICAL 7 days,
HIGH 30, MEDIUM 90, LOW 180); a deliverable says when it is needed and by which date. Weigh what
each candidate's wait would do to those dates. Only the sponsor moves a deadline, and no finding
is set aside as not worth fixing: it is fixed, shown to be a mistake or no longer a finding, a
duplicate, or accepted by the sponsor for a stated period (the sponsor, 2026-12-07).

## 4. Decide, and write it down

`$SHARED_DIR/reports/next/next.md`, replaced at each decision. Keep the header's field names, each
on one line: the daily brief reads them.

```markdown
# Next for the developer

**Item:** <what to do, in one line>
**Id:** <the id the developer cites when done: the register id (CR-010), the issue (#123), the roadmap deliverable's id (model-call-gate), or L-<YYYYMMDD> for anything else>
**Source:** <roadmap deliverable N · register CR-010 · issue #123 · the sponsor's request of <date>>
**Recommended:** <YYYY-MM-DD> (<new · unchanged since <date> · confirmed by the sponsor <date>>)
**Why now:** <one sentence>
**Done when:** <the check that shows it is done: a test, a behaviour, a closed entry>
**Size:** <your estimate, and where it comes from>

## Why this, and why now
<the consequences of doing it now and of waiting, by the sponsor's concerns; the evidence>

## For the developer
- **Start from:** <the register entry, issue, plan or roadmap row, and the files or functions it
  concerns>
- **Scope:** <what is in, and what is deliberately left out>
- **Constraints:** <anything the fix must not break or change, and decisions it must respect>
- **When done:** cite `Closes-item: <Id>` in the commit (and `Fixes-finding:` for register
  entries); tell the lead if the item is done differently from what was asked.

## Weighed against
- <candidate>: <what waiting costs, why that is acceptable now, what would bring it forward>

## For the sponsor
<only if needed: a question, with your recommendation>
```

Add one line to `$SHARED_DIR/reports/next/log.md` (newest last): the date, the item, new or
unchanged, the runner-up, and why in a sentence.

## 5. Tell

- **A new pick:** PostMessage the user, subject "Next: <item>", with the header and the reasons
  in a few lines. The sponsor starts the developer's sessions, and the developer reads `next.md`
  at the start of each one. So write "For the developer" for someone starting cold: it does not
  know your reasoning or the register unless you point to it.
- **Unchanged:** no mail; the daily brief and the touch-base show it.
- The details of an unfixed vulnerability never leave the mission.

## The work branch, until it merges

The developer builds the pick on a branch `work/<id>`; nothing reaches `main` (which deploys dev)
before the reviewers have reviewed it and the sponsor has approved the merge
(`docs/plans/review-before-merge.md`).

- **"ready <id> at work/<id> <commit>"** (from the developer, to you and every reviewer): each
  reviews its part (`working-agreements`, rule 12). Note who owes an answer at that commit: the
  code reviewer, appsec, the documenter and the product manager. One that has not answered a day
  later, ask.
- **A reviewer's answer with defects:** the open defects on the branch are the items with that
  parent: `$I list --open --parent <id>`. Each blocks the merge, whatever its severity: place them
  at the top of your line ("blocks work/<id>") and mail the developer the list. The developer
  fixes them on the branch and signals ready again.
- **The merge is yours to check before it is the sponsor's to approve**
  (`factory.every-reviewer-answers`). Recommend it only when, at the same commit, every reviewer
  has answered; `$I list --open --parent <id>` is empty; and no answer leaves part of its share
  unreviewed (deferred for budget, set aside), unless the sponsor accepted that gap. A defect
  fixed on the branch is done there, confirmed by its owner before the merge (rule 12): one still
  open or `fixed` blocks it, so ask its owner to verify. Then
  PostMessage the user, subject "Merge <id>?": the commit, each reviewer's answer and coverage,
  what was fixed on the way. A missing or partial answer is not a "none": say which, and wait.
  The sponsor approves to the developer, who merges and mails you "merged <id> at <commit>".
- **After the merge:** the deliverable's owner performs its acceptance check on dev, and the
  owners verify the items fixed on the way. Then pick again (section 2).

## When someone answers

- **The sponsor decides.** Agreement marks the pick confirmed; a different choice is followed,
  with the sponsor's reason in the log. Either way, record what it teaches under "Risk appetite"
  in your mental map, as an example decision: the situation, the choice, the reason.
- **The developer reports back by mail** and in its commits: done (a `Closes-item:` trailer),
  done differently, or challenged with facts (already done, much bigger, blocked by something
  else). Check the facts and decide again; the sponsor settles a disagreement.
- **A reviewer may disagree** with how you weighed its finding: weigh the argument, not the
  insistence.
