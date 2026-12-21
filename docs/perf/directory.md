# Facility directory: nearest-facility search latency

Playbook Step 2.4 exit check: "Nearest-facility query < 300 ms on seed data".

## How it is measured

`supabase/tests/0047_directory_latency.test.sql` (pgTAP, runs in CI on every pull request) times
`api.nearby_facilities` inside the database:

- one warm-up call, then 40 timed calls per case, each from a slightly different point;
- the test fails if the 95th percentile is 300 ms or more;
- the timings are printed as `NOTICE: directory latency …` lines in the "Database (migrations + pgTAP)" job log;
- everything is rolled back.

Cases:

| Case                 | Data                                                                                                                                                      | Search                                        |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `seed`               | `seed.sql`: 6 synthetic places in the East region                                                                                                         | 25 km around Bertoua                          |
| `load-25km`          | seed plus 5,000 synthetic verified places: 2,000 within about 25 km of Bertoua (every search fills its 50 results) and 3,000 over the three pilot regions | 25 km around Bertoua                          |
| `load-200km-service` | the same                                                                                                                                                  | 200 km (the widest allowed), "maternity" only |

5,000 places is far more than the pilot regions hold, so the loaded cases are a worst case.

## Results

GitHub Actions runner (`ubuntu-latest`, local Supabase Postgres 17 in Docker), 21 December 2026, PR #180:

| Case                 | Median  | 95th percentile | Max     |
| -------------------- | ------- | --------------- | ------- |
| `seed`               | 0.8 ms  | 1.2 ms          | 1.7 ms  |
| `load-25km`          | 50.6 ms | 52.7 ms         | 53.4 ms |
| `load-200km-service` | 74.9 ms | 76.3 ms         | 77.1 ms |

All cases pass the 300 ms target with a wide margin.

## What this does not cover

- The time is measured inside the database. Network time between a phone in the East region and the hosted
  project is not included; measure it on the test phone (`docs/ops/phone-test-checklist.md`).
- The hosted project's compute size may differ from the CI runner; repeat the measurement on staging before the
  Phase 2 exit gate.
