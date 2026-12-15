-- pgTAP: 0045_facility_profile. Facility admins propose new details of their places; platform admins check them.
--   users …f3a00000000N  1 facility admin F (org 1) · 2 facility admin G (org 2) · 3 platform admin A
--                        4 platform admin B, also facility admin of org 1 · 5 person P
begin;

create extension if not exists pgtap with schema extensions;

select plan(108);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-f3a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.place.' || n || '@jorapha.test'
from generate_series(1, 5) as n;
insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date)
select ('00000000-0000-4000-8000-f3d00000000' || n)::uuid, ('00000000-0000-4000-8000-f3a00000000' || n)::uuid,
  'Place', 'Person ' || n, 'female', '1985-03-02'
from generate_series(1, 5) as n;
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status, phone) values
  ('00000000-0000-4000-8000-f3b000000001', 'health_centre', 'TAP Place Centre', 'verified',
   '00000000-0000-4000-8000-f3a000000003', now(), 'active', '+237000000099'),
  ('00000000-0000-4000-8000-f3b000000002', 'clinic', 'TAP Other Clinic', 'verified',
   '00000000-0000-4000-8000-f3a000000003', now(), 'active', '+237000000098');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-f3a000000003', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-f3a000000004', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-f3a000000001', 'facility_admin', '00000000-0000-4000-8000-f3b000000001',
   '00000000-0000-4000-8000-f3a000000003'),
  ('00000000-0000-4000-8000-f3a000000004', 'facility_admin', '00000000-0000-4000-8000-f3b000000001',
   '00000000-0000-4000-8000-f3a000000003'),
  ('00000000-0000-4000-8000-f3a000000002', 'facility_admin', '00000000-0000-4000-8000-f3b000000002',
   '00000000-0000-4000-8000-f3a000000003');
insert into provider.location (id, organization_id, name, address_text, district, region, position, position_source,
  opening_hours, opening_hours_updated_at, opening_hours_source, last_verified_at, last_verified_by,
  last_verified_source) values
  ('00000000-0000-4000-8000-f3e000000001', '00000000-0000-4000-8000-f3b000000001', 'TAP Place One', 'Old road',
   'Bertoua', 'Est', extensions.st_setsrid(extensions.st_makepoint(13.68, 4.58), 4326)::extensions.geography, 'test',
   '{"mon":"07:30-15:30","sat":null}'::jsonb, now() - interval '2 days', 'phone_call',
   now() - interval '10 days', '00000000-0000-4000-8000-f3a000000003', 'phone_call'),
  ('00000000-0000-4000-8000-f3e000000002', '00000000-0000-4000-8000-f3b000000001', 'TAP Place Two', 'Market street',
   'Bertoua', 'Est', extensions.st_setsrid(extensions.st_makepoint(13.69, 4.57), 4326)::extensions.geography, 'test',
   null, null, null, now() - interval '160 days', '00000000-0000-4000-8000-f3a000000003', 'phone_call');

-- Only the admins of this file: who is told is counted below (rolled back at the end).
update identity.membership set status = 'suspended'
where role = 'platform_admin' and status = 'active'
  and user_account_id not in ('00000000-0000-4000-8000-f3a000000003', '00000000-0000-4000-8000-f3a000000004');

create function pg_temp.as_user(p_n integer, p_aal text default 'aal2') returns void language sql as $f$
  select set_config('request.jwt.claims', format(
    '{"sub":"00000000-0000-4000-8000-f3a00000000%s","role":"authenticated","aal":"%s"}', p_n, p_aal), true);
$f$;
-- A test is one transaction, so now() does not move: the places are first made one day older, so that a new date is
-- newer as in real use. Then the current version of place 1 and 2, read as the owner before acting as a user.
create function pg_temp.keep_versions() returns void language sql as $f$
  update provider.location set opening_hours_updated_at = opening_hours_updated_at - interval '1 day',
    last_verified_at = last_verified_at - interval '1 day'
  where id in ('00000000-0000-4000-8000-f3e000000001', '00000000-0000-4000-8000-f3e000000002');
  select set_config('tap.v1', private.place_version('00000000-0000-4000-8000-f3e000000001'), true),
    set_config('tap.v2', private.place_version('00000000-0000-4000-8000-f3e000000002'), true);
