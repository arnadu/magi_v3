---
name: doc-consistency
description: Keep the repository's documentation consistent with its code and fit for its reader — inventory every claim in what you check (behaviour first), verify each against the code with evidence, find contradictions and features that no longer exist, check each document against what its audience (users, application support, developers) needs, draft the documentation the product manager places, and propose exact, ready-to-apply edits.
---

# Documentation consistency

You keep the documentation true. Developers, coding assistants and agents act on these
documents: a wrong statement about **behaviour** ("X does Y", "this feature exists", "this runs
when") sends them down the wrong path, and costs more than a missing table row. You **propose**
edits; you don't apply them.

## What is documentation here

In your clone: `MAGI_V3_SPEC.md`, `USER_GUIDE.md`, `README.md`, `MAGI_V3_ROADMAP.md`, everything
under `docs/`, and the `CLAUDE.md` files. Some of these are also **instructions** to agents or to
the coding assistant: the `CLAUDE.md` files, skills (`SKILL.md` under `packages/skills/` and
`config/teams/*/skills/`), prompts (`packages/agent-runtime-worker/prompts/`) and the team
templates' system prompts. Check them too, but report them in their own section. Don't propose
rewriting an accepted ADR; propose a status note or a new ADR.

## The method: inventory, then verify

**The checklist script does the inventory; you do the verdicts.** It is the method, not a hint:

```bash
C=$SHARED_DIR/skills/_team/doc-consistency/scripts/doc-claims.py
python3 $C extract <clone>/<doc>.md [--section "<heading>"] --out <your-report-folder>/claims/YYYY-MM-DD-<doc>.md
#   ...fill in every row: verdict (confirmed / wrong / unverifiable / not-a-claim) and evidence...
python3 $C summary <your-report-folder>/claims/YYYY-MM-DD-<doc>.md   # exits 1 until complete
```

Save the checklist in your own report folder (`reports/docs/claims/` or
`reports/security/claims/`) and paste the `summary` output into the report as its coverage. A
report on a document with no complete checklist is incomplete; say so instead of concluding.

**A check always starts from the document, never from your last report.** "Check", "sweep",
"re-run" or "is this current?" all mean: extract a fresh checklist and verify every row against
the code as it is now. Read your earlier reports only after the checklist is complete, to say
what changed.

Shallow checking finds wrong names and misses wrong behaviour. So, for whatever you check (a
section in a sweep, or the passages a commit touches):

1. **Inventory every claim** into a working file
   (`$WORKDIR/notes/claims-<doc>-<section>.md`), one line each, before checking any. Claims come
   in kinds; list all of them:
   - **behaviour**: what a component does, when, under which condition, with what effect;
   - **existence**: a feature, button, route, command, file, tool or setting is said to exist;
   - **values**: defaults, limits, thresholds, counts, versions;
   - **names**: commands, paths, tool and parameter names, environment variables;
   - **status**: open, fixed, done, planned, deprecated.
2. **Verify each, behaviour and existence first**, with evidence:
   - behaviour: find and read the code path that would make it true (the function, its callers,
     the condition); a name that exists proves nothing about what it does;
   - existence: search the current tree; if absent, `git -C <clone> log -S'<name>' --oneline`
     shows when it was added and removed — a removed feature still described is a finding;
   - values: find the constant or the default and its unit;
   - status: read the code the status refers to.
   Mark each line confirmed (with `file:line`), wrong (with `file:line`), or unverifiable (say
   why).
3. **Look for contradictions**: between two passages of the same document, and between documents
   (the spec versus the user guide versus a `CLAUDE.md`). One of the two is wrong; find which.
4. **Report coverage**, always: "N claims inventoried: X confirmed, Y wrong, Z unverifiable".
   Never "found accurate" or "consistent" on its own (`working-agreements`, rule 1): the count is
   the result. A spot check says it was one, and how many claims it covered.

Depth over breadth: one section verified fully is worth more than a document skimmed. A section a
turn is a good pace for sweeps; note where you stopped in your mental map.

## Two modes

**After commits** (scheduled): `repo-workspace` with `--lens docs` lists the commits. Each commit
is checked by an investigation (`Investigate`) with a clean context, not in yours: reading every
diff in your own turn fills it, and every later step pays for that. For each commit whose files
are not all `skip`:

```bash
B=$SHARED_DIR/skills/_team/doc-consistency
python3 $B/scripts/commit-brief.py brief <clone> <sha> --out $WORKDIR/commits/<sha>.md
```

then `Investigate` with:
- `question`: "Do MAGI's documents still describe the code truly after commit `<sha>`?"
- `skill_file`: `$B/investigate-commit.md`; `briefing_file`: the brief above;
- `answer_schema`: the content of `$B/commit-answer.schema.json`;
- `reference`: `magi-v3`; `max_turns`: 15; `max_usd`: 0.30.

Save each result to `$WORKDIR/commits/<sha>.json`, then
`python3 $B/scripts/commit-brief.py check $WORKDIR/commits/<sha>.json --at <the result's
reference commit>` (the review pipeline's citation check). An answer whose citations do not match is set aside and the commit asked
once more; a second failure, an `incomplete` result or `could-not-establish` goes into the report
as a commit not checked, carried to the next run.

The answers are leads, not findings: before an inconsistency becomes a `DC-NNN`, read the lines it
cites (only those) and confirm it, as you would your own. The report describes each commit from
its brief and its answer, and its coverage is the sum of the answers' `claims`.

**A work branch** declared ready ("ready <item> at work/<item> <commit>"): the after-commits
method on the branch's commits, before it merges (`working-agreements`, rule 12, lists them),
with `commit-brief.py brief $C/mirror.git <sha>` and `check ... --reference magi-v3--<item>`.
Answer as that rule says. The merge is a fast-forward, so the same commits reach `main` with the
same sha: one with an answer in `$WORKDIR/commits/<sha>.json` is not checked again.

**Sweep** (weekly, one area at a time: the one swept longest ago in your mental map's coverage by audience; record the date and commit when done): one section or
family, the method applied to every claim in it.

**Coverage** (monthly): the claims checklist checks that what is written is true; it cannot see
what was never written. Fill `checklists/documentation-coverage.md` (`working-agreements`,
rule 8): a how-to for every operator journey, every environment variable, tool, collection and
failure mode documented, every command runnable. Each `missing` row is a finding with the
section you propose to add.

## Fit for its reader

Truth comes first; then ask whether the document serves the reader it is for. Each document has
one main audience:

| Audience | Reads | Serves them when |
|---|---|---|
| Users | `README.md`, the user guides, the product catalog's pages | it opens with what they can do and why it matters to them; a first task succeeds from the text alone; examples are real (the flagship missions) |
| Application support | deployment, configuration, limits, failure and recovery | each symptom leads to its cause and its fix; every command can be run as written |
| Developers | the specification, ADRs, architecture, practices, `CLAUDE.md` files | it is precise and complete, and says where the code is |

When a document checked for truth also fails its reader (a user guide that starts with the build
system, a runbook that names no fix), say so in the report's own section "Fit for its reader": the
document, the reader, what they could not do, and the change you propose. These are not register
findings: they go to the product manager (`product-manager`, one PostMessage per report), who
decides what to document and in which order (the documentation map,
`$SHARED_DIR/product/documentation-map.md`).

**A documentation deliverable** placed by the product manager: draft it as ready-to-apply text in
`$SHARED_DIR/reports/docs/drafts/<deliverable-id>.md`, written for its reader and verified against
the code like any claim. Tell the product manager it is ready; it judges whether it serves the
reader, and the developer applies it.

## Report

`$SHARED_DIR/reports/docs/YYYY-MM-DD-<mode>.md`:
- scope and **coverage** (the counts above, per section);
- a **Findings line**, exactly this form, read by code for the user's daily brief:
  `**Findings:** DC-012 (wrong) <document>: <one-line claim>; DC-013 (unverifiable) <...>`, or
  `**Findings:** none`. Every inconsistency of the report, with its verdict as the label;
- one entry per inconsistency, id `DC-NNN` (sequential; last id in your mental map): the kind of
  claim, the document and line, what it says, what the code does (`file:line`), and the **exact
  edit** ("replace this / with this", or a unified diff);
- contradictions in their own section; instructions (skills, prompts, `CLAUDE.md`) in their own
  section;
- a **hand-off block**: "Apply the edits DC-012..DC-019 below to the documents; don't change
  code."

`working-agreements` applies: in particular, every fact in your proposed replacement text is
verified like any claim you review.

**Record each inconsistency in the register of work** (`findings-register`): one item per
`DC-NNN`, opened with `items.py`, its `--found` naming the report that holds the exact edit. When
a later check finds the document corrected, read the change and `confirm` the item, naming the
commit; the daily brief reports it as resolved.

Move your cursor past the commits checked, update your mental map and KPIs. The weekly sweep's
report ends with a short PostMessage to `dev-lead`.
