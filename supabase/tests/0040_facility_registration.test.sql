-- pgTAP: 0051_facility_registration. A facility applies; a platform admin checks it; approval creates everything.
--   users …f8a00000000N  1 applicant P · 2 other person Q · 3 platform admin A · 4 platform admin B
begin;

create extension if not exists pgtap with schema extensions;

select plan(50);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-f8a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.facility.' || n || '@jorapha.test'
from generate_series(1, 4) as n;
-- Only the admins of this file (rolled back at the end).
update identity.membership set status = 'suspended' where role = 'platform_admin' and status = 'active';
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-f8a000000003', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-f8a000000004', 'platform_admin', null, null);

create function pg_temp.as_user(p_n integer, p_aal text default 'aal2') returns void language sql as $f$
  select set_config('request.jwt.claims', format(
    '{"sub":"00000000-0000-4000-8000-f8a00000000%s","role":"authenticated","aal":"%s"}', p_n, p_aal), true);
$f$;
-- One synthetic application; the arguments are what the tests change.
create function pg_temp.apply(p_n integer, p_name text default 'TAP Synthetic Clinic', p_lat numeric default 4.57712,
  p_services text[] default array['vaccination', 'general_consultation'], p_hours jsonb default null,
  p_phone text default '+237000000777')
returns jsonb language sql as $f$
  select api.apply_facility(('00000000-0000-4000-8000-f8c00000000' || p_n)::uuid, 'Test Contact', 'Director', 'clinic',
    'private', p_name, 'TAP-AUTH-1', p_phone, 'Synthetic road', 'Bertoua', 'Est', p_lat, 13.68455, p_services, p_hours);
$f$;
grant execute on function pg_temp.as_user(integer, text), pg_temp.apply(integer, text, numeric, text[], jsonb, text)
  to authenticated;

-- ── Privileges and RLS ──────────────────────────────────────────────────────────────────────────
select ok((select c.relrowsecurity and c.relforcerowsecurity from pg_class as c
  where c.oid = 'provider.organization_application'::regclass), 'the applications have forced RLS');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'provider'
  and table_name = 'organization_application' and grantee in ('anon', 'authenticated', 'service_role')), 0,
  'and no table grant to API roles');
select ok((select bool_and(not has_function_privilege('anon', f, 'execute')
    and has_function_privilege('authenticated', f, 'execute')) from unnest(array[
  'api.apply_facility(uuid, text, text, text, text, text, text, text, text, text, text, numeric, numeric, text[], jsonb, timestamptz)',
  'api.my_facility_applications()', 'api.withdraw_facility_application(uuid)', 'api.facility_application_queue()',
  'api.decide_facility_application(uuid, boolean, text, text, boolean, boolean, boolean, boolean, text)']) as f),
  'anonymous visitors can call none of the functions');
select ok((select bool_and(not has_function_privilege('authenticated', f, 'execute')) from unnest(array[
  'private.facility_application_json(provider.organization_application, boolean)',
  'private.facility_application_matches(provider.organization_application)',
  'private.valid_place_hours(jsonb)']) as f), 'nor signed-in users the internal ones');

-- ── Applying ────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select pg_temp.apply(1)$$, '42501', 'NOT_ALLOWED', 'applying needs an account');
select pg_temp.as_user(1, 'aal1');
select throws_ok($$select pg_temp.apply(1)$$, '42501', 'NOT_ALLOWED', 'and two-step sign-in');
select pg_temp.as_user(1);
select throws_ok($$select pg_temp.apply(1, p_lat => 48.85)$$, '22023', 'INVALID', 'a position outside Cameroon is refused');
select throws_ok($$select pg_temp.apply(1, p_lat => null)$$, '22023', 'INVALID', 'so is a missing position');
select throws_ok($$select pg_temp.apply(1, p_services => '{}')$$, '22023', 'INVALID', 'no service');
select throws_ok($$select pg_temp.apply(1, p_services => array['surgery'])$$, '22023', 'INVALID', 'an unknown service');
select throws_ok($$select pg_temp.apply(1, p_hours => '{"mon":"morning"}')$$, '22023', 'INVALID', 'unreadable hours');
select throws_ok($$select pg_temp.apply(1, p_phone => '650000111')$$, '22023', 'INVALID', 'a national phone number');
select is((pg_temp.apply(1, p_hours => '{"mon":"07:30-15:30","sun":null}') ->> 'told')::int, 2,
  'a complete application is stored and both admins are told');
