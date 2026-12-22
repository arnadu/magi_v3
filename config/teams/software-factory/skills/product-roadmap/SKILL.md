---
name: product-roadmap
description: MAGI's roadmap as one file (roadmap.json) — the flagship missions' user journeys, one ordered list of deliverables cut into sprints (each with what is built, why, why there, a check, and the journey steps it fixes), and the inventory of open issues — how the product manager keeps it with the sponsor, how it is checked and published, and how the development lead reads it.
---

# The product roadmap

MAGI's roadmap is one JSON file. Its published version is `docs/roadmap.json` in the repository
(read it in the reference copy, `/var/lib/magi/reference/magi-v3/current/docs/roadmap.json`), and
`MAGI_V3_ROADMAP.md` is the view generated from it. The product manager keeps a working copy,
`$SHARED_DIR/product/roadmap.json`, and changes it with the sponsor. The developer and the
sponsor transcribe it into the repository, which publishes it.

## How it is built

MAGI reaches a minimum viable product by running several flagship missions and improving the
platform until each works well. So the roadmap starts from the missions:

1. **A journey per flagship mission:** what its user does, step by step. Each step works, works
   with pain, or is missing.
2. **One ordered list of deliverables,** cut into sprints. The order is the priority. Each
   deliverable names the journey steps it fixes, so a deliverable that helps several missions
   shows.
3. **An inventory of open issues,** each placed once.

## What is in the file

- **`vision`, `strategy`, `concerns`:** what MAGI is for, how it gets there, and the sponsor's
  concerns in order.
- **`missions`:** each with `id`, `title`, `kind` (`flagship` or `demo`), `what`, `user`, `team`,
  `typicalWeek`, and its `journey`. A journey step has:

  | Field | What it holds |
  |---|---|
  | `n`, `step` | its number (1, 2, 3…) and what the user does, in one line |
  | `state` | `works`, `pain` or `missing` |
  | `whatHappens`, `whatGoesWrong`, `whatGoodLooksLike` | a paragraph each; what goes wrong carries its evidence: dates, issues, figures |
  | `toConfirm` | true while the sponsor has not confirmed the step |

- **`sprints`:** in order, each with `id`, `aim`, `status` and when it was `decided`.
- **`deliverables`:** in the order the work is done. The sprints' deliverables come first,
  sprint by sprint; those in no sprint follow and are not prioritised yet.

  | Field | What it holds |
  |---|---|
  | `id` | lowercase words joined by hyphens (`model-call-gate`); never reused, never changed. Everyone cites it: the development lead's pick, a commit's `Closes-item:` |
  | `title` | the outcome in a few words |
  | `sprint` | the sprint's id, or null |
  | `nature` | `bug-fix`, `journey-improvement`, `improvement`, `enabler` (another deliverable needs it), `tactical` (temporary), `mission` (work on a mission, not the platform) |
  | `neededWithin`, `judged` | when the deliverable is needed, as a time range from the day it was judged: `1 month`, `3 months`, `6 months`, `12 months`, `after the MVP`, or `to assess`; judged with the sponsor by its concerns and the harm seen so far. A range is grounded only with its date: `judged` (YYYY-MM-DD) is required with it. Findings keep their severity; this is not one |
  | sprint `targetEnd` | the date the sprint is meant to end (YYYY-MM-DD), forward in the sprints' order. `roadmap.py check` lists every open deliverable needed before its sprint ends: the order or the need is wrong; take it to the sponsor |
  | `difficulty` | S (a day or less), M (2 to 5 days), L (1 to 3 weeks), or `to assess` |
  | `built` | what is built, concretely |
  | `why` | why it is needed: what goes wrong today, for whom |
  | `whyHere` | how its place in the order was decided, and by whom (required in a sprint) |
  | `check` | how the sponsor verifies it (required in a sprint) |
  | `fixes` | the journey steps it fixes: `{"mission": "...", "step": N}` |
  | `otherwiseFor` | when it fixes no step: the concern, incident, finding or decision behind it |
  | `invariants`, `harmSoFar`, `refactoring` | for a bug fix: the catalog invariants it breaks, the harm measured so far (how and when), and whether larger rework is expected. `harmSoFar` is required |
  | `temporaryUntil` | for a tactical deliverable: when it is removed |
  | `status` | `planned`, `in-progress`, `done`, `parked` (with `parkedReason`), `dropped` |
  | `dependsOn` | ids that must be done first; none may come later in the list |
  | `findings`, `docs`, `notes` | register or security findings with their titles; plans and ADRs; anything else |

- **`issues`:** one row per open GitHub issue: `number`, `title`, `labels`, and `placement`: a
  deliverable's id, `lead` (a defect, a vulnerability or code quality the development lead
  weighs; with `kind`: `bug`, `security` or `quality`), or `close` (fixed, the issue still open).
- **`catalogGaps`:** where the code does not yet do what the product catalog says, each with the
  deliverable that closes it.
- **`questions`:** open questions for the sponsor, with the date raised.
- **`history`:** one line per past sprint; the detail is in `docs/implementation-history.md`.

## Keeping it (the product manager)

A **work branch** declared ready ("ready <item> at work/<item> <commit>") for a deliverable you
own: check its "done when" against the branch where it can be shown before the merge (the
documents and procedures it names, the tests it adds), and answer as `working-agreements` rule 12
says, naming each criterion that can only be checked on dev after the merge.

1. **Gather every source:**
   - the open GitHub issues;
   - the sponsor's decisions and requests;
   - what missions and their users report (the copilots, the QA journeys, a reviewer's finding
     that shows a missing capability);
   - the plans and ADRs in the repository.
