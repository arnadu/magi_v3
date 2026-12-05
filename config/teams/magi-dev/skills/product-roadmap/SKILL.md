---
name: product-roadmap
description: MAGI's roadmap as a keyed file (roadmap.json) — themes, deliverables with stable ids and parts (GOV-1, GOV-1.2), the ranked priorities, the catalog gaps, the open issues' triage, questions for the sponsor — how the product manager keeps it with the sponsor and the users, how it is checked and published, and how the development lead reads it.
---

# The product roadmap

MAGI's roadmap is one JSON file. Its published version is `docs/roadmap.json` in the repository
(read it in the reference copy, `/var/lib/magi/reference/magi-v3/current/docs/roadmap.json`), and
`MAGI_V3_ROADMAP.md` is the view generated from it. The product manager keeps a working copy,
`$SHARED_DIR/product/roadmap.json`, and changes it with the sponsor. The developer and the
sponsor transcribe it into the repository, which publishes it.

## What is in it

- **`vision`**: what MAGI is for, in a paragraph.
- **`themes`**: the large areas of work, each with an `id` (`SPEND`), a `title` and its `intent`.
- **`deliverables`**: outcomes a user would notice.

  | Field | What it holds |
  |---|---|
  | `id` | `THEME-N`, or `THEME-N.M` for a part of `THEME-N`; never reused, never changed. It is the key everyone cites: priorities, the development lead's pick, a commit's `Closes-item:` |
  | `theme`, `parent` | where it belongs; a part names its parent, and its id starts with the parent's |
  | `title` | the outcome in a few words, as a user would say it |
  | `status` | `planned`, `in-progress`, `done`, `parked` (with `parkedReason`), `dropped` |
  | `sprint` | the sprint label, once it has one |
  | `forWhom` | who notices the change: operator, sponsor, developer, agents, users |
  | `concerns` | which of the sponsor's concerns it serves: `spend`, `architecture-security`, `code-quality`, `adoption` |
  | `problem` | what goes wrong today, for whom, with the evidence |
  | `doneWhen` | what is true when it is done, stated so it can be checked |
  | `includes` | `issues` (numbers), `docs` (repository paths: plans, ADRs), `findings`, `other` |
  | `dependsOn` | ids that must be done first |
  | `size`, `notes` | an estimate and where it comes from; anything else a reader needs |

- **`priorities`**: the ranked deliverables to do next, each with its `reason`, `by` (`sponsor`
  for a decision, `proposed` when not yet decided) and `date`. Only planned or in-progress
  deliverables are ranked.
- **`catalogGaps`**: where the code does not yet do what the product catalog says, each with the
  deliverable that closes it.
- **`issueTriage`**: open issues outside the deliverables. `leftToTheLead` holds the defects,
  security and code quality the development lead weighs with the findings register;
  `fixedToClose` holds issues fixed with the issue still open.
- **`questions`**: open questions for the sponsor, with the date raised.
- **`history`**: one line per past sprint; the detail is in `docs/implementation-history.md`.

## Keeping it (the product manager)

1. **Gather every source:**
   - the open GitHub issues;
   - the sponsor's decisions and requests;
   - the reports of users and missions (the copilots, the QA journeys, the reviewers' findings
     that reveal a missing capability);
   - the plans and ADRs in the repository.
2. **Place what is new.**
   - A new issue goes into the deliverable it belongs to, or a new deliverable, or the issue
     triage. Every open issue is placed exactly once.
   - A need with no issue becomes a deliverable, or a part of one.
3. **Write deliverables for a reader who was not there.** Say the problem with its evidence, and
   a `doneWhen` that can be checked. Split a deliverable into parts when it has stages that are
   delivered separately.
4. **Rank with the sponsor.** Mark each rank as the sponsor's decision or your proposal; never
   present a proposal as decided. Put what you cannot settle under `questions`.
5. **Keep statuses true.**
   - A deliverable the developer finished becomes `done`; check it in the commits.
   - One no longer wanted becomes `dropped`, with the reason in `notes`.
   - When something ships, add the line in `history`.
6. **Check before publishing.** First list the open issues:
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
   It fails on a duplicate or unknown id, a part whose id does not start with its parent's, an
   unknown theme or dependency, a parked deliverable without its reason, a priority that is not
   planned or in progress or has no reason, a cited document that does not exist, an issue placed
   twice, or an open issue placed nowhere.
7. **Publish through the sponsor.** Tell the sponsor what changed since the published version.
   The developer copies the file into the repository and regenerates the view (`roadmap.py
   render`).

## Reading it (the development lead)

The `priorities`, in order, are the product's candidates; the first not yet done is the product's
next item. Read its `problem`, `doneWhen`, `dependsOn` and `size`, and open the issues and
documents it links when the decision turns on them. Cite deliverables by `id`. Never reorder the
priorities; if one is unclear, or a need you see is in no deliverable, ask the product manager.
