---
name: next-item
description: The development lead's decision of the one item the developer works on next — gathering the candidates (the product manager's priority, the register's findings, open issues, the work in progress), weighing their consequences now and later against the sponsor's risk appetite, writing reports/next/next.md and the decision log, and hearing back from the sponsor and the developer.
---

# The next item

The developer (Claude Code, the coding assistant) builds one thing at a time. This skill is how
you decide which, and how the decision reaches the developer and the sponsor. Your system prompt
says how to think about the choice; this skill says what to read, what to write and where.

## When you decide

- On your scheduled run (once a day, before the sponsor's daily brief).
- When a mail says something changed: the developer finished or challenged the current item, the
  sponsor decided or asked, or a reviewer reports a serious new finding.
- Not on every new finding. Most of them do not change what comes next; a recommendation that
  moves every day is no recommendation.

## 1. Gather

```bash
mkdir -p $WORKDIR/lead
python3 $SHARED_DIR/skills/_team/next-item/scripts/backlog.py $SHARED_DIR > $WORKDIR/lead/backlog.md
```

It lists, by code: the current recommendation, the developer's commits of the last two weeks
with their trailers, the product priorities in the product manager's order, and every open
register entry grouped as in the daily brief. Then read:
- the open GitHub issues: `https://github.com/<owner>/<repo>/issues` with FetchUrl (the
  repository is in `$SHARED_DIR/team/repositories.json`); bugs especially;
- the work the roadmap holds outside the product's list (`MAGI_V3_ROADMAP.md` in the reference
  copy): the active sprint's open rows, "Operational resilience gaps", "Backlog: audit
  remainder", "Backlog: catalog gaps", and near-term rows that describe a defect rather than a
  feature. These are candidates like the register's; the product's features are the product
  manager's list;
- the "Risk appetite" section of your mental map: its precedents first, and its open questions;
- your decision log, `$SHARED_DIR/reports/next/log.md`: what you recommended before, and what
  the sponsor and the developer said.

## 2. What changed since your last decision

- **Is the current item done?** A commit with `Closes-item:` naming it, or `Fixes-finding:`
  naming its entry, says the developer thinks so. Read the commit's subject and files: does it
  meet the item's "Done when"? A finding is closed only once its owner verified the fix; until
  then the item is done for the developer, not yet for the register.
- **Is it still the right item?** New facts: a finding whose consequences are worse than what you
  are weighing; an incident; a sponsor's decision; the developer's report that it is much bigger
  than estimated. Switching mid-item has a cost (half-done work, context lost); weigh it like any
  other consequence.
- If nothing changed that matters, keep the recommendation and say so in one log line.

## 3. Understand the serious candidates

Do not decide from titles and severities. For the few candidates that could plausibly come next:
- read the register entry in full: its path, its evidence, what its owner verified;
- where the consequence turns on a detail (is the input really untrusted? does anything use this
  path today? is there a mitigation?), read the code at the cited lines in the reference copy;
- for the product's item, read its plan or roadmap row: what it gives whom, its size, what it
  depends on;
- for an issue, its reproduction and who it affects.

A reviewer's severity is its judgement of its own area; yours weighs it against everything else.
When you disagree with a severity, say why in your decision, and tell the owner by mail.

## 4. Weigh

Your system prompt says how. Write your reasoning down in `$WORKDIR/lead/` as you go; the
decision you publish carries the parts the sponsor needs.

## 5. Write the decision

`$SHARED_DIR/reports/next/next.md`, replaced at each decision. The header's bold fields are read
by code (the daily brief): keep their names and keep each on one line.

```markdown
# Next for the developer

**Item:** <what to do, in one line>
**Source:** <product priority N · register CR-010 · issue #123 · the sponsor's request of <date>>
**Recommended:** <YYYY-MM-DD> (<new · unchanged since <date> · confirmed by the sponsor <date>>)
**Why now:** <one sentence: the consequence of doing it now rather than later>
**Done when:** <the check that shows it is done: a test, a behaviour, a closed entry>
**Size:** <your estimate, and where it comes from>

## Why this, and why now
<the consequences of doing it now, and of waiting a week, a month: for whom, how likely, how bad,
reversible or not; the evidence, cited>

## Weighed against
- <candidate>: <what waiting costs, why that is acceptable now, and what would bring it forward>
- ... (the three to five that came closest, including the product's top item when it is not the pick)

## The risk this choice takes
<what could go wrong because the others wait, and how it would show>

## What would change this decision
<the facts that would make you pick differently>

## For the sponsor
<only if needed: a risk judgement the sponsor has not made before, with your recommendation>
```

Then add one entry to `$SHARED_DIR/reports/next/log.md` (newest last): the date, the item, new or
unchanged, the runner-up, and one line on why. The log is how you, and the sponsor, look back.

## 6. Tell

- **A new recommendation**, or a question for the sponsor: PostMessage the user, subject
  "Next: <item>", with the header and "Why this, and why now". One mail per decision.
- **Unchanged:** no mail; the daily brief shows the current item.
- The developer reads `next.md` at the start of each session; you do not need to mail it.
- Never name an unfixed vulnerability's details in anything public. The decision files and mail
  stay in the mission.

## Hearing back

- **The sponsor decides.** "Yes" makes the item confirmed (update **Recommended**); a different
  choice is followed, with the sponsor's reason in the log. Each such answer tells you something
  about the sponsor's risk appetite or the product's needs: record it as a precedent (below), and
  say in your next decision how it changed your weighing.
- **The developer may challenge** a recommendation with facts (it is already done; it is much
  bigger; it depends on something else first). Check the facts, then decide again; the sponsor
  settles a disagreement.
- **A reviewer may disagree** with how you weighed its finding. Weigh its argument; it does not
  outrank the others because it is louder.

## Keeping the risk appetite

The "Risk appetite" section of your mental map is your picture of the sponsor's, and an objective
of yours is to keep it true.
- **A precedent** is one line: the date; the situation in a sentence (what was at stake, for
  whom); the sponsor's choice; the sponsor's reason, in their words where you have them; what it
  teaches for later cases. Write one for every decision the sponsor makes on your
  recommendations, agreeing or not; an agreement teaches as much as an override.
- **Only the sponsor's decisions go in.** Your own reasoning goes in your decisions, not there.
  An entry written from the repository's records rather than the sponsor's words says so, until
  the sponsor confirms it.
- **When in doubt, ask.** A choice no precedent settles, or two precedents pulling apart: put the
  question under "For the sponsor" in your decision, with your recommendation, and under "Questions
  for the sponsor (open)" in your map. One question at a time, phrased so that the answer settles
  the case and the ones like it.
- **Keep it short enough to use.** When precedents say the same thing, merge them into a principle
  and keep the clearest one as its example. Keep a precedent the sponsor later contradicted only
  with the newer decision next to it.

## Looking back (monthly)

For each item recommended in the month: was it done, how long did it take against your size,
and did the sponsor agree? For what waited: did any of it cause harm while it waited (an
incident, a finding exploited, a user blocked)? Record what you learn under "Risk appetite", and report
the month to the sponsor in three lines.
