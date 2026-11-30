# ADR-0042: A suspend holds; held schedules run once at the resume

**Status:** Accepted (2026-11-30). Decided by the sponsor.
**Relates to:** ADR-0033 (schedules and job fires), ADR-0031 (machine segments), the catalog's
`mission.suspend`, `mission.resume` and `mission.wake`, invariant `mission.suspend-holds`.

## Context

A suspended mission was started again by the control plane whenever one of its schedules fell
due, and once woken it stayed running. The rule came from the original requirement that scheduled
work must run. In practice it left the operator no way to stop a mission for long: any mission with
an hourly or daily schedule was back up within the hour, and `mission.archive` is not built. The
daemon also skipped a job fire more than six hours past its due time, which it described as "the
mission sat suspended through it".

## Decision

1. **A suspend is the operator's hold.** A suspended mission stays stopped until the operator
   resumes it (or the control copilot does, with the operator's confirmation). No schedule,
   message or job starts it. The scheduler does not claim a suspended mission's due entries, so a
   hold never counts as a failed delivery, and `wakeTracked` refuses a suspended mission. A
   mission being resumed (`provisioning`) is held too, so its backlog is not delivered, nor its
   machine started, while the resume is still updating that machine.
2. **Held schedules run once at the resume.** Each schedule that fell due while the mission was
   suspended is delivered once when it runs again, then follows its cron. The resume's answer says
   which schedules fell due and how many occurrences each missed (`heldSchedules`).
3. **The daemon counts a job fire's lateness from the scheduler's stamp,** not from the
   occurrence's due time. Its six-hour check now guards only a stamp the daemon itself left
   unclaimed; held work stamped at the resume runs.
4. **Mail sent to a suspended mission waits** in its mailbox and is read when it resumes.

## Alternatives considered

- **Skip what fell due.** Simpler, but a mission back from a long suspend would wait up to a day
  for its daily work, and the operator would have to know to run it by hand.
- **Ask at each resume which held schedules to run.** More control, one more step every resume;
  can be added later if running everything once proves wrong for some mission.
- **An automatic sleep state now** (the platform stops an idle mission and wakes it for
  schedules and mail, with "suspended" reserved for the hold). It would save machine time between
  runs, but needs idle detection and a new state. Recorded on the roadmap; today a woken mission
  stayed running anyway, so the old behaviour saved little.

## Consequences

- An operator can stop a mission for as long as they want; it costs only its storage.
- Missions whose schedules must keep running are left running, not suspended.
- After a resume, a burst of held work runs at once (one occurrence of each schedule).
- Tests: `scheduler-wake.unit.test.ts`, `resume-held-schedules.unit.test.ts`,
  `machine-lifecycle.unit.test.ts`, `schedule-ingest.unit.test.ts`.
