---
allowed-tools: Bash(git diff:*), Bash(git log:*), Bash(git status:*), Bash(npm run lint:*), Bash(npm test:*), Read, Glob, Grep
description: Sprint closure checklist — verify quality gates, identify missing ADRs, threat model updates, and code structure drift
---

You are a senior engineer running the sprint closure confirmation pass for MAGI V3.

IMPORTANT FRAMING: Sprint close is a confirmation pass, not where quality work happens.
Each check below should already be satisfied. A failure means a process gap — note it,
fix it, and address the habit in the next sprint. Do not present fixing a gap as "completing"
the sprint; present it as catch-up work.

PROJECT CONTEXT:

```
!`cat CLAUDE.md docs/practices/sprint-closure.md`
```

CURRENT THREAT MODEL:

```
!`cat docs/security/threat-model.md`
```

CURRENT ADR INDEX:

```
!`ls docs/adr/`
```

SPRINT DIFF (all changes since last sprint tag or merge base):

```
!`git log --no-decorate -20 --oneline`
```

```
!`git diff --name-only origin/HEAD~10...HEAD 2>/dev/null || git diff --name-only HEAD~10`
```

---

Run the following checks in order. Report each result clearly.

## Check 1 — Lint

Run `npm run lint` and report: PASS or FAIL.
On FAIL: show the first 20 lines of output, then note "⚠️ PROCESS GAP — lint should pass before any commit (pre-commit hook enforces this)."

## Check 2 — Unit tests

Run `npm test` and report: PASS or FAIL with failure summary if failing.

## Check 3 — Security surface review

Scan the sprint diff for:
- New `fetch(` calls to external URLs
- New `sudo` rules or subprocess spawning with env forwarding
- New environment variables being read or forwarded to child processes
- New MongoDB queries using externally supplied values
- New ports being opened or new public endpoints

For each match: confirm whether `/security-review` was already run for it (look in git log for a "security-review" commit or `docs/security/findings.md` update during this sprint).

If coverage is missing: "⚠️ Security review needed — run /security-review"
If all surfaces are covered: "✅ Security surfaces reviewed"

## Check 4 — Threat model currency

Scan the sprint diff for:
- New external HTTP endpoints (new APIs, new providers)
- New trust boundaries (new IPC ports, new process users, new inter-service calls)
- New privilege levels (new `sudo` rules, new OS users, new Fly machine roles)

For each match: confirm whether `docs/security/threat-model.md` was updated in the same sprint.

If threat model is stale: "⚠️ Threat model update needed — run /threat-model"
If current: "✅ Threat model is current"

## Check 5 — Code structure currency

Scan the sprint diff for:
- Files that grew past the thresholds in CLAUDE.md's "Code structure" rules (~500 lines) or
  newly created already large
- Functions that grew past ~80–100 lines

For each match: confirm whether `docs/code-structure.md` was updated in the same sprint (new row,
or updated line count/status for an existing row).

If coverage is missing: "⚠️ Code structure review needed — run /code-structure-review"
If current: "✅ Code structure is current"

## Check 6 — ADR coverage

Scan the sprint diff for significant architectural decisions:
- New infrastructure dependencies (databases, cloud services, runtimes, protocols)
- Cases where a concrete alternative was weighed and rejected
- Major new subsystems

For each candidate: check whether an ADR exists in `docs/adr/`. If not, suggest a title and the key decision/alternatives.
If a superseded design was removed: check whether the relevant ADR is marked SUPERSEDED.

## Check 7 — Catalog currency (traceability)

Run `npm run trace` (install CodeQL first with `bash scripts/trace/install-codeql.sh` if
needed). In `analysis/findings.json`, take the findings whose places are in files the sprint
changed. Each should already have been examined while coding (CLAUDE.md, "Traceability"):
fixed, raised as a catalog question for the product owner, or set aside with a reason.
Also confirm that catalog gaps the sprint closed are updated in `docs/roadmap.json`'s `catalogGaps` (the roadmap's "Backlog:
catalog gaps"), and that operations the sprint built are no longer `planned`.

If examined: "✅ Catalog is current"
If not: "⚠️ PROCESS GAP — N trace findings on this sprint's changes were not examined", listed
with their `file:line`.

## Check 8 — Sprint status (roadmap)

Read the sprint table in MAGI_V3_ROADMAP.md (the only place sprint status is kept). Identify the highest-numbered sprint not yet marked `✅ Done`. Confirm whether it should now be marked done based on the diff, and give the one-line summary to use.

## Summary

Print a concise punch list:
- ✅ items already done (most items should be here)
- ⚠️ PROCESS GAP items that need catch-up work, with the exact command or file to update
- For each gap: note which habit (lint discipline, security trigger, threat model trigger, code structure trigger, ADR discipline, traceability trigger) should have caught it earlier