select is((pg_temp.apply(1, p_hours => '{"mon":"07:30-15:30","sun":null}') ->> 'replayed')::boolean, true,
  'a resend changes nothing');
select throws_ok($$select pg_temp.apply(1, 'Another name')$$, '23505', 'ID_EXISTS', 'the id cannot carry other details');
select is(jsonb_array_length(api.my_facility_applications()), 1, 'the applicant sees it');
select ok(not (api.my_facility_applications() -> 0 ? 'similar'), 'without the check for duplicates');
select throws_ok($$select api.facility_application_queue()$$, '42501', 'NOT_ALLOWED', 'the applicant cannot read the queue');
select throws_ok($$select api.decide_facility_application('00000000-0000-4000-8000-f8c000000001', true, 'phone_call',
  'Test register', true, true, true)$$, '42501', 'NOT_ALLOWED', 'nor decide');
reset role;
select is((select count(*)::int from provider.organization where name = 'TAP Synthetic Clinic'), 0,
  'an application creates no organization');
select is((select count(*)::int from identity.membership
  where user_account_id = '00000000-0000-4000-8000-f8a000000001'), 0, 'and gives no role');

-- ── Another person ──────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(2);
set local role authenticated;
select is(jsonb_array_length(api.my_facility_applications()), 0, 'another person does not see it');
select throws_ok($$select api.withdraw_facility_application('00000000-0000-4000-8000-f8c000000001')$$, '42501',
  'NOT_ALLOWED', 'nor withdraw it');
select throws_ok($$select pg_temp.apply(1, p_hours => '{"mon":"07:30-15:30","sun":null}')$$, '23505', 'ID_EXISTS',
  'nor replay it');
select lives_ok($$select pg_temp.apply(2, 'TAP Other Clinic')$$, 'they can apply for their own');
select lives_ok($$select api.withdraw_facility_application('00000000-0000-4000-8000-f8c000000002')$$, 'and withdraw it');
select lives_ok($$select pg_temp.apply(3, 'TAP Third')$$, 'and apply again');
select lives_ok($$select pg_temp.apply(4, 'TAP Fourth')$$, 'twice');
select lives_ok($$select pg_temp.apply(5, 'TAP Fifth')$$, 'three open at once');
select throws_ok($$select pg_temp.apply(6, 'TAP Sixth')$$, '22023', 'TOO_MANY', 'but not four');
reset role;

-- ── The decision ────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(3, 'aal1');
set local role authenticated;
select throws_ok($$select api.facility_application_queue()$$, '42501', 'NOT_ALLOWED', 'an admin needs two-step sign-in');
select pg_temp.as_user(3);
select is((api.facility_application_queue() ->> 'total')::int, 4, 'an admin sees the open applications');
select throws_ok($$select api.decide_facility_application('00000000-0000-4000-8000-f8c000000001', true,
  'facility_declaration', 'Test register', true, true, true)$$, '22023', 'SOURCE_REQUIRED', 'the applicant''s word is not a check');
select throws_ok($$select api.decide_facility_application('00000000-0000-4000-8000-f8c000000001', true, 'phone_call',
  null, true, true, true)$$, '22023', 'SOURCE_REQUIRED', 'the official source of the authorization is required');
select throws_ok($$select api.decide_facility_application('00000000-0000-4000-8000-f8c000000001', true, 'phone_call',
  'Test register', false, true, true)$$, '22023', 'CONFIRMATION_REQUIRED', 'the facility must confirm the applicant');
