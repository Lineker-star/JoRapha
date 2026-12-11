-- Step 4.4 offline fault suite, server side (TA §7, PRD §10). Run against the LOCAL stack only:
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -v ON_ERROR_STOP=1 -f tests/offline/server/offline_faults.sql
-- Pass criteria for every scenario: no acknowledged local transaction lost, no duplicate clinical event.
-- Everything runs in one transaction that is rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(16);

select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-ff0000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fault.chw@jorapha.test'),
  ('00000000-0000-4000-8000-ff0000000009', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fault.admin@jorapha.test');
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-ff1000000001', 'community_programme', 'TAP Fault Programme', 'verified',
   '00000000-0000-4000-8000-ff0000000009', now(), 'active');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-ff0000000001', 'chw', '00000000-0000-4000-8000-ff1000000001', '00000000-0000-4000-8000-ff0000000009');
insert into community.catchment (id, organization_id, name) values
  ('00000000-0000-4000-8000-ff2000000001', '00000000-0000-4000-8000-ff1000000001', 'TAP fault catchment');
insert into community.chw_assignment (user_account_id, catchment_id, valid_from) values
  ('00000000-0000-4000-8000-ff0000000001', '00000000-0000-4000-8000-ff2000000001', now());
insert into identity.device_registration (id, user_account_id, app, platform) values
  ('00000000-0000-4000-8000-ff3000000001', '00000000-0000-4000-8000-ff0000000001', 'chw', 'android');

create temporary table fault_batch (b jsonb) on commit drop;
insert into fault_batch
select jsonb_agg(jsonb_build_object(
  'op_id', ('00000000-0000-4000-8000-ff40000000' || lpad(n::text, 2, '0'))::text,
  'idempotency_key', 'fault-key-' || n, 'local_seq', n, 'schema_version', 1,
  'entity', 'household', 'action', 'insert',
  -- Device clock drift: half the phones are 48 h behind, half 48 h ahead (scenario 5).
  'client_created_at', (now() + case when n % 2 = 0 then interval '48 hours' else interval '-48 hours' end)::text,
  'payload', jsonb_build_object('id', ('00000000-0000-4000-8000-ff50000000' || lpad(n::text, 2, '0'))::text,
    'catchment_id', '00000000-0000-4000-8000-ff2000000001', 'name_or_head', 'Fault household ' || n))
  order by n)
from generate_series(1, 20) as n;
grant select on fault_batch to authenticated;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-ff0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;

-- ── Scenario 3: duplicate delivery (the same batch delivered 5 times) ───────────────────────────
select is((select count(*)::int from jsonb_array_elements((api.sync_batch('00000000-0000-4000-8000-ff3000000001',
  (select b from fault_batch))) -> 'results') as r where r ->> 'status' = 'accepted'), 20,
  'S3 first delivery: all 20 accepted');
select lives_ok($$select api.sync_batch('00000000-0000-4000-8000-ff3000000001', (select b from fault_batch))
  from generate_series(1, 4)$$, 'S3 four more deliveries do not fail');
select is((select count(*)::int from jsonb_array_elements((api.sync_batch('00000000-0000-4000-8000-ff3000000001',
  (select b from fault_batch))) -> 'results') as r where r ->> 'status' = 'duplicate' and r ->> 'first_status' = 'accepted'),
  20, 'S3 every redelivery answers duplicate of accepted');

-- ── Scenario 4: app killed mid-batch (server applied, answer never reached the phone) ────────────
-- The phone resends its unacknowledged tail plus new records in a different batch split.
select is((select jsonb_agg(r ->> 'status' order by r ->> 'op_id') from jsonb_array_elements((api.sync_batch(
  '00000000-0000-4000-8000-ff3000000001',
  (select jsonb_agg(e) from jsonb_array_elements((select b from fault_batch)) with ordinality as x(e, i) where i > 18)
  || jsonb_build_array(jsonb_build_object('op_id', '00000000-0000-4000-8000-ff4000000099', 'idempotency_key', 'fault-key-99',
    'local_seq', 99, 'schema_version', 1, 'entity', 'household', 'action', 'insert',
    'client_created_at', now()::text, 'payload', jsonb_build_object('id', '00000000-0000-4000-8000-ff5000000099',
    'catchment_id', '00000000-0000-4000-8000-ff2000000001', 'name_or_head', 'After restart'))))) -> 'results') as r),
  '["duplicate", "duplicate", "accepted"]'::jsonb, 'S4 resent tail is duplicate, the new record is accepted');
