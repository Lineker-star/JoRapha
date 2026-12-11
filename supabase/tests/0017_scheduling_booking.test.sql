-- pgTAP: 0028_scheduling_booking (playbook Step 3.1). Availability approval, slots, idempotent requests, the status
-- machine, holds, safety cancellations, reminders and access.
--   users  …5a00000000NN  01 patient P · 02 caregiver of P (book_appointments) · 03 other patient O ·
--                         31 clinician · 32 facility admin · 41 platform admin
-- The concurrency acceptance test (two sessions, same slot) is supabase/concurrency/booking_race.sh.
begin;

create extension if not exists pgtap with schema extensions;

select plan(50);

-- Roles need an approved profession (0021). This one exists only inside this test.
insert into provider.profession (code, label_fr, label_en, approval_reference, approved_on)
values ('tap_any', 'TAP', 'TAP', 'TAP test only', current_date);
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on)
select 'tap_any', r, 'TAP test only', current_date from unnest(array['doctor', 'nurse', 'midwife', 'consultant']) as r;
create function private.tap_verify_profession() returns trigger language plpgsql security definer set search_path = ''
as $f$ begin
  insert into provider.profession_verification (practitioner_id, profession_code, official_source, credential_ids, reviewer_id)
  values (new.id, 'tap_any', 'TAP test only', '{}', (select u.id from identity.user_account as u order by u.id limit 1));
  return null;
end $f$;
create trigger a_tap_verify after insert on provider.practitioner
  for each row execute function private.tap_verify_profession();
select set_config('request.jwt.claims', '', true);

insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-5a0000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.book.p@jorapha.test'),
  ('00000000-0000-4000-8000-5a0000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.book.cg@jorapha.test'),
  ('00000000-0000-4000-8000-5a0000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.book.o@jorapha.test'),
  ('00000000-0000-4000-8000-5a0000000031', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.book.dr@jorapha.test'),
  ('00000000-0000-4000-8000-5a0000000032', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.book.fa@jorapha.test'),
  ('00000000-0000-4000-8000-5a0000000041', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.book.admin@jorapha.test');

insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-5b0000000001', 'health_centre', 'TAP Booking Centre', 'verified',
   '00000000-0000-4000-8000-5a0000000041', now(), 'active');
insert into provider.location (id, organization_id, name) values
  ('00000000-0000-4000-8000-5b0000000002', '00000000-0000-4000-8000-5b0000000001', 'TAP Booking site');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-5a0000000041', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-5a0000000031', 'clinician', '00000000-0000-4000-8000-5b0000000001', '00000000-0000-4000-8000-5a0000000041'),
  ('00000000-0000-4000-8000-5a0000000032', 'facility_admin', '00000000-0000-4000-8000-5b0000000001', '00000000-0000-4000-8000-5a0000000041');

insert into identity.person (id, user_account_id, family_name, given_names, sex) values
  ('00000000-0000-4000-8000-5c0000000001', '00000000-0000-4000-8000-5a0000000001', 'Patient', 'Booking', 'female'),
  ('00000000-0000-4000-8000-5c0000000002', '00000000-0000-4000-8000-5a0000000002', 'Caregiver', 'Booking', 'male'),
  ('00000000-0000-4000-8000-5c0000000003', '00000000-0000-4000-8000-5a0000000003', 'Other', 'Booking', 'male'),
  ('00000000-0000-4000-8000-5c0000000031', '00000000-0000-4000-8000-5a0000000031', 'Clinician', 'Booking', 'female');
insert into patient.patient (id, person_id) values
  ('00000000-0000-4000-8000-5d0000000001', '00000000-0000-4000-8000-5c0000000001'),
  ('00000000-0000-4000-8000-5d0000000003', '00000000-0000-4000-8000-5c0000000003');
insert into patient.related_person (patient_id, person_id, relationship, authority_scope, verification_status,
  verified_by, verified_at) values
  ('00000000-0000-4000-8000-5d0000000001', '00000000-0000-4000-8000-5c0000000002', 'spouse',
   array['view_record', 'book_appointments', 'receive_notifications'], 'verified',
   '00000000-0000-4000-8000-5a0000000041', now());
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-5e0000000001', '00000000-0000-4000-8000-5c0000000031', 'Dr Booking', 'active');
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, expires_on) values
  ('00000000-0000-4000-8000-5e0000000001', 'registration', 'TAP council', 'TAP-BOOK', 'verified', current_date + 365);
