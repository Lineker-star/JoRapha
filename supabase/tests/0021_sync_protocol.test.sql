-- pgTAP: 0032_sync_protocol (playbook Step 4.1). The production sync batch: devices, idempotent replay, catchment
-- scope, field-level merge, identity-critical changes to the review queue, per-operation savepoints, audit.
--   users  …c7a00000000N  1 CHW of catchment A · 2 CHW of catchment B · 3 patient P · 4 other patient O · 9 admin
--   devices …c7d0000000N  1 CHW 1 · 2 CHW 1 revoked · 3 patient P · 4 CHW 2
begin;

create extension if not exists pgtap with schema extensions;

select plan(39);

select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-c7a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.sync.' || n || '@jorapha.test'
from unnest(array['1', '2', '3', '4', '9']) as n;
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-c7b000000001', 'community_programme', 'TAP Sync Programme', 'verified',
   '00000000-0000-4000-8000-c7a000000009', now(), 'active');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-c7a000000001', 'chw', '00000000-0000-4000-8000-c7b000000001', '00000000-0000-4000-8000-c7a000000009'),
  ('00000000-0000-4000-8000-c7a000000002', 'chw', '00000000-0000-4000-8000-c7b000000001', '00000000-0000-4000-8000-c7a000000009');
insert into community.catchment (id, organization_id, name) values
  ('00000000-0000-4000-8000-c7c000000001', '00000000-0000-4000-8000-c7b000000001', 'TAP sync catchment A'),
  ('00000000-0000-4000-8000-c7c000000002', '00000000-0000-4000-8000-c7b000000001', 'TAP sync catchment B');
insert into community.chw_assignment (user_account_id, catchment_id, valid_from) values
  ('00000000-0000-4000-8000-c7a000000001', '00000000-0000-4000-8000-c7c000000001', now()),
  ('00000000-0000-4000-8000-c7a000000002', '00000000-0000-4000-8000-c7c000000002', now());
insert into identity.device_registration (id, user_account_id, app, platform) values
  ('00000000-0000-4000-8000-c7d000000001', '00000000-0000-4000-8000-c7a000000001', 'chw', 'android'),
  ('00000000-0000-4000-8000-c7d000000002', '00000000-0000-4000-8000-c7a000000001', 'chw', 'android'),
  ('00000000-0000-4000-8000-c7d000000003', '00000000-0000-4000-8000-c7a000000003', 'patient', 'android'),
  ('00000000-0000-4000-8000-c7d000000004', '00000000-0000-4000-8000-c7a000000002', 'chw', 'android');
update identity.device_registration set trust_status = 'revoked', revoked_at = now(),
  revoked_by = '00000000-0000-4000-8000-c7a000000009', revocation_reason = 'lost'
where id = '00000000-0000-4000-8000-c7d000000002';
insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date) values
  ('00000000-0000-4000-8000-c7e000000003', '00000000-0000-4000-8000-c7a000000003', 'Sync', 'Patient', 'female', '1990-05-05'),
  ('00000000-0000-4000-8000-c7e000000004', '00000000-0000-4000-8000-c7a000000004', 'Other', 'Patient', 'male', '1980-01-01');
insert into patient.patient (id, person_id) values
  ('00000000-0000-4000-8000-c7f000000003', '00000000-0000-4000-8000-c7e000000003'),
  ('00000000-0000-4000-8000-c7f000000004', '00000000-0000-4000-8000-c7e000000004');

-- ── Privileges and device checks ────────────────────────────────────────────────────────────────
select ok(not has_function_privilege('anon', 'api.sync_batch(uuid, jsonb)', 'EXECUTE'),
  'anonymous visitors cannot sync');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c7a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.sync_batch('00000000-0000-4000-8000-c7d000000002',
  '[{"op_id":"00000000-0000-4000-8000-c79000000099","idempotency_key":"sync-key-revoked","local_seq":1,"schema_version":1,"entity":"household","action":"insert","payload":{"id":"00000000-0000-4000-8000-c78000000099","catchment_id":"00000000-0000-4000-8000-c7c000000001"}}]')$$,
  '42501', 'DEVICE_REVOKED', 'a revoked device gets DEVICE_REVOKED');
