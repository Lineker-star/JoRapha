-- pgTAP: 0048_clinician_schedule_identity. The clinician's schedule carries two patient identifiers.
--   users …f6a00000000N  1 platform admin · 2 clinician D (facility A) · 3 clinician E (facility B, no visits)
--                        4 patient P (exact birth date) · 5 patient Q (birth date unknown)
--                        6 patient R (year only; request not yet confirmed) · 7 patient S (month and year)
begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

insert into provider.profession (code, label_fr, label_en, approval_reference, approved_on)
values ('tap_ident', 'TAP', 'TAP', 'TAP test only', current_date);
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on)
values ('tap_ident', 'doctor', 'TAP test only', current_date);
create function private.tap_ident_verify() returns trigger language plpgsql security definer set search_path = ''
as $f$ begin
  insert into provider.profession_verification (practitioner_id, profession_code, official_source, credential_ids, reviewer_id)
  values (new.id, 'tap_ident', 'TAP test only', '{}', (select u.id from identity.user_account as u order by u.id limit 1));
  return null;
end $f$;
create trigger a_tap_ident_verify after insert on provider.practitioner
  for each row execute function private.tap_ident_verify();
select set_config('request.jwt.claims', '', true);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-f6a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.ident.' || n || '@jorapha.test'
from generate_series(1, 7) as n;
insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date, birth_date_precision)
select ('00000000-0000-4000-8000-f6c00000000' || n)::uuid, ('00000000-0000-4000-8000-f6a00000000' || n)::uuid,
  'Ident', 'Person ' || n, case when n = 4 then 'female' else 'male' end,
  case when n = 5 then null when n = 6 then date '1990-06-15' when n = 7 then date '1992-07-20'
    else date '1985-03-02' end,
  case when n = 5 then 'unknown' when n = 6 then 'year' when n = 7 then 'year_month' else 'exact' end
from generate_series(1, 7) as n;
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-f6b000000001', 'health_centre', 'TAP Ident Centre', 'verified',
   '00000000-0000-4000-8000-f6a000000001', now(), 'active'),
  ('00000000-0000-4000-8000-f6b000000002', 'health_centre', 'TAP Ident Other', 'verified',
   '00000000-0000-4000-8000-f6a000000001', now(), 'active');
insert into provider.location (id, organization_id, name) values
  ('00000000-0000-4000-8000-f6b100000001', '00000000-0000-4000-8000-f6b000000001', 'TAP Ident site'),
  ('00000000-0000-4000-8000-f6b100000002', '00000000-0000-4000-8000-f6b000000002', 'TAP Ident other site');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-f6a000000001', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-f6a000000002', 'clinician', '00000000-0000-4000-8000-f6b000000001',
   '00000000-0000-4000-8000-f6a000000001'),
  ('00000000-0000-4000-8000-f6a000000003', 'clinician', '00000000-0000-4000-8000-f6b000000002',
   '00000000-0000-4000-8000-f6a000000001');
insert into patient.patient (id, person_id, jorapha_id) values
  ('00000000-0000-4000-8000-f6d000000004', '00000000-0000-4000-8000-f6c000000004', 'JR-TAP2-ABCD-4'),
  ('00000000-0000-4000-8000-f6d000000005', '00000000-0000-4000-8000-f6c000000005', 'JR-TAP2-ABCD-5'),
  ('00000000-0000-4000-8000-f6d000000006', '00000000-0000-4000-8000-f6c000000006', 'JR-TAP2-ABCD-6'),
  ('00000000-0000-4000-8000-f6d000000007', '00000000-0000-4000-8000-f6c000000007', 'JR-TAP2-ABCD-7');
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-f6e000000002', '00000000-0000-4000-8000-f6c000000002', 'Dr Ident', 'active'),
  ('00000000-0000-4000-8000-f6e000000003', '00000000-0000-4000-8000-f6c000000003', 'Dr Other', 'active');
-- Both can practise: a verified, unexpired registration (RULE-01).
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, expires_on) values
  ('00000000-0000-4000-8000-f6e000000002', 'registration', 'TAP council', 'TAP-IDENT-2', 'verified', current_date + 365),
  ('00000000-0000-4000-8000-f6e000000003', 'registration', 'TAP council', 'TAP-IDENT-3', 'verified', current_date + 365);
insert into provider.practitioner_role (id, practitioner_id, organization_id, location_id, role_code) values
  ('00000000-0000-4000-8000-f6e100000002', '00000000-0000-4000-8000-f6e000000002',
   '00000000-0000-4000-8000-f6b000000001', '00000000-0000-4000-8000-f6b100000001', 'doctor'),
  ('00000000-0000-4000-8000-f6e100000003', '00000000-0000-4000-8000-f6e000000003',
   '00000000-0000-4000-8000-f6b000000002', '00000000-0000-4000-8000-f6b100000002', 'doctor');
insert into scheduling.availability_rule (id, practitioner_role_id, practitioner_id, organization_id, location_id,
  channel, weekday, start_time, end_time, slot_minutes, price_xaf, valid_from, status, decided_at, decided_by)
values ('00000000-0000-4000-8000-f6f100000002', '00000000-0000-4000-8000-f6e100000002',
  '00000000-0000-4000-8000-f6e000000002', '00000000-0000-4000-8000-f6b000000001',
  '00000000-0000-4000-8000-f6b100000001', 'in_person', 1, '08:00', '12:00', 30, 5000, current_date, 'approved',
  now(), '00000000-0000-4000-8000-f6a000000001');