insert into provider.practitioner_role (id, practitioner_id, organization_id, location_id, role_code) values
  ('00000000-0000-4000-8000-5e0000000002', '00000000-0000-4000-8000-5e0000000001',
   '00000000-0000-4000-8000-5b0000000001', '00000000-0000-4000-8000-5b0000000002', 'doctor');
insert into patient.consent (patient_id, purpose, policy_text_version) values
  ('00000000-0000-4000-8000-5d0000000001', 'platform_care', 'v1');

-- The booking day: three days from today in Douala, 09:00–11:00, 30-minute slots, 5 000 XAF in person.
select set_config('tap.day', ((now() at time zone 'Africa/Douala')::date + 3)::text, true);

-- ── Publishing availability ──────────────────────────────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.propose_availability('00000000-0000-4000-8000-5f0000000009',
  '00000000-0000-4000-8000-5e0000000002', 'in_person', '00000000-0000-4000-8000-5b0000000002',
  extract(isodow from current_setting('tap.day')::date)::int, '09:00', '11:00', 30, 5000,
  (now() at time zone 'Africa/Douala')::date)$$, '42501', 'NOT_ALLOWED', 'a patient cannot publish availability');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000031","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.propose_availability('00000000-0000-4000-8000-5f0000000001',
  '00000000-0000-4000-8000-5e0000000002', 'in_person', '00000000-0000-4000-8000-5b0000000002',
  extract(isodow from current_setting('tap.day')::date)::int, '09:00', '11:00', 30, 5000,
  (now() at time zone 'Africa/Douala')::date)$$, '42501', 'NOT_ALLOWED', 'nor a clinician without two-step sign-in');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.propose_availability('00000000-0000-4000-8000-5f0000000001',
  '00000000-0000-4000-8000-5e0000000002', 'in_person', '00000000-0000-4000-8000-5b0000000002',
  extract(isodow from current_setting('tap.day')::date)::int, '09:00', '11:00', 30, 5000,
  (now() at time zone 'Africa/Douala')::date), '00000000-0000-4000-8000-5f0000000001'::uuid,
  'the clinician publishes a weekly rule');
select throws_ok($$select api.propose_availability('00000000-0000-4000-8000-5f0000000002',
  '00000000-0000-4000-8000-5e0000000002', 'video', null, 2, '11:00', '09:00', 30, null,
  (now() at time zone 'Africa/Douala')::date)$$, '22023', 'RULE_INVALID', 'a rule must end after it starts');
select throws_ok($$select api.decide_availability('00000000-0000-4000-8000-5f0000000001', true)$$, '42501',
  'NOT_ALLOWED', 'the clinician cannot approve their own rule');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from api.find_slots(p_practitioner_id => '00000000-0000-4000-8000-5e0000000001')), 0,
  'patients see nothing before a facility admin approves');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000032","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from api.facility_availability('00000000-0000-4000-8000-5b0000000001')
  where status = 'pending'), 1, 'the facility admin sees the pending rule');
select throws_ok($$select api.decide_availability('00000000-0000-4000-8000-5f0000000001', false)$$, '22023',
  'REASON_REQUIRED', 'a refusal needs a reason');
select is(api.decide_availability('00000000-0000-4000-8000-5f0000000001', true), 'approved',
  'the facility admin approves it');
reset role;

