-- pgTAP: 0043_reschedule_follow_ups. Moving an appointment (PRD-ID-003) and planned follow-up (PRD-ID-005, 010).
--   users  …f1a00000000N  1 patient P · 2 caregiver of P (view only) · 3 other patient O · 4 clinician D ·
--          5 clinician E (same facility, does not treat P) · 6 caregiver of P (books, may not view) ·
--          7 facility admin · 9 platform admin
--   appointments …f1f000000N  slots 1–4 with D, slot 5 with E
begin;

create extension if not exists pgtap with schema extensions;

select plan(83);

insert into provider.profession (code, label_fr, label_en, approval_reference, approved_on)
values ('tap_move', 'TAP', 'TAP', 'TAP test only', current_date);
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on)
values ('tap_move', 'doctor', 'TAP test only', current_date);
create function private.tap_move_verify() returns trigger language plpgsql security definer set search_path = ''
as $f$ begin
  insert into provider.profession_verification (practitioner_id, profession_code, official_source, credential_ids, reviewer_id)
  values (new.id, 'tap_move', 'TAP test only', '{}', (select u.id from identity.user_account as u order by u.id limit 1));
  return null;
end $f$;
create trigger a_tap_move_verify after insert on provider.practitioner
  for each row execute function private.tap_move_verify();
select set_config('request.jwt.claims', '', true);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-f1a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.move.' || n || '@jorapha.test'
from unnest(array['1', '2', '3', '4', '5', '6', '7', '9']) as n;
insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date)
select ('00000000-0000-4000-8000-f1c00000000' || n)::uuid, ('00000000-0000-4000-8000-f1a00000000' || n)::uuid,
  'Move', 'Person ' || n, 'female', '1985-03-02'
from unnest(array['1', '2', '3', '4', '5', '6', '7']) as n;
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-f1b000000001', 'health_centre', 'TAP Move Centre', 'verified',
   '00000000-0000-4000-8000-f1a000000009', now(), 'active');
insert into provider.location (id, organization_id, name) values
  ('00000000-0000-4000-8000-f1b100000001', '00000000-0000-4000-8000-f1b000000001', 'TAP Move site');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-f1a000000009', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-f1a000000004', 'clinician', '00000000-0000-4000-8000-f1b000000001',
   '00000000-0000-4000-8000-f1a000000009'),
  ('00000000-0000-4000-8000-f1a000000005', 'clinician', '00000000-0000-4000-8000-f1b000000001',
   '00000000-0000-4000-8000-f1a000000009'),
  ('00000000-0000-4000-8000-f1a000000007', 'facility_admin', '00000000-0000-4000-8000-f1b000000001',
   '00000000-0000-4000-8000-f1a000000009');
insert into patient.patient (id, person_id) values
  ('00000000-0000-4000-8000-f1d000000001', '00000000-0000-4000-8000-f1c000000001'),
  ('00000000-0000-4000-8000-f1d000000003', '00000000-0000-4000-8000-f1c000000003');
insert into patient.related_person (patient_id, person_id, relationship, authority_scope, verification_status,
  verified_by, verified_at) values
  ('00000000-0000-4000-8000-f1d000000001', '00000000-0000-4000-8000-f1c000000002', 'spouse',
   array['view_record'], 'verified', '00000000-0000-4000-8000-f1a000000009', now()),
  ('00000000-0000-4000-8000-f1d000000001', '00000000-0000-4000-8000-f1c000000006', 'sibling',
   array['book_appointments'], 'verified', '00000000-0000-4000-8000-f1a000000009', now());
insert into patient.consent (patient_id, purpose, policy_text_version) values
  ('00000000-0000-4000-8000-f1d000000001', 'platform_care', 'v1');
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-f1e000000004', '00000000-0000-4000-8000-f1c000000004', 'Dr Move', 'active'),
  ('00000000-0000-4000-8000-f1e000000005', '00000000-0000-4000-8000-f1c000000005', 'Dr Elsewhere', 'active');
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, expires_on) values
  ('00000000-0000-4000-8000-f1e000000004', 'registration', 'TAP council', 'TAP-MOVE-4', 'verified', current_date + 365),
  ('00000000-0000-4000-8000-f1e000000005', 'registration', 'TAP council', 'TAP-MOVE-5', 'verified', current_date + 365);