select throws_ok($$select api.sync_batch('00000000-0000-4000-8000-c7d000000004',
  '[{"op_id":"00000000-0000-4000-8000-c79000000098","idempotency_key":"sync-key-other","local_seq":1,"schema_version":1,"entity":"household","action":"insert","payload":{"id":"00000000-0000-4000-8000-c78000000098","catchment_id":"00000000-0000-4000-8000-c7c000000001"}}]')$$,
  '42501', 'DEVICE_UNKNOWN', 'another person''s device is unknown to this caller');
select throws_ok($$select api.sync_batch('00000000-0000-4000-8000-c7d000000001', (select jsonb_agg(jsonb_build_object(
  'op_id', gen_random_uuid(), 'idempotency_key', 'k-' || g || '-xxxxxxxx', 'schema_version', 1, 'entity', 'household',
  'action', 'insert', 'payload', '{}'::jsonb)) from generate_series(1, 101) as g))$$,
  '22023', 'BATCH_TOO_LARGE', 'a batch holds at most 100 operations');
reset role;

-- ── One batch, replayed three times ─────────────────────────────────────────────────────────────
create temporary table tap_batch (b jsonb) on commit drop;
insert into tap_batch values ('[
  {"op_id":"00000000-0000-4000-8000-c79000000001","idempotency_key":"sync-key-0001","local_seq":1,"schema_version":1,
   "entity":"household","action":"insert","client_created_at":"2001-01-01T00:00:00Z",
   "payload":{"id":"00000000-0000-4000-8000-c78000000001","catchment_id":"00000000-0000-4000-8000-c7c000000001","name_or_head":"Household One","member_count":4,"lat":4.58,"lng":13.68}},
  {"op_id":"00000000-0000-4000-8000-c79000000002","idempotency_key":"sync-key-0002","local_seq":2,"schema_version":1,
   "entity":"household","action":"insert",
   "payload":{"id":"00000000-0000-4000-8000-c78000000002","catchment_id":"00000000-0000-4000-8000-c7c000000002","name_or_head":"Not mine"}},
  {"op_id":"00000000-0000-4000-8000-c79000000003","idempotency_key":"sync-key-0003","local_seq":3,"schema_version":1,
   "entity":"clinical_note","action":"insert","payload":{"id":"00000000-0000-4000-8000-c78000000003"}},
  {"idempotency_key":"sync-key-0004","local_seq":4,"schema_version":1,"entity":"household","action":"insert","payload":{}},
  {"op_id":"00000000-0000-4000-8000-c79000000005","idempotency_key":"sync-key-0005","local_seq":5,"schema_version":2,
   "entity":"household","action":"insert","payload":{"id":"00000000-0000-4000-8000-c78000000005","catchment_id":"00000000-0000-4000-8000-c7c000000001"}}
]');
grant select on tap_batch to authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c7a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;

select set_config('tap.first', api.sync_batch('00000000-0000-4000-8000-c7d000000001', (select b from tap_batch))::text, true);
select is((select jsonb_agg(r ->> 'status' order by ord) from jsonb_array_elements(current_setting('tap.first')::jsonb -> 'results')
  with ordinality as x(r, ord)), '["accepted", "rejected", "rejected", "rejected", "rejected"]'::jsonb,
  'one bad operation never costs the others');
select is((select jsonb_agg(r ->> 'reason_code' order by ord) from jsonb_array_elements(current_setting('tap.first')::jsonb -> 'results')
  with ordinality as x(r, ord)), '[null, "NOT_IN_CATCHMENT", "UNSUPPORTED_ENTITY", "INVALID_PAYLOAD", "UNSUPPORTED_SCHEMA_VERSION"]'::jsonb,
  'each refusal has its reason code (outside the catchment, signed notes not syncable, malformed, schema)');