select is((select count(*)::int from scheduling.slot as s where s.rule_id = '00000000-0000-4000-8000-5f0000000001'
  and (s.starts_at at time zone 'Africa/Douala')::date = current_setting('tap.day')::date), 4,
  'approval generates the 4 slots of the day (09:00, 09:30, 10:00, 10:30 in Douala)');
select is((select count(*)::int from notification.outbox where template_code = 'availability_decided'
  and recipient_user_id = '00000000-0000-4000-8000-5a0000000031'), 1, 'the clinician is told');

-- Slot ids, in order, for the steps below.
select set_config('tap.s' || n, id::text, true)
from (select s.id, row_number() over (order by s.starts_at) as n from scheduling.slot as s
      where s.rule_id = '00000000-0000-4000-8000-5f0000000001'
        and (s.starts_at at time zone 'Africa/Douala')::date = current_setting('tap.day')::date) as x;

-- ── Finding and requesting a slot ────────────────────────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select row(price_xaf, price_source, connectivity, location_name)::text from api.find_slots(
  p_practitioner_id => '00000000-0000-4000-8000-5e0000000001') where slot_id = current_setting('tap.s1')::uuid),
  row(5000, 'facility_approved', 'none', 'TAP Booking site')::text,
  'the patient sees price, its source, channel needs and place before booking (BR-002)');
select is(api.request_appointment('00000000-0000-4000-8000-600000000001', '00000000-0000-4000-8000-610000000001',
  current_setting('tap.s1')::uuid, '00000000-0000-4000-8000-5d0000000001', 4000) ->> 'code', 'PRICE_CHANGED',
  'a request at another price is refused');
select is(api.request_appointment('00000000-0000-4000-8000-600000000001', '00000000-0000-4000-8000-610000000001',
  current_setting('tap.s1')::uuid, '00000000-0000-4000-8000-5d0000000001', 4000) ->> 'code', 'PRICE_CHANGED',
  'and the same key gets the same stored refusal');
select is(api.request_appointment('00000000-0000-4000-8000-600000000002', '00000000-0000-4000-8000-610000000002',
  current_setting('tap.s1')::uuid, '00000000-0000-4000-8000-5d0000000001', 5000) ->> 'status', 'requested',
  'the patient requests the slot');
select is(api.request_appointment('00000000-0000-4000-8000-600000000002', '00000000-0000-4000-8000-610000000002',
  current_setting('tap.s1')::uuid, '00000000-0000-4000-8000-5d0000000001', 5000) ->> 'outcome', 'created',
  'sending the same request again (offline retry) answers the same');
select throws_ok($$select api.request_appointment('00000000-0000-4000-8000-600000000002',
  '00000000-0000-4000-8000-610000000002', current_setting('tap.s2')::uuid, '00000000-0000-4000-8000-5d0000000001',
  5000)$$, '22023', 'IDEMPOTENCY_KEY_REUSED', 'a key cannot be reused for another slot');
select is((select count(*)::int from api.find_slots(p_practitioner_id => '00000000-0000-4000-8000-5e0000000001')
  where slot_id = current_setting('tap.s1')::uuid), 0, 'the held slot is no longer offered');
reset role;
select is((select count(*)::int from scheduling.appointment where slot_id = current_setting('tap.s1')::uuid), 1,
  'one appointment for that key');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.request_appointment('00000000-0000-4000-8000-600000000003', '00000000-0000-4000-8000-610000000003',
  current_setting('tap.s1')::uuid, '00000000-0000-4000-8000-5d0000000003', 5000) ->> 'code', 'SLOT_TAKEN',
  'another patient cannot take a held slot');
select throws_ok($$select api.request_appointment('00000000-0000-4000-8000-600000000004',
  '00000000-0000-4000-8000-610000000004', current_setting('tap.s2')::uuid, '00000000-0000-4000-8000-5d0000000001',
  5000)$$, '42501', 'NOT_ALLOWED', 'nor book for someone they do not help');
