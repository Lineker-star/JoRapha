-- Checks after a restore (docs/ops/restore-runbook.md step 5), run by restore-drill.yml against the scratch database
-- on the runner. Prints counts only, never row contents. Fails (ON_ERROR_STOP) on a missing account table, a table
-- without RLS or a row without its parent.
--   psql -v ON_ERROR_STOP=1 -v expected_migrations=<number of files in supabase/migrations> -f restore-checks.sql
\set ON_ERROR_STOP 1
select set_config('drill.expected_migrations', :'expected_migrations', false);

analyze;

-- 1. Migrations: the restored history against the files in this checkout. A backup older than the code has fewer;
--    that is reported, not failed. None at all means the schema dump is wrong.
do $$
declare
  n int := (select count(*) from supabase_migrations.schema_migrations);
  expected int := current_setting('drill.expected_migrations')::int;
begin
  if n = 0 then
    raise exception 'DRILL: no migrations in the restored database';
  end if;
  raise notice 'DRILL migrations: % restored, % files in this checkout', n, expected;
end $$;

-- 2. Sign-in: without auth.users every record is orphaned.
do $$
declare
  n bigint := (select count(*) from auth.users);
begin
  if n = 0 then
    raise exception 'DRILL: auth.users is empty after the restore';
  end if;
  raise notice 'DRILL auth.users: %', n;
end $$;

-- 3. RLS on every table of the application schemas.
do $$
declare
  missing text;
begin
  select string_agg(format('%I.%I', n.nspname, c.relname), ', ' order by 1)
    into missing
    from pg_class as c
    join pg_namespace as n on n.oid = c.relnamespace
   where c.relkind in ('r', 'p')
     and not c.relrowsecurity
     and n.nspname in ('api', 'audit', 'billing', 'clinical', 'community', 'content', 'identity', 'lab',
                       'notification', 'patient', 'pharmacy', 'provider', 'referral', 'scheduling', 'support', 'sync');
  if missing is not null then
    raise exception 'DRILL: tables without RLS after the restore: %', missing;
  end if;
  raise notice 'DRILL RLS: on for every application table';
end $$;

-- 4. Foreign keys were not checked during the load (session_replication_role = replica): find rows without their
--    parent, for every foreign key of the application schemas.
do $$
declare
  r record;
  orphans bigint;
  bad text := '';
begin
  for r in
    select c.conname,
           c.conrelid::regclass as child,
           c.confrelid::regclass as parent,
           (select string_agg(format('ch.%I = pa.%I', a1.attname, a2.attname), ' and ' order by k.ord)
              from unnest(c.conkey, c.confkey) with ordinality as k (ck, pk, ord)
              join pg_attribute as a1 on a1.attrelid = c.conrelid and a1.attnum = k.ck
              join pg_attribute as a2 on a2.attrelid = c.confrelid and a2.attnum = k.pk) as join_on,
           (select string_agg(format('ch.%I is not null', a1.attname), ' and ')
              from unnest(c.conkey) as ck
              join pg_attribute as a1 on a1.attrelid = c.conrelid and a1.attnum = ck) as all_set
      from pg_constraint as c
      join pg_class as t on t.oid = c.conrelid
      join pg_namespace as n on n.oid = t.relnamespace
     where c.contype = 'f'
       and n.nspname in ('audit', 'billing', 'clinical', 'community', 'content', 'identity', 'lab', 'notification',
                         'patient', 'pharmacy', 'provider', 'referral', 'scheduling', 'support', 'sync')
  loop
    execute format('select count(*) from %s as ch where %s and not exists (select 1 from %s as pa where %s)',
                   r.child, r.all_set, r.parent, r.join_on)
       into orphans;
    if orphans > 0 then
      bad := bad || format('%s (%s rows); ', r.conname, orphans);
    end if;
  end loop;
  if bad <> '' then
    raise exception 'DRILL: rows without their parent: %', bad;
  end if;
  raise notice 'DRILL foreign keys: no orphan rows';
end $$;

-- 5. Audit continuity: the newest audit event should be shortly before the backup time (compare in the summary).
select 'audit_newest' as check, coalesce(max(occurred_at)::text, 'none') as value from audit.audit_event;

-- 6. Row counts of the application tables (counts only).
select n.nspname as schema, c.relname as "table", c.reltuples::bigint as approx_rows
  from pg_class as c
  join pg_namespace as n on n.oid = c.relnamespace
 where c.relkind in ('r', 'p')
   and n.nspname in ('audit', 'billing', 'clinical', 'community', 'content', 'identity', 'lab', 'notification',
                     'patient', 'pharmacy', 'provider', 'referral', 'scheduling', 'support', 'sync', 'auth')
 order by 1, 2;