-- Visits with D tomorrow (Cameroon): P, Q and S confirmed, R only requested.
select set_config('tap.day', to_char((now() at time zone 'Africa/Douala')::date + 1, 'YYYY-MM-DD'), true);
insert into scheduling.slot (id, rule_id, practitioner_id, starts_at, ends_at)
select ('00000000-0000-4000-8000-f6f20000000' || n)::uuid, '00000000-0000-4000-8000-f6f100000002',
  '00000000-0000-4000-8000-f6e000000002',
  (current_setting('tap.day')::date + time '09:00' + n * interval '1 hour') at time zone 'Africa/Douala',
  (current_setting('tap.day')::date + time '09:30' + n * interval '1 hour') at time zone 'Africa/Douala'
from generate_series(4, 7) as n;
insert into scheduling.appointment (id, idempotency_key, slot_id, rule_id, patient_id, practitioner_id,
  practitioner_role_id, organization_id, location_id, channel, starts_at, ends_at, status, hold_expires_at, requested_by)
select ('00000000-0000-4000-8000-f6f30000000' || right(s.id::text, 1))::uuid, gen_random_uuid(), s.id, s.rule_id,
  ('00000000-0000-4000-8000-f6d00000000' || right(s.id::text, 1))::uuid, s.practitioner_id,
  '00000000-0000-4000-8000-f6e100000002', '00000000-0000-4000-8000-f6b000000001',
  '00000000-0000-4000-8000-f6b100000001', 'in_person', s.starts_at, s.ends_at,
  case when right(s.id::text, 1) = '6' then 'requested' else 'confirmed' end,
  s.starts_at - interval '1 hour', ('00000000-0000-4000-8000-f6a00000000' || right(s.id::text, 1))::uuid
from scheduling.slot as s where s.rule_id = '00000000-0000-4000-8000-f6f100000002';

create function pg_temp.as_user(p_n integer, p_aal text default 'aal2') returns void language sql as $f$
  select set_config('request.jwt.claims', format(
    '{"sub":"00000000-0000-4000-8000-f6a00000000%s","role":"authenticated","aal":"%s"}', p_n, p_aal), true);
$f$;

select ok(not has_function_privilege('anon', 'api.clinician_appointments(date, integer)', 'execute')
  and has_function_privilege('authenticated', 'api.clinician_appointments(date, integer)', 'execute'),
  'anonymous visitors cannot call it; signed-in users can');

-- ── Denied ──────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(4);
set local role authenticated;
select is((select count(*)::int from api.clinician_appointments(current_setting('tap.day')::date, 1)), 0,
  'a patient, even with two-step sign-in, sees no clinician visits and so no one''s identifiers');
reset role;
select pg_temp.as_user(2, 'aal1');
set local role authenticated;
select throws_ok($$select * from api.clinician_appointments()$$, '42501', 'NOT_ALLOWED',
  'a clinician needs two-step sign-in');
reset role;
select pg_temp.as_user(3);
set local role authenticated;
select is((select count(*)::int from api.clinician_appointments(current_setting('tap.day')::date, 1)), 0,
  'another clinician sees none of these visits or identifiers');
reset role;

-- ── Allowed: the clinician of the visits ────────────────────────────────────────────────────────
select pg_temp.as_user(2);
set local role authenticated;
select is((select count(*)::int from api.clinician_appointments(current_setting('tap.day')::date, 1)), 4,
  'the clinician lists the three visits and the request');
select is((select patient_name from api.clinician_appointments(current_setting('tap.day')::date, 1)
  where appointment_id = '00000000-0000-4000-8000-f6f300000004'), 'Person 4 Ident', 'the name is still there');
select is((select patient_birth_date from api.clinician_appointments(current_setting('tap.day')::date, 1)
  where appointment_id = '00000000-0000-4000-8000-f6f300000004'), date '1985-03-02', 'with the birth date');
select is((select patient_birth_precision from api.clinician_appointments(current_setting('tap.day')::date, 1)
  where appointment_id = '00000000-0000-4000-8000-f6f300000004'), 'exact', 'and its precision');
select is((select row(patient_name, patient_birth_date, patient_birth_precision, patient_jorapha_id)::text
  from api.clinician_appointments(current_setting('tap.day')::date, 1)
  where appointment_id = '00000000-0000-4000-8000-f6f300000006'), '("Person 6 Ident",,,)',
  'before confirming, the clinician sees the name only (0028 decision 5)');
select is((select row(patient_birth_date, patient_birth_precision)::text
  from api.clinician_appointments(current_setting('tap.day')::date, 1)
  where appointment_id = '00000000-0000-4000-8000-f6f300000005'), '(,unknown)',
  'an unknown birth date stays unknown, never a guessed date');
select is((select array_agg(patient_jorapha_id order by starts_at)
  from api.clinician_appointments(current_setting('tap.day')::date, 1)),
  array['JR-TAP2-ABCD-4', 'JR-TAP2-ABCD-5', null, 'JR-TAP2-ABCD-7'], 'each visit carries its own patient''s JoRapha ID');
select is((select row(patient_birth_date, patient_birth_precision)::text
  from api.clinician_appointments(current_setting('tap.day')::date, 1)
  where appointment_id = '00000000-0000-4000-8000-f6f300000007'), '(1992-07-01,year_month)',
  'a birth date known to the month leaves the database cut to the month, never the stored day');
reset role;

select * from finish();
rollback;
