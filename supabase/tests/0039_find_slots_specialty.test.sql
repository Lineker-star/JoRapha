-- pgTAP: 0050_find_slots_specialty. Free times can be filtered by the specialty recorded on the practitioner role.
--   users …f7a00000000N  1 platform admin · 2 clinician D (role: paediatrics) · 3 clinician E (role: none, but
--   declares surgery on their own profile) · 4 patient
--   D and E each have one free video time three days from now, at their own facility.
begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

insert into provider.profession (code, label_fr, label_en, approval_reference, approved_on)
values ('tap_spec', 'TAP', 'TAP', 'TAP test only', current_date);
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on)
values ('tap_spec', 'doctor', 'TAP test only', current_date);
create function private.tap_spec_verify() returns trigger language plpgsql security definer set search_path = ''
as $f$ begin
  insert into provider.profession_verification (practitioner_id, profession_code, official_source, credential_ids, reviewer_id)
  values (new.id, 'tap_spec', 'TAP test only', '{}', (select u.id from identity.user_account as u order by u.id limit 1));
  return null;
end $f$;
create trigger a_tap_spec_verify after insert on provider.practitioner
  for each row execute function private.tap_spec_verify();
select set_config('request.jwt.claims', '', true);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-f7a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.spec.' || n || '@jorapha.test'
from generate_series(1, 4) as n;
insert into identity.person (id, user_account_id, family_name, given_names, sex)
select ('00000000-0000-4000-8000-f7c00000000' || n)::uuid, ('00000000-0000-4000-8000-f7a00000000' || n)::uuid,
  'Spec', 'Person ' || n, 'female'
from generate_series(1, 4) as n;
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-f7b000000002', 'health_centre', 'TAP Spec Centre D', 'verified',
   '00000000-0000-4000-8000-f7a000000001', now(), 'active'),
  ('00000000-0000-4000-8000-f7b000000003', 'health_centre', 'TAP Spec Centre E', 'verified',
   '00000000-0000-4000-8000-f7a000000001', now(), 'active');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-f7a000000001', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-f7a000000002', 'clinician', '00000000-0000-4000-8000-f7b000000002',
   '00000000-0000-4000-8000-f7a000000001'),
  ('00000000-0000-4000-8000-f7a000000003', 'clinician', '00000000-0000-4000-8000-f7b000000003',
   '00000000-0000-4000-8000-f7a000000001');
insert into patient.patient (id, person_id, jorapha_id) values
  ('00000000-0000-4000-8000-f7d000000004', '00000000-0000-4000-8000-f7c000000004', 'JR-TAP3-ABCD-4');
-- E declares surgery on their own profile; no facility approved it on the role.
insert into provider.practitioner (id, person_id, display_name, status, specialty_code) values
  ('00000000-0000-4000-8000-f7e000000002', '00000000-0000-4000-8000-f7c000000002', 'Dr Spec D', 'active', null),
  ('00000000-0000-4000-8000-f7e000000003', '00000000-0000-4000-8000-f7c000000003', 'Dr Spec E', 'active', 'surgery');
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, expires_on) values
  ('00000000-0000-4000-8000-f7e000000002', 'registration', 'TAP council', 'TAP-SPEC-2', 'verified', current_date + 365),
  ('00000000-0000-4000-8000-f7e000000003', 'registration', 'TAP council', 'TAP-SPEC-3', 'verified', current_date + 365);
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code, specialty_code) values
  ('00000000-0000-4000-8000-f7e100000002', '00000000-0000-4000-8000-f7e000000002',
   '00000000-0000-4000-8000-f7b000000002', 'doctor', 'paediatrics'),
  ('00000000-0000-4000-8000-f7e100000003', '00000000-0000-4000-8000-f7e000000003',
   '00000000-0000-4000-8000-f7b000000003', 'doctor', null);
insert into scheduling.availability_rule (id, practitioner_role_id, practitioner_id, organization_id, location_id,
  channel, weekday, start_time, end_time, slot_minutes, price_xaf, valid_from, status, decided_at, decided_by)
select ('00000000-0000-4000-8000-f7f10000000' || n)::uuid, ('00000000-0000-4000-8000-f7e10000000' || n)::uuid,
  ('00000000-0000-4000-8000-f7e00000000' || n)::uuid, ('00000000-0000-4000-8000-f7b00000000' || n)::uuid, null,
  'video', 1, '08:00', '12:00', 30, null, current_date, 'approved', now(), '00000000-0000-4000-8000-f7a000000001'
from generate_series(2, 3) as n;