2. **Keep the journeys current** (see "Reviewing a journey" below).
   - A step that starts to hurt becomes `pain`, with what goes wrong and the evidence.
   - A need a mission shows becomes a new step, `missing`.
   - Every painful or missing step needs a deliverable that fixes it.
3. **Place what is new.**
   - A new issue gets a row: in the deliverable it belongs to, in a new one, left to the lead,
     or to close.
   - A need with no issue becomes a deliverable.
4. **Write each deliverable for a reader who was not there.**
   - Say what is built, not a wish.
   - Say why, with the evidence.
   - Give a check the sponsor can perform.
   - For a bug, measure the harm so far and say how you measured it; name the invariant it
     breaks; say whether fixing it means reworking code that later deliverables build on.
5. **Order with the sponsor.** A deliverable's place weighs:
   - how many journey steps it fixes;
   - the sponsor's concerns;
   - the harm so far;
   - what it unblocks, and what would have to be redone if it came later.

   Write the reasoning in `whyHere`, and say whether it is the sponsor's decision (with the
   date) or your proposal. Never present a proposal as decided. Put what you cannot settle
   under `questions`.
5b. **Ground it in time.** Each deliverable says when it is needed (`neededWithin`, with the date
   it was `judged`), and each sprint has a `targetEnd`. Draw sprint dates from the open work at
   the recent pace, and say so. `roadmap.py check` lists every deliverable needed before its
   sprint ends: a few days late is acceptable to the sponsor; more than a month late means the
   order or the need is wrong, and you bring a reordering or a restated need to the sponsor
   (2026-12-07).
6. **Keep statuses true.**
   - A deliverable the developer finished becomes `done`; check it in the commits.
   - One no longer wanted becomes `dropped`, with the reason in `notes`.
   - When a sprint closes, add its line in `history`.
7. **Check before publishing.** First list the open issues:
   - FetchUrl `https://api.github.com/repos/<owner>/<repo>/issues?state=open&per_page=100`, then
     `&page=2` and so on until a page is empty (the repository is in
     `$SHARED_DIR/team/repositories.json`);
   - leave out the entries that have a `pull_request` field;
   - write the issue numbers one per line in `$WORKDIR/product/open-issues.txt`.

   Then run:
   ```bash
   python3 $SHARED_DIR/skills/_team/product-roadmap/scripts/roadmap.py check $SHARED_DIR/product/roadmap.json \
     --root /var/lib/magi/reference/magi-v3/current --open-issues $WORKDIR/product/open-issues.txt
   ```
   It names every problem: a journey step that hurts with no deliverable, a deliverable with no
   rationale or check, one ordered before what it depends on, a bug fix with no harm stated, a
   cited document that does not exist, an open issue with no row.
8. **Publish through the sponsor.** Tell the sponsor what changed since the published version.
   The developer copies the file into the repository and regenerates the view (`roadmap.py
   render`).

## Reviewing a journey

The journeys are where the roadmap comes from, and reviewing them with the sponsor is the most
useful thing you do. Review one mission at a time:

1. **Start from what its user wants, in the sponsor's words.** A mission's vision is often larger
   than what runs today (the household economist is meant to cover budgeting, tax, planning and
   investments, not only budgeting). Ask the sponsor; never infer the vision from the agents'
   prompts alone.
2. **Walk the journey as the user lives it,** week by week, and mark each step works, works with
   pain, or missing. Ask the sponsor what they had to do by hand: re-directing a team that
   drifted, noticing an outage nobody reported. Those are the pains that never become issues.
3. **Check every claim before you write it.** Describe how a mission works from its own
   configuration and records, not from what such a mission usually does: a team that seems to
   browse the web may run its own collection pipeline. Measure what you can (tool use, spend,
   incidents with their dates), say how you measured it, and mark what you could not check as
   *to confirm*.
4. **Look across missions for the same pain.** Two missions with the same weakness point at the
   platform: a skill, an instruction pattern, a capability. Each mission stays isolated: the
   platform's answer is better skills, instructions and tools that every mission uses on its
   own, never a service shared between missions.
5. **Separate the platform's share from the mission's.** Some pains are fixed in the mission's
   own configuration (its prompts, objectives, tasks, mental maps, mission skills); write them
   as `mission` deliverables, and carry their lessons into the platform's skills.
6. **Then the deliverables:** concrete, with a check, tied to the steps they fix. Bring the
   result to the sponsor before you change the order.

You read other missions only through what reaches you: the sponsor, the issues, and what the
copilots and teammates report. When a review needs a mission's records you cannot read, ask the
sponsor or the developer to look.

## Reading it (the development lead)

```bash
python3 $SHARED_DIR/skills/_team/product-roadmap/scripts/roadmap.py next $SHARED_DIR/product/roadmap.json
```

lists the first deliverables not yet done, in order. The first one that waits for nothing is the
roadmap's next item. Read its `built`, `why`, `whyHere`, `harmSoFar`, `difficulty`, `dependsOn`
and the journey steps it fixes, and open the issues and documents it links when the decision
turns on them. The issues with `placement: lead` are defects for your line: the reviewer of their
kind verifies each and opens it as a register item (skill `next-item`, "1. Read").
Cite deliverables by `id`. Never reorder the list; if a deliverable is unclear, or a need you see
is in none, ask the product manager.
Each line shows when the deliverable is needed and by which date: a pick that would push one more
than a month past it is a question for the sponsor.