select throws_ok($$select * from scheduling.appointment$$, '42501', null,
  'the scheduling tables are closed to the API roles');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.request_appointment('00000000-0000-4000-8000-600000000005', '00000000-0000-4000-8000-610000000005',
  current_setting('tap.s2')::uuid, '00000000-0000-4000-8000-5d0000000001', 5000) ->> 'status', 'requested',
  'a caregiver with book_appointments books for the patient');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.request_appointment('00000000-0000-4000-8000-600000000006', '00000000-0000-4000-8000-610000000006',
  current_setting('tap.s3')::uuid, '00000000-0000-4000-8000-5d0000000001', 5000) ->> 'status', 'requested',
  'a third unanswered request is allowed');
select is(api.request_appointment('00000000-0000-4000-8000-600000000007', '00000000-0000-4000-8000-610000000007',
  current_setting('tap.s4')::uuid, '00000000-0000-4000-8000-5d0000000001', 5000) ->> 'code', 'TOO_MANY_REQUESTS',
  'a fourth is not (at most 3 unanswered requests)');
reset role;

-- A slot starting in one hour (inserted directly) is too late to request.
insert into scheduling.slot (id, rule_id, practitioner_id, starts_at, ends_at) values
  ('00000000-0000-4000-8000-620000000001', '00000000-0000-4000-8000-5f0000000001',
   '00000000-0000-4000-8000-5e0000000001', date_trunc('minute', now()) + interval '1 hour',
   date_trunc('minute', now()) + interval '90 minutes');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.request_appointment('00000000-0000-4000-8000-600000000008', '00000000-0000-4000-8000-610000000008',
  '00000000-0000-4000-8000-620000000001', '00000000-0000-4000-8000-5d0000000003', 5000) ->> 'code', 'TOO_LATE',
  'requests need at least 2 hours');
reset role;

-- ── The clinician answers ────────────────────────────────────────────────────────────────────────

select is((select count(*)::int from notification.outbox where template_code = 'appointment_requested'
  and recipient_user_id = '00000000-0000-4000-8000-5a0000000031'), 3, 'the clinician is told of each request');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select patient_name from api.clinician_appointments(current_setting('tap.day')::date, 1)
  where appointment_id = '00000000-0000-4000-8000-600000000002'), 'Booking Patient',
  'before confirming, the clinician sees the patient''s name');
select is(api.confirm_appointment('00000000-0000-4000-8000-600000000002'), 'confirmed', 'the clinician confirms');
select throws_ok($$select api.cancel_appointment('00000000-0000-4000-8000-600000000006')$$, '22023', 'USE_DECLINE',
  'a request is declined, not cancelled, by the clinician');
select is(api.decline_appointment('00000000-0000-4000-8000-600000000006'), 'declined', 'the clinician declines one');
select throws_ok($$select api.check_in_appointment('00000000-0000-4000-8000-600000000002')$$, '22023', 'NOT_NOW',
  'check-in only around the time of the visit');
select throws_ok($$select api.mark_no_show('00000000-0000-4000-8000-600000000002')$$, '22023', 'NOT_NOW',
  'no-show only after the start');
reset role;

select is((select row(cr.basis, cr.valid_from = a.starts_at - interval '24 hours',
  cr.valid_to = a.ends_at + interval '24 hours')::text
  from scheduling.appointment as a join clinical.care_relationship as cr on cr.id = a.care_relationship_id
  where a.id = '00000000-0000-4000-8000-600000000002'), row('appointment', true, true)::text,
  'confirming opens record access from 24 h before to 24 h after the visit');
select is((select count(*)::int from notification.outbox where template_code = 'appointment_confirmed'
  and entity_id = '00000000-0000-4000-8000-600000000002'), 2, 'the patient and the caregiver are told');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.confirm_appointment('00000000-0000-4000-8000-600000000005')$$, '42501', 'NOT_ALLOWED',
  'a patient cannot confirm');
select is(api.cancel_appointment('00000000-0000-4000-8000-600000000005'), 'cancelled',
  'the patient cancels the caregiver''s request');
