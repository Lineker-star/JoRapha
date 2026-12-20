# Restore runbook

Playbook 13.4. Objectives: RPO ≤ 24 h (nightly backup), RTO ≤ 8 h (docs/ops/slo.md). Two ways back, in order of
preference:

1. **Supabase's own backups** (daily on Pro; point-in-time recovery with the PITR add-on): Dashboard → Database →
   Backups → Restore. Fastest, same project, nothing to re-point. Use it unless the project itself is lost or
   unreachable.
2. **Our nightly encrypted dump** (`.github/workflows/backup.yml`) restored into a fresh project. For a lost project,
   a lost account, or a restore drill. Steps below.

## One-time setup (owner)

1. Backup key: on an offline machine run `age-keygen -o jorapha-backup.key`. Keep the file offline in two places.
   Put only the printed public key (`age1…`) in `ops/backup/age-recipients.txt` through a pull request.
2. Storage: a bucket at Cloudflare R2 or Backblaze B2 (not at Supabase), with versioning or object lock on and a
   lifecycle rule deleting objects after 35 days. A key that can only write to that bucket for the workflow, and a
   separate read key kept offline for restores.
3. GitHub: environment `backup` (deployment branch: main) with the secrets listed at the top of `backup.yml`, then
   the repository variable `BACKUP_ENABLED` = `true`. `BACKUP_DB_URL` is the session pooler connection string (port 5432) of the production project; until production exists, point it at staging.
4. Alerts: the environment secret `BACKUP_ALERT_WEBHOOK` (a failed run is announced), and a freshness check in
   the monitoring tool that alerts when the newest object under `nightly/` is older than 26 h. A skipped run
   (`BACKUP_ENABLED` unset) or a schedule GitHub paused (60 days without commits in a public repository) makes no
   backup and no failure: only the freshness check sees it.
5. Before production data: one full restore drill (below) passes, including `auth.users`.
6. Run the workflow once by hand (Actions → "Database backup" → Run workflow) and check the object in the bucket.

## Restore into a fresh project

Have ready: the private key file, the storage read key, a machine with the Supabase CLI (`pnpm supabase`), `age`,
`psql` 17 and the AWS CLI. Note the start time (RTO is measured from here).

1. **New project**: create a Supabase project in the same region (Frankfurt). Same Postgres major version (17).
2. **Fetch the backup**:
   `aws s3 cp --endpoint-url <endpoint> s3://<bucket>/nightly/<file>.tar.gz.age .` (and its `.sha256`), then
   `sha256sum -c <file>.tar.gz.age.sha256`.
3. **Decrypt** straight into a private folder on an encrypted disk, with no plain archive left behind:
   `umask 077; mkdir restore && age --decrypt -i jorapha-backup.key <file>.tar.gz.age | tar -xz -C restore`
   (gives `roles.sql`, `schema.sql`, `data.sql`). These files hold personal health data: delete them, and the copy of
   the private key on this machine, after the restore. Pick the backup by its upload time and name pattern
   (`nightly/jorapha-<date>-<commit>.tar.gz.age`): age does not prove who wrote a file, and anyone with the write key
   could add one.
4. **Restore** (connection string of the new project, session pooler or direct; enter it with `read -s NEW_DB_URL` so
   it stays out of the shell history). Keep the apps pointed away from the new project until step 5 passes:

   ```text
   psql --single-transaction --variable ON_ERROR_STOP=1 \
     --file roles.sql --file schema.sql \
     --command 'SET session_replication_role = replica' \
     --file data.sql --dbname "$NEW_DB_URL"
   ```

   `session_replication_role = replica` stops triggers (audit stamps, append-only guards) from firing on rows that
   already passed them. It also skips foreign-key checks during the load, hence the check below. Any error rolls
   the whole restore back.

5. **Check** (compare with the numbers in the last backup run's database, or the previous drill):
   - row counts of the main tables:
     `select schemaname, relname, n_live_tup from pg_stat_user_tables order by 1, 2;` (run `analyze` first);
   - audit continuity: the newest `audit.audit_event` rows are from just before the backup time;
   - foreign keys (not checked during the load): on the main links (patient → person, encounter → patient,
     prescription → encounter), a left join finds no row without its parent;
   - sign-in works: `auth.users` holds the expected number of accounts (a restore without them orphans every record);
   - `select count(*) from supabase_migrations.schema_migrations;` matches the number of files in
     `supabase/migrations`;
   - RLS is on everywhere: run the pgTAP suite against a scratch copy, never against production data
     (`supabase test db --remote=<scratch database url>`).
6. **Settings that are not in the dump**: Auth settings (providers, SMS, JWT expiry 900 s, custom access-token
   hook), Storage buckets and their files, Edge Function secrets, cron jobs, Vault secrets. Re-create them from
   `docs/ops/test-environment.md` and the function READMEs; deploy the functions with
   `pnpm supabase functions deploy --project-ref <new ref>`.
7. **Re-point the apps**: web (Vercel environment variables `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, then redeploy), mobile (EAS environment variables, then an EAS update; phones
   keep their unsent records and send them when the new backend answers).
8. **Tell people**: status message, and the data protection notes if any data was lost (time of the backup vs time
   of the failure).

Record: start and end time (RTO), backup time vs failure time (RPO), row counts, anything that did not work. Fix
this runbook in the same week.

## Restore drill (monthly)

Restore the latest staging backup into a scratch project with the steps above, then delete the scratch project.
Record the measured RTO in `docs/ops/restore-drills.md` (date, backup file, duration, problems). The playbook exit
gate is a full drill on staging inside 8 hours. The database part is automated in `.github/workflows/restore-drill.yml` (monthly, after a reviewer approves):
it restores the newest backup into a throwaway local database on the runner, runs `ops/backup/restore-checks.sql`
(migrations, `auth.users`, RLS on every table, no orphan rows, newest audit event) and reports pass or fail and the
time. The repository is public: the log shows no counts per table, account numbers or activity dates.
The manual drill above is still needed for the settings, Storage and re-pointing steps (6–7).

Turning it on (owner): a READ-only key for the bucket; an age key pair kept for the drill, its public key added to
`ops/backup/age-recipients.txt` (later backups are then readable with either key); the GitHub environment
`restore-drill` with required reviewers, deployment branches limited to `main` (the workflow refuses to run
without both; with a second maintainer, also turn on "Prevent self-review") and the secrets listed at the top of the
workflow; then the repository
variable `RESTORE_DRILL_ENABLED=true`. Trade-off: that private key lives in GitHub's secret store, behind the
reviewer; keep the main key offline as before.

## Not covered yet

- Storage files (clinical documents, credential documents): not in the database dump. Until a storage copy exists,
  they rely on Supabase's own durability.
- Whether `supabase db dump --data-only` includes every Supabase-managed schema we need (`auth` users are needed;
  `storage.objects` rows without the files are not useful): check on the first drill.