insert into provider.practitioner_role (id, practitioner_id, organization_id, location_id, role_code) values
  ('00000000-0000-4000-8000-f1e100000004', '00000000-0000-4000-8000-f1e000000004',
   '00000000-0000-4000-8000-f1b000000001', '00000000-0000-4000-8000-f1b100000001', 'doctor'),
  ('00000000-0000-4000-8000-f1e100000005', '00000000-0000-4000-8000-f1e000000005',
   '00000000-0000-4000-8000-f1b000000001', '00000000-0000-4000-8000-f1b100000001', 'doctor');
insert into scheduling.availability_rule (id, practitioner_role_id, practitioner_id, organization_id, location_id,
  channel, weekday, start_time, end_time, slot_minutes, price_xaf, valid_from, status, decided_at, decided_by)
select ('00000000-0000-4000-8000-f1f10000000' || n)::uuid, ('00000000-0000-4000-8000-f1e10000000' || n)::uuid,
  ('00000000-0000-4000-8000-f1e00000000' || n)::uuid, '00000000-0000-4000-8000-f1b000000001',
  '00000000-0000-4000-8000-f1b100000001', 'in_person', 1, '08:00', '12:00', 30, 5000, current_date, 'approved',
  now(), '00000000-0000-4000-8000-f1a000000009'
from unnest(array['4', '5']) as n;
insert into scheduling.slot (id, rule_id, practitioner_id, starts_at, ends_at)
select ('00000000-0000-4000-8000-f1f20000000' || n)::uuid,
  ('00000000-0000-4000-8000-f1f10000000' || case when n = 5 then 5 else 4 end)::uuid,
  ('00000000-0000-4000-8000-f1e00000000' || case when n = 5 then 5 else 4 end)::uuid,
  date_trunc('hour', now()) + n * interval '1 day', date_trunc('hour', now()) + n * interval '1 day' + interval '30 minutes'
from generate_series(1, 5) as n;

-- ── Privileges and RLS ──────────────────────────────────────────────────────────────────────────
select ok((select bool_and(c.relrowsecurity and c.relforcerowsecurity) from pg_class as c
  where c.oid in ('scheduling.reschedule'::regclass, 'clinical.follow_up'::regclass)), 'both tables have forced RLS');
select is((select count(*)::int from information_schema.role_table_grants
  where (table_schema, table_name) in (('scheduling', 'reschedule'), ('clinical', 'follow_up'))
    and grantee in ('anon', 'authenticated')), 0, 'and no table grant to API roles');
select ok(not has_function_privilege('anon', 'api.reschedule_appointment(uuid, uuid, uuid, uuid, integer, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'api.my_reschedules(uuid)', 'execute')
  and not has_function_privilege('anon', 'api.reschedule_slots(uuid)', 'execute')
  and not has_function_privilege('anon', 'api.clinician_reschedules()', 'execute')
  and not has_function_privilege('anon', 'api.plan_follow_up(uuid, uuid, text, text, date, text, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'api.close_follow_up(uuid, text, date, text)', 'execute')
  and not has_function_privilege('anon', 'api.patient_follow_ups(uuid)', 'execute')
  and not has_function_privilege('anon', 'api.my_follow_ups(uuid)', 'execute')
  and not has_function_privilege('anon', 'api.correct_follow_up(uuid, uuid, date, text, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'api.facility_unassigned_follow_ups(uuid)', 'execute')
  and not has_function_privilege('anon', 'api.assign_follow_up(uuid, uuid)', 'execute')
  and not has_function_privilege('anon', 'api.follow_up_worklist(integer)', 'execute'),
  'anonymous visitors can call none of the functions');
select ok(not has_function_privilege('authenticated', 'private.follow_up_reminders()', 'execute')
  and not has_function_privilege('authenticated', 'private.close_replaced_appointment()', 'execute')
  and not has_function_privilege('authenticated', 'private.patient_side_users(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.can_close_follow_up(clinical.follow_up)', 'execute')
  and not has_function_privilege('authenticated', 'private.follow_up_json(clinical.follow_up)', 'execute'),
  'nor signed-in users the internal ones');

-- ── Moving an appointment ───────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.request_appointment('00000000-0000-4000-8000-f1f000000001', '00000000-0000-4000-8000-f1f900000001',
  '00000000-0000-4000-8000-f1f200000001', '00000000-0000-4000-8000-f1d000000001', 5000) ->> 'outcome', 'created',
  'P books a first visit');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.confirm_appointment('00000000-0000-4000-8000-f1f000000001'), 'confirmed', 'D confirms it');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.reschedule_appointment('00000000-0000-4000-8000-f1f000000001',
  '00000000-0000-4000-8000-f1f000000002', '00000000-0000-4000-8000-f1f900000002',
  '00000000-0000-4000-8000-f1f200000002', 5000)$$, '42501', 'NOT_ALLOWED', 'another patient cannot move it');
