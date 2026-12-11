-- Fixtures for booking_race.sh (LOCAL/CI stack only, committed so that separate sessions see them).
-- One clinician with an approved video rule every day 07:00–19:00 in 15-minute slots, and two patients.
begin;
insert into provider.profession (code, label_fr, label_en, approval_reference, approved_on)
values ('race_any', 'RACE', 'RACE', 'race test only', current_date);
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on)
values ('race_any', 'doctor', 'race test only', current_date);

insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-7a0000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'race.a@jorapha.test'),
  ('00000000-0000-4000-8000-7a0000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'race.b@jorapha.test'),
  ('00000000-0000-4000-8000-7a0000000031', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'race.dr@jorapha.test'),
  ('00000000-0000-4000-8000-7a0000000041', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'race.admin@jorapha.test');
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-7b0000000001', 'health_centre', 'Race Centre', 'verified',
   '00000000-0000-4000-8000-7a0000000041', now(), 'active');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-7a0000000041', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-7a0000000031', 'clinician', '00000000-0000-4000-8000-7b0000000001',
   '00000000-0000-4000-8000-7a0000000041');
insert into identity.person (id, user_account_id, family_name, given_names, sex) values
  ('00000000-0000-4000-8000-7c0000000001', '00000000-0000-4000-8000-7a0000000001', 'Race', 'A', 'female'),
  ('00000000-0000-4000-8000-7c0000000002', '00000000-0000-4000-8000-7a0000000002', 'Race', 'B', 'male'),
  ('00000000-0000-4000-8000-7c0000000031', '00000000-0000-4000-8000-7a0000000031', 'Race', 'Doctor', 'female');
insert into patient.patient (id, person_id) values
  ('00000000-0000-4000-8000-7d0000000001', '00000000-0000-4000-8000-7c0000000001'),
  ('00000000-0000-4000-8000-7d0000000002', '00000000-0000-4000-8000-7c0000000002');
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-7e0000000001', '00000000-0000-4000-8000-7c0000000031', 'Dr Race', 'active');
insert into provider.profession_verification (practitioner_id, profession_code, official_source, credential_ids,
  reviewer_id)
values ('00000000-0000-4000-8000-7e0000000001', 'race_any', 'race test only', '{}',
  '00000000-0000-4000-8000-7a0000000041');
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, expires_on) values
  ('00000000-0000-4000-8000-7e0000000001', 'registration', 'Race council', 'RACE-1', 'verified', current_date + 365);
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code) values
  ('00000000-0000-4000-8000-7e0000000002', '00000000-0000-4000-8000-7e0000000001',
   '00000000-0000-4000-8000-7b0000000001', 'doctor');
insert into scheduling.availability_rule (id, practitioner_role_id, practitioner_id, organization_id, channel, weekday,
  start_time, end_time, slot_minutes, valid_from, status, decided_by, decided_at)
select ('00000000-0000-4000-8000-7f000000000' || d)::uuid, '00000000-0000-4000-8000-7e0000000002',
  '00000000-0000-4000-8000-7e0000000001', '00000000-0000-4000-8000-7b0000000001', 'video', d, '07:00', '19:00', 15,
  (now() at time zone 'Africa/Douala')::date, 'approved', '00000000-0000-4000-8000-7a0000000041', now()
from generate_series(1, 7) as d;
select private.generate_slots(('00000000-0000-4000-8000-7f000000000' || d)::uuid) from generate_series(1, 7) as d;
commit;