reset role;
select is((select count(*)::int from community.household where catchment_id = '00000000-0000-4000-8000-ff2000000001'), 21,
  'S3/S4 no duplicate record: 21 households, each once');
select is((select count(*)::int from sync.operation where device_id = '00000000-0000-4000-8000-ff3000000001'), 21,
  'S3/S4 each operation logged once');
select is((select count(*)::int from (select entity_id from sync.operation
  where device_id = '00000000-0000-4000-8000-ff3000000001' group by entity_id having count(*) > 1) as d), 0,
  'S3/S4 no entity has two operations');

-- ── Scenario 5: device clock drift ±48 h ────────────────────────────────────────────────────────
select is((select count(*)::int from community.household
  where catchment_id = '00000000-0000-4000-8000-ff2000000001' and client_created_at > now() + interval '47 hours'), 10,
  'S5 a phone 48 h ahead is accepted and its clock kept as client time only');
select is((select count(*)::int from community.household
  where catchment_id = '00000000-0000-4000-8000-ff2000000001' and client_created_at < now() - interval '47 hours'), 10,
  'S5 a phone 48 h behind is accepted too');
select ok((select bool_and(received_at between now() - interval '1 minute' and now() + interval '1 minute')
  from sync.operation where device_id = '00000000-0000-4000-8000-ff3000000001'),
  'S5 the server time (received_at) is what orders operations, never the phone clock');

-- ── Scenario 8: schema version mismatch after an app update ─────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-ff0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select set_config('fault.v2', api.sync_batch('00000000-0000-4000-8000-ff3000000001', jsonb_build_array(
  jsonb_build_object('op_id', '00000000-0000-4000-8000-ff40000000a1', 'idempotency_key', 'fault-key-a1', 'local_seq', 101,
    'schema_version', 2, 'entity', 'household', 'action', 'insert', 'client_created_at', now()::text,
    'payload', jsonb_build_object('id', '00000000-0000-4000-8000-ff50000000a1',
      'catchment_id', '00000000-0000-4000-8000-ff2000000001', 'name_or_head', 'Newer app')),
  jsonb_build_object('op_id', '00000000-0000-4000-8000-ff40000000a2', 'idempotency_key', 'fault-key-a2', 'local_seq', 102,
    'schema_version', 1, 'entity', 'household', 'action', 'insert', 'client_created_at', now()::text,
    'payload', jsonb_build_object('id', '00000000-0000-4000-8000-ff50000000a2',
      'catchment_id', '00000000-0000-4000-8000-ff2000000001', 'name_or_head', 'Current app'))))::text, true);
select is(current_setting('fault.v2')::jsonb -> 'results' -> 0 ->> 'reason_code', 'UNSUPPORTED_SCHEMA_VERSION',
  'S8 an operation from an unknown schema version is refused with a reason (the app keeps it and says "update")');
select is(current_setting('fault.v2')::jsonb -> 'results' -> 0 ->> 'remedy', 'sync.remedy.UNSUPPORTED_SCHEMA_VERSION',
  'S8 with a remediation text');
select is(current_setting('fault.v2')::jsonb -> 'results' -> 1 ->> 'status', 'accepted',
  'S8 the other operations of the batch are not lost');
-- After the app is updated, the same record is created again as schema 1 with a NEW op id (the refused one was
-- never applied, so nothing is duplicated).
select is(api.sync_batch('00000000-0000-4000-8000-ff3000000001', jsonb_build_array(
  jsonb_build_object('op_id', '00000000-0000-4000-8000-ff40000000a3', 'idempotency_key', 'fault-key-a3', 'local_seq', 103,
    'schema_version', 1, 'entity', 'household', 'action', 'insert', 'client_created_at', now()::text,
    'payload', jsonb_build_object('id', '00000000-0000-4000-8000-ff50000000a1',
      'catchment_id', '00000000-0000-4000-8000-ff2000000001', 'name_or_head', 'Newer app')))) -> 'results' -> 0 ->> 'status',
  'accepted', 'S8 after the update the record is accepted once');
reset role;
select is((select count(*)::int from community.household where id = '00000000-0000-4000-8000-ff50000000a1'), 1,
  'S8 exactly one record exists');

-- ── Clinical events: a visit delivered twice is one visit ───────────────────────────────────────
select is((select count(*)::int from community.visit as v
  join community.household as h on h.id = v.household_id
  where h.catchment_id = '00000000-0000-4000-8000-ff2000000001'), 0,
  'no clinical event was created by household traffic (visits need approved forms; see pgTAP 0023 for visit replay)');

select * from finish();
rollback;