select throws_ok($$select * from api.my_reschedules('00000000-0000-4000-8000-f1d000000001')$$, '42501', 'NOT_ALLOWED',
  'nor see its moves');
select throws_ok($$select * from api.reschedule_slots('00000000-0000-4000-8000-f1f000000001')$$, '42501', 'NOT_ALLOWED',
  'nor the times it could move to');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.reschedule_appointment('00000000-0000-4000-8000-f1f000000001',
  '00000000-0000-4000-8000-f1f000000002', '00000000-0000-4000-8000-f1f900000002',
  '00000000-0000-4000-8000-f1f200000002', 5000)$$, '42501', 'NOT_ALLOWED',
  'a caregiver who may only view cannot move it');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select string_agg(right(slot_id::text, 1), ',' order by starts_at)
  from api.reschedule_slots('00000000-0000-4000-8000-f1f000000001')), '2,3,4',
  'P is offered only D''s free times at the same facility');
select throws_ok($$select api.reschedule_appointment('00000000-0000-4000-8000-f1f000000001',
  '00000000-0000-4000-8000-f1f000000005', '00000000-0000-4000-8000-f1f900000005',
  '00000000-0000-4000-8000-f1f200000005', 5000)$$, '22023', 'OTHER_CLINICIAN',
  'a move stays with the same clinician');
select is(api.reschedule_appointment('00000000-0000-4000-8000-f1f000000001',
  '00000000-0000-4000-8000-f1f000000002', '00000000-0000-4000-8000-f1f900000002',
  '00000000-0000-4000-8000-f1f200000002', 4000) ->> 'code', 'PRICE_CHANGED', 'the current price must be accepted');
select is(api.reschedule_appointment('00000000-0000-4000-8000-f1f000000001',
  '00000000-0000-4000-8000-f1f000000012', '00000000-0000-4000-8000-f1f900000012',
  '00000000-0000-4000-8000-f1f200000002', 5000) ->> 'outcome', 'created', 'P asks for another time');
select is(api.reschedule_appointment('00000000-0000-4000-8000-f1f000000001',
  '00000000-0000-4000-8000-f1f000000012', '00000000-0000-4000-8000-f1f900000012',
  '00000000-0000-4000-8000-f1f200000002', 5000) ->> 'outcome', 'created', 'a resend answers the same (OFF-004)');
select is(api.reschedule_appointment('00000000-0000-4000-8000-f1f000000001',
  '00000000-0000-4000-8000-f1f000000013', '00000000-0000-4000-8000-f1f900000013',
  '00000000-0000-4000-8000-f1f200000003', 5000) ->> 'code', 'ALREADY_ASKED', 'one request to move at a time');
select is((select count(*)::int from api.my_reschedules()
  where appointment_id = '00000000-0000-4000-8000-f1f000000012' and replaced_status = 'confirmed'), 1,
  'P sees what the new request would replace');
select throws_ok($$select api.reschedule_appointment('00000000-0000-4000-8000-f1f000000012',
  '00000000-0000-4000-8000-f1f000000018', '00000000-0000-4000-8000-f1f900000018',
  '00000000-0000-4000-8000-f1f200000003', 5000)$$, '22023', 'TOO_LATE_TO_MOVE', 'a request is not moved');
reset role;
select is((select count(*)::int from scheduling.reschedule), 1, 'one move is stored');
select is((select status from scheduling.appointment where id = '00000000-0000-4000-8000-f1f000000001'), 'confirmed',
  'the old visit stays valid while the clinician has not answered');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000004","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select * from api.clinician_reschedules()$$, '42501', 'NOT_ALLOWED',
  'the clinician side needs two-step sign-in');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from api.clinician_reschedules()), 0, 'another clinician sees no move of D');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select replaced_appointment_id from api.clinician_reschedules()),
  '00000000-0000-4000-8000-f1f000000001'::uuid, 'D sees which visit the request would replace');