select is(current_setting('tap.first')::jsonb -> 'results' -> 1 ->> 'remedy', 'sync.remedy.NOT_IN_CATCHMENT',
  'and a remediation text key for the app');
select is((current_setting('tap.first')::jsonb -> 'results' -> 0 ->> 'row_version')::int, 1,
  'an accepted operation returns its server version');

select lives_ok($$select api.sync_batch('00000000-0000-4000-8000-c7d000000001', (select b from tap_batch))$$,
  'replay 2 (including the malformed operation) does not abort the batch');
select set_config('tap.third', api.sync_batch('00000000-0000-4000-8000-c7d000000001', (select b from tap_batch))::text, true);
select is((select count(*)::int from jsonb_array_elements(current_setting('tap.third')::jsonb -> 'results') as r
  where r ->> 'status' = 'duplicate'), 4, 'replays answer "duplicate" with the first answer');
select is(current_setting('tap.third')::jsonb -> 'results' -> 0 ->> 'first_status', 'accepted',
  'including the first status');
reset role;
select is((select count(*)::int from community.household where id = '00000000-0000-4000-8000-c78000000001'), 1,
  'three replays: the household exists once');
select is((select count(*)::int from sync.operation where id in ('00000000-0000-4000-8000-c79000000001',
  '00000000-0000-4000-8000-c79000000002', '00000000-0000-4000-8000-c79000000003', '00000000-0000-4000-8000-c79000000005')), 4,
  'and each identified operation is logged once');
select is((select client_created_at from community.household where id = '00000000-0000-4000-8000-c78000000001'),
  '2001-01-01T00:00:00Z'::timestamptz, 'the device clock is kept as client time');
select ok((select received_at > now() - interval '1 minute' from sync.operation
  where id = '00000000-0000-4000-8000-c79000000001'), 'and server time as received_at');
select ok((select count(*) from audit.audit_event where device_id = '00000000-0000-4000-8000-c7d000000001'
  and reason like 'sync:%') >= 5, 'every operation is in the audit trail');
select is((select count(*)::int from community.household where id = '00000000-0000-4000-8000-c78000000002'), 0,
  'nothing was written outside the catchment');

-- ── Conflicts on households ─────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c7a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.sync_batch('00000000-0000-4000-8000-c7d000000001',
  '[{"op_id":"00000000-0000-4000-8000-c79000000011","idempotency_key":"sync-key-0011","local_seq":11,"schema_version":1,
     "entity":"household","action":"field_update","base_row_version":1,
     "payload":{"id":"00000000-0000-4000-8000-c78000000001","member_count":5}}]') -> 'results' -> 0 ->> 'status',
  'accepted', 'an update on the current version is applied');
select set_config('tap.stale', api.sync_batch('00000000-0000-4000-8000-c7d000000001',
  '[{"op_id":"00000000-0000-4000-8000-c79000000012","idempotency_key":"sync-key-0012","local_seq":12,"schema_version":1,
     "entity":"household","action":"field_update","base_row_version":1,
     "payload":{"id":"00000000-0000-4000-8000-c78000000001","member_count":9}}]')::text, true);
select is(current_setting('tap.stale')::jsonb -> 'results' -> 0 ->> 'reason_code', 'STALE_VERSION',
  'an update on an old version is a conflict');
select is((current_setting('tap.stale')::jsonb -> 'results' -> 0 ->> 'server_version')::int, 2,
  'with the server version attached');
select is(api.sync_batch('00000000-0000-4000-8000-c7d000000001',
  '[{"op_id":"00000000-0000-4000-8000-c79000000012","idempotency_key":"sync-key-0012","local_seq":12,"schema_version":1,
     "entity":"household","action":"field_update","base_row_version":1,
     "payload":{"id":"00000000-0000-4000-8000-c78000000001","member_count":7}}]') -> 'results' -> 0 ->> 'reason_code',
  'IDEMPOTENCY_MISMATCH', 'the same key with a different payload is refused, never reported as applied');
