-- pgTAP: 0051_facility_registration. A facility applies; a platform admin checks it; approval creates everything.
--   users …f8a00000000N  1 applicant P · 2 other person Q · 3 platform admin A · 4 platform admin B
--                        5 platform support · 6 person R, suspended later
begin;

create extension if not exists pgtap with schema extensions;

select plan(79);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-f8a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.facility.' || n || '@jorapha.test'
from generate_series(1, 6) as n;
insert into identity.person (user_account_id, family_name, given_names, sex, birth_date)
values ('00000000-0000-4000-8000-f8a000000001', 'Stranger', 'Test', 'female', '1985-03-02');
-- Only the admins of this file (rolled back at the end).
update identity.membership set status = 'suspended' where role = 'platform_admin' and status = 'active';
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-f8a000000003', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-f8a000000004', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-f8a000000005', 'platform_support', null, null);

create function pg_temp.as_user(p_n integer, p_aal text default 'aal2') returns void language sql as $f$
  select set_config('request.jwt.claims', format(
    '{"sub":"00000000-0000-4000-8000-f8a00000000%s","role":"authenticated","aal":"%s"}', p_n, p_aal), true);
$f$;
-- One synthetic application; the arguments are what the tests change.
create function pg_temp.apply(p_n integer, p_name text default 'TAP Synthetic Clinic', p_lat numeric default 4.65012,
  p_services text[] default array['vaccination', 'general_consultation'], p_hours jsonb default null,
  p_phone text default '+237000000777')
returns jsonb language sql as $f$
  select api.apply_facility(('00000000-0000-4000-8000-f8c00000000' || p_n)::uuid, 'Test Contact', 'Director', 'clinic',
    'private', p_name, 'TAP-AUTH-1', p_phone, 'Synthetic road', 'Bertoua', 'Est', p_lat, 13.75455, p_services, p_hours);
$f$;
-- The codes, read as the owner before acting as a user: what the applicant reads out on the phone.
create function pg_temp.keep_codes() returns void language sql as $f$
  select set_config('tap.code' || right(a.id::text, 1), a.check_code, true)
  from provider.organization_application as a where a.id::text like '00000000-0000-4000-8000-f8c00000000_';
$f$;
create function pg_temp.approve(p_n integer, p_code text default null, p_source text default 'phone_call',
  p_licence_source text default 'Test register', p_position boolean default true, p_details boolean default true,
  p_different boolean default false)
returns jsonb language sql as $f$
  select api.decide_facility_application(('00000000-0000-4000-8000-f8c00000000' || p_n)::uuid, true, p_source,
    p_licence_source, coalesce(p_code, current_setting('tap.code' || p_n, true)), p_position, p_details, p_different);
$f$;
-- A code that is certainly not the right one.
create function pg_temp.wrong(p_n integer) returns text language sql as $f$
  select lpad(((current_setting('tap.code' || p_n)::integer + 1) % 1000000)::text, 6, '0');
