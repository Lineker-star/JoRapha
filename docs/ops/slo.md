# Service level objectives (pilot)

Playbook 13.3; targets from PRD §10 and Technical Architecture §11. These are objectives for the pilot, to be
reviewed after load testing (k6) and the first month of real traffic. Measured on production only; dev and
staging are not counted.

| Objective                  | Target                                               | Measured by                                                                                                                                                                       |
| -------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API availability           | 99.5% per calendar month (≈ 3 h 39 min down at most) | `GET /api/health` every 5 minutes from the uptime monitor; a check counts as down on any answer other than 200 within 10 s. Planned maintenance announced 48 h ahead is excluded. |
| Sync success rate          | ≥ 99% of upload batches answered 200 per day         | `sync-ingest` logs: `request` lines (status) per day. 401, 403 and 426 are correct refusals and are left out; 400 and 5xx count as failures.                                      |
| p95 sync latency           | ≤ 5 s per batch (server side)                        | `sync-ingest` `request` lines, `duration_ms`, p95 per day.                                                                                                                        |
| Sync rejections            | Alert on a spike, no target                          | `sync-ingest` `batch_refused` and `batch_done` lines (`rejected`, `conflict` counts) against the 7-day average.                                                                   |
| Local save / offline reads | ≤ 3 s / ≤ 2 s p95 on the reference phone             | Phone tests (`docs/ops/phone-test-checklist.md`), not server monitoring.                                                                                                          |
| Recovery                   | RPO ≤ 24 h, RTO ≤ 8 h                                | Monthly restore drill (playbook 13.4, not built yet).                                                                                                                             |

## Health endpoint

`GET https://<web host>/api/health` answers 200 when the web app is up and the database answers through the API
within 3 s, otherwise 503. Body: `status`, `database`, `database_ms` and `checked_at`; nothing about users or
data, and not the deployed commit (the repository is public). No sign-in; not cached by browsers or CDNs. Each
server instance shares one probe for 15 s, so heavy anonymous traffic costs at most one database call per instance
every 15 s. The probe is the public `api.app_version_policy` RPC (one primary-key read). A Vercel Firewall rate limit
on `/api/health` can be added once the plan allows it.

## Logs

Every Edge Function writes one JSON line per event (`supabase/functions/_shared/log.ts`): `ts`, `level`, `fn`,
`correlation_id`, `event` and scalar fields (codes, counts, durations). The `x-correlation-id` answer header gives the
id to quote to support. Personal data never goes into logs: callers log codes and counts only, and the logger drops
keys that could hold it.

## Alerts (to set up, owner accounts)

Alerts go to email and to a Telegram or WhatsApp bot. None of them carries personal data.

| Alert                    | Condition                                                                       | Source                                   |
| ------------------------ | ------------------------------------------------------------------------------- | ---------------------------------------- |
| API down                 | 2 failed health checks in a row (10 minutes)                                    | Uptime monitor (UptimeRobot)             |
| Sync rejection spike     | Rejected or conflict operations > 3× the 7-day hourly average, or > 5% of a day | `sync-ingest` logs (log drain or Sentry) |
| Payment webhook failures | Any `payments-webhook` `not_recorded`, or 3 × 401 in an hour                    | `payments-webhook` logs                  |
| Audit insert failures    | Any failed audit write                                                          | Database logs (to wire with Sentry)      |
| Error budget             | More than half of the month's 3 h 39 min used                                   | Uptime monitor monthly report            |

Still to do: the uptime monitor account and the Sentry projects (owner), a log drain from Supabase to the alerting
tool, and the restore drill (playbook 13.4).
