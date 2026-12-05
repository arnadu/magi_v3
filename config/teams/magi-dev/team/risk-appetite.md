# The sponsor's risk appetite

How much risk MAGI carries, for how long, in exchange for what progress. The sponsor's statement;
the development lead applies it (skill `next-item`) and asks when a choice needs a judgement this
file and the sponsor's past decisions do not settle.

> **Draft (2026-12-05), written by the developer from the sponsor's past decisions, for the
> sponsor to confirm, correct or replace.** Each statement names the decision it comes from.
> The questions at the end are the sponsor's to answer.

## What MAGI is today

- One developer (the coding assistant) and one sponsor. Pushing to `main` deploys the dev
  installation; a separate beta installation is promoted by hand.
- The installations are treated as mono-tenant for MAGI DEV: one organisation, no
  information-security boundary between its users (roadmap, flagship track, 2026-11-09).

## Statements drawn from past decisions

1. **Structural limits over vigilance.** Where an attack would pass through what an agent reads,
   the sponsor accepts the residual risk when structural limits hold: no credentials in agents'
   or jobs' environments, ceilings no agent can raise, operator confirmation for external writes,
   path and egress guards (findings tracker, A-006 to A-008, 2026-10-18).
2. **A planned home is an acceptable wait for a mitigated MEDIUM.** The confirmation gate for the
   mission copilot's actions (F-026) waits for the governance engine rather than an interim fix
   (scoped out of 28h, 2026-11-09).
3. **No broad privilege before the controls that govern it.** Wider Fly access for the copilots
   and MAGI DEV was postponed until token scoping and the governance engine are understood
   (roadmap, 2026-11-23).
4. **Correctness of what decisions rest on is not traded for speed.** Data that a check or a
   limit depends on is read fresh, never from a cache (2026-10); a limit an operator relies on
   must stop everything it covers (one spend limit per agent, jobs included, 2026-12-03).
5. **Cost matters, but not at the expense of results.** A cheaper model was declined when it found
   fewer defects (investigator stays on glm-5.2, 2026-12-04).
6. **Agents never probe live systems**, and unfixed vulnerabilities are never described in public
   (security assurance plan, 2026-11-23; working rules).
7. **Live incidents come first.** Bugs found in live use have been fixed ahead of planned work
   throughout (sprints 28a, 28d; the double delivery of 2026-12-01).

## Questions for the sponsor

1. How long may a verified HIGH security finding wait behind product work, when nothing shows
   it exploited and no one outside the team uses the installation it affects?
2. Does a finding that only affects the dev installation weigh less than one that reaches the
   beta installation?
3. How much of the developer's time should go to fixes rather than the product, over a month,
   if both queues are full? Or is that the development lead's call, item by item?
4. Which harms are unacceptable whatever the progress they buy (for instance data loss, a leaked
   secret, spend past a limit)?
