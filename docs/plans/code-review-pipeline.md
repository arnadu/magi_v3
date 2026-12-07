# The code reviewer on the review pipeline

**Status:** proposed 2026-11-28, for the sponsor's approval. Part of closing sprint 30 (Software Factory
phase 0): the code reviewer returns, then sprint 30 closes and the reliability work of 28h starts.

## Why

The code reviewer was paused on 2026-11-23: each of its last three reports was rejected by the
citation gate (6, 7 and 9 references that do not exist). It read batches of six to ten commits in
one long context, answered a broad question ("review these commits") and wrote a narrative
report, with nothing checking its claims as it went. Appsec failed the same way and came back on
the review pipeline ([ADR-0040](../adr/0040-work-queues.md)): one narrow question per item, a
clean-context investigation for each, a fixed answer form, citations checked by code, and a record
per item. This plan puts the code reviewer on the same pattern, and changes one step of the
pattern for every reviewer: where the second opinion is spent.

## The pattern: four reviewers, four jobs, one register

```
                              A change lands on main
                                        │
                 CI's tools run; results stored in GitHub code scanning
                                        │
═══ four scheduled jobs, one per reviewer: code drives, Investigate sub-agents answer, ═══
═══ the reviewer agents take no part ═══════════════════════════════════════════════════
       │                   │                    │                      │
  Code reviewer's job  QA lead's job       Appsec's job           Documenter's job
                       (later)             (built, hourly)        (later)
       │                   │                    │                      │
  queue: changed       queue: journeys     queue: alerts,         queue: changed
  code, piece by       the change          watched guards         docs, and passages
  piece                touches                                    citing changed code
       │                   │                    │                      │
  Investigate each     Investigate each    Investigate each       Investigate each
  waiting item         waiting item        waiting item           waiting item
       │                   │                    │                      │
  citation check       citation check      citation check         citation check
  by code              by code             by code                by code
       │                   │                    │                      │
  a sample of          a sample of         a sample of            a sample of
  "no defect"          "no defect"         "no defect"            "no defect"
  re-checked           re-checked          re-checked             re-checked
       │                   │                    │                      │
  leads                leads               leads                  leads
       │                   │                    │                      │
═══════╪═══════════════════╪═══ the agents ═════╪══════════════════════╪════════════════
       │                   │                    │                      │
  Code reviewer        QA lead              Appsec                 Documenter
      each reads the code behind its own leads, and decides:
      a finding, or dismissed with its reason
       │                   │                    │                      │
       └───────────────────┴─────────┬──────────┴──────────────────────┘
                                     ▼
            Shared findings register: one entry per finding, with its owner,
            area, routing and status; the report gate checks each new entry
                          ┌──────────┴──────────┐
                          ▼                     ▼
                Claude Code fixes        Daily brief ──► Sponsor decides
```

- **Four separate processes.** Each reviewer's job runs on its own schedule, as that reviewer
  (its Investigate calls are made and charged on its behalf), with its own queue, state and daily
  budget. A job that stalls, fails or spends its budget holds up only its own reviewer. What the
  columns share is the tools' results at the top, the pipeline's code (one script, run four
  times), and the register at the bottom. Only appsec's job is built today.
- **The jobs are code; the answers come from sub-agents.** The job decides what is investigated,
  in what order and within what budget. Each `Investigate` call is a sub-agent with a clean
  context that answers one item's questions in a fixed form. The reviewer agent is not involved
  until a lead reaches it.
- **Every citation is checked by code** before an answer counts. A defect citing a line, test or
  commit that does not exist never becomes a lead.
- **Positives go straight to the agent** as leads. The agent reads the code behind each one and
  decides, and Claude Code reads it again before fixing: two checks downstream of every positive.
- **The second opinion is spent on "no defect".** A false positive is caught downstream; a false
  negative is never looked at again until its code changes. So a share of the "no defect" answers
  is investigated a second time, by an investigator told to look for the defect the first one did
  not find. A disagreement becomes a lead marked `disputed`, and the agent sees both answers. The
  share is a parameter of each job (below).