select is(api.decline_appointment('00000000-0000-4000-8000-f1f000000012'), 'declined', 'D refuses the new time');
reset role;
select is((select status from scheduling.appointment where id = '00000000-0000-4000-8000-f1f000000001'), 'confirmed',
  'a refusal leaves the old visit as it was');
select is((select string_agg(distinct template_code, ',') from notification.outbox
  where entity_id = '00000000-0000-4000-8000-f1f000000012' and recipient_user_id = '00000000-0000-4000-8000-f1a000000001'),
  'appointment_move_refused', 'and the notice says it is kept');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000006","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.reschedule_appointment('00000000-0000-4000-8000-f1f000000001',
  '00000000-0000-4000-8000-f1f000000014', '00000000-0000-4000-8000-f1f900000014',
  '00000000-0000-4000-8000-f1f200000003', 5000) ->> 'outcome', 'created', 'a caregiver who books may ask for another time');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.confirm_appointment('00000000-0000-4000-8000-f1f000000014'), 'confirmed', 'D confirms that one');
reset role;
select is((select row(status, reason_code)::text from scheduling.appointment
  where id = '00000000-0000-4000-8000-f1f000000001'), row('cancelled', 'rescheduled')::text,
  'and the old visit ends in the same step');
select is((select count(*)::int from clinical.care_relationship
  where basis_ref_id = '00000000-0000-4000-8000-f1f000000001' and status = 'active' and valid_to > now()
    and valid_to > valid_from), 0, 'with the record access it had opened');
select is((select string_agg(distinct template_code, ',') from notification.outbox
  where entity_id = '00000000-0000-4000-8000-f1f000000014' and recipient_user_id = '00000000-0000-4000-8000-f1a000000001'),
  'appointment_moved', 'the patient is told the time changed');
select ok(exists (select 1 from audit.audit_event where reason = 'rescheduled'
  and entity_id = '00000000-0000-4000-8000-f1f000000001'), 'and an audit event');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.reschedule_appointment('00000000-0000-4000-8000-f1f000000001',
  '00000000-0000-4000-8000-f1f000000015', '00000000-0000-4000-8000-f1f900000015',
  '00000000-0000-4000-8000-f1f200000004', 5000)$$, '22023', 'TOO_LATE_TO_MOVE', 'a closed visit cannot be moved');
reset role;

-- Paid ahead: not moved here (the refund goes through a cancellation).
select set_config('request.jwt.claims', '', true);
insert into billing.price_quote (id, appointment_id, patient_id, organization_id, provider, service_xaf,
  platform_fee_xaf, provider_fee_xaf, total_xaf, price_source, price_updated_at, fee_source, expires_at, quoted_by)
values ('00000000-0000-4000-8000-f1f800000001', '00000000-0000-4000-8000-f1f000000014',
  '00000000-0000-4000-8000-f1d000000001', '00000000-0000-4000-8000-f1b000000001', 'tap', 5000, 0, 0, 5000, 'tap',
  now(), 'tap', now() + interval '1 hour', '00000000-0000-4000-8000-f1a000000001');
insert into billing.invoice (number, quote_id, appointment_id, patient_id, organization_id, service_xaf,
  platform_fee_xaf, provider_fee_xaf, total_xaf, status, paid_at)
values ('TAP-MOVE-1', '00000000-0000-4000-8000-f1f800000001', '00000000-0000-4000-8000-f1f000000014',
  '00000000-0000-4000-8000-f1d000000001', '00000000-0000-4000-8000-f1b000000001', 5000, 0, 0, 5000, 'paid', now());
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.reschedule_appointment('00000000-0000-4000-8000-f1f000000014',
  '00000000-0000-4000-8000-f1f000000016', '00000000-0000-4000-8000-f1f900000016',
  '00000000-0000-4000-8000-f1f200000004', 5000) ->> 'code', 'PAID', 'a visit paid ahead is not moved');
reset role;

-- ── Planned follow-up ───────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '', true);
insert into clinical.care_relationship (patient_id, practitioner_role_id, basis, valid_to) values
  ('00000000-0000-4000-8000-f1d000000001', '00000000-0000-4000-8000-f1e100000004', 'referral', now() + interval '1 day');