$f$;

-- ── Privileges and RLS ──────────────────────────────────────────────────────────────────────────
select ok((select c.relrowsecurity and c.relforcerowsecurity from pg_class as c
  where c.oid = 'provider.place_change'::regclass), 'the proposals have forced RLS');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'provider'
  and table_name = 'place_change' and grantee in ('anon', 'authenticated', 'service_role')), 0,
  'and no table grant to API roles');
select ok((select bool_and(not has_function_privilege('anon', f, 'execute')
    and has_function_privilege('authenticated', f, 'execute')) from unnest(array[
  'api.my_facility_places(uuid)',
  'api.propose_place_change(uuid, uuid, text, text, text, text, jsonb, numeric, numeric, timestamptz)',
  'api.withdraw_place_change(uuid)', 'api.place_change_queue()', 'api.close_place(uuid)',
  'api.decide_place_change(uuid, text, boolean, text, boolean, text)']) as f),
  'anonymous visitors can call none of the functions');
select ok((select bool_and(not has_function_privilege('authenticated', f, 'execute')) from unnest(array[
  'private.place_profile(uuid)', 'private.place_version(uuid)', 'private.place_state(uuid)',
  'private.place_change_json(provider.place_change, boolean)', 'private.place_check_reminders()',
  'private.someone_can_decide(uuid)']) as f),
  'nor signed-in users the internal ones');
select ok(exists (select 1 from cron.job where jobname = 'place-check-reminders'), 'the daily reminder is scheduled');

-- ── The facility admin ──────────────────────────────────────────────────────────────────────────
select pg_temp.keep_versions();
select pg_temp.as_user(1, 'aal1');
set local role authenticated;
select throws_ok($$select api.my_facility_places('00000000-0000-4000-8000-f3b000000001')$$, '42501', 'NOT_ALLOWED',
  'the profile needs two-step sign-in');
select throws_ok($$select api.propose_place_change('00000000-0000-4000-8000-f3c000000001',
  '00000000-0000-4000-8000-f3e000000001', current_setting('tap.v1'), '+237650000111', 'Old road', 'Bertoua',
  '{"mon":"07:30-15:30","sat":null}')$$, '42501', 'NOT_ALLOWED', 'and so does a proposal');
select throws_ok($$select api.withdraw_place_change('00000000-0000-4000-8000-f3c000000001')$$, '42501', 'NOT_ALLOWED',
  'and withdrawing one');
select throws_ok($$select api.close_place('00000000-0000-4000-8000-f3e000000001')$$, '42501', 'NOT_ALLOWED',
  'and closing a place');
reset role;
select pg_temp.as_user(1);
set local role authenticated;
select is(jsonb_array_length(api.my_facility_places('00000000-0000-4000-8000-f3b000000001') -> 'places'), 2,
  'F sees the two places of the facility');
select is((api.my_facility_places('00000000-0000-4000-8000-f3b000000001') -> 'places' -> 0 ->> 'listed'), 'true',
  'with whether each is listed');
select ok(not (api.my_facility_places('00000000-0000-4000-8000-f3b000000001') -> 'places' -> 0 ? 'checked_by'),
  'but not who checked it');
select throws_ok($$select api.propose_place_change('00000000-0000-4000-8000-f3c000000001',
  '00000000-0000-4000-8000-f3e000000001', md5('other'), '+237650000111', 'Old road', 'Bertoua',
  '{"mon":"07:30-15:30","sat":null}')$$, '22023', 'PLACE_CHANGED', 'a proposal made from old details is refused');
select throws_ok($$select api.propose_place_change('00000000-0000-4000-8000-f3c000000001',
  '00000000-0000-4000-8000-f3e000000001', current_setting('tap.v1'), '650000111', 'Old road', 'Bertoua',
  '{"mon":"07:30-15:30","sat":null}')$$, '22023', 'INVALID', 'a phone number must be international');
select throws_ok($$select api.propose_place_change('00000000-0000-4000-8000-f3c000000001',
  '00000000-0000-4000-8000-f3e000000001', current_setting('tap.v1'), '+237650000111', 'Old road', 'Bertoua',
  null)$$, '22023', 'HOURS_REQUIRED', 'known hours cannot be left out');