- **Routing is an attribute.** An item one job finds to be another reviewer's concern (security,
  for the code reviewer) is added to that reviewer's queue; a register entry carries its owner
  and route. No arrow crosses between columns.
- **One register for all findings.** It generalises appsec's register
  (`reports/security/register.md`, `MD-NNN`) to every reviewer, so that code-review and
  documentation findings gain the status and resolution record they lack today, and the brief and
  Claude Code read one place.

### Why the second opinion moved

Appsec's triage record over its first 28 runs: 51 items answered "no defect", 1 defect not
confirmed by the second and third runs, none that survived to the agent, and the refuter never
ran. The confirmations protected only against the error that is caught downstream anyway, while
51 negatives were never looked at again. The citation check by code, which stays, already removes
the invented evidence that the confirmations were added to guard against.

### The re-check parameters

Set by the sponsor for each job, beside its budgets:

| Parameter | Range | Meaning | Proposed |
|---|---|---|---|
| `recheck-negatives` | 0–100 % | the share of "no defect" answers investigated a second time, chosen at random: 0 checks none, 100 checks every one | 20 % |
| `recheck-bands` | a list of bands | bands whose "no defect" answers are always re-checked, whatever the share | the top band (watched guards, critical and high alerts, trust-boundary files) |

`could-not-establish` is never counted as "no defect": it is recorded as unresolved and asked
again on the next run. The share of re-checked negatives that turned out to be defects is the
**false-negative rate**, a KPI each job reports: it tells the sponsor whether the share is enough.
These parameters, like the budgets, are job arguments today; they move into the mission's
configuration with the budgets (`platform.config-in-view`, roadmap catalog gaps).

## How a queue is kept

```
 Where items come from               The life of an item
 ─────────────────────               ───────────────────
 a new change on main ──┐
 a new tool result ─────┼──► waiting ──Investigate──► no defect ──► kept until its
 a new alert ───────────┘       ▲                       │           code changes or
                                │                       │           it ages out
 results that existed           │                       └─(sample)─► re-checked:
 when a tool is first           │                           agrees ──► kept
 switched on ──► waiting,       │                           disagrees ──► a lead, disputed
 lowest priority                │
                                │                     ──► defect ──► a lead ──► the agent:
 a tool result GitHub closes    │                                    finding or dismissed
 (the code was fixed)           │                     ──► could not establish, incomplete:
   ──► item closed              │                          asked again once, then set aside
                                │
                                └── its code changed again, or its verdict aged out
```

Items are taken highest priority first until the day's budget is spent; what is not reached waits,
and its age is shown in the daily brief by band. A verdict is kept until a file it depends on
changes or it is older than its risk class allows (ADR-0040).

## The register, and the citation gate