$f$;
grant execute on function pg_temp.as_user(integer, text), pg_temp.apply(integer, text, numeric, text[], jsonb, text),
  pg_temp.approve(integer, text, text, text, boolean, boolean, boolean), pg_temp.wrong(integer) to authenticated;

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
  'api.decide_facility_application(uuid, boolean, text, text, text, boolean, boolean, boolean, text)']) as f),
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
select matches(api.my_facility_applications() #>> '{0,check_code}', '^[0-9]{6}$', 'with the code to read out');
select ok(not (api.my_facility_applications() -> 0 ? 'similar'), 'without the check for duplicates');
select throws_ok($$select * from provider.organization_application$$, '42501', null, 'the table itself cannot be read');
select throws_ok($$select api.facility_application_queue()$$, '42501', 'NOT_ALLOWED', 'the applicant cannot read the queue');
select throws_ok($$select pg_temp.approve(1, '000000')$$, '42501', 'NOT_ALLOWED', 'nor decide');
select pg_temp.as_user(1, 'aal1');
select throws_ok($$select api.my_facility_applications()$$, '42501', 'NOT_ALLOWED', 'reading them needs two-step sign-in');
select throws_ok($$select api.withdraw_facility_application('00000000-0000-4000-8000-f8c000000001')$$, '42501',
  'NOT_ALLOWED', 'and so does withdrawing');
reset role;
select is((select count(*)::int from provider.organization where name = 'TAP Synthetic Clinic'), 0,
  'an application creates no organization');
select is((select count(*)::int from identity.membership
  where user_account_id = '00000000-0000-4000-8000-f8a000000001'), 0, 'and gives no role');

-- ── Other people ────────────────────────────────────────────────────────────────────────────────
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
select pg_temp.as_user(6);
select lives_ok($$select pg_temp.apply(9, 'TAP Ninth')$$, 'R applies');
reset role;
update identity.user_account set status = 'suspended' where id = '00000000-0000-4000-8000-f8a000000006';
select pg_temp.as_user(6);
set local role authenticated;
select throws_ok($$select pg_temp.apply(8, 'TAP Eighth')$$, '42501', 'NOT_ALLOWED', 'a suspended account cannot apply');
reset role;

-- ── Who may decide ──────────────────────────────────────────────────────────────────────────────
select pg_temp.keep_codes();
select pg_temp.as_user(3, 'aal1');
set local role authenticated;
select throws_ok($$select api.facility_application_queue()$$, '42501', 'NOT_ALLOWED', 'an admin needs two-step sign-in');
select throws_ok($$select pg_temp.approve(1)$$, '42501', 'NOT_ALLOWED', 'to decide as well');
select pg_temp.as_user(5);
select throws_ok($$select api.facility_application_queue()$$, '42501', 'NOT_ALLOWED', 'support cannot read the queue');
select throws_ok($$select pg_temp.approve(1)$$, '42501', 'NOT_ALLOWED', 'nor decide');
select pg_temp.as_user(3);
select is((api.facility_application_queue() ->> 'total')::int, 5, 'an admin sees the open applications');
select ok(api.facility_application_queue()::text not like '%' || current_setting('tap.code1') || '%'
  and not (api.facility_application_queue() #> '{pending,0}' ? 'check_code'), 'but never a code');
select is(api.facility_application_queue() #>> '{pending,0,account_name}', 'Test Stranger',
  'and the name on the account, which is not the name typed in the form');
select is(jsonb_array_length(api.facility_application_queue() #> '{pending,0,other_applications}'), 4,
  'and the other open applications that look the same');

-- ── What an approval needs ──────────────────────────────────────────────────────────────────────
select throws_ok($$select pg_temp.approve(1, p_source => 'facility_declaration')$$, '22023', 'SOURCE_REQUIRED',
  'the applicant''s word is not a check');
select throws_ok($$select pg_temp.approve(1, p_licence_source => null)$$, '22023', 'SOURCE_REQUIRED',
  'the official source of the authorization is required');
select throws_ok($$select pg_temp.approve(1, p_position => false)$$, '22023', 'CONFIRMATION_REQUIRED',
  'the position must be confirmed');
select throws_ok($$select pg_temp.approve(1, p_details => false)$$, '22023', 'CONFIRMATION_REQUIRED',
  'and every detail patients will see');
select throws_ok($$select pg_temp.approve(1, '')$$, '22023', 'CODE_REQUIRED', 'no approval without the code');
select is(pg_temp.approve(1, pg_temp.wrong(1)) ->> 'status', 'wrong_code', 'a wrong code approves nothing');
select is((api.facility_application_queue() #>> '{pending,0,codes_left}')::int, 4, 'and is counted');
select is(pg_temp.approve(1) ->> 'listed', 'true', 'with the right code the facility is in the directory');
select throws_ok($$select api.decide_facility_application('00000000-0000-4000-8000-f8c000000001', false,
  p_refusal => 'duplicate')$$, '22023', 'NOT_PENDING', 'a decision is final');
select is(api.facility_application_queue() #>> '{pending,0,similar,0,organization}', 'TAP Synthetic Clinic',
  'the next application at the same place shows the possible duplicate');
select is(api.facility_application_queue() #>> '{pending,0,similar,0,state}', 'listed', 'with its state');
select throws_ok($$select pg_temp.approve(3)$$, '22023', 'DUPLICATE_CHECK_REQUIRED',
  'approving it needs a word on the duplicate');
select is(api.decide_facility_application('00000000-0000-4000-8000-f8c000000003', false, p_refusal => 'duplicate')
  ->> 'status', 'refused', 'and it can be refused');
select is(pg_temp.approve(4, p_source => 'site_visit', p_different => true) ->> 'status', 'approved',
  'a different facility at the same address can be approved');
select throws_ok($$select pg_temp.approve(9, p_different => true)$$, '22023', 'APPLICANT_INACTIVE',
  'not for an account that was suspended');
select lives_ok($$select pg_temp.apply(7, 'TAP Admin Clinic')$$, 'an admin can apply too');
select throws_ok($$select pg_temp.approve(7, '123456', p_different => true)$$, '42501', 'OWN_APPLICATION',
  'but not decide on their own application');

-- Five wrong codes end it, even for the right code afterwards.
select is((select string_agg(pg_temp.approve(5, pg_temp.wrong(5)) ->> 'codes_left', ',' order by n)
  from generate_series(1, 1) as n), '4', 'a wrong code for another application');
select is(pg_temp.approve(5, pg_temp.wrong(5)) ->> 'codes_left', '3', 'a second one');
reset role;
update provider.organization_application set wrong_codes = 5 where id = '00000000-0000-4000-8000-f8c000000005';
select pg_temp.as_user(3);
set local role authenticated;
select throws_ok($$select pg_temp.approve(5, p_different => true)$$, '22023', 'CODE_LOCKED',
  'after five, the right code no longer helps');
reset role;
update provider.organization_application set wrong_codes = 0 where id = '00000000-0000-4000-8000-f8c000000005';

-- ── What an approval creates ────────────────────────────────────────────────────────────────────
select results_eq($$select m.role, o.verification_status, o.status, l.last_verified_source, l.opening_hours_source,
    o.ownership, (select count(*)::int from provider.healthcare_service as s where s.location_id = l.id)
  from identity.membership as m join provider.organization as o on o.id = m.organization_id
  join provider.location as l on l.organization_id = o.id
  where m.user_account_id = '00000000-0000-4000-8000-f8a000000001'$$,
  $$values ('facility_admin'::text, 'verified'::text, 'active'::text, 'phone_call'::text, 'phone_call'::text,
    'private'::text, 2)$$, 'approval creates the checked place, its services and the administrator');
select is((select count(*)::int from audit.audit_event as e join identity.membership as m on m.id = e.entity_id
  where e.action = 'grant' and e.entity_table = 'membership'
    and m.user_account_id = '00000000-0000-4000-8000-f8a000000001'), 1, 'the role is audited as a grant');
select is((select count(*)::int from notification.outbox where recipient_user_id = '00000000-0000-4000-8000-f8a000000001'
  and template_code = 'facility_application_decided'), 1, 'and the applicant is told once');
select throws_ok($$update provider.organization_application set name = 'Changed'
  where id = '00000000-0000-4000-8000-f8c000000001'$$, '42501', null, 'an application cannot be rewritten');
select throws_ok($$delete from provider.organization_application
  where id = '00000000-0000-4000-8000-f8c000000001'$$, null, null, 'nor deleted');
select pg_temp.as_user(1);
set local role authenticated;
select throws_ok($$select api.facility_application_queue()$$, '42501', 'NOT_ALLOWED',
  'a facility admin cannot read the queue');
select pg_temp.as_user(2);
select throws_ok($$select api.withdraw_facility_application('00000000-0000-4000-8000-f8c000000003')$$, '22023',
  'NOT_PENDING', 'a decided application cannot be withdrawn');
select lives_ok($$select pg_temp.apply(6, 'TAP Sixth')$$, 'Q can send a fifth in one day');
select throws_ok($$select pg_temp.apply(8, 'TAP Eighth')$$, '22023', 'TOO_MANY', 'but not a sixth');
reset role;

-- ── A place removed for safety never comes back through a new application ───────────────────────
insert into provider.directory_removal (location_id, action, removed_at, reason, acted_by)
select l.id, 'remove', now(), 'TAP synthetic safety reason', '00000000-0000-4000-8000-f8a000000003'
from provider.location as l where l.name = 'TAP Synthetic Clinic';
select pg_temp.as_user(3);
set local role authenticated;
select is(api.facility_application_queue() #>> '{pending,0,similar,0,state}', 'removed',
  'the admin sees first that a match was removed for safety');
select throws_ok($$select pg_temp.approve(5, p_source => 'site_visit', p_different => true)$$, '22023',
  'PLACE_REMOVED', 'and cannot approve it again');
select pg_temp.as_user(1);
select lives_ok($$select pg_temp.apply(8, 'táp  Synthétic-CLINIC', 5.12345, p_phone => '+237000000778')$$,
  'the same place under another spelling, with another phone and position');
select lives_ok($$select api.apply_facility('00000000-0000-4000-8000-f8c000000010', 'Test Contact', 'Director',
  'clinic', 'private', 'TAP Synthetic Clinic', 'TAP-AUTH-9', '+237000000779', 'Synthetic road', 'Garoua', 'Nord', 9.3,
  13.4, array['vaccination'])$$, 'and another facility of the same name in a distant town');
reset role;
select is((select m.same_name and not m.blocks from provider.organization_application as a,
    private.facility_application_matches(a) as m
  where a.id = '00000000-0000-4000-8000-f8c000000010' and m.state = 'removed'), true,
  'which is shown but not refused for its name alone');
select is((select m.same_name and m.blocks from provider.organization_application as a,
    private.facility_application_matches(a) as m
  where a.id = '00000000-0000-4000-8000-f8c000000008' and m.state = 'removed'), true,
  'is recognised as the removed one');

select * from finish();
rollback;
