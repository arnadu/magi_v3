---
name: findings-register
description: The mission's register of work — one append-only event log (reports/register/events.jsonl) written only through items.py; ids by area (MD security, CR code, DC documentation, QA journeys); how to open, verify, update, route and close an item, the life cycle from verified to done, deadlines by severity, de-duplication, and how fixes are verified.
---

# The register of work

The register is one log, `$SHARED_DIR/reports/register/events.jsonl`: every change to every
finding is one line, only ever added. An item's current state is the replay of its lines. The
daily brief, the report gate, the development lead and Claude Code read it. You never edit the
log: every change goes through `items.py`, which checks the change, records who made it (your OS
identity, which is your agent id) and refuses what the policy does not allow.

```bash
I="python3 $SHARED_DIR/skills/_team/findings-register/scripts/items.py $SHARED_DIR/reports/register"
$I list --open                 # the open items in the lead's order; --owner <you> for yours, --json for scripts
$I show CR-017                 # one item, its fields and its whole history
$I check                       # every line valid, every move allowed when it was made
```

The official tracker in the repository (`docs/security/findings.md`) is separate: a finding gets
an official `F-NNN` only when the user accepts it into the repository, and that id becomes an
alias of the item.

## Ids and owners

| Prefix | Area | Owner |
|---|---|---|
| `MD-` | security | appsec |
| `CR-` | code | code-reviewer |
| `DC-` | documentation | documenter |
| `QA-` | journeys | qa-lead |

You open and change only the items with your prefix; `items.py` refuses the others. Ids are three
digits, sequential within the prefix, never reused: the next is the highest of `$I list | grep
'^<prefix>-'`, plus one.

## Opening an item

Only once you have verified it in the code (a lead is not an item):

```bash
$I open CR-031 --title "lock never released on the error path" --area code --severity HIGH \
  --where packages/agent-runtime-worker/src/job-runner.ts:358 \
  --found "pipeline lead piece:...#startJob, run 20261205T002037Z" \
  --path "What goes wrong, for whom, when; for security, who controls what and what it achieves" \
  --verified "What you read to confirm it, at which commit" \
  --fix-proposed "One concrete change" \
  [--route appsec] [--alias cs-12] [--alias F-079] --note "Opened after verifying the lead"
```

The day you open it starts its deadline. **Severity** is the area's, and each is a time limit:

| Severity | Fixed within | Security | Code | Documentation |
|---|---|---|---|---|
| CRITICAL | 7 days | exploitable now, high impact | — | — |
| HIGH | 30 days | the impact of exploitation (`security-judgement`) | can lose data, money or availability, or block a release | sends a reader down a wrong path on behaviour |
| MEDIUM | 90 days | | a defect with a workaround, or debt that will cost the next change | a wrong value or name; something missing a reader needs |
| LOW | 180 days | | minor | wording, or something missing nobody needs yet |

Something missing (a document, a section, a how-to) is not a wrong statement and is never HIGH.

**A GitHub issue left to the development lead** (its roadmap row says `placement: lead`, with a
kind: `security` is appsec's, `bug` and `quality` the code reviewer's) is a lead like any other:
verify it in the code, then open an item with `--alias #<number>`, or tell the lead why it is not
a defect. The lead orders it with the rest of the register.

**Route** names another reviewer the item also concerns: every `CR-` item the code reviewer
verifies as a security defect is routed to appsec. That reviewer adds its view with `$I note
<id> --note "..."`; it never changes the rest.

## The life cycle

```
verified ──► placed ──► in progress ──► fixed ──► done
   │           │                          └─► placed (reopen: the fix does not hold)
   └───────────┴──► closed (mistake · no longer a finding · duplicate · accepted risk · withdrawn)
```

- **verified**: you opened it. **placed** and **in progress** are the development lead's moves:
  placing an item puts it in the lead's line of open items (skill `next-item`, "Keep the line").
- **fixed**: a commit or a closed alert claims a fix; code records it (below).
- **done**: you read the fix and confirmed it: `$I confirm <id> --note "what you read, at which
  commit"`.
- **closed**, with a reason: `$I close <id> --reason mistake --note "why, and the code that shows
  it"`. `duplicate` and `accepted risk` also need `--ref` (the other item, or the user's decision:
  the mail it came in). **There is no "not worth fixing"**: a finding that seems not worth its
  cost goes to the development lead, and the user decides whether to fix it or accept it for a
  period.

Changing what an item says: `$I update <id> --path "..." --note "why"`. Changing its kind, area or
severity: `$I reclassify <id> --severity LOW --note "why, with the evidence"`. A security
finding shown not to be one becomes an ordinary code finding, keeps its date, and is still
fixed. Anything worth recording without a change (you reported it to the user, the user
answered): `$I note <id> --note "..."`.

