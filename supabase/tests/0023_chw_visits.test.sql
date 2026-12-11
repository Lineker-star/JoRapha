-- pgTAP: 0034_chw_visits (playbook Step 4.3). Governed forms and activities, CHW visits through sync, danger signs
-- computed by the server, supervisor assignment and review.
--   users …c9a00000000N  1 CHW of catchment A · 2 CHW of catchment B · 5 supervisor (organization) · 9 admin
begin;

create extension if not exists pgtap with schema extensions;

select plan(27);

select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-c9a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.visit.' || n || '@jorapha.test'
from unnest(array['1', '2', '5', '9']) as n;
insert into identity.person (user_account_id, family_name, given_names, sex)
select ('00000000-0000-4000-8000-c9a00000000' || n)::uuid, 'Visit', 'Person ' || n, 'female'
from unnest(array['1', '2', '5']) as n;
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status, phone) values
  ('00000000-0000-4000-8000-c9b000000001', 'community_programme', 'TAP Visit Programme', 'verified',
   '00000000-0000-4000-8000-c9a000000009', now(), 'active', '+237222000009');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-c9a000000009', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-c9a000000001', 'chw', '00000000-0000-4000-8000-c9b000000001', '00000000-0000-4000-8000-c9a000000009'),
  ('00000000-0000-4000-8000-c9a000000002', 'chw', '00000000-0000-4000-8000-c9b000000001', '00000000-0000-4000-8000-c9a000000009'),
  ('00000000-0000-4000-8000-c9a000000005', 'chw_supervisor', '00000000-0000-4000-8000-c9b000000001', '00000000-0000-4000-8000-c9a000000009');
insert into community.catchment (id, organization_id, name) values
  ('00000000-0000-4000-8000-c9c000000001', '00000000-0000-4000-8000-c9b000000001', 'TAP visit catchment A'),
  ('00000000-0000-4000-8000-c9c000000002', '00000000-0000-4000-8000-c9b000000001', 'TAP visit catchment B');
insert into community.chw_assignment (id, user_account_id, catchment_id, valid_from) values
  ('00000000-0000-4000-8000-c9e000000001', '00000000-0000-4000-8000-c9a000000001', '00000000-0000-4000-8000-c9c000000001', now()),
  ('00000000-0000-4000-8000-c9e000000002', '00000000-0000-4000-8000-c9a000000002', '00000000-0000-4000-8000-c9c000000002', now());
insert into community.household (id, catchment_id, name_or_head) values
  ('00000000-0000-4000-8000-c9f000000001', '00000000-0000-4000-8000-c9c000000001', 'Household A'),
  ('00000000-0000-4000-8000-c9f000000002', '00000000-0000-4000-8000-c9c000000002', 'Household B');
insert into identity.device_registration (id, user_account_id, app, platform) values
  ('00000000-0000-4000-8000-c9d000000001', '00000000-0000-4000-8000-c9a000000001', 'chw', 'android'),
  ('00000000-0000-4000-8000-c9d000000002', '00000000-0000-4000-8000-c9a000000001', 'patient', 'android');
select set_config('tap.form', (select id::text from content.form_definition
  where code = 'household_screening' and version = 1), true);
create temporary table tap_visit (n int, body jsonb) on commit drop;
grant select on tap_visit to authenticated;
insert into tap_visit
select 1, jsonb_build_object('op_id', '00000000-0000-4000-8000-c99000000001', 'idempotency_key', 'visit-key-0001',
  'local_seq', 1, 'schema_version', 1, 'entity', 'visit', 'action', 'insert',
  'client_created_at', '2026-12-11T08:00:00Z', 'payload', jsonb_build_object(
    'id', '00000000-0000-4000-8000-c98000000001', 'household_id', '00000000-0000-4000-8000-c9f000000001',
    'activity_code', 'household_visit', 'form_id', current_setting('tap.form'),
    'answers', '{"convulsions": true, "muac_mm": 110, "fever": false, "bednet_used": "some"}'::jsonb,
    'referral_requested', true, 'visited_at', '2026-12-11T08:00:00Z'));

select is((select organization_id from community.chw_assignment where id = '00000000-0000-4000-8000-c9e000000001'),
  '00000000-0000-4000-8000-c9b000000001'::uuid, 'an assignment carries its organization (for offline downloads)');

-- ── Before approval: drafts are not usable ──────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c9a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from content.form_definition where code = 'household_screening'), 0,
  'a draft form is invisible to CHWs');
select is(api.sync_batch('00000000-0000-4000-8000-c9d000000001', jsonb_build_array((select body from tap_visit)))
  -> 'results' -> 0 ->> 'reason_code', 'ACTIVITY_NOT_ASSIGNED', 'no visit before an approved, assigned activity');
select throws_ok($$select api.approve_visit_content('activity', 'household_visit', 'CG-2026-01')$$, '42501', null,
  'a CHW cannot approve content');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c9a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.approve_visit_content('activity', 'household_visit', 'x')$$, '22023',
  'REFERENCE_REQUIRED', 'an approval needs its governance reference');
select lives_ok($$select api.approve_visit_content('form', current_setting('tap.form'), 'TAP CG decision 1')$$,
  'the admin records the approval of the form');
select lives_ok($$select api.approve_visit_content('activity', 'household_visit', 'TAP CG decision 1')$$,
  'and of the activity');
reset role;