select is((select count(*)::int from api.find_slots(p_practitioner_id => '00000000-0000-4000-8000-5e0000000001')
  where slot_id = current_setting('tap.s2')::uuid), 1, 'cancelling releases the slot');
select is((select count(*)::int from api.my_appointments()), 3, 'the patient sees their appointments');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from api.my_appointments('00000000-0000-4000-8000-5d0000000001')), 3,
  'the caregiver sees them too');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select * from api.my_appointments('00000000-0000-4000-8000-5d0000000001')$$, '42501', 'NOT_ALLOWED',
  'another patient does not');
select throws_ok($$select * from api.facility_schedule('00000000-0000-4000-8000-5b0000000001')$$, '42501',
  'NOT_ALLOWED', 'nor the facility schedule');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000032","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from api.facility_schedule('00000000-0000-4000-8000-5b0000000001',
  current_setting('tap.day')::date, 1)), 3, 'the facility admin sees times and statuses (no names)');
reset role;

-- ── Every 5 minutes: unanswered holds, places removed for safety, reminders ─────────────────────

-- Make the one remaining request's hold run out (the column is otherwise fixed).
alter table scheduling.appointment disable trigger b_guard_immutable;
update scheduling.appointment set hold_expires_at = now() - interval '1 minute'
where id = '00000000-0000-4000-8000-600000000005';
alter table scheduling.appointment enable trigger b_guard_immutable;
select set_config('request.jwt.claims', '', true);
select private.scheduling_sweep();
select is((select status from scheduling.appointment where id = '00000000-0000-4000-8000-600000000005'), 'cancelled',
  'already cancelled requests are left alone');

-- A new request whose hold has run out is cancelled as not answered.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.request_appointment('00000000-0000-4000-8000-600000000009', '00000000-0000-4000-8000-610000000009',
  current_setting('tap.s4')::uuid, '00000000-0000-4000-8000-5d0000000003', 5000) ->> 'status', 'requested',
  'the other patient requests a free slot');
reset role;
alter table scheduling.appointment disable trigger b_guard_immutable;
update scheduling.appointment set hold_expires_at = now() - interval '1 minute'
where id = '00000000-0000-4000-8000-600000000009';
alter table scheduling.appointment enable trigger b_guard_immutable;
select set_config('request.jwt.claims', '', true);
select private.scheduling_sweep();
select is((select row(status, reason_code)::text from scheduling.appointment
  where id = '00000000-0000-4000-8000-600000000009'), row('cancelled', 'not_answered')::text,
  'an unanswered request is cancelled when its hold ends');

-- The place is removed for safety: the confirmed in-person visit is cancelled and record access ends.
insert into provider.directory_removal (location_id, action, removed_at, reason, acted_by)
values ('00000000-0000-4000-8000-5b0000000002', 'remove', now(), 'TAP safety removal',
  '00000000-0000-4000-8000-5a0000000041');
select private.scheduling_sweep();
select is((select row(status, reason_code)::text from scheduling.appointment
  where id = '00000000-0000-4000-8000-600000000002'), row('cancelled', 'place_unavailable')::text,
  'a place removed for safety cancels its in-person visits');
select ok((select cr.valid_to <= greatest(cr.valid_from, now()) from scheduling.appointment as a
  join clinical.care_relationship as cr on cr.id = a.care_relationship_id
  where a.id = '00000000-0000-4000-8000-600000000002'), 'and ends the record access at once');
select ok(exists (select 1 from notification.outbox where template_code = 'appointment_cancelled'
  and entity_id = '00000000-0000-4000-8000-600000000002'
  and recipient_user_id = '00000000-0000-4000-8000-5a0000000032'), 'the facility is told');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-5a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from api.find_slots(p_practitioner_id => '00000000-0000-4000-8000-5e0000000001')), 0,
  'and no slot there is offered any more');
reset role;

select * from finish();
rollback;
