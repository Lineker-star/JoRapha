-- pgTAP: 0055_caregiver_booking_visibility. A helper allowed to book sees who they book for, never the record.
--   users  …6a00000000NN  01 patient P · 02 helper B (book_appointments only) · 03 helper V (view_record) ·
--                         04 helper N (receive_notifications only)
begin;

create extension if not exists pgtap with schema extensions;

select plan(10);

insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-6a0000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cgv.p@jorapha.test'),
  ('00000000-0000-4000-8000-6a0000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cgv.b@jorapha.test'),
  ('00000000-0000-4000-8000-6a0000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cgv.v@jorapha.test'),
  ('00000000-0000-4000-8000-6a0000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cgv.n@jorapha.test');
insert into identity.person (id, user_account_id, family_name, given_names, sex) values
  ('00000000-0000-4000-8000-6c0000000001', '00000000-0000-4000-8000-6a0000000001', 'Patient', 'Visible', 'female'),
  ('00000000-0000-4000-8000-6c0000000002', '00000000-0000-4000-8000-6a0000000002', 'Helper', 'Booking', 'male'),
  ('00000000-0000-4000-8000-6c0000000003', '00000000-0000-4000-8000-6a0000000003', 'Helper', 'Viewing', 'male'),
  ('00000000-0000-4000-8000-6c0000000004', '00000000-0000-4000-8000-6a0000000004', 'Helper', 'Notified', 'female');
insert into patient.patient (id, person_id) values
  ('00000000-0000-4000-8000-6d0000000001', '00000000-0000-4000-8000-6c0000000001');
insert into patient.related_person (patient_id, person_id, relationship, authority_scope, verification_status,
  verified_by, verified_at) values
  ('00000000-0000-4000-8000-6d0000000001', '00000000-0000-4000-8000-6c0000000002', 'spouse',
   array['book_appointments'], 'verified', '00000000-0000-4000-8000-6a0000000001', now()),
  ('00000000-0000-4000-8000-6d0000000001', '00000000-0000-4000-8000-6c0000000003', 'sibling',
   array['view_record'], 'verified', '00000000-0000-4000-8000-6a0000000001', now()),
  ('00000000-0000-4000-8000-6d0000000001', '00000000-0000-4000-8000-6c0000000004', 'sibling',
   array['receive_notifications'], 'verified', '00000000-0000-4000-8000-6a0000000001', now());

-- ── Helper B: may book, may not see the record ──────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-6a0000000002","role":"authenticated"}', true);
set local role authenticated;
select is(api.my_care_links() -> 'as_caregiver' -> 0 ->> 'patient_id', '00000000-0000-4000-8000-6d0000000001',
  'a helper who may book sees whom they book for');
select is(api.my_care_links() -> 'as_caregiver' -> 0 ->> 'name', 'Visible Patient',
  'and that person''s name');
select is((api.my_care_links() -> 'as_caregiver' -> 0 ->> 'can_view_record')::boolean, false,
  'but is told the record is not theirs to open');
select lives_ok($$select api.my_appointments('00000000-0000-4000-8000-6d0000000001')$$,
  'and may list that person''s visits');
select is(api.patient_chart('00000000-0000-4000-8000-6d0000000001', 'caregiver') ->> 'error', 'not_allowed',
  'the record itself stays closed');
reset role;

-- ── Helper V: may see the record ────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-6a0000000003","role":"authenticated"}', true);
set local role authenticated;
select is(api.my_care_links() -> 'as_caregiver' -> 0 ->> 'patient_id', '00000000-0000-4000-8000-6d0000000001',
  'a helper who may see the record gets the id');
select is((api.my_care_links() -> 'as_caregiver' -> 0 ->> 'can_view_record')::boolean, true,
  'and may open the record');
reset role;

-- ── Helper N: notices only, neither book nor see ────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-6a0000000004","role":"authenticated"}', true);
set local role authenticated;
select is(api.my_care_links() -> 'as_caregiver' -> 0 ->> 'patient_id', null,
  'a helper with notices only is not given the id');
select is(api.my_care_links() -> 'as_caregiver' -> 0 ->> 'name', null, 'nor the name');
reset role;

-- ── Nobody signed in ────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$select api.my_care_links()$$, '42501', null, 'anonymous callers may not ask');
reset role;

select * from finish();
rollback;
