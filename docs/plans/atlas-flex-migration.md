# Moving dev's database from Atlas M10 to Atlas Flex

**Status:** done 2026-11-30 00:20–01:10 UTC (outcome at the end). Prepared 2026-11-29. Decided 2026-11-29: move dev's database
(`magi_v3_dev` on `cluster0`, an M10 billed about $70 for November) to an Atlas Flex cluster
(`magi-v3-flex`, $8 base, capped at $30 a month); accept daily snapshots instead of point-in-time
restore; do not move the other databases on `cluster0` (`PrivacyAI`, `magi_v2`, `MAGI_dev`,
`magi-test`), which go when the M10 is deleted. The beta environment has its own cluster
(`magi-v3-beta`) and is not affected.

## Checked before writing this

| Check | Result |
|---|---|
| Change streams on Flex, with MAGI's three pipelines (mission filter with `updateLookup`, regex on mission id and recipient, resume after a token) | all pass (`scratchpad/flex-changestreams.mjs`) |
| The Atlas storage monitor's commands (`listDatabases`, `dbStats`, `$collStats`) | all work on Flex |
| Connection time from Fly (the control plane) | M10 400–570 ms, Flex 490–630 ms |
| Size | 614 MB of data after removing repeated mental-map copies, of Flex's 5 GB |
| Load | about 15–30 operations a second, under Flex's included 100; about 125 connections, under 500 |

## Why the cutover fences the old cluster

Mission machines receive `MONGODB_URI` twice: in their machine config, from the control plane
when the machine is created or updated in place (`fly-machines.ts`, `machineConfig`), and as an
app-level secret of the missions app (`magi-missions-dev`), which Fly injects into every machine
and which wins over the config. Both must be changed. A staged secret reaches a machine only when
the machine is updated (an operator resume), not when a schedule merely starts it. An operator resume updates the machine
from the control plane's current environment; a machine started by a scheduled job keeps the
config it has. A mission missed in step 8 would therefore boot against the old cluster and write
there unseen. Pausing the M10 (step 9) turns that into a visible failure: the mission cannot
start, and the copilot reports it.

## Before the window

1. **Rehearsal** (Claude Code, writes only to Flex): dump `magi_v3_dev` from the M10 and restore
   it into Flex as `magi_v3_dev_rehearsal`, with the database tools in the `mongo:7.0.14` image;
   compare document counts and indexes per collection; record how long each step took; drop
   `magi_v3_dev_rehearsal`.
2. **The Flex connection string for MAGI**: the same as `MONGODB_URI_FLEX` in `.env`, with the
   database `magi_v3_dev` in the path. Keep it in `secrets.env` as the next `MONGODB_URI`.
   *Done 2026-11-29:* the dump took 6 min 18 s (151 MB compressed), the restore 10 min 4 s (192,748
   documents, none failed); all 21 collections matched the M10 in document count and index names;
   the copy takes 304 MB of storage on Flex (682 MB on the M10, before compaction). The rehearsal
   database was dropped and the local dump deleted.
3. **Pick the window**: about 45 minutes starting after hh:20, so no hourly schedule fires
   during the copy (appsec's triage at :00, the report gate at :15; the documenter's check at
   05:00 and the daily brief at 22:00–23:00 UTC).

## The window

Steps marked **(you)** are lifecycle or secret actions: yours. The others are Claude Code's.

4. **(you)** Suspend every mission that is running, then stop the control plane so that no
   schedule wakes a mission during the copy: `flyctl scale count 0 -a magi-control-dev`. The
   cockpit is down from here to step 7.
5. Dump `magi_v3_dev` from the M10 (`mongodump --db magi_v3_dev --gzip --archive`).
6. Restore it into Flex (`mongorestore --nsInclude 'magi_v3_dev.*' --drop`); compare document
   counts and indexes per collection with the dump's; any difference stops here (rollback: step 4
   in reverse).
7. **(you)** Point the missions app at Flex too: `flyctl secrets import -a magi-missions-dev
   --stage` with the same line. Then point the control plane at Flex and start it: `flyctl secrets set MONGODB_URI=<the
   Flex string> -a magi-control-dev`, then `flyctl scale count 1 -a magi-control-dev`. Update the
   same value in `.env` and `secrets.env`, and in GitHub's repository secrets if the integration
   tests read it there.
8. **(you, or Claude Code with your OK, through the control plane's routes)** Resume, then
   suspend again, every mission that is not destroyed, so each machine is updated with the new
   `MONGODB_URI`. Claude Code then reads each machine's environment for the database host only,
   never the credentials, and lists any that still name the old cluster.
9. **(you)** Pause the M10 cluster in Atlas: anything still pointed at it now fails to connect,
   rather than writing to it.
10. Check, together: sign in to the cockpit; open a mission's transcript and files; send a
    mission a message and see its agent wake (change streams); see the next hourly schedule
    fire; the daily resource report and the Software Factory brief at their times.

**Rollback**, at any point before step 9: set the control plane's `MONGODB_URI` back to the
M10, start it, and repeat step 8. Whatever was written to Flex in between would have to be copied
back by hand, so decide early.

## After a week on Flex

11. **(you)** Delete the M10 cluster in Atlas (this also removes `PrivacyAI`, `magi_v2`,
    `MAGI_dev` and `magi-test`).
12. `ATLAS_STORAGE_LIMIT_MB=5120` on the control plane (Flex's 5 GB), so the storage alert warns
    at the right level.
13. Docs: `docs/deployment.md` (the cluster and its cost), `docs/env.md` through
    `src/env-catalog.ts` (the default and the tier), `docs/operational-resilience.md` (backups are
    now one snapshot a day: up to a day of mission data can be lost), the roadmap's MongoDB
    restore runbook item (#70) for the Flex restore path.

## Outcome, 2026-11-30

- Copied 194,144 documents (dump 5 min 31 s, restore 10 min 56 s); every collection matched the
  M10 in count and indexes. The control plane started on Flex at 00:50.
- Missed in the first pass: the missions app's own `MONGODB_URI` secret, which overrides the
  machine config. The 01:00 schedules woke magi-dev-1 and ai-news-digest on the old string; with
  the M10 paused they failed to connect, so nothing was written to the old cluster. Fixed by
  setting the secret and updating each machine (step 7 above now says so).
- All six missions with a machine booted on Flex and were suspended again. Two need repairs that
  are not about the database: `household-economist` lost its machine when its resume tried a
  volume its record names but that does not exist (record drift, issue #62); `meteo-textbook`
  stops at boot because its volume has no uid map and two agents' files share one uid (ADR-0041:
  the map must be written by hand).