insert into clinical.encounter (id, patient_id, practitioner_role_id, organization_id) values
  ('00000000-0000-4000-8000-f1f300000001', '00000000-0000-4000-8000-f1d000000001',
   '00000000-0000-4000-8000-f1e100000004', '00000000-0000-4000-8000-f1b000000001');
select set_config('tap.today', ((now() at time zone 'Africa/Douala')::date)::text, true);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.plan_follow_up('00000000-0000-4000-8000-f1f400000001',
  '00000000-0000-4000-8000-f1f300000001', 'antenatal', 'Second visit', current_setting('tap.today')::date + 2)$$,
  '22023', 'IDENTITY_NOT_CONFIRMED', 'no plan before the patient''s identity is confirmed');
select lives_ok($$select api.confirm_patient_identity('00000000-0000-4000-8000-f1f300000001', 'photo_id')$$,
  'D confirms the identity');
select is(api.plan_follow_up('00000000-0000-4000-8000-f1f400000001', '00000000-0000-4000-8000-f1f300000001',
  'antenatal', 'Second visit', current_setting('tap.today')::date + 2, 'Bring the card') ->> 'id',
  '00000000-0000-4000-8000-f1f400000001', 'D plans a visit');
select is(api.plan_follow_up('00000000-0000-4000-8000-f1f400000001', '00000000-0000-4000-8000-f1f300000001',
  'antenatal', 'Second visit', current_setting('tap.today')::date + 2, 'Bring the card') ->> 'replayed', 'true',
  'a resend is the same entry (OFF-004)');
select throws_ok($$select api.plan_follow_up('00000000-0000-4000-8000-f1f400000001',
  '00000000-0000-4000-8000-f1f300000001', 'antenatal', 'Something else', current_setting('tap.today')::date + 2)$$,
  '23505', 'ID_EXISTS', 'the same id with other content is refused');
select throws_ok($$select api.plan_follow_up('00000000-0000-4000-8000-f1f400000009',
  '00000000-0000-4000-8000-f1f300000001', 'antenatal', 'Too early', current_setting('tap.today')::date)$$,
  '22023', 'DATE_INVALID', 'the day must be in the future');
select throws_ok($$select api.plan_follow_up('00000000-0000-4000-8000-f1f400000009',
  '00000000-0000-4000-8000-f1f300000001', 'other', 'Unknown', current_setting('tap.today')::date + 3)$$,
  '22023', 'INVALID', 'and the programme a known one');
select lives_ok($$select api.plan_follow_up('00000000-0000-4000-8000-f1f400000002',
  '00000000-0000-4000-8000-f1f300000001', 'general', 'Later visit', current_setting('tap.today')::date + 40)$$,
  'D plans a later one too');
select is(jsonb_array_length(api.follow_up_worklist() -> 'follow_ups'), 1, 'the worklist shows what is due soon');
select is(jsonb_array_length(api.patient_follow_ups('00000000-0000-4000-8000-f1d000000001') -> 'follow_ups'), 2,
  'the consultation shows the whole plan');
select throws_ok($$select * from clinical.follow_up$$, '42501', null, 'no direct table access');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.plan_follow_up('00000000-0000-4000-8000-f1f400000008',
  '00000000-0000-4000-8000-f1f300000001', 'general', 'Not mine', current_setting('tap.today')::date + 3)$$,
  '42501', 'NOT_ALLOWED', 'another clinician cannot plan in D''s consultation');
select is(api.patient_follow_ups('00000000-0000-4000-8000-f1d000000001') ->> 'error', 'not_allowed',
  'nor read the plan');
select is(jsonb_array_length(api.follow_up_worklist() -> 'follow_ups'), 0, 'nor see it in their worklist');
select throws_ok($$select api.close_follow_up('00000000-0000-4000-8000-f1f400000002', 'cancelled', null, 'Not needed')$$,
  '42501', 'NOT_ALLOWED', 'nor close it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.my_follow_ups('00000000-0000-4000-8000-f1d000000001') ->> 'error', 'not_allowed',
  'another patient cannot read it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(jsonb_array_length(api.my_follow_ups('00000000-0000-4000-8000-f1d000000001') -> 'follow_ups'), 2,
  'a caregiver who may view the record can');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.my_follow_ups() -> 'follow_ups' -> 0 ->> 'title', 'Second visit', 'the patient sees the next visit first');