select throws_ok($$select api.decide_facility_application('00000000-0000-4000-8000-f8c000000001', true, 'phone_call',
  'Test register', true, false, true)$$, '22023', 'CONFIRMATION_REQUIRED', 'and the position must be confirmed');
select throws_ok($$select api.decide_facility_application('00000000-0000-4000-8000-f8c000000001', true, 'phone_call',
  'Test register', true, true, false)$$, '22023', 'CONFIRMATION_REQUIRED', 'and every detail patients will see');
select is(api.decide_facility_application('00000000-0000-4000-8000-f8c000000001', true, 'phone_call', 'Test register',
  true, true, true) ->> 'listed', 'true', 'an approved facility is in the directory');
select throws_ok($$select api.decide_facility_application('00000000-0000-4000-8000-f8c000000001', false,
  p_refusal => 'duplicate')$$, '22023', 'NOT_PENDING', 'a decision is final');
select is(api.facility_application_queue() #>> '{pending,0,similar,0,organization}', 'TAP Synthetic Clinic',
  'the next application at the same place shows the possible duplicate');
select is(api.facility_application_queue() #>> '{pending,0,similar,0,state}', 'listed', 'with its state');
select throws_ok($$select api.decide_facility_application('00000000-0000-4000-8000-f8c000000003', true, 'phone_call',
  'Test register', true, true, true)$$, '22023', 'DUPLICATE_CHECK_REQUIRED', 'approving it needs a word on the duplicate');
select is(api.decide_facility_application('00000000-0000-4000-8000-f8c000000003', false, p_refusal => 'duplicate')
  ->> 'status', 'refused', 'and can be refused');
select is(api.decide_facility_application('00000000-0000-4000-8000-f8c000000004', true, 'site_visit', 'Test register',
  true, true, true, true) ->> 'status', 'approved', 'a different facility at the same address can be approved');
select lives_ok($$select pg_temp.apply(7, 'TAP Admin Clinic')$$, 'an admin can apply too');
select throws_ok($$select api.decide_facility_application('00000000-0000-4000-8000-f8c000000007', true, 'phone_call',
  'Test register', true, true, true, true)$$, '42501', 'OWN_APPLICATION', 'but not decide on their own application');
reset role;

-- A place removed for safety never comes back through a new application.
insert into provider.directory_removal (location_id, action, removed_at, reason, acted_by)
select l.id, 'remove', now(), 'TAP synthetic safety reason', '00000000-0000-4000-8000-f8a000000003'
from provider.location as l where l.name = 'TAP Synthetic Clinic';
select pg_temp.as_user(3);
set local role authenticated;
select is(api.facility_application_queue() #>> '{pending,0,similar,0,state}', 'removed',
  'the admin sees first that a match was removed for safety');
select throws_ok($$select api.decide_facility_application('00000000-0000-4000-8000-f8c000000005', true, 'site_visit',
  'Test register', true, true, true, true)$$, '22023', 'PLACE_REMOVED', 'and cannot approve it again');
reset role;

select results_eq($$select m.role, o.verification_status, o.status, l.last_verified_source, l.opening_hours_source,
    o.ownership, (select count(*)::int from provider.healthcare_service as s where s.location_id = l.id)
  from identity.membership as m join provider.organization as o on o.id = m.organization_id
  join provider.location as l on l.organization_id = o.id
  where m.user_account_id = '00000000-0000-4000-8000-f8a000000001'$$,
  $$values ('facility_admin'::text, 'verified'::text, 'active'::text, 'phone_call'::text, 'phone_call'::text,
    'private'::text, 2)$$, 'approval creates the checked place, its services and the administrator');
select is((select count(*)::int from notification.outbox where recipient_user_id = '00000000-0000-4000-8000-f8a000000001'
  and template_code = 'facility_application_decided'), 1, 'and tells the applicant once');

select * from finish();
rollback;