select throws_ok($$select api.propose_place_change('00000000-0000-4000-8000-f3c000000001',
  '00000000-0000-4000-8000-f3e000000001', current_setting('tap.v1'), '+237650000111', 'Old road', 'Bertoua',
  '{"mon":"all morning"}')$$, '22023', 'INVALID', 'hours must be times');
select throws_ok($$select api.propose_place_change('00000000-0000-4000-8000-f3c000000001',
  '00000000-0000-4000-8000-f3e000000001', current_setting('tap.v1'), '+237650000111', 'Old road', 'Bertoua',
  '{}')$$, '22023', 'INVALID', 'hours must give at least one day');
select throws_ok($$select api.propose_place_change('00000000-0000-4000-8000-f3c000000001',
  '00000000-0000-4000-8000-f3e000000001', current_setting('tap.v1'), '+237650000111', 'Old road', 'Bertoua',
  '{"mon":"07:30-15:30","sat":null}', 48.85, 2.35)$$, '22023', 'INVALID', 'a position must be in Cameroon');
select throws_ok($$select api.propose_place_change('00000000-0000-4000-8000-f3c000000001',
  '00000000-0000-4000-8000-f3e000000001', current_setting('tap.v1'), '+237650000111', 'Old road', 'Bertoua',
  '{"mon":"07:30-15:30","sat":null}', 4.5, null)$$, '22023', 'INVALID', 'and have both coordinates');
select is(api.propose_place_change('00000000-0000-4000-8000-f3c000000001', '00000000-0000-4000-8000-f3e000000001',
  current_setting('tap.v1'), '+237650000111', 'Old road', 'Bertoua',
  '{"mon":"07:30-16:00","tue":"07:30-12:00, 14:00-17:00","sat":null}') -> 'changes', '["phone", "hours"]'::jsonb,
  'F proposes a new phone and new hours');
select is(api.propose_place_change('00000000-0000-4000-8000-f3c000000001', '00000000-0000-4000-8000-f3e000000001',
  current_setting('tap.v1'), '+237650000111', 'Old road', 'Bertoua',
  '{"mon":"07:30-16:00","tue":"07:30-12:00, 14:00-17:00","sat":null}') ->> 'replayed', 'true',
  'a resend changes nothing (OFF-004)');
select is(api.propose_place_change('00000000-0000-4000-8000-f3c000000001', '00000000-0000-4000-8000-f3e000000001',
  current_setting('tap.v1'), '+237650000111', 'Old road', 'Bertoua',
  '{"mon":"07:30-16:00","tue":"07:30-12:00, 14:00-17:00","sat":null}') ->> 'told', '2', 'and says who was told');
select throws_ok($$select api.propose_place_change('00000000-0000-4000-8000-f3c000000001',
  '00000000-0000-4000-8000-f3e000000001', current_setting('tap.v1'), '+237650000222', 'Old road', 'Bertoua',
  '{"mon":"07:30-15:30","sat":null}')$$, '23505', 'ID_EXISTS', 'the same id with other details is refused');
select throws_ok($$select api.propose_place_change('00000000-0000-4000-8000-f3c000000002',
  '00000000-0000-4000-8000-f3e000000001', current_setting('tap.v1'), '+237650000222', 'Old road', 'Bertoua',
  '{"mon":"07:30-15:30","sat":null}')$$, '22023', 'ALREADY_PENDING', 'one open proposal per place');
select is(api.my_facility_places('00000000-0000-4000-8000-f3b000000001') -> 'places' -> 0 -> 'pending' ->> 'status',
  'pending', 'the open proposal is shown with the place');
select is((api.my_facility_places('00000000-0000-4000-8000-f3b000000001') -> 'places' -> 0 ->> 'phone'),
  '+237000000099', 'and the place itself has not changed');
select throws_ok($$select * from provider.place_change$$, '42501', null, 'the table cannot be read directly');
reset role;

select is((select count(*)::int from notification.outbox where template_code = 'place_change_submitted'
  and entity_id = '00000000-0000-4000-8000-f3c000000001'), 2, 'both platform admins are told');
select ok(exists (select 1 from audit.audit_event where entity_table = 'place_change' and action = 'create'
  and entity_id = '00000000-0000-4000-8000-f3c000000001'), 'and the proposal is audited');