select throws_ok($$select api.close_follow_up('00000000-0000-4000-8000-f1f400000001', 'done', current_setting('tap.today')::date)$$,
  '42501', 'NOT_ALLOWED', 'but cannot close it');
reset role;

-- ── Reminders ───────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '', true);
select private.follow_up_reminders();
select private.follow_up_reminders();
select is((select count(*)::int from notification.outbox where template_code = 'follow_up_due'
  and recipient_user_id = '00000000-0000-4000-8000-f1a000000001'), 1, 'one reminder for the visit that is near, only once');

-- ── Closing ─────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.close_follow_up('00000000-0000-4000-8000-f1f400000002', 'cancelled')$$, '22023',
  'REASON_REQUIRED', 'a cancellation needs a reason');
select is(api.close_follow_up('00000000-0000-4000-8000-f1f400000002', 'cancelled', null, 'No longer needed'),
  'cancelled', 'D cancels the later visit with a reason');
select throws_ok($$select api.close_follow_up('00000000-0000-4000-8000-f1f400000002', 'done', current_setting('tap.today')::date)$$,
  '22023', 'ALREADY_CLOSED', 'a closed entry is final (RULE-04)');
select is(api.close_follow_up('00000000-0000-4000-8000-f1f400000001', 'done', current_setting('tap.today')::date),
  'done', 'D records the first visit as done');
select is(api.close_follow_up('00000000-0000-4000-8000-f1f400000001', 'done', current_setting('tap.today')::date),
  'done', 'the same tap twice is one closure');
select throws_ok($$select api.close_follow_up('00000000-0000-4000-8000-f1f400000001', 'done',
  current_setting('tap.today')::date, 'Another note')$$, '22023', 'ALREADY_CLOSED', 'other details are not dropped in silence');
select is(jsonb_array_length(api.follow_up_worklist() -> 'closed'), 2, 'what D closed this week stays in view');
select throws_ok($$select api.correct_follow_up('00000000-0000-4000-8000-f1f400000011',
  '00000000-0000-4000-8000-f1f400000001', current_setting('tap.today')::date + 2, 'no')$$, '22023', 'REASON_REQUIRED',
  'a correction needs a reason');
select is(api.correct_follow_up('00000000-0000-4000-8000-f1f400000011', '00000000-0000-4000-8000-f1f400000001',
  current_setting('tap.today')::date + 2, 'Wrong patient') ->> 'id', '00000000-0000-4000-8000-f1f400000011',
  'a wrong closure is corrected by a linked entry');
select is(api.correct_follow_up('00000000-0000-4000-8000-f1f400000011', '00000000-0000-4000-8000-f1f400000001',
  current_setting('tap.today')::date + 2, 'Wrong patient') ->> 'replayed', 'true', 'a resend is the same correction');
select throws_ok($$select api.correct_follow_up('00000000-0000-4000-8000-f1f400000012',
  '00000000-0000-4000-8000-f1f400000001', current_setting('tap.today')::date + 2, 'Second try')$$, '22023',
  'ALREADY_CORRECTED', 'and there is only one');
reset role;

select is((select row(status, done_on is not null)::text from clinical.follow_up
  where id = '00000000-0000-4000-8000-f1f400000001'), row('done', true)::text, 'the original is unchanged (RULE-04)');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.correct_follow_up('00000000-0000-4000-8000-f1f400000013',
  '00000000-0000-4000-8000-f1f400000002', current_setting('tap.today')::date + 2, 'Not my patient')$$, '42501', 'NOT_ALLOWED',
  'another clinician cannot correct it');
reset role;

-- Two-step sign-in, and a caregiver who may not view the record.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000004","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.plan_follow_up('00000000-0000-4000-8000-f1f400000019',
  '00000000-0000-4000-8000-f1f300000001', 'general', 'No MFA', current_setting('tap.today')::date + 3)$$, '42501',
  'NOT_ALLOWED', 'no plan without two-step sign-in');
select throws_ok($$select api.close_follow_up('00000000-0000-4000-8000-f1f400000011', 'cancelled', null, 'No longer')$$,
  '42501', 'NOT_ALLOWED', 'no closure either');
