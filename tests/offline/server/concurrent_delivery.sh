#!/usr/bin/env bash
# Step 4.4 scenarios 3 and 4 with REAL concurrency: two sessions deliver the same batch at the same moment (a phone
# that retried while its first request was still running, or two copies after the app was killed), ROUNDS times.
# Pass: every round, each household exists exactly once and each operation is logged once. LOCAL/CI stack only.
set -euo pipefail

# Fixed local address (Supabase CLI stack): the script inserts fixtures and must never reach a hosted database.
DB="postgresql://postgres:postgres@127.0.0.1:54322/postgres"
ROUNDS="${ROUNDS:-20}"

psql "$DB" -v ON_ERROR_STOP=1 -q <<'SQL' > /dev/null
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-fe0000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fault.concurrent.chw@jorapha.test'),
  ('00000000-0000-4000-8000-fe0000000009', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fault.concurrent.admin@jorapha.test')
on conflict do nothing;
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-fe1000000001', 'community_programme', 'Fault concurrency', 'verified',
   '00000000-0000-4000-8000-fe0000000009', now(), 'active') on conflict do nothing;
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-fe0000000001', 'chw', '00000000-0000-4000-8000-fe1000000001', '00000000-0000-4000-8000-fe0000000009')
on conflict do nothing;
insert into community.catchment (id, organization_id, name) values
  ('00000000-0000-4000-8000-fe2000000001', '00000000-0000-4000-8000-fe1000000001', 'Fault concurrency catchment')
on conflict do nothing;
insert into community.chw_assignment (user_account_id, catchment_id, valid_from)
select '00000000-0000-4000-8000-fe0000000001', '00000000-0000-4000-8000-fe2000000001', now()
where not exists (select 1 from community.chw_assignment where user_account_id = '00000000-0000-4000-8000-fe0000000001');
insert into identity.device_registration (id, user_account_id, app, platform) values
  ('00000000-0000-4000-8000-fe3000000001', '00000000-0000-4000-8000-fe0000000001', 'chw', 'android') on conflict do nothing;
SQL

deliver() { # $1 round
  psql "$DB" -v ON_ERROR_STOP=1 -Atq <<SQL
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-fe0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select count(*) from jsonb_array_elements((api.sync_batch('00000000-0000-4000-8000-fe3000000001', (
  select jsonb_agg(jsonb_build_object('op_id', md5('op-$1-' || n)::uuid, 'idempotency_key', 'concurrent-$1-' || n,
    'local_seq', n, 'schema_version', 1, 'entity', 'household', 'action', 'insert', 'client_created_at', now()::text,
    'payload', jsonb_build_object('id', md5('hh-$1-' || n)::uuid, 'catchment_id', '00000000-0000-4000-8000-fe2000000001',
      'name_or_head', 'Concurrent ' || n)))
  from generate_series(1, 10) as n))) -> 'results') as r where r ->> 'status' in ('accepted', 'duplicate');
commit;
SQL
}

failures=0
for round in $(seq 1 "$ROUNDS"); do
  out_a=$(mktemp); out_b=$(mktemp)
  deliver "$round" > "$out_a" & pid_a=$!
  deliver "$round" > "$out_b" & pid_b=$!
  wait "$pid_a"; wait "$pid_b"
  households=$(psql "$DB" -Atq -c "select count(*) from community.household
    where id in (select md5('hh-$round-' || n)::uuid from generate_series(1, 10) as n)")
  operations=$(psql "$DB" -Atq -c "select count(*) from sync.operation
    where id in (select md5('op-$round-' || n)::uuid from generate_series(1, 10) as n)")
  # Only the counts (the set_config line also prints its value).
  answered="$(grep -hE '^[0-9]+
  if [ "$households" != "10" ] || [ "$operations" != "10" ] || [ "$answered" != "10 10 " ]; then
    echo "round $round: households $households, operations $operations, answered [$answered] (expected 10, 10, [10 10])" >&2
    failures=$((failures + 1))
  fi
  rm -f "$out_a" "$out_b"
done

if [ "$failures" -gt 0 ]; then
  echo "concurrent delivery: $failures of $ROUNDS rounds failed" >&2
  exit 1
fi
echo "concurrent delivery: $ROUNDS rounds, each record exactly once"
 "$out_a" "$out_b" | tr '\n' ' ')"
  if [ "$households" != "10" ] || [ "$operations" != "10" ] || [ "$answered" != "10 10 " ]; then
    echo "round $round: households $households, operations $operations, answered [$answered] (expected 10, 10, [10 10])" >&2
    failures=$((failures + 1))
  fi
  rm -f "$out_a" "$out_b"
done

if [ "$failures" -gt 0 ]; then
  echo "concurrent delivery: $failures of $ROUNDS rounds failed" >&2
  exit 1
fi
echo "concurrent delivery: $ROUNDS rounds, each record exactly once"
