---
name: product-backlog
description: The product priorities of MAGI — the keyed file team/product-priorities.json (items P-NN with problem, done-when, linked issues and roadmap rows, dependencies, concerns, rank and its reason), how the product manager gathers and maintains it from the roadmap, the GitHub issues, the sponsor and the users, and how the development lead reads it.
---

# The product backlog

`$SHARED_DIR/team/product-priorities.json` holds what MAGI should become next, as outcomes for the
people who use it. The product manager maintains it; the development lead reads it, and decides
each time whether the first unfinished ranked item goes ahead or waits behind something else
(skill `next-item`). The sponsor reads `product-priorities.md`, generated from the JSON.

## An item

| Field | What it holds |
|---|---|
| `id` | `P-NN`, never reused, unchanged when the order changes: the key everyone cites (the lead's pick, a commit's `Closes-item:`) |
| `title` | the outcome in a few words, as a user would say it |
| `state` | `ranked` (in the order), `unranked` (waiting for the sponsor), `not-now` (with `notNowReason`), `done` |
| `rank` | ranked items only: 1, 2, 3… without gaps |
| `progress` | `not-started`, `in-progress`, `done` |
| `forWhom` | who notices the change: operator, sponsor, developer, agents, users |
| `concerns` | which of the sponsor's concerns it serves: `spend`, `architecture-security`, `code-quality`, `adoption` |
| `problem` | what goes wrong today, and for whom, with the evidence |
| `doneWhen` | what is true when it is done, stated so it can be checked |
| `includes` | `issues` (numbers), `roadmap` (sprint numbers, or "Near-term: <row>", "Post-MVP: <row>"), `catalogGaps`, `findings`, `other` |
| `dependsOn` | ids of items that must be done first |
| `size` | an estimate, and where it comes from |
| `rankReason` | ranked items: `text`, `by` (`sponsor` for a decision, `proposed` when not yet decided) and `date` |

Two lists sit beside the items: `leftToTheLead` (open issues that are defects, security or code
quality rather than product: the lead weighs them with the findings register) and
`fixedToClose` (fixed, the issue still open).

## Maintaining it (the product manager)

1. **Gather every source:**
   - the roadmap (`MAGI_V3_ROADMAP.md`): the sprint rows, near-term candidates, backlogs,
     catalog gaps and post-MVP table;
   - every open GitHub issue;
   - the sponsor's decisions and requests;
   - what users and missions report: the copilots' reports, the QA journeys, usage.
2. **Cluster into outcomes.** An item is a change a user would notice, not a sprint or a
   component. Several issues and roadmap rows often make one item.
3. **Describe each item** with the fields above. Write `problem` and `doneWhen` for a reader
   who was not in the discussion.
4. **Place every open issue exactly once:** in one item's `includes.issues`, in `leftToTheLead`,
   or in `fixedToClose`.
5. **Rank with the sponsor.** Say which ranks are the sponsor's decisions and which are your
   proposals (`rankReason.by`). Never present a proposal as decided.
6. **Check and publish:**
   ```bash
   gh issue list --state open --limit 200 --json number -q '.[].number' > open.txt
   python3 <skills>/product-backlog/scripts/priorities.py check product-priorities.json --open-issues open.txt
   python3 <skills>/product-backlog/scripts/priorities.py render product-priorities.json > product-priorities.md
   ```
   `check` fails on a duplicate or unknown id, a gap in the ranks, a ranked item without its
   reason, an issue placed twice, or an open issue placed nowhere.
7. **Keep it current.** Place a new issue or roadmap change when it appears. Review the whole
   list with the sponsor at a regular interval. A roadmap row found stale is corrected in the
   roadmap too.

## Reading it (the development lead)

The ranked items in order are the product's candidates. The first not yet done is the product's
next item. Read its `problem`, `doneWhen`, `dependsOn` and `size`, and open the issues and roadmap
rows it links when the decision turns on them. Cite items by `id`. If an item is unclear, or a
need you see is in no item, ask the product manager; never reorder the ranks yourself.