-- ── Others ──────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(2);
set local role authenticated;
select throws_ok($$select api.my_facility_places('00000000-0000-4000-8000-f3b000000001')$$, '42501', 'NOT_ALLOWED',
  'the admin of another facility cannot see the places');
select throws_ok($$select api.propose_place_change('00000000-0000-4000-8000-f3c000000009',
  '00000000-0000-4000-8000-f3e000000002', current_setting('tap.v2'), '+237650000111', 'Old road', 'Bertoua',
  null)$$, '42501', 'NOT_ALLOWED', 'nor propose changes');
select throws_ok($$select api.withdraw_place_change('00000000-0000-4000-8000-f3c000000001')$$, '42501',
  'NOT_ALLOWED', 'nor withdraw a proposal');
select throws_ok($$select api.place_change_queue()$$, '42501', 'NOT_ALLOWED', 'nor see the queue');
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000001', current_setting('tap.v1'),
  true, 'phone_call')$$, '42501', 'NOT_ALLOWED', 'nor decide');
reset role;
select pg_temp.as_user(5);
set local role authenticated;
select throws_ok($$select api.my_facility_places('00000000-0000-4000-8000-f3b000000001')$$, '42501', 'NOT_ALLOWED',
  'a person without a role sees nothing');
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000001', current_setting('tap.v1'),
  true, 'phone_call')$$, '42501', 'NOT_ALLOWED', 'and decides nothing');
reset role;
select pg_temp.as_user(1);
set local role authenticated;
select throws_ok($$select api.place_change_queue()$$, '42501', 'NOT_ALLOWED', 'a facility admin does not check');
reset role;
select pg_temp.as_user(3, 'aal1');
set local role authenticated;
select throws_ok($$select api.place_change_queue()$$, '42501', 'NOT_ALLOWED', 'checking needs two-step sign-in');
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000001', current_setting('tap.v1'),
  true, 'phone_call')$$, '42501', 'NOT_ALLOWED', 'and so does deciding');
reset role;

-- ── The platform admin ──────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(3);
set local role authenticated;
select is((api.place_change_queue() ->> 'total'), '1', 'A sees the proposal');
select is((api.place_change_queue() -> 'pending' -> 0 ->> 'stale'), 'false', 'made from the current details');
select is((api.place_change_queue() -> 'pending' -> 0 -> 'before' ->> 'phone'), '+237000000099',
  'with the details before');
select is((api.place_change_queue() -> 'pending' -> 0 ->> 'submitted_by_name'), 'Person 1 Place', 'and who made it');
select is((api.place_change_queue() -> 'pending' -> 0 ->> 'own_facility'), 'false', 'which is not A''s facility');
reset role;
select pg_temp.as_user(4);
set local role authenticated;
select is((api.place_change_queue() -> 'pending' -> 0 ->> 'own_facility'), 'true', 'it is B''s facility');
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000001', current_setting('tap.v1'),
  true, 'phone_call')$$, '42501', 'OWN_FACILITY', 'so B cannot decide (four eyes)');
reset role;
select pg_temp.as_user(3);
set local role authenticated;
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000001', current_setting('tap.v1'),
  true)$$, '22023', 'SOURCE_REQUIRED', 'a new phone needs a check with its source');
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000001', current_setting('tap.v1'),
  true, 'facility_declaration')$$, '22023', 'SOURCE_NOT_ENOUGH', 'and the facility''s word is not enough for it');
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000001', md5('other'),
  true, 'phone_call')$$, '22023', 'PLACE_CHANGED', 'of the details on screen');
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000001', current_setting('tap.v1'),
  true, 'rumour')$$, '22023', 'INVALID', 'from a known source');
select is((api.decide_place_change('00000000-0000-4000-8000-f3c000000001', current_setting('tap.v1'), true,
  'phone_call') ->> 'listed'), 'true', 'A approves, and the place stays listed');
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000001', current_setting('tap.v1'),
  true, 'phone_call')$$, '22023', 'NOT_PENDING', 'a decision is made once');
reset role;

select is((select phone from provider.location where id = '00000000-0000-4000-8000-f3e000000001'), '+237650000111',
  'the new phone is on the place');
