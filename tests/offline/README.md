# Offline fault suite (playbook Step 4.4)

**For:** whoever tests the CHW and patient apps and the sync service. **Pass criteria for every scenario (PRD §10):**
**no acknowledged local transaction lost, no duplicate clinical event.** "Acknowledged" means the app told the user the
record was saved on the phone; "lost" means it never reaches the server and the app stops showing it as pending.

| #   | Scenario                                 | Automated (CI nightly)                                          | Manual on a phone                                                |
| --- | ---------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------- |
| 1   | Airplane mode                            | client simulation                                               | [manual/airplane-mode.md](manual/airplane-mode.md)               |
| 2   | Intermittent network (toggle every 10 s) | client simulation (random rounds)                               | [manual/intermittent-network.md](manual/intermittent-network.md) |
| 3   | Duplicate delivery                       | server script S3, concurrent delivery script, client simulation | —                                                                |
| 4   | App killed mid-batch                     | server script S4, concurrent delivery script, client simulation | [manual/app-killed.md](manual/app-killed.md)                     |
| 5   | Device clock drift ±48 h                 | server script S5, client simulation                             | [manual/clock-drift.md](manual/clock-drift.md)                   |
| 6   | Low battery saver mode                   | — (operating-system behaviour)                                  | [manual/battery-saver.md](manual/battery-saver.md)               |
| 7   | Storage nearly full                      | — (operating-system behaviour)                                  | [manual/storage-full.md](manual/storage-full.md)                 |
| 8   | Schema version mismatch after an update  | server script S8, client simulation                             | [manual/app-update.md](manual/app-update.md)                     |

## Automated parts

- **Server script** `server/offline_faults.sql` (pgTAP, 16 checks): duplicate delivery ×5, a resend after the app was
  killed, phones 48 h ahead and behind, an operation from a newer schema in a mixed batch. Runs in one transaction that
  is rolled back.
- **Concurrent delivery** `server/concurrent_delivery.sh`: two sessions send the same batch at the same moment, 20
  rounds (nightly: 50). Each record must exist once and be logged once.
- **Client simulation** `packages/sync/src/offlineSimulation.test.ts`: the real queue code (batches, answer handling,
  states) against a fake server with the database's idempotency rules, over a network that drops requests, drops
  answers, repeats answers, answers half a batch or fails with 503. Seeded, so a failure names the seed to replay.
  Runs in every CI run (40 rounds) and nightly (500 rounds).

Run locally (needs Docker and the local stack, `pnpm db:start`):

```sh
psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -v ON_ERROR_STOP=1 -f tests/offline/server/offline_faults.sql
bash tests/offline/server/concurrent_delivery.sh
OFFLINE_SIM_ROUNDS=500 pnpm --filter @jorapha/sync exec vitest run src/offlineSimulation.test.ts
```

Nightly: `.github/workflows/offline-nightly.yml` (02:00 UTC, also runnable by hand from the Actions tab).

## Manual parts

On a real low-cost Android phone with the CHW test build (`docs/ops/mobile-release.md`), synthetic households only.
Record each run in `docs/field/` (date, phone model, Android version, app build, result, timings).
