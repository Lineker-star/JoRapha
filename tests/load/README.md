# Load test: the morning sync burst (playbook 14.1)

**For:** whoever prepares the pilot. **What it proves:** when many CHW phones send their records at the same time,
every record arrives exactly once (none lost, none doubled, even when a batch is sent twice), and how fast the server
answers.

## What it does

1. `fixtures.sql` creates up to 25 synthetic CHW accounts (`load.chw.<n>@jorapha.test`, each with a catchment and an
   assignment) and N registered phones spread over them. 25 because the local Auth stack allows 30 sign-ins per 5
   minutes per address; the load is in the uploads, not the sign-ins.
2. `sync-burst.js` (k6): the accounts sign in through Supabase Auth; then each virtual user, one phone, sends B
   batches of R new households through `sync-ingest` (protocol v2), all phones at once. Every 5th batch is sent a second time, as a
   phone that retried; that answer must be all `duplicate`.
3. `verify.sql`: the number of households and of logged operations equals N × B × R exactly.

Pass: under 1% failed requests, p95 answer time of a batch under 5 s (docs/ops/slo.md), all checks passed, and the
exact count.

## Run it

GitHub: Actions → "Load test (sync burst)" → Run workflow (defaults: 40 phones × 10 batches × 20 records = 8000
records). The k6 summary is kept as the run's artifact.

Locally (Docker and the local stack, `pnpm db:start`):

```sh
PGOPTIONS="-c load.accounts=25 -c load.phones=40" psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f tests/load/fixtures.sql
docker run --rm --network host -v "$PWD/tests/load:/scripts:ro" -e ANON_KEY=<publishable key from supabase status> \
  grafana/k6:1.0.0 run /scripts/sync-burst.js
PGOPTIONS="-c load.accounts=25 -c load.phones=40 -c load.expected=8000" psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f tests/load/verify.sql
```

## Limits

- It runs on the local stack of a CI runner, not on Supabase's hosted servers: the latency it reports is not the
  pilot's. For pilot capacity, run the same script against staging once it exists (accounts created there by an
  admin, not with the local password; the script refuses any address other than localhost until then).
- Only household inserts are sent. Profile updates and appointment requests follow the same path and limits.
- Not covered: the patient app's requests and the web portals (a second k6 scenario, with staging).
