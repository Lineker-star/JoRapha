-- pgTAP: 0033_sync_v1_continuity. An operation stored by the v1 endpoint and resent under v2 is a duplicate of the
-- first answer; a different change under the same key is still refused.
begin;

create extension if not exists pgtap with schema extensions;

select plan(4);

select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-c8a000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.v1.chw@jorapha.test'),
  ('00000000-0000-4000-8000-c8a000000009', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.v1.admin@jorapha.test');
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-c8b000000001', 'community_programme', 'TAP v1 Programme', 'verified',
   '00000000-0000-4000-8000-c8a000000009', now(), 'active');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-c8a000000001', 'chw', '00000000-0000-4000-8000-c8b000000001', '00000000-0000-4000-8000-c8a000000009');
insert into community.catchment (id, organization_id, name) values
  ('00000000-0000-4000-8000-c8c000000001', '00000000-0000-4000-8000-c8b000000001', 'TAP v1 catchment');
insert into community.chw_assignment (user_account_id, catchment_id, valid_from) values
  ('00000000-0000-4000-8000-c8a000000001', '00000000-0000-4000-8000-c8c000000001', now());
insert into identity.device_registration (id, user_account_id, app, platform) values
  ('00000000-0000-4000-8000-c8d000000001', '00000000-0000-4000-8000-c8a000000001', 'chw', 'android');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c8a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
-- First sent with the v1 endpoint (old app).
select is(api.sync_household_batch('00000000-0000-4000-8000-c8d000000001',
  '[{"op_id":"00000000-0000-4000-8000-c89000000001","idempotency_key":"00000000-0000-4000-8000-c8d000000001:00000000-0000-4000-8000-c89000000001",
     "local_sequence":1,"schema_version":1,"op":"insert","entity_id":"00000000-0000-4000-8000-c88000000001",
     "client_created_at":"2026-12-01T08:00:00Z",
     "data":{"catchment_id":"00000000-0000-4000-8000-c8c000000001","name_or_head":"Old app household","member_count":3}}]')
  -> 'results' -> 0 ->> 'state', 'applied', 'the v1 endpoint applied the household');
-- The answer was lost; the updated app resends the same operation under v2.
select set_config('tap.v2', api.sync_batch('00000000-0000-4000-8000-c8d000000001',
  '[{"op_id":"00000000-0000-4000-8000-c89000000001","idempotency_key":"00000000-0000-4000-8000-c8d000000001:00000000-0000-4000-8000-c89000000001",
     "local_seq":1,"schema_version":1,"entity":"household","action":"insert","client_created_at":"2026-12-01T08:00:00Z",
     "payload":{"id":"00000000-0000-4000-8000-c88000000001","catchment_id":"00000000-0000-4000-8000-c8c000000001","name_or_head":"Old app household","member_count":3}}]')::text, true);
select is(current_setting('tap.v2')::jsonb -> 'results' -> 0 ->> 'status', 'duplicate',
  'resent under v2, it is a duplicate, not a mismatch');
select is(current_setting('tap.v2')::jsonb -> 'results' -> 0 ->> 'first_status', 'accepted',
  'and the phone learns it was accepted');
-- A v2 operation whose stored fingerprint differs is still refused.
select is(api.sync_batch('00000000-0000-4000-8000-c8d000000001',
  '[{"op_id":"00000000-0000-4000-8000-c89000000002","idempotency_key":"key-v2-only-0002","local_seq":2,"schema_version":1,
     "entity":"household","action":"insert","client_created_at":"2026-12-01T08:00:00Z",
     "payload":{"id":"00000000-0000-4000-8000-c88000000002","catchment_id":"00000000-0000-4000-8000-c8c000000001"}}]') is not null
  and (api.sync_batch('00000000-0000-4000-8000-c8d000000001',
  '[{"op_id":"00000000-0000-4000-8000-c89000000002","idempotency_key":"key-v2-only-0002","local_seq":2,"schema_version":1,
     "entity":"household","action":"insert","client_created_at":"2026-12-01T08:00:00Z",
     "payload":{"id":"00000000-0000-4000-8000-c88000000002","catchment_id":"00000000-0000-4000-8000-c8c000000001","member_count":9}}]')
   -> 'results' -> 0 ->> 'reason_code') = 'IDEMPOTENCY_MISMATCH', true,
  'a different change under a key used by v2 is still refused');
reset role;

select * from finish();
rollback;