select set_config('tap.day', to_char((now() at time zone 'Africa/Douala')::date + 3, 'YYYY-MM-DD'), true);
insert into scheduling.slot (id, rule_id, practitioner_id, starts_at, ends_at)
select ('00000000-0000-4000-8000-f7f20000000' || n)::uuid, ('00000000-0000-4000-8000-f7f10000000' || n)::uuid,
  ('00000000-0000-4000-8000-f7e00000000' || n)::uuid,
  (current_setting('tap.day')::date + time '09:00') at time zone 'Africa/Douala',
  (current_setting('tap.day')::date + time '09:30') at time zone 'Africa/Douala'
from generate_series(2, 3) as n;

create function pg_temp.as_user(p_n integer) returns void language sql as $f$
  select set_config('request.jwt.claims', format(
    '{"sub":"00000000-0000-4000-8000-f7a00000000%s","role":"authenticated","aal":"aal1"}', p_n), true);
$f$;
-- Only this test's facilities, so other rows in the database do not change the counts.
create function pg_temp.mine(p_specialty text) returns setof text language sql as $f$
  select s.practitioner_name || ':' || coalesce(s.specialty_code, '-')
  from api.find_slots(p_from => current_setting('tap.day')::date, p_days => 1, p_specialty => p_specialty) as s
  where s.organization_id in ('00000000-0000-4000-8000-f7b000000002', '00000000-0000-4000-8000-f7b000000003')
  order by 1;
$f$;
-- New functions get no execute grant by default in this project (0003).
grant execute on function pg_temp.mine(text) to authenticated;

-- ── Grants ──────────────────────────────────────────────────────────────────────────────────────
select ok(has_function_privilege('authenticated', 'api.find_slots(uuid, uuid, text, date, integer, text)', 'execute'),
  'signed-in users can search');
select ok(not has_function_privilege('anon', 'api.find_slots(uuid, uuid, text, date, integer, text)', 'execute'),
  'anonymous visitors cannot search');
select ok(to_regprocedure('api.find_slots(uuid, uuid, text, date, integer)') is null,
  'the old five-argument function is gone');
select ok(pg_get_function_result('api.reschedule_slots(uuid)'::regprocedure) ~ 'specialty_code text',
  'the times to move a visit to carry the specialty too');
select ok(has_function_privilege('authenticated', 'api.reschedule_slots(uuid)', 'execute')
  and not has_function_privilege('anon', 'api.reschedule_slots(uuid)', 'execute'),
  'moving keeps its grants after the function is created again');

-- ── Denied ──────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select * from api.find_slots(p_specialty => 'paediatrics')$$, '42501', 'NOT_ALLOWED',
  'a call without a user is refused');
reset role;

-- ── Allowed: a patient searches ─────────────────────────────────────────────────────────────────
select pg_temp.as_user(4);
set local role authenticated;
select is(array(select pg_temp.mine(null)), array['Dr Spec D:paediatrics', 'Dr Spec E:-'],
  'without a specialty both clinicians are found, each with the specialty of their role');
select is(array(select pg_temp.mine('paediatrics')), array['Dr Spec D:paediatrics'],
  'paediatrics finds only the clinician whose role is paediatrics');
select is(array(select pg_temp.mine('surgery')), array[]::text[],
  'a later edit of the clinician''s own profile specialty is not used');
select is(array(select pg_temp.mine('midwifery')), array[]::text[], 'a specialty nobody has finds nothing');
select is((select count(*)::int from api.find_slots(
  p_organization_id => '00000000-0000-4000-8000-f7b000000003', p_from => current_setting('tap.day')::date,
  p_days => 1, p_specialty => 'paediatrics')), 0, 'the specialty and facility filters combine');
reset role;

-- A booked time is still hidden, as before (0028).
insert into scheduling.appointment (id, idempotency_key, slot_id, rule_id, patient_id, practitioner_id,
  practitioner_role_id, organization_id, channel, starts_at, ends_at, status, hold_expires_at, requested_by)
select '00000000-0000-4000-8000-f7f300000002', gen_random_uuid(), s.id, s.rule_id,
  '00000000-0000-4000-8000-f7d000000004', s.practitioner_id, '00000000-0000-4000-8000-f7e100000002',
  '00000000-0000-4000-8000-f7b000000002', 'video', s.starts_at, s.ends_at, 'confirmed', s.starts_at,
  '00000000-0000-4000-8000-f7a000000004'
from scheduling.slot as s where s.id = '00000000-0000-4000-8000-f7f200000002';
select pg_temp.as_user(4);
set local role authenticated;
select is(array(select pg_temp.mine('paediatrics')), array[]::text[], 'a booked time is not offered');
reset role;

select * from finish();
rollback;