select is(api.patient_follow_ups('00000000-0000-4000-8000-f1d000000001') ->> 'error', 'not_allowed', 'nor reading');
select throws_ok($$select api.follow_up_worklist()$$, '42501', 'NOT_ALLOWED', 'nor the worklist');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000006","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.my_follow_ups('00000000-0000-4000-8000-f1d000000001') ->> 'error', 'not_allowed',
  'a caregiver who may not view the record cannot read the plan');
reset role;

-- A visit a week late reaches the patient side and the clinician, once.
select set_config('request.jwt.claims', '', true);
insert into clinical.follow_up (id, patient_id, encounter_id, practitioner_role_id, assigned_role_id, organization_id,
  programme, title, due_on)
values ('00000000-0000-4000-8000-f1f400000003', '00000000-0000-4000-8000-f1d000000001',
  '00000000-0000-4000-8000-f1f300000001', '00000000-0000-4000-8000-f1e100000004',
  '00000000-0000-4000-8000-f1e100000004', '00000000-0000-4000-8000-f1b000000001', 'child', 'Late visit', current_setting('tap.today')::date - 8);
select private.follow_up_reminders();
select private.follow_up_reminders();
select is((select string_agg(template_code || ':' || right(recipient_user_id::text, 1), ',' order by template_code)
  from notification.outbox where entity_id = '00000000-0000-4000-8000-f1f400000003'
    and recipient_user_id in ('00000000-0000-4000-8000-f1a000000001', '00000000-0000-4000-8000-f1a000000004')),
  'follow_up_missed:1,follow_up_overdue:4', 'a late visit is told once to the patient and to the clinician');

-- ── The clinician leaves: the facility gives the visits to a colleague ───────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000007","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(jsonb_array_length(api.facility_unassigned_follow_ups('00000000-0000-4000-8000-f1b000000001') -> 'follow_ups'), 0,
  'nothing to hand over while D works there');
select throws_ok($$select api.assign_follow_up('00000000-0000-4000-8000-f1f400000003', '00000000-0000-4000-8000-f1e100000005')$$,
  '22023', 'ALREADY_ASSIGNED', 'an admin cannot take a visit away from D');
reset role;
select set_config('request.jwt.claims', '', true);
update identity.membership set status = 'suspended' where user_account_id = '00000000-0000-4000-8000-f1a000000004';
select private.follow_up_reminders();
select is((select count(*)::int from notification.outbox where template_code = 'follow_up_unassigned'
  and recipient_user_id = '00000000-0000-4000-8000-f1a000000007'), 1, 'the admin is told once, not once per visit');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.facility_unassigned_follow_ups('00000000-0000-4000-8000-f1b000000001')$$, '42501', null,
  'a clinician cannot open the hand-over list');
select throws_ok($$select api.assign_follow_up('00000000-0000-4000-8000-f1f400000003', '00000000-0000-4000-8000-f1e100000005')$$,
  '42501', null, 'nor take the visit themselves');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000007","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select ok((select bool_and(not r ? 'title' and not r ? 'programme') and count(*) = 2 from jsonb_array_elements(
  api.facility_unassigned_follow_ups('00000000-0000-4000-8000-f1b000000001') -> 'follow_ups') as r),
  'the admin sees the two visits, not what they are for');
select is(api.assign_follow_up('00000000-0000-4000-8000-f1f400000003', '00000000-0000-4000-8000-f1e100000005'),
  'assigned', 'and gives one to E');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.follow_up_worklist() -> 'follow_ups' -> 0 ->> 'id', '00000000-0000-4000-8000-f1f400000003',
  'E now sees it');
reset role;

-- The patient stops sharing: no name any more, but never "nothing is late".
select set_config('request.jwt.claims', '', true);
update patient.consent set status = 'superseded'
where patient_id = '00000000-0000-4000-8000-f1d000000001';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select row(jsonb_array_length(w -> 'follow_ups'), w ->> 'hidden')::text from api.follow_up_worklist() as w),
  row(0, '1')::text, 'the list counts the hidden visit without a name');
select throws_ok($$select api.close_follow_up('00000000-0000-4000-8000-f1f400000003', 'cancelled', null, 'Not shared')$$,
  '42501', 'NOT_ALLOWED', 'and E can no longer act on it');
reset role;

select * from finish();
rollback;