-- ── Supervisor assigns the activity ─────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c9a000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.set_chw_activity('00000000-0000-4000-8000-c9e000000001', 'household_visit', true)$$,
  '42501', null, 'a CHW cannot assign activities');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c9a000000005","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.set_chw_activity('00000000-0000-4000-8000-c9e000000001', 'household_visit', true)$$,
  '42501', null, 'the supervisor needs two-step sign-in');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c9a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.set_chw_activity('00000000-0000-4000-8000-c9e000000001', 'household_visit', true)$$,
  'the supervisor allows household visits for CHW 1');
reset role;

-- ── Visits through sync ─────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c9a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from community.chw_activity), 1, 'the CHW sees their activity');
select is(api.sync_batch('00000000-0000-4000-8000-c9d000000001', jsonb_build_array((select body from tap_visit)))
  -> 'results' -> 0 ->> 'status', 'accepted', 'a visit on an approved, assigned activity is accepted');
select is(api.sync_batch('00000000-0000-4000-8000-c9d000000001', jsonb_build_array((select body from tap_visit)))
  -> 'results' -> 0 ->> 'status', 'duplicate', 'resending it is a duplicate');
select is((select danger_signs from community.visit where id = '00000000-0000-4000-8000-c98000000001'),
  array['convulsions', 'muac_mm'], 'danger signs are computed by the server from the form');
select is(api.sync_batch('00000000-0000-4000-8000-c9d000000001', jsonb_build_array(
  (select jsonb_set(jsonb_set(jsonb_set(body, '{op_id}', '"00000000-0000-4000-8000-c99000000002"'),
    '{idempotency_key}', '"visit-key-0002"'), '{payload}', body -> 'payload'
    || '{"id":"00000000-0000-4000-8000-c98000000002","danger_signs":[]}') from tap_visit)))
  -> 'results' -> 0 ->> 'reason_code', 'INVALID_PAYLOAD', 'a phone cannot send its own danger signs');
select is(api.sync_batch('00000000-0000-4000-8000-c9d000000001', jsonb_build_array(
  (select jsonb_set(jsonb_set(jsonb_set(body, '{op_id}', '"00000000-0000-4000-8000-c99000000003"'),
    '{idempotency_key}', '"visit-key-0003"'), '{payload}', body -> 'payload'
    || '{"id":"00000000-0000-4000-8000-c98000000003","answers":{"diagnosis":"malaria"}}') from tap_visit)))
  -> 'results' -> 0 ->> 'reason_code', 'ANSWERS_INVALID', 'fields the form does not define (a diagnosis) are refused');
select is(api.sync_batch('00000000-0000-4000-8000-c9d000000001', jsonb_build_array(
  (select jsonb_set(jsonb_set(jsonb_set(body, '{op_id}', '"00000000-0000-4000-8000-c99000000004"'),
    '{idempotency_key}', '"visit-key-0004"'), '{payload}', body -> 'payload'
    || '{"id":"00000000-0000-4000-8000-c98000000004","answers":{"muac_mm":20}}') from tap_visit)))
  -> 'results' -> 0 ->> 'reason_code', 'ANSWERS_INVALID', 'values outside the form''s range are refused');
select is(api.sync_batch('00000000-0000-4000-8000-c9d000000001', jsonb_build_array(
  (select jsonb_set(jsonb_set(jsonb_set(body, '{op_id}', '"00000000-0000-4000-8000-c99000000005"'),
    '{idempotency_key}', '"visit-key-0005"'), '{payload}', body -> 'payload'
    || '{"id":"00000000-0000-4000-8000-c98000000005","household_id":"00000000-0000-4000-8000-c9f000000002"}') from tap_visit)))
  -> 'results' -> 0 ->> 'reason_code', 'NOT_IN_CATCHMENT', 'a household outside the catchment is refused');
select is(api.sync_batch('00000000-0000-4000-8000-c9d000000002', jsonb_build_array(
  (select jsonb_set(jsonb_set(jsonb_set(body, '{op_id}', '"00000000-0000-4000-8000-c99000000006"'),
    '{idempotency_key}', '"visit-key-0006"'), '{payload}', body -> 'payload'
    || '{"id":"00000000-0000-4000-8000-c98000000006"}') from tap_visit)))
  -> 'results' -> 0 ->> 'reason_code', 'NOT_ALLOWED', 'visits come only from the CHW app');
select throws_ok($$update community.visit set review_status = 'approved'$$, '42501', null,
  'a CHW cannot change a visit');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c9a000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from community.visit), 0, 'another CHW sees no visit of catchment A');
reset role;

-- ── Supervisor review ───────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c9a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.supervisor_visits() -> 'visits' -> 0 ->> 'id', '00000000-0000-4000-8000-c98000000001',
  'the supervisor sees the visit with danger signs first');
select is((api.supervisor_overview() -> 'chws' -> 0 ->> 'danger_to_review')::int, 1,
  'the overview counts visits with danger signs waiting for review');
select throws_ok($$select api.review_visit('00000000-0000-4000-8000-c98000000001', 'follow_up', '')$$, '22023',
  'NOTE_REQUIRED', 'a follow-up needs a note');
select lives_ok($$select api.review_visit('00000000-0000-4000-8000-c98000000001', 'follow_up',
  'Check the child was taken to the health centre')$$, 'the supervisor asks for follow-up');
reset role;
select is((select review_status from community.visit where id = '00000000-0000-4000-8000-c98000000001'), 'follow_up',
  'the review is recorded');
select ok((select count(*) from audit.audit_event where entity_table = 'visit' and reason = 'supervisor_review') >= 1,
  'review reads are audited');

select * from finish();
rollback;