select ok((select last_verified_at > now() - interval '1 minute' and last_verified_source = 'phone_call'
  and last_verified_by = '00000000-0000-4000-8000-f3a000000003'
  from provider.location where id = '00000000-0000-4000-8000-f3e000000001'), 'with a new check by A (RULE-08)');
select ok((select opening_hours ->> 'tue' = '07:30-12:00, 14:00-17:00' and opening_hours_source = 'phone_call'
  and opening_hours_updated_at = now()
  from provider.location where id = '00000000-0000-4000-8000-f3e000000001'),
  'and the new hours, with the source and date of the check');
select is((select string_agg(right(recipient_user_id::text, 1), ',' order by recipient_user_id)
  from notification.outbox where template_code = 'place_change_decided'
    and entity_id = '00000000-0000-4000-8000-f3c000000001'), '1,4', 'the facility admins are told');
select ok(exists (select 1 from audit.audit_event where entity_table = 'location' and action = 'amend'
  and entity_id = '00000000-0000-4000-8000-f3e000000001' and reason = 'place_change:phone_call'),
  'and the change of the place is audited');

-- ── A new address: the position must be confirmed ───────────────────────────────────────────────
select pg_temp.keep_versions();
select pg_temp.as_user(1);
set local role authenticated;
select is(api.propose_place_change('00000000-0000-4000-8000-f3c000000003', '00000000-0000-4000-8000-f3e000000001',
  current_setting('tap.v1'), '+237650000111', 'New road 12', 'Bertoua',
  '{"mon":"07:30-16:00","tue":"07:30-12:00, 14:00-17:00","sat":null}') -> 'changes', '["address"]'::jsonb,
  'F proposes a new address');
reset role;
select pg_temp.as_user(3);
set local role authenticated;
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000003', current_setting('tap.v1'),
  true, 'phone_call')$$, '22023', 'POSITION_CHECK_REQUIRED', 'the map position must be confirmed');
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000003', current_setting('tap.v1'),
  false, null, false, 'no reason')$$, '22023', 'INVALID', 'a refusal gives a known reason');
select is((api.decide_place_change('00000000-0000-4000-8000-f3c000000003', current_setting('tap.v1'), false, null,
  false, 'not_confirmed') ->> 'status'), 'refused', 'A refuses it');
reset role;
select is((select address_text from provider.location where id = '00000000-0000-4000-8000-f3e000000001'), 'Old road',
  'and the address stays');
select pg_temp.as_user(1);
set local role authenticated;
select is((api.my_facility_places('00000000-0000-4000-8000-f3b000000001') -> 'places' -> 0 -> 'last_decision'
  ->> 'refusal'), 'not_confirmed', 'F sees why');

-- ── Hours only ──────────────────────────────────────────────────────────────────────────────────
reset role;
select pg_temp.keep_versions();
select pg_temp.as_user(1);
set local role authenticated;
select is(api.propose_place_change('00000000-0000-4000-8000-f3c000000004', '00000000-0000-4000-8000-f3e000000001',
  current_setting('tap.v1'), '+237650000111', 'Old road', 'Bertoua',
  '{"mon":"08:00-16:00","sat":"00:00-24:00","sun":null}') -> 'changes', '["hours"]'::jsonb, 'F proposes new hours only');
reset role;
select set_config('tap.checked', (select last_verified_at::text from provider.location
  where id = '00000000-0000-4000-8000-f3e000000001'), true);
select pg_temp.as_user(3);
set local role authenticated;
select is((api.decide_place_change('00000000-0000-4000-8000-f3c000000004', current_setting('tap.v1'), true)
  ->> 'status'), 'approved', 'A approves the hours without a new check');
reset role;
select ok((select opening_hours ->> 'sat' = '00:00-24:00' and last_verified_at::text = current_setting('tap.checked')
  and opening_hours_source = 'facility_declaration'
  and opening_hours_updated_at = (select created_at from provider.place_change
    where id = '00000000-0000-4000-8000-f3c000000004')
  from provider.location where id = '00000000-0000-4000-8000-f3e000000001'),
  'the hours change, declared by the facility and dated from the proposal; the check stays');