select is(api.sync_batch('00000000-0000-4000-8000-c7d000000001',
  '[{"op_id":"00000000-0000-4000-8000-c79000000013","idempotency_key":"sync-key-0013","local_seq":13,"schema_version":1,
     "entity":"household","action":"request","payload":{"id":"00000000-0000-4000-8000-c78000000001"}}]')
  -> 'results' -> 0 ->> 'reason_code', 'UNSUPPORTED_OP', 'a known entity with the wrong action gets UNSUPPORTED_OP');
select lives_ok($$select api.sync_batch('00000000-0000-4000-8000-c7d000000001',
  '[{"op_id":"00000000-0000-4000-8000-c79000000014","idempotency_key":"sync-key-0014","local_seq":14,"schema_version":1,
     "entity":"household","action":"insert","payload":{"name_or_head":"no id"}}]')$$,
  'a malformed operation with a valid op_id is rejected');
select is(api.sync_batch('00000000-0000-4000-8000-c7d000000001',
  '[{"op_id":"00000000-0000-4000-8000-c79000000014","idempotency_key":"sync-key-0014","local_seq":14,"schema_version":1,
     "entity":"household","action":"insert","payload":{"name_or_head":"no id"}}]') -> 'results' -> 0 ->> 'op_id',
  '00000000-0000-4000-8000-c79000000014', 'and resending it does not abort the batch; the device gets its own id back');
reset role;
select is((select member_count from community.household where id = '00000000-0000-4000-8000-c78000000001'), 5,
  'the conflicting value was not applied');
select ok(exists (select 1 from sync.conflict where operation_id = '00000000-0000-4000-8000-c79000000012'
  and status = 'open'), 'the conflict waits in the queue');

-- ── Patient profile: field-level merge and identity-critical fields ─────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c7a000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.sync_batch('00000000-0000-4000-8000-c7d000000003',
  '[{"op_id":"00000000-0000-4000-8000-c79000000021","idempotency_key":"sync-key-0021","local_seq":1,"schema_version":1,
     "entity":"patient_profile","action":"field_update",
     "payload":{"patient_id":"00000000-0000-4000-8000-c7f000000003","phone":"+237690000001","village_or_quarter":"Mokolo","district":"Lom-et-Djerem",
       "previous":{"phone":null,"village_or_quarter":null,"district":null}}}]')
  -> 'results' -> 0 ->> 'status', 'accepted', 'contact fields are merged');
select set_config('tap.identity', api.sync_batch('00000000-0000-4000-8000-c7d000000003',
  '[{"op_id":"00000000-0000-4000-8000-c79000000022","idempotency_key":"sync-key-0022","local_seq":2,"schema_version":1,
     "entity":"patient_profile","action":"field_update",
     "payload":{"patient_id":"00000000-0000-4000-8000-c7f000000003","family_name":"Changed"}}]')::text, true);
select is(current_setting('tap.identity')::jsonb -> 'results' -> 0 ->> 'reason_code', 'IDENTITY_REVIEW',
  'an identity-critical change is a conflict for review');
select is(api.sync_batch('00000000-0000-4000-8000-c7d000000003',
  '[{"op_id":"00000000-0000-4000-8000-c79000000023","idempotency_key":"sync-key-0023","local_seq":3,"schema_version":1,
     "entity":"patient_profile","action":"field_update",
     "payload":{"patient_id":"00000000-0000-4000-8000-c7f000000004","phone":"+237690000002","previous":{"phone":null}}}]')
  -> 'results' -> 0 ->> 'reason_code', 'NOT_ALLOWED', 'another patient''s profile is refused');
select is(api.sync_batch('00000000-0000-4000-8000-c7d000000003',
  '[{"op_id":"00000000-0000-4000-8000-c79000000025","idempotency_key":"sync-key-0025","local_seq":6,"schema_version":1,
     "entity":"patient_profile","action":"field_update",
     "payload":{"patient_id":"00000000-0000-4000-8000-c7f0000000ff","phone":"+237690000003","previous":{"phone":null}}}]')
  -> 'results' -> 0 ->> 'reason_code', 'NOT_ALLOWED', 'an unknown patient is refused like any other, without aborting');
