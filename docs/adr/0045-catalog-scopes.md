# ADR-0045: One catalog in scopes: the platform, each platform skill, each mission kept in the repository

**Status:** Accepted (2026-12-11) by the sponsor. Built 2026-12-12 (roadmap deliverable
`catalog-scopes`); see "As built".
**Relates to:** ADR-0036 (product and architecture baselines), ADR-0040 (work queues),
ADR-0043 (the factory's register of work).

## Context

The catalog (`packages/agent-config/src/baseline/`, rendered to `docs/product/` and
`docs/architecture/components.md`) says what MAGI is meant to do: actors, entities with their
states and invariants, operations with their rules and the component meant to hold each, and
journeys. It describes the platform only.

Two other things in this repository have requirements of the same kind, and no place for them:

- **Platform skills** (`packages/skills/`). The review pipeline's work queue is generic (code
  review first, the news digest next), and its rules were filed as a platform entity,
  `work-item`, with its journey `A-11`. Nothing says they belong to a skill rather than to the
  platform.
- **Missions whose configuration is kept here** (`config/teams/<template>/`). Software Factory's
  register of work and its moves live only in `register-policy.json`; its development life
  cycle, its roles and the sponsor's rules (every defect blocks, an item arrives verified, only
  the sponsor approves a merge) live in ADR-0043 and a plan. None is in the catalog, so no
  reviewer reads them as intent and no test names them.

On 2026-12-11 the sponsor changed two `work-item` invariants (`verdict-stands`,
`not-a-verdict`) after reviewing the factory's spend; the discussion showed that the catalog
needs to say whose requirement each entry is.

## Decision

1. **Every catalog entry has a scope**: `platform`, `skill:<name>` (a platform skill), or
   `mission:<template>` (a mission whose configuration is in `config/teams/`; its team skills
   are part of it).
2. **The scope comes from where the entry is written, never from a tag.**
   - `platform`: `packages/agent-config/src/baseline/`, unchanged.
   - `skill:<name>`: `packages/skills/<name>/baseline.yaml`.
   - `mission:<template>`: `config/teams/<template>/baseline.yaml`.

   Moving an entry moves its scope; no entry can be mis-tagged.
3. **One set of shapes.** A skill's or a mission's catalog holds the same kinds of entries as the
   platform's (actors, entities with states, transitions and invariants, operations with rules,
   journeys), written as YAML and validated by Zod shapes in `packages/agent-config` that match
   the platform's types. YAML because these files are not compiled with `agent-config`: skills
   are not an npm workspace and team configurations are data. Their code is mostly Python and
   shell, so the compiler-checked ids the platform's entry points use (`OperationId`) do not
   apply; their tests name ids, as the platform's do.
4. **One loader** gathers every scope; each entry carries its scope. Ids are unique across all
   scopes (a test fails on a duplicate).
5. **Dependencies run one way**: the platform names nothing in another scope; a skill names
   platform entries; a mission names platform and platform-skill entries. A test fails on a
   reference against this direction.
6. **What an entry is about (UI, authentication, agent tools, …) stays with the components**: an
   operation names the component meant to hold it (`home`), and every file maps to a component.
   No second set of tags. A mission kept in the repository gets one component for its
   configuration (`team-<template>`, rooted at `config/teams/<template>/`), so its operations
   have a home.
7. **Rendering**: `npm run docs:baseline` renders the platform as today, and one page per skill
   and per mission (`docs/product/skills/<name>.md`, `docs/product/missions/<template>.md`),
   with an index in `docs/product/README.md`. The staleness test covers every page.
8. **Readers**: the trace joins code to the entries of its scope; a mission's agents get their
   mission's catalog with the team's files, and the platform's and its skills' through the
   platform docs, to read as intent.
9. **Approval** is the same for every scope: the product owner approves catalog content. For a
   mission, that is its sponsor.

**First moves**: `work-item` and `A-11` go to `skill:review-pipeline`. The rule that lets
`developer` receive mail stays with the platform (`message.send`): the mailbox is a platform
feature that a mission opts into. Software Factory's catalog starts with its register item
(states and moves generated from `register-policy.json`, so the rules keep one home), its
development life cycle as a journey, its roles as actors, and the sponsor's rules as
invariants.

## Alternatives

- **Tags on entries** (scope, area, layer). Rejected: hand-written tags drift from where the
  code and the entry live, and an area tag would duplicate the components.
- **A separate catalog per mission with its own tooling.** Rejected: a second renderer,
  validator and set of tests for the same shapes.
- **Keep everything in the platform catalog, with notes.** The state today; it is what left the
  factory's rules outside the catalog and filed a skill's rules as the platform's.

## Consequences

- A change to a skill or a mission and the catalog entries it affects land in one commit, next
  to each other.
- The factory's reviewers can be held to their own mission's rules, and tests in
  `tests/review_pipeline/` keep naming ids as they do.
- One more check in CI (scopes, unique ids, direction), and one YAML file per skill or mission
  that has requirements; a skill with none needs no file.

## As built (2026-12-12)

- The loader and the checks are `scopes.ts`, the Zod shapes `scope-shapes.ts`, both in
  `packages/agent-config/src/baseline/`. The direction is checked on the references between
  entries and on ids named in an entry's wording.
- A mission's component (decision 6) comes with its `baseline.yaml`: a mission without a catalog
  has no component yet, since nothing would name it.
- An entity's transitions can be read from the policy its code enforces (`transitionsFrom`).
  What each state means is written in the catalog; the loader refuses a state the policy does not
  use, or one it uses that the catalog does not describe.
- Each catalog says whether the product owner has approved it (`approval`), since each is
  approved on its own.
- The trace joins the invariants of every scope (which ones nothing enforces). It does not join
  their operations: their code is Python and shell, which the scans do not read and where no entry
  point declares an operation.
- A scope can hold *instances* of an entity defined in a scope it may name: Software Factory's
  code queue and alert triage are instances of the skill's `review-queue`. The entity says how
  every queue behaves; an instance says its owner and what is particular to it.
- A journey of a skill or a mission is written as its steps (who, what, with which operations,
  what it leaves for the next), with what starts it. Its actors and operations are read from the
  steps. A step that is not built is marked `planned`. The platform's journeys keep their one-row
  form.
- `docs/product/catalog.json` carries every scope, so the code queue briefs an investigator
  reading a skill's or a mission's file with what must hold there.