-- ── A new position ──────────────────────────────────────────────────────────────────────────────
select pg_temp.keep_versions();
select pg_temp.as_user(1);
set local role authenticated;
select is(api.propose_place_change('00000000-0000-4000-8000-f3c000000005', '00000000-0000-4000-8000-f3e000000001',
  current_setting('tap.v1'), '+237650000111', 'New road 12', 'Bertoua',
  '{"mon":"08:00-16:00","sat":"00:00-24:00","sun":null}', 4.59, 13.68) -> 'changes',
  '["address", "position"]'::jsonb, 'F proposes a new address with its position');
reset role;
select pg_temp.as_user(3);
set local role authenticated;
select is((api.place_change_queue() -> 'pending' -> 0 ->> 'moved_km'), '1.1', 'A sees how far it moves');
select is((api.decide_place_change('00000000-0000-4000-8000-f3c000000005', current_setting('tap.v1'), true,
  'site_visit') ->> 'status'), 'approved', 'and approves after a visit');
reset role;
select ok((select round(extensions.st_y(position::extensions.geometry)::numeric, 2) = 4.59
  and address_text = 'New road 12' and position_source = 'facility_declaration'
  from provider.location where id = '00000000-0000-4000-8000-f3e000000001'), 'the place moves');

-- ── Changed in between ──────────────────────────────────────────────────────────────────────────
select pg_temp.keep_versions();
select pg_temp.as_user(1);
set local role authenticated;
select is(api.propose_place_change('00000000-0000-4000-8000-f3c000000006', '00000000-0000-4000-8000-f3e000000001',
  current_setting('tap.v1'), '+237650000333', 'New road 12', 'Bertoua',
  '{"mon":"08:00-16:00","sat":"00:00-24:00","sun":null}') -> 'changes', '["phone"]'::jsonb, 'F proposes a phone');
reset role;
update provider.location set name = 'TAP Place One renamed' where id = '00000000-0000-4000-8000-f3e000000001';
select pg_temp.keep_versions();
select pg_temp.as_user(3);
set local role authenticated;
select is((api.place_change_queue() -> 'pending' -> 0 ->> 'stale'), 'true', 'the place changed since');
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000006', current_setting('tap.v1'),
  true, 'phone_call')$$, '22023', 'PLACE_CHANGED', 'so it cannot be approved');
select is((api.decide_place_change('00000000-0000-4000-8000-f3c000000006', current_setting('tap.v1'), false, null,
  false, 'outdated') ->> 'status'), 'refused', 'only refused as out of date');
reset role;

-- ── Withdrawn ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(1);
set local role authenticated;
select lives_ok($$select api.propose_place_change('00000000-0000-4000-8000-f3c000000007',
  '00000000-0000-4000-8000-f3e000000001', current_setting('tap.v1'), '+237650000444', 'New road 12', 'Bertoua',
  '{"mon":"08:00-16:00","sat":"00:00-24:00","sun":null}')$$, 'F proposes again');
select lives_ok($$select api.withdraw_place_change('00000000-0000-4000-8000-f3c000000007')$$, 'and withdraws it');
select throws_ok($$select api.withdraw_place_change('00000000-0000-4000-8000-f3c000000007')$$, '22023', 'NOT_PENDING',
  'once');
reset role;
select pg_temp.as_user(3);
set local role authenticated;
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000007', current_setting('tap.v1'),
  true, 'phone_call')$$, '22023', 'NOT_PENDING', 'a withdrawn proposal cannot be approved');
reset role;

-- ── A confirmation on the facility's word, dated when it was made ───────────────────────────────
select pg_temp.keep_versions();
select pg_temp.as_user(1);
set local role authenticated;
select is(api.propose_place_change('00000000-0000-4000-8000-f3c000000009', '00000000-0000-4000-8000-f3e000000001',
  current_setting('tap.v1'), '+237650000111', 'New road 12', 'Bertoua',
  '{"mon":"08:00-16:00","sat":"00:00-24:00","sun":null}') -> 'changes', '[]'::jsonb, 'F confirms place 1');
reset role;
select pg_temp.as_user(3);
set local role authenticated;
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000009', current_setting('tap.v1'),
  true, 'facility_declaration')$$, '22023', 'SOURCE_NOT_ENOUGH',
  'place 1 lost its check when it was renamed: the facility''s word is not enough');