**The register** has one entry per finding, in the format appsec uses today, with three
attributes added: `owner` (the reviewer that verified it), `area` (security, code, docs,
journeys) and `route` (the reviewer it concerns, when not its owner). Ids stay area-prefixed, and
distinct from the official tracker's `F-NNN`: `MD-` for security, `CR-` for code, `DC-` for
documentation, `QA-` for journeys. Its life cycle is appsec's: `new`, `reported`, `accepted`
(with the official `F-NNN` once it enters the repository's tracker), `fix proposed`, `fixed,
verified` (the owner read the fix); or `accepted risk`, `false positive`, `duplicate`.

**Two citation checks, at two points.** Inside each job, code checks every citation an
investigator makes (above). At the end, the report gate checks what an agent writes itself: each
new or changed register entry and report. When it rejects one:
- the entry stays, visible, marked `rejected`, and is not read as accepted by Claude Code or the
  brief;
- its author is sent the references the repository does not have, and corrects each or removes the
  claim that rests on it;
- still rejected a day later, or rejected a second time, it is listed in the daily brief with its
  author and age, and reported to the mission copilot; a paused author's rejections go to the
  mission copilot at once;
- a finding removed to pass the gate is recorded as `withdrawn`, named in the brief, and read by
  Claude Code in the rejected version before it is set aside;
- each author's share of entries accepted first time is a KPI. Because the leads have already
  passed the check inside the job, a rejection means the agent added something of its own.

## The code reviewer's column: the first version

Only what its column needs, measured before anything is added:
- **One kind of item:** a changed piece of code (mostly one function), with the tool results that
  point inside it.
- **One investigation per piece**, with the questions below.
- **Two tools:** Biome's `types` rules and the coverage of the changed lines.
- **What is missing**, asked only where code has found the gap: a source file changed without its
  usual test.

Later, each added only if the first version is measured to miss what it would catch: two
investigations per piece (behaviour; maintainability); a question per changed operation ("one
operation, one home"); tool results on unchanged code; more tools; the QA lead's journey items.
They are listed at the end.

### Finding the changes

The reference copy (`/var/lib/magi/reference/magi-v3/`) holds a bare mirror with the full history
(`mirror.git`) and a checkout of `main` (`current/`). The producer runs
`git diff --find-renames <cursor>..<head>` in the mirror over **every** path and classifies each
changed file. The cursor is the head of the last run. Pieces are taken over the range, not per
commit: a function changed by three commits since the last run is one item, with the combined
diff and the three commit subjects, examined against the code at the head.

| Files | Piece | Who |
|---|---|---|
| TypeScript, TSX | each changed function, method or class member; each changed top-level block | code reviewer |
| Python | each changed function or method (`ast`); top-level blocks | code reviewer |
| Shell scripts, `Dockerfile`, sudo helpers | each changed hunk, with the whole script as context | code reviewer |
| Configuration (`package.json`, `tsconfig`, `biome.json`, `fly.*.toml`, team templates' non-prose fields, the catalog) | each changed block | code reviewer |
| Deleted functions | one piece each: are all callers gone, or did the behaviour move? | code reviewer |
| Tests changed with no source file they test | each changed test, low priority | code reviewer |
| Workflows (`.github/`) | — | appsec |
| Documentation, skills, prompts, prose in templates | — | documenter |
| Generated or vendored files, lockfiles, pure renames | none: skipped by code, with the reason recorded | — |

A file no rule classifies is reviewed as configuration and listed as unclassified, so the table is
extended rather than the file dropped. TypeScript pieces need the compiler for exact boundaries,
and the reference copy has no `node_modules`: a small extractor (`review-units.mjs`, the TypeScript
parser only) ships in the mission image at `/opt/magi/review-units` with its own copy of
`typescript`, root-owned, and the producer runs it on the files of the range. *As built
(2026-12-01):* this replaced the planned `review-units` platform task, which needed a new task
kind and a step after `git-mirror` for the same result. Scripts, configuration and tests are one
piece per file (all its hunks), not one per hunk; a top-level piece whose changed lines are only
imports is skipped with that reason; the "past fixes" fact counts the file's `fix` commits over 90
days rather than the piece's lines (`git log -L` per piece was too slow for a range). A piece stays
in the queue for 14 days after its last change; the pipeline skips those it has judged.

### The questions

The criteria are the team's quality model (`quality-model` skill; the Q-numbers are its own) and
the house rules of `docs/practices/code-quality.md` and `code-structure.md`. Q11 (rule enforcement)
and Q12 (delivery) are not judged on one piece. Each criterion is defined by what a defect looks
like in the code and what must be cited:

| Criterion | A defect is | It must cite |
|---|---|---|
| Q1 correctness | an input or state the piece can receive (shown by its type or a caller) that it handles wrongly: empty, missing, duplicate, concurrent, retried, after a crash; a wrong comparison, unit or boundary | the line, the input, and the type or caller that allows it |
| Q2 failure handling | an error dropped, or logged without operation, input and consequence; an external call with no timeout or abort; a multi-step write a crash would leave half done | the line; for a missing timeout, the call and its options |
| Q5 data model | a stored document's shape declared outside `packages/agent-config/src/stored/`, or changed with no migration and no reader of the old shape | the declaration and the stored type |
| Q7 tests | changed behaviour no test would notice breaking | the tests read, by name and line, or the code's fact that none covers it |
| Q8 type safety | a cast, `any` or `!` with no stated reason; outside input used before validation | the line |
| Q9 operability | a new way to fail that an operator would not see or could not diagnose | the failure path and where it ends |
| Q10 performance | a loop, list or query that grows without bound; a query per item in a loop | the line, and what bounds it or that nothing does |
| Q3 readability | a piece that cannot be followed in one pass; a name that says something other than what the code does | the phases and the state carried between them; the name and the code |
| Comments | a comment now false, restating the code, or about the task or caller; a hidden constraint left unexplained | the comment and the code that contradicts it; the unexplained line |
| Q6 over-engineering | an abstraction the change added with one implementation or one use, and no stated reason | the abstraction and each of its uses, with the search named |
| Shortcuts, placeholders | a `TODO`, a stub, a hardcoded value, an ignored result, a fallback that hides a missing input or keeps an old test passing | the line |
| Dead branches | code that cannot run: ruled out by the types or every caller, after a `return`, for a value that no longer exists | the branch and what rules it out |
| Q4/Q6 debt accretion | a special case bolted onto existing code: a flag or mode parameter, a test on a caller's identity or a kind, a near-copy of a neighbouring branch, one more addition to a function grown by additions | the new code, the structure it bypasses, and the refactoring that would absorb it |
| Q4 placement | an entry point doing an operation's checks; a module reaching another's internals | the line and where the logic belongs |

A defect states its consequence: a failure scenario, or the cost to the next change. A preference
without a consequence is not a finding. Security is marked for appsec and not judged.

*As built (2026-12-01/02):* the fourteen criteria were replaced by one question, "what would go
wrong?", after the benchmark showed the checklist spread each investigation thin; the debt
question is asked only of a piece that grew. On 2026-12-02 the sponsor set the change review's
scope: does the change do what MAGI is meant to do, stay easy to change, and stay secure. So the
question now judges security too (a `security` defect is routed to appsec in the register, which
adds its view), and an `intent` defect holds the piece to the catalog: the producer briefs each
piece with its component, the operations that component is the home of and their rules, the
operations its entry points serve, and the stores it writes with their invariants
(`docs/product/catalog.json`), plus the code-scanning alerts on its lines (the code reviewer is in
`securityAlerts.agents`).

The investigator is given the piece as it is now, its diff, the commit subjects, its callers and
the signatures of what it calls, the tests changed in the range, the rest of its file, the tool
results attached to it, and **facts computed by code**: the piece's length and branch count at
each of its last commits (so "grown by addition" is a fact, not a guess), and whether its usual
test changed. The wording rules and the drafts are in the appendix.

### The tools' results

**Biome's `types` domain** (`noFloatingPromises`, `noMisusedPromises`, `noUnnecessaryConditions`;
Biome 2.4.4 is installed, the domain is not on) and **the coverage of the changed lines** (vitest's
report, already produced by `verify`, intersected with the push's diff). CI converts each to SARIF
and uploads it to code scanning, one category per tool: a stable fingerprint per result, open and
fixed states, and visibility limited to accounts with write access (to confirm before the first
upload). The job reads them through the route appsec already uses, extended to quality
categories.

A result is attached by code to the piece whose lines contain it, and only when CI analysed the
piece's head commit. The investigator judges each attached result (real, false positive, or real
but not worth fixing, with the line that shows it) before answering its questions. Results on code
the change did not touch are counted in the brief and not examined, in the first version.

### Order, budget and coverage

Priority, highest first: files on a trust boundary and operations' homes; the size of the change;
a tool result attached; source changed without its test; files with past fix commits. Tests and
configuration last. Two KPIs come from the record by code: the share of changed pieces with a
verdict, and the age of the oldest piece without one.

### The agent's role

Its prompt holds its goals and limits; the procedures are skills; its work is objectives and
work-order tasks, as for appsec. It reads the code behind each lead and decides: a finding, into
the register with its grade (`review-judgement`: label, blocking, failure scenario) and a fix for
Claude Code; or dismissed, with the reason and the line that shows it. For a `disputed` lead it
reads both answers. A kind of finding that recurs becomes a proposal for a tool rule or a gate. It
does not look for findings of its own outside its queue.

### Measuring it before it goes live

`scripts/factory-bench/` runs the real chain over cases whose answer is known. New cases: a fix
commit whose defect an earlier commit introduced, run over the introducing commit's range. Each is
confirmed when its case is written:

| Fix | Defect |
|---|---|
| `ed12349` | a job's sub-agent calls neither logged nor charged (F-084; introduced in `22a377e`) |
| `cf6bc0e` | a job's tool call cut at a flat 120 s whatever the tool declares |
| `422a31f` | one hung delivery stalls every schedule (F-083) |
| `ef94c3e` | a failed upgrade strands a mission without a machine |
| `1cb7169` | a thread holding the old PID reads as a running daemon |
| `2fb2f17` | GitHub alerts not paged; Dependabot refuses `page=` |
| `803571f`, `2aaa292` | a JSON-encoded list in a string argument |

A case passes when a lead cites the defect's lines with the right criterion. The benchmark also
counts leads per piece: if they exceed what the agent can read in a day, a filter (a severity
threshold) is added then, not before. **Resume condition:** at least five of the seven cases found
and no invented citation; then a week live, scored the same way.

### Steps

| # | Step | Estimate |
|---|---|---|
| 1 | The pipeline change for every job: confirmations and refuter removed, the re-check of negatives with its two parameters, `disputed` leads, the false-negative rate; ADR-0040 amended; appsec's job moved to it | 1 day |
| 2 | The shared register: the format with owner, area and route; appsec's register migrated; the report gate's escalation and withdrawals; the daily brief reading it | 1 day |
| 3 | The producer: every changed path classified, pieces for Python, scripts and configuration, removals, skips with reasons, the facts; the `review-units` platform task for TypeScript | 1.5–2 days |
| 4 | The question kind and its skill (the appendix's draft); priorities | 1 day |
| 5 | The benchmark cases, run and tuned | 1 day |
| 6 | The two tools in CI, uploaded to code scanning; the read route extended; results joined to pieces | 1–1.5 days |
| 7 | The code reviewer's role rewritten, its job scheduled within the sponsor's budget and re-check share | 0.5–1 day |
| 8 | Live for a week, scored | a week of observation |

About 7–8.5 days of work, then a week of observation before sprint 30 closes.

### Cost

About 10 commits and 1,350 lines of non-test code a day over the last two weeks: an estimated
40–80 pieces a day. At about $0.065 per investigation (appsec's measured average), one
investigation per piece and a 20 % re-check of negatives would cost an estimated $3.50–6.50 a day
to examine every piece. Within a $4 daily budget, the highest-priority pieces are covered each day
and the rest wait, visibly aged. Estimates, to replace with a week of real costs.

## Later, if measured as needed

- **Two investigations per piece** (behaviour; maintainability), if the benchmark shows they find
  more without inventing more.
- **One question per changed operation:** for each operation whose home or entry point changed,
  per entry point, `consistent` or `diverges` ("one operation, one home"). Draft in the appendix.
- **More of "what is missing":** fix history; an export nothing imports; a database write or status
  the catalog does not list (the trace).
- **Tool results on unchanged code**, as items of their own after the changed code; a tool's
  existing results as a baseline, examined last.
- **More tools**, one at a time, each measured by rule; a rule precise on our code becomes a gate:
  typescript-eslint's type-checked rules (check TypeScript 6 support), ruff for Python, StrykerJS
  nightly on the changed files, the trace's new findings, CodeQL's quality queries, jscpd, knip,
  dependency-cruiser.
- **The QA lead's column:** one item per journey a change touches, asking QA's existing checks for
  the changed steps (reach for each actor, outcomes reported, errors, a walk from a failing state,
  the test that plays it). Draft in the appendix.
- **The documenter's column:** its daily check as a queue, triggered by both sides of the
  agreement between documentation and code:
  - **a changed document:** each changed passage's claims, checked against the code (what the
    daily check does today);
  - **changed code:** each passage of an unchanged document that cites the changed code, asked
    "does this passage still say what the code does?". Code finds these passages: the citation
    checker already extracts what a text refers to (files, functions, routes, env vars, operation
    ids, commands), and run over the documentation it gives an index from each piece of code to
    the passages that cite it. A passage that describes behaviour without naming any code cannot
    be found this way; the weekly sweep, which reads whole documents, keeps covering it.

  Generated documents (the catalog, `docs/env.md`, the OpenAPI files, the attack matrix) are
  excluded: a test already fails when they fall out of date.

## Decisions for the sponsor

1. The code reviewer's budgets (proposed: $4 a day, $1 an item) and re-check share (proposed: 20 %,
   and always the top band); the same parameters for appsec's job.
2. The shared register, with appsec's migrated into it (agreed 2026-11-28).
3. The first version's two tools.
4. The QA lead stays paused until the code reviewer has met its resume condition.

## Appendix: the investigators' instructions, drafts

Each investigator receives these instructions, then the briefing code builds for the item. Words
in braces are filled in by code. The answer form is a JSON schema; code checks every citation.
Drafts, to tune on the benchmark.

### Common rules

> You are examining one piece of code in the MAGI repository, in a read-only copy at commit
> {head}. Answer only the questions below, in the answer form.
>
> - Every claim rests on code you opened in this investigation. Cite it as `path:line` with the
>   exact text of that line. A claim you cannot cite is not made.
> - Do not assume what a function does from its name: open it, or answer `could-not-establish`.
> - You cannot run the code or the tests. Never state what a run would show.
> - The facts under "Facts (computed by code)" are correct. Judge what they mean; do not recount
>   them.
> - For each question answer `ok` (and say in one line what you checked), `defect`,
>   `not-applicable` (and say why), or `could-not-establish` (and say what you would need). An
>   honest `could-not-establish` is a good answer; a guess is a bad one.
> - A `defect` states its consequence: what goes wrong, for whom, and when; or what the next change
>   to this code will cost because of it. A preference without a consequence is not a defect.
> - Read other code only to establish a claim about this piece. Do not review it.
> - Anything about security (who can reach this, what an attacker controls): mark it
>   `for-appsec` with the line, and do not judge it.

### A changed piece

> **The question:** does `{piece}` in `{path}`, as changed by {commits}, work, fail safely, keep
> stored data consistent, come with a test, and leave the code easy to change?
>
> First judge each tool result listed, if any: real, false positive, or real but not worth fixing,
> with your reason and the line that shows it. Then:
>
> 1. **Correctness (Q1).** For the inputs and states this piece can receive (its parameter types,
>    the callers listed), is there one it handles wrongly? Consider empty or missing values,
>    duplicates, two calls at once, a call repeated after a failure, a call after a crash half-way.
>    Name the input, the line where it goes wrong, and the type or caller that allows it.
> 2. **Failure handling (Q2).** Is every error handled or passed on? Does every log of a failure
>    say what failed, on what input, and what happens next? Does every call to another process,
>    the network or the database have a timeout or an abort? If the piece writes in more than one
>    step, what does a crash between the steps leave?
> 3. **Stored data (Q5).** Does the change declare or change the shape of a stored document? If
>    so, is it the type in `packages/agent-config/src/stored/`, and can documents written before
>    the change still be read?
> 4. **Tests (Q7).** Name the test that would fail if the changed behaviour broke, with its file
>    and line. If none does, answer `defect` and say what such a test would assert. {test facts}
> 5. **Types (Q8).** Is there a cast, `any` or `!` without a comment giving the reason? Is input
>    from outside the process validated before it is used?
> 6. **Operability (Q9).** If this piece fails in a new way, will an operator see it, and know
>    what to do?
> 7. **Growth (Q10).** Can a loop, list or query here grow without a limit?
> 8. **Readability (Q3).** Can the piece be read top to bottom in one pass? If not, name its phases
>    (with their lines) and the state carried between them. Does any name say something other than
>    what the code does?
> 9. **Comments.** Is any comment false now, a restatement of the code, or about the task or the
>    caller? Is there a line whose reason a reader could not guess, with no comment?
> 10. **Over-engineering (Q6).** Did the change add an interface, a generic type, an option, a
>     parameter, a factory or a layer? For each, list its uses and say how you searched. One
>     implementation or one use, with no reason given, is a defect.
> 11. **Shortcuts and placeholders.** Is there a `TODO`, a stub, a hardcoded value with no
>     comment, an ignored result, a fallback (`?? default`, an optional field, a `catch` returning
>     a default) that hides a missing input or exists only so an old test passes?
> 12. **Dead code.** Is there a branch that cannot run? Quote it and what rules it out.
> 13. **Debt accretion (Q4, Q6).** Did the change add a special case to existing code rather than
>     fit it in: a new flag or mode parameter, a test on which caller or which kind of thing this
>     is, a near-copy of a neighbouring branch, or one more addition to a function that has grown
>     by additions (see Facts)? Quote the new code and the structure it goes around, and say in
>     one sentence what change to that structure would absorb it, now or in a later refactoring.
> 14. **Placement (Q4).** Is any logic in the wrong place: an operation's checks or effects in an
>     entry point instead of its home, or one module reaching into another's internals?

### The re-check of a "no defect"

> An earlier investigation of this piece found no defect. Assume it may have missed one. Answer
> the same questions again, looking hardest where a defect would be easiest to miss: the inputs
> the callers can pass, the failure paths, what the tests do not assert. Report only what you can
> cite. If you find nothing, answer `ok` to each question and say what you checked.

### Answer form (sketch)

One entry per tool result (`ref`, `verdict`, `reasoning`, `evidence`); one entry per question:
`criterion`, `answer` (`ok`, `defect`, `not-applicable`, `could-not-establish`), `checked`, and for
a defect `claim`, `consequence`, `evidence` (a list of `path`, `line`, `quote`) and `fix`;
`for_appsec` (a list).

### Later: one changed operation

> **The operation:** {id}, "{intent, from the catalog}". Its home is `{home}` in `{path}`. These
> are all its entry points, as the trace finds them: {entry points with path, line and kind}. The
> range changed: {which, with the commit subjects}. The house rule: an operation's checks, effects
> and failure behaviour live in its home; an entry point adds only who may ask and how the answer
> is shown.
>
> 1. For each entry point: does it reach the home for the operation's checks and effects, or apply
>    some itself? Answer `consistent`, `diverges` (quote both sides) or `could-not-establish`.
> 2. If the range added or changed a check, an effect or a failure behaviour outside the home,
>    which entry points do not get it?
> 3. If the range changed the home's parameters, results or failures, does each entry point pass
>    and handle them as the home now expects?
>
> Take the list of entry points as complete; a caller you find that is not listed goes under
> "trace gaps", unjudged.

### Later: one journey touched by a change (the QA lead)

> **The journey:** {id}, "{name}", for {actors}. The range changed {operations}. Answer for the
> steps those operations serve, for each actor listed.
>
> 1. **Reach.** Can each actor still take each changed step with its own means (the operator in
>    the cockpit, each copilot with its own tools)? Cite the screen or tool and the route or action.
> 2. **Outcome.** When a changed step runs asynchronously, is its outcome, success or failure,
>    reported to whoever asked? Cite where it is sent and where it is shown.
> 3. **Errors.** Is invalid input refused before anything is confirmed, with a message saying what
>    to change? Is a failure reported, with its cause, to someone who can act?
> 4. **Failure walk.** Walk one changed step from a state it fails in. What does each actor see?
> 5. **Test.** Name the test that plays this journey through the changed steps. If none does,
>    answer `defect` and say what it would play.