**What addresses an item.** An item names the roadmap deliverables that address it, each with
how: `--deliverable <id> --how "what it does for this item"` on `open`, `update` or `place`.
Links add up (an item may need several deliverables, a deliverable answers several items);
linking a deliverable again changes its `how`; `--unlink <id>` removes one. The id is the
deliverable's in the roadmap (`$SHARED_DIR/product/roadmap.json`); `$I check --roadmap
$SHARED_DIR/product/roadmap.json` lists links to a deliverable it does not have. This is not
`--parent`, which marks a defect found on a deliverable's work branch (skill `code-queue`).

**A lead you dismissed** does not become an item: add a line to your dismissed list,
`dismissed-<your agent id>.md` in the same folder, with the lead's item id and run stamp, the
reason, and the file and line that show it. The triage status reads both, so a lead counts as
handled once its item id is in either.

## A claimed fix

The developer marks a fix in the commit message with a trailer, `Fixes-finding: CR-009` (ids
only). Your hourly job's `fix_claims.py` records a `fix` event naming the commit and sends you a
mail "Fix claimed: <ids>"; the alert-triage job does the same when a code-scanning alert an item
names (`cs-<number>`) is no longer open on GitHub. For each id:
1. `$I show <id>`, then the commit (`git -C <mirror> show <commit>`), or for an alert, the code at
   the item's citations at the reference copy's current commit.
2. Does the change close the failure path the item describes, and its variants? Is there a test
   that fails without it? Read it; do not take the commit message's word for it.
3. It holds: `$I confirm <id> --note "..."`, naming the commit and what you read. It does not, or
   only partly: `$I reopen <id> --note "what is still open, and where"`, and say so in your next
   summary.
4. **Fixed on a work branch**, before it merges (a defect with `parent: <deliverable>`, named in the
   developer's "ready" mail): the same steps on the branch's copy (`working-agreements`, rule 12),
   then `$I fix <id> --ref "work/<item> <commit>"` and `$I confirm <id> --note "..."` at once. When
   the branch merges, the job finds the item done and announces nothing.
5. An alert dismissed on GitHub with no fix in the code: reopen it, note who dismissed it and
   why if the alert says, and keep it open until the user decides (`accepted risk` needs their
   word).

## A verdict from the developer

The developer may answer an item by mail: a mistake (with the reason and the code that shows
it), or the user's acceptance of a risk. Record it with the reason as given and `--ref` naming the
mail. A mistake also gets a lesson in your mental map: what in the lead misled you, and what to
check next time. If you disagree, keep the item open, note your reason, and put it under
questions for the development lead.

## The gate

The report gate checks every item whose text changed, as it checks reports. A rejected item
stays, marked rejected in `reports/gate/ledger.md`, and you are sent the references not found:
correct each with `update`, or remove the claim that rests on it. Still rejected a day later, or
rejected twice, it is reported to the mission copilot; a finding you remove to pass is recorded
as withdrawn.

## Rules

- **De-duplicate before opening.** Search the register (`$I list`, and `grep` the log for the
  file) and the official tracker for the file and the pattern.
- **Verify fixes yourself**, as above. Only then `confirm`.
- **Tell the development lead.** When you open a CRITICAL or HIGH item, or raise one to either,
  PostMessage `dev-lead` its id and title in one line: it decides whether the item changes what
  the developer works on next (skill next-item).
- **Keep the summary current.** After every change to your items, update the findings summary in
  your mental map (counts by severity and state, the top open items), and the KPIs you own.
- **Never write the log by hand.** A line written around `items.py` is reported by `check` and
  in the daily brief, and left out of every count.
- The register is private to the mission. Never copy an unfixed finding anywhere public.

## Monthly review

Once a month, for each of your items not yet done or closed:
- still present at the reference copy's current commit? Open its citations; if the code changed,
  re-check the claim, and if it is gone, find the commit that removed it and close it as `no
  longer a finding` with `--ref` naming that commit.
- past its deadline? Say so in your next summary, with what it waits for.

Then update every KPI you own that the register establishes, naming the counts it comes from;
report the others as unknown. Done when every open item of yours has a note of this month.

## Importing the official tracker (appsec, onboarding)

For each open row of `docs/security/findings.md` not yet an alias of an item, open an item with
the `F-NNN` as `--alias`, and your own one-line assessment of whether it still applies to the
current code. Also list open GitHub issues labelled `security` (read them at
`https://github.com/<owner>/<repo>/issues?q=is%3Aopen+label%3Asecurity` with FetchUrl).