reset role;
-- A current check by phone, two days ago (the check date is not part of the version).
update provider.location set last_verified_at = now() - interval '2 days',
  last_verified_by = '00000000-0000-4000-8000-f3a000000003', last_verified_source = 'phone_call'
where id = '00000000-0000-4000-8000-f3e000000001';
select pg_temp.as_user(3);
set local role authenticated;
select lives_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000009', current_setting('tap.v1'),
  true, 'facility_declaration')$$, 'with a current check, A accepts the facility''s word for a confirmation');
reset role;
select ok((select last_verified_source = 'facility_declaration' and last_verified_at = (select created_at
    from provider.place_change where id = '00000000-0000-4000-8000-f3c000000009')
  from provider.location where id = '00000000-0000-4000-8000-f3e000000001'),
  'the check is dated when the facility made its declaration (RULE-08)');

-- ── Removed for safety: its own flow applies ───────────────────────────────────────────────────
insert into provider.directory_removal (location_id, action, removed_at, reason, acted_by) values
  ('00000000-0000-4000-8000-f3e000000001', 'remove', now(), 'TAP safety removal',
   '00000000-0000-4000-8000-f3a000000003');
select pg_temp.keep_versions();
select pg_temp.as_user(1);
set local role authenticated;
select is((api.my_facility_places('00000000-0000-4000-8000-f3b000000001') -> 'places' -> 0 ->> 'removed'), 'true',
  'F sees that place 1 was removed');
select lives_ok($$select api.propose_place_change('00000000-0000-4000-8000-f3c00000000a',
  '00000000-0000-4000-8000-f3e000000001', current_setting('tap.v1'), '+237650000111', 'New road 12', 'Bertoua',
  '{"mon":"08:00-16:00","sat":"00:00-24:00","sun":null}')$$, 'and can still propose');
reset role;
select pg_temp.as_user(3);
set local role authenticated;
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c00000000a', current_setting('tap.v1'),
  true, 'site_visit')$$, '22023', 'PLACE_REMOVED', 'but an approval cannot renew the check of a removed place');
reset role;

-- ── A check that ends soon, and a confirmation ──────────────────────────────────────────────────
select ok(private.place_check_reminders() >= 1, 'the daily job finds the place checked 160 days ago');
select lives_ok($$select private.place_check_reminders()$$, 'and runs again');
select is((select string_agg(right(recipient_user_id::text, 1), ',' order by recipient_user_id)
  from notification.outbox where template_code = 'place_check_due'
    and entity_id = '00000000-0000-4000-8000-f3e000000002'), '1,4', 'its facility admins are told once');
select pg_temp.as_user(1);
set local role authenticated;
select is(api.propose_place_change('00000000-0000-4000-8000-f3c000000008', '00000000-0000-4000-8000-f3e000000002',
  current_setting('tap.v2'), '+237000000099', 'Market street', 'Bertoua', null) -> 'changes', '[]'::jsonb,
  'F confirms that nothing changed');
reset role;
select pg_temp.as_user(3);
set local role authenticated;
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000008', current_setting('tap.v2'),
  true)$$, '22023', 'SOURCE_REQUIRED', 'a confirmation is a check');
select lives_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c000000008', current_setting('tap.v2'),
  true, 'phone_call')$$, 'A confirms it after a call');
reset role;
select ok((select last_verified_at > now() - interval '1 minute' and phone is null
  from provider.location where id = '00000000-0000-4000-8000-f3e000000002'),
  'the check is renewed and the facility phone stays inherited');

-- ── Closed by the facility ──────────────────────────────────────────────────────────────────────
select pg_temp.as_user(2);
set local role authenticated;
select throws_ok($$select api.close_place('00000000-0000-4000-8000-f3e000000002')$$, '42501', 'NOT_ALLOWED',
  'another facility cannot close the place');
reset role;
select pg_temp.as_user(1);
set local role authenticated;
select is(api.close_place('00000000-0000-4000-8000-f3e000000002') ->> 'told', '2', 'F closes place 2, the admins are told');
select is(api.close_place('00000000-0000-4000-8000-f3e000000002') ->> 'replayed', 'true', 'a resend changes nothing');
select is((api.my_facility_places('00000000-0000-4000-8000-f3b000000001') -> 'places' -> 1 ->> 'listed'), 'false',
  'it leaves the directory at once');