select is(api.sync_batch('00000000-0000-4000-8000-c7d000000003',
  '[{"op_id":"00000000-0000-4000-8000-c79000000024","idempotency_key":"sync-key-0024","local_seq":4,"schema_version":1,
     "entity":"patient_profile","action":"field_update",
     "payload":{"patient_id":"00000000-0000-4000-8000-c7f000000003","phone":"12345","previous":{"phone":null}}}]')
  -> 'results' -> 0 ->> 'reason_code', 'PHONE_INVALID', 'a malformed phone number is refused');
select is(api.sync_batch('00000000-0000-4000-8000-c7d000000003',
  '[{"op_id":"00000000-0000-4000-8000-c79000000026","idempotency_key":"sync-key-0026","local_seq":7,"schema_version":1,
     "entity":"patient_profile","action":"field_update",
     "payload":{"patient_id":"00000000-0000-4000-8000-c7f000000003","phone":"+237690000009","previous":{"phone":"+237699999999"}}}]')
  -> 'results' -> 0 ->> 'reason_code', 'STALE_VERSION',
  'a contact field changed on the server since the phone saw it is a conflict, not overwritten');
select is(api.sync_batch('00000000-0000-4000-8000-c7d000000003',
  '[{"op_id":"00000000-0000-4000-8000-c79000000027","idempotency_key":"sync-key-0027","local_seq":8,"schema_version":1,
     "entity":"patient_profile","action":"field_update",
     "payload":{"patient_id":"00000000-0000-4000-8000-c7f000000003","sex":"male","region":"Est","previous":{"region":null}}}]')
  -> 'results' -> 0 ->> 'reason_code', 'MIXED_PROFILE_CHANGE', 'identity and contact changes travel separately');
select is(api.sync_batch('00000000-0000-4000-8000-c7d000000003',
  '[{"op_id":"00000000-0000-4000-8000-c79000000028","idempotency_key":"sync-key-0028","local_seq":9,"schema_version":1,
     "entity":"household","action":"insert",
     "payload":{"id":"00000000-0000-4000-8000-c78000000028","catchment_id":"00000000-0000-4000-8000-c7c000000001"}}]')
  -> 'results' -> 0 ->> 'reason_code', 'NOT_ALLOWED', 'households cannot be sent from a patient-app device');
reset role;
select is((select family_name || '|' || phone || '|' || village_or_quarter || '|' || district from identity.person
  where id = '00000000-0000-4000-8000-c7e000000003'), 'Sync|+237690000001|Mokolo|Lom-et-Djerem',
  'the name was not overwritten; the contact fields of both operations were merged');
select ok(exists (select 1 from patient.identity_correction where patient_id = '00000000-0000-4000-8000-c7f000000003'
  and family_name = 'Changed' and status = 'pending'), 'the name change waits for records reviewers');
select ok(exists (select 1 from sync.conflict where operation_id = '00000000-0000-4000-8000-c79000000022'
  and review_table = 'patient.identity_correction' and review_id is not null and fields = array['family_name']),
  'the conflict item points to the review');

-- ── Appointment requests go through booking ─────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c7a000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.sync_batch('00000000-0000-4000-8000-c7d000000003',
  '[{"op_id":"00000000-0000-4000-8000-c79000000031","idempotency_key":"sync-key-0031","local_seq":5,"schema_version":1,
     "entity":"appointment_request","action":"request",
     "payload":{"id":"00000000-0000-4000-8000-c78000000031","idempotency_key":"00000000-0000-4000-8000-c78000000032",
       "slot_id":"00000000-0000-4000-8000-c78000000033","patient_id":"00000000-0000-4000-8000-c7f000000003","accepted_price_xaf":0}}]')
  -> 'results' -> 0 ->> 'status', 'rejected', 'a request for a slot that does not exist is refused, not queued as booked');
select throws_ok($$select * from sync.conflict where false$$, '42501', null,
  'the stored conflict columns stay hidden from devices (column grants)');
reset role;

select * from finish();
rollback;