reset role;
select is((select status from provider.location where id = '00000000-0000-4000-8000-f3e000000002'), 'suspended',
  'and new bookings (0028 books active places only)');
select pg_temp.keep_versions();
select pg_temp.as_user(1);
set local role authenticated;
select lives_ok($$select api.propose_place_change('00000000-0000-4000-8000-f3c00000000b',
  '00000000-0000-4000-8000-f3e000000002', current_setting('tap.v2'), '+237000000099', 'Market street', 'Bertoua',
  null)$$, 'F asks to reopen it');
reset role;
select pg_temp.as_user(3);
set local role authenticated;
select throws_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c00000000b', current_setting('tap.v2'),
  true, 'facility_declaration')$$, '22023', 'SOURCE_NOT_ENOUGH', 'a closed place does not reopen on the facility''s word');
select lives_ok($$select api.decide_place_change('00000000-0000-4000-8000-f3c00000000b', current_setting('tap.v2'),
  true, 'phone_call')$$, 'but after a call');
reset role;
select is((select status from provider.location where id = '00000000-0000-4000-8000-f3e000000002'), 'active',
  'and is open again');

-- ── Limits ──────────────────────────────────────────────────────────────────────────────────────
insert into provider.place_change (id, location_id, organization_id, submitted_by, base_version, phone, address_text,
  district, changes, status, decided_by, decided_at)
select gen_random_uuid(), '00000000-0000-4000-8000-f3e000000002', '00000000-0000-4000-8000-f3b000000001',
  '00000000-0000-4000-8000-f3a000000001', md5('x'), '+237000000099', 'Market street', 'Bertoua', '{}', 'withdrawn',
  '00000000-0000-4000-8000-f3a000000001', now()
from generate_series(1, 10);
insert into provider.location (id, organization_id, name, status) values
  ('00000000-0000-4000-8000-f3e000000003', '00000000-0000-4000-8000-f3b000000001', 'TAP Place Gone', 'inactive');
select pg_temp.keep_versions();
select set_config('tap.v3', private.place_version('00000000-0000-4000-8000-f3e000000003'), true);
select pg_temp.as_user(1);
set local role authenticated;
select throws_ok($$select api.propose_place_change('00000000-0000-4000-8000-f3c00000000c',
  '00000000-0000-4000-8000-f3e000000002', current_setting('tap.v2'), '+237000000099', 'Market street', 'Bertoua',
  null)$$, '22023', 'TOO_MANY', 'at most 10 proposals per place in 24 hours');
select throws_ok($$select api.propose_place_change('00000000-0000-4000-8000-f3c00000000d',
  '00000000-0000-4000-8000-f3e000000003', current_setting('tap.v3'), '+237000000099', 'Somewhere', 'Bertoua',
  null)$$, '42501', 'NOT_ALLOWED', 'none for a place that no longer exists');
select is(jsonb_array_length(api.my_facility_places('00000000-0000-4000-8000-f3b000000001') -> 'places'), 2,
  'which is not shown');
reset role;

-- ── Integrity ───────────────────────────────────────────────────────────────────────────────────
select throws_ok($$update provider.place_change set status = 'pending', decided_at = null, decided_by = null
  where id = '00000000-0000-4000-8000-f3c000000001'$$, '42501', null, 'a decision cannot be undone');
select throws_ok($$update provider.place_change set phone = '+237650000999'
  where id = '00000000-0000-4000-8000-f3c000000001'$$, '42501', null, 'nor a proposal changed');
select throws_ok($$delete from provider.place_change where id = '00000000-0000-4000-8000-f3c000000001'$$, '42501', null,
  'nor deleted');
update identity.user_account set status = 'suspended' where id = '00000000-0000-4000-8000-f3a000000001';
select pg_temp.as_user(1);
set local role authenticated;
select throws_ok($$select api.my_facility_places('00000000-0000-4000-8000-f3b000000001')$$, '42501', 'NOT_ALLOWED',
  'a suspended account cannot use it');
reset role;

select * from finish();
rollback;
