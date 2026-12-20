-- pgTAP: 0030_prescriptions_referrals (playbook Step 3.4). Prescriptions with the allergy check and the public
-- verification, and the referral state machine by role, with history, notices, the 48-hour alert and expiry.
--   users  …8a00000000NN  01 patient P · 02 caregiver of P · 03 other patient O · 04 patient Q (consent for A only) ·
--          31 clinician D (facility A, treats P and Q) · 32 clinician E (A, no relationship) · 33 clinician R (B) ·
--          34 facility admin F (B) · 35 facility admin G (A) · 41 platform admin
begin;

create extension if not exists pgtap with schema extensions;

select plan(132);

-- Roles need an approved profession (0021). This one exists only inside this test.
insert into provider.profession (code, label_fr, label_en, approval_reference, approved_on)
values ('tap_rx', 'TAP', 'TAP', 'TAP test only', current_date);
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on)
select 'tap_rx', r, 'TAP test only', current_date from unnest(array['doctor', 'nurse']) as r;
create function private.tap_rx_verify() returns trigger language plpgsql security definer set search_path = ''
as $f$ begin
  insert into provider.profession_verification (practitioner_id, profession_code, official_source, credential_ids, reviewer_id)
  values (new.id, 'tap_rx', 'TAP test only', '{}', (select u.id from identity.user_account as u order by u.id limit 1));
  return null;
end $f$;
create trigger a_tap_rx_verify after insert on provider.practitioner
  for each row execute function private.tap_rx_verify();
select set_config('request.jwt.claims', '', true);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-8a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.rx.' || n || '@jorapha.test'
from unnest(array['01', '02', '03', '04', '31', '32', '33', '34', '35', '41']) as n;

insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-8b0000000001', 'health_centre', 'TAP Rx Centre A', 'verified',
   '00000000-0000-4000-8000-8a0000000041', now(), 'active'),
  ('00000000-0000-4000-8000-8b0000000002', 'hospital', 'TAP Rx Hospital B', 'verified',
   '00000000-0000-4000-8000-8a0000000041', now(), 'active'),
  ('00000000-0000-4000-8000-8b0000000003', 'clinic', 'TAP Rx Unverified C', 'submitted', null, null, 'active');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-8a0000000041', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-8a0000000031', 'clinician', '00000000-0000-4000-8000-8b0000000001', '00000000-0000-4000-8000-8a0000000041'),
  ('00000000-0000-4000-8000-8a0000000032', 'clinician', '00000000-0000-4000-8000-8b0000000001', '00000000-0000-4000-8000-8a0000000041'),
  ('00000000-0000-4000-8000-8a0000000033', 'clinician', '00000000-0000-4000-8000-8b0000000002', '00000000-0000-4000-8000-8a0000000041'),
  ('00000000-0000-4000-8000-8a0000000034', 'facility_admin', '00000000-0000-4000-8000-8b0000000002', '00000000-0000-4000-8000-8a0000000041'),
  ('00000000-0000-4000-8000-8a0000000035', 'facility_admin', '00000000-0000-4000-8000-8b0000000001', '00000000-0000-4000-8000-8a0000000041');
insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date)
select ('00000000-0000-4000-8000-8c00000000' || n)::uuid, ('00000000-0000-4000-8000-8a00000000' || n)::uuid,
  'Rx', 'Person ' || n, 'female', '1985-03-02'
from unnest(array['01', '02', '03', '04', '31', '32', '33']) as n;
insert into patient.patient (id, person_id) values
  ('00000000-0000-4000-8000-8d0000000001', '00000000-0000-4000-8000-8c0000000001'),
  ('00000000-0000-4000-8000-8d0000000003', '00000000-0000-4000-8000-8c0000000003'),
  ('00000000-0000-4000-8000-8d0000000004', '00000000-0000-4000-8000-8c0000000004');
insert into patient.related_person (patient_id, person_id, relationship, authority_scope, verification_status,
  verified_by, verified_at) values
  ('00000000-0000-4000-8000-8d0000000001', '00000000-0000-4000-8000-8c0000000002', 'spouse',
   array['view_record', 'receive_notifications'], 'verified', '00000000-0000-4000-8000-8a0000000041', now());
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-8e0000000001', '00000000-0000-4000-8000-8c0000000031', 'Dr Dee Rx', 'active'),
  ('00000000-0000-4000-8000-8e0000000003', '00000000-0000-4000-8000-8c0000000032', 'Dr Eee Rx', 'active'),
  ('00000000-0000-4000-8000-8e0000000005', '00000000-0000-4000-8000-8c0000000033', 'Dr Arr Rx', 'active');
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, expires_on)
select ('00000000-0000-4000-8000-8e00000000' || n)::uuid, 'registration', 'TAP council', 'TAP-RX-' || n, 'verified',
  current_date + 365
from unnest(array['01', '03', '05']) as n;
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code) values
  ('00000000-0000-4000-8000-8e0000000002', '00000000-0000-4000-8000-8e0000000001', '00000000-0000-4000-8000-8b0000000001', 'doctor'),
  ('00000000-0000-4000-8000-8e0000000004', '00000000-0000-4000-8000-8e0000000003', '00000000-0000-4000-8000-8b0000000001', 'doctor'),
  ('00000000-0000-4000-8000-8e0000000006', '00000000-0000-4000-8000-8e0000000005', '00000000-0000-4000-8000-8b0000000002', 'doctor');
insert into patient.consent (patient_id, purpose, policy_text_version) values
  ('00000000-0000-4000-8000-8d0000000001', 'platform_care', 'v1');
insert into patient.consent (patient_id, purpose, policy_text_version, recipient_organization_id) values
  ('00000000-0000-4000-8000-8d0000000004', 'platform_care', 'v1', '00000000-0000-4000-8000-8b0000000001');
insert into clinical.care_relationship (patient_id, practitioner_role_id, basis, valid_to) values
  ('00000000-0000-4000-8000-8d0000000001', '00000000-0000-4000-8000-8e0000000002', 'appointment', now() + interval '1 day'),
  ('00000000-0000-4000-8000-8d0000000004', '00000000-0000-4000-8000-8e0000000002', 'appointment', now() + interval '1 day');
insert into clinical.encounter (id, patient_id, practitioner_role_id, organization_id) values
  ('00000000-0000-4000-8000-8f0000000001', '00000000-0000-4000-8000-8d0000000001',
   '00000000-0000-4000-8000-8e0000000002', '00000000-0000-4000-8000-8b0000000001'),
  ('00000000-0000-4000-8000-8f0000000002', '00000000-0000-4000-8000-8d0000000004',
   '00000000-0000-4000-8000-8e0000000002', '00000000-0000-4000-8000-8b0000000001');

-- ── Prescriptions (clinician D, MFA) ─────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.confirm_patient_identity('00000000-0000-4000-8000-8f0000000001', 'photo_id')$$,
  'the clinician confirms the patient''s identity');
select lives_ok($$select api.record_clinical_entry('allergy', '00000000-0000-4000-8000-800000000001',
  '00000000-0000-4000-8000-8f0000000001', '{"code":"penicillins","criticality":"high","verification_status":"confirmed"}')$$,
  'a penicillin allergy is on record');
select is((select allergen_code from api.prescription_allergy_check('00000000-0000-4000-8000-8f0000000001',
  'amoxicillin-500-cap')), 'penicillins', 'amoxicillin is flagged against the penicillin allergy');
select is((select count(*)::int from api.prescription_allergy_check('00000000-0000-4000-8000-8f0000000001',
  'paracetamol-500-tab')), 0, 'paracetamol is not');
select throws_ok($$select api.prescribe('00000000-0000-4000-8000-800000000010', '00000000-0000-4000-8000-8f0000000001',
  '{"code":"amoxicillin-500-cap","dose":"500 mg","route":"oral","frequency":"3 times a day","duration_days":7,
    "quantity":21,"quantity_unit":"capsules"}')$$, '22023', 'ALLERGY_CONFLICT',
  'prescribing against a recorded allergy is stopped');
select throws_ok($$select api.prescribe('00000000-0000-4000-8000-800000000010', '00000000-0000-4000-8000-8f0000000001',
  '{"code":"amoxicillin-500-cap","dose":"500 mg","route":"oral","frequency":"3 times a day","duration_days":7,
    "quantity":21,"quantity_unit":"capsules"}', 'no')$$, '22023', 'ALLERGY_CONFLICT',
  'an override needs a real reason');
select throws_ok($$select api.prescribe('00000000-0000-4000-8000-800000000010', '00000000-0000-4000-8000-8f0000000001',
  '{"code":"amoxicillin-500-cap","dose":"500 mg","route":"oral","frequency":"3 times a day","duration_days":7,
    "quantity":21,"quantity_unit":"capsules"}', 'Tolerated amoxicillin in 2025, reaction was a mild rash')$$,
  '22023', 'ALLERGY_CONFLICT', 'a reason alone does not override: the allergies shown must be acknowledged');
select ok((api.prescribe('00000000-0000-4000-8000-800000000010', '00000000-0000-4000-8000-8f0000000001',
  '{"code":"amoxicillin-500-cap","dose":"500 mg","route":"oral","frequency":"3 times a day","duration_days":7,
    "quantity":21,"quantity_unit":"capsules"}', 'Tolerated amoxicillin in 2025, reaction was a mild rash',
  array['penicillins'])
  ->> 'verification_code') ~ '^[A-Z2-9]{12}$', 'with a reason the prescription is made, with a verification code');
select is((select allergy_override_reason from clinical.medication_request
  where id = '00000000-0000-4000-8000-800000000010'), 'Tolerated amoxicillin in 2025, reaction was a mild rash',
  'and the override reason is kept');
select lives_ok($$select api.prescribe('00000000-0000-4000-8000-800000000011', '00000000-0000-4000-8000-8f0000000001',
  '{"code":"paracetamol-500-tab","dose":"1 g","route":"oral","frequency":"every 6 hours if needed",
    "duration_days":3,"quantity":12,"quantity_unit":"tablets","instructions":"Take with water"}')$$,
  'a second prescription');
select is(api.prescribe('00000000-0000-4000-8000-800000000011', '00000000-0000-4000-8000-8f0000000001',
  '{"code":"paracetamol-500-tab","dose":"1 g","route":"oral","frequency":"every 6 hours if needed",
    "duration_days":3,"quantity":12,"quantity_unit":"tablets"}') ->> 'verification_code',
  (select verification_code from clinical.medication_request where id = '00000000-0000-4000-8000-800000000011'),
  'sending the same id again returns the same prescription (OFF-004)');
select is((select count(*)::int from clinical.medication_request), 2, 'and creates no second row');
-- Safety case 4.2: a clinician suspended after the encounter opened can no longer prescribe in it.
reset role;
savepoint suspended_prescriber;
update provider.practitioner set status = 'suspended' where id = '00000000-0000-4000-8000-8e0000000001';
set local role authenticated;
select throws_ok($$select api.prescribe('00000000-0000-4000-8000-800000000017', '00000000-0000-4000-8000-8f0000000001',
  '{"code":"paracetamol-500-tab","dose":"1 g","route":"oral","frequency":"every 6 hours if needed",
    "duration_days":3,"quantity":12,"quantity_unit":"tablets"}')$$, '42501', 'ROLE_NOT_BOOKABLE',
  'a clinician suspended after the encounter opened cannot prescribe in it');
reset role;
rollback to savepoint suspended_prescriber;
set local role authenticated;
select throws_ok($$select api.prescribe('00000000-0000-4000-8000-800000000012', '00000000-0000-4000-8000-8f0000000001',
  '{"code":"paracetamol-500-tab","dose":"1 g","route":"by magic","frequency":"once","duration_days":1,
    "quantity":1,"quantity_unit":"tablet"}')$$, '22023', 'INVALID', 'an unknown route is refused');
select throws_ok($$select api.prescribe('00000000-0000-4000-8000-800000000013', '00000000-0000-4000-8000-8f0000000001',
  '{"code":"B54","dose":"1","route":"oral","frequency":"once","duration_days":1,"quantity":1,"quantity_unit":"x"}')$$,
  '22023', 'CODE_INVALID', 'only medicines from the essential-medicines list');
select lives_ok($$select api.record_clinical_entry('allergy', '00000000-0000-4000-8000-800000000002',
  '00000000-0000-4000-8000-8f0000000001', '{"code_system":"jorapha-eml","code":"ibuprofen-400-tab","criticality":"high","verification_status":"confirmed"}')$$,
  'an allergy recorded against a medicine (ibuprofen tablets)');
select is((select array_agg(allergen_code) from api.prescription_allergy_check('00000000-0000-4000-8000-8f0000000001',
  'ibuprofen-400-tab')), array['ibuprofen-400-tab'], 'prescribing that same medicine is flagged');
select throws_ok($$select api.prescribe('00000000-0000-4000-8000-800000000016', '00000000-0000-4000-8000-8f0000000001',
  '{"code":"ibuprofen-400-tab","dose":"400 mg","route":"oral","frequency":"3 times a day","duration_days":3,
    "quantity":9,"quantity_unit":"tablets"}')$$, '22023', 'ALLERGY_CONFLICT',
  'and stopped without an override reason');
select lives_ok($$select api.record_clinical_entry('allergy', '00000000-0000-4000-8000-800000000003',
  '00000000-0000-4000-8000-8f0000000001', '{"code_system":"jorapha-eml","code":"amoxicillin-500-cap","criticality":"high"}')$$,
  'an allergy recorded against amoxicillin capsules');
select ok('amoxicillin-500-cap' = any (select allergen_code from api.prescription_allergy_check(
  '00000000-0000-4000-8000-8f0000000001', 'amoxicillin-250-susp')),
  'a medicine with the same first ingredient (amoxicillin suspension) is flagged too');
select ok('amoxicillin-500-cap' = any (select allergen_code from api.prescription_allergy_check(
  '00000000-0000-4000-8000-8f0000000001', 'ceftriaxone-1g-inj')),
  'and so is a medicine of the same allergen class (amoxicillin -> penicillins -> ceftriaxone)');
reset role;

select throws_ok($$update clinical.medication_request set dose = '2 g' where id = '00000000-0000-4000-8000-800000000011'$$,
  '42501', null, 'a prescription is never edited, even by the table owner');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000032","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.prescribe('00000000-0000-4000-8000-800000000014', '00000000-0000-4000-8000-8f0000000001',
  '{"code":"paracetamol-500-tab","dose":"1 g","route":"oral","frequency":"once","duration_days":1,"quantity":1,
    "quantity_unit":"tablet"}')$$, '42501', 'NOT_ALLOWED', 'another clinician cannot prescribe in this encounter');
select is((select count(*)::int from clinical.medication_request), 0, 'nor read the prescriptions');
select is(api.patient_prescriptions('00000000-0000-4000-8000-8d0000000001'), '{"error":"not_allowed"}'::jsonb,
  'nor list them');
select throws_ok($$select api.cancel_prescription('00000000-0000-4000-8000-800000000011', 'Not my prescription')$$,
  '42501', 'NOT_ALLOWED', 'nor cancel one');
select throws_ok($$select * from api.prescription_allergy_check('00000000-0000-4000-8000-8f0000000001',
  'paracetamol-500-tab')$$, '42501', null, 'nor run the allergy check on this patient');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.prescribe('00000000-0000-4000-8000-800000000015', '00000000-0000-4000-8000-8f0000000001',
  '{"code":"paracetamol-500-tab","dose":"1 g","route":"oral","frequency":"once","duration_days":1,"quantity":1,
    "quantity_unit":"tablet"}')$$, '42501', 'NOT_ALLOWED', 'a patient cannot prescribe');
select is((select count(*)::int from clinical.medication_request), 2, 'the patient reads their prescriptions');
select is(jsonb_array_length(api.patient_prescriptions('00000000-0000-4000-8000-8d0000000001')), 2,
  'and lists them');
select is(api.prescription_for_print('00000000-0000-4000-8000-800000000011') ->> 'prescriber', 'Dr Dee Rx',
  'and can print one');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from clinical.medication_request), 0, 'another patient reads none');
select is(api.prescription_for_print('00000000-0000-4000-8000-800000000011'), '{"error":"not_allowed"}'::jsonb,
  'and cannot print one');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from clinical.medication_request), 2, 'a caregiver with view_record reads them');
select ok((select count(*) from content.allergen_medicine) > 0, 'signed-in users read the allergen list');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000031","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from clinical.medication_request), 0,
  'the prescriber without two-step sign-in reads none');
reset role;
set local role anon;
select throws_ok($$select count(*) from content.allergen_medicine$$, '42501', null,
  'anonymous visitors cannot read the allergen list');
select is(api.verify_prescription('ABCDEFGHJKMN'), '{"found": false}'::jsonb, 'a well-formed unknown code finds nothing');
reset role;

-- ── Public verification (QR code) ────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '', true);
set local role anon;
select is((select array_agg(k order by k) from jsonb_object_keys(api.verify_prescription(null)) as k), array['found'],
  'a missing code says only "not found"');
reset role;
select set_config('tap.code', (select verification_code from clinical.medication_request
  where id = '00000000-0000-4000-8000-800000000011'), true);
set local role anon;
select is(api.verify_prescription(current_setting('tap.code')) - 'issued_on',
  '{"found": true, "valid": true, "status": "active", "prescriber": "Dr Dee Rx", "quantity": 12,
    "quantity_unit": "tablets", "medicine": {"display_en": "Paracetamol 500 mg tablet",
    "display_fr": "Paracétamol 500 mg, comprimé"}}'::jsonb,
  'anyone can check a code: validity, prescriber, medicine and quantity');
select is((select array_agg(k order by k) from jsonb_object_keys(api.verify_prescription(current_setting('tap.code'))) as k),
  array['found', 'issued_on', 'medicine', 'prescriber', 'quantity', 'quantity_unit', 'status', 'valid'],
  'and nothing about the patient');
select is(api.verify_prescription('not a code!'), '{"found": false}'::jsonb, 'a malformed code finds nothing');
select throws_ok($$select count(*) from clinical.medication_request$$, '42501', null,
  'anonymous visitors cannot read prescriptions');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.cancel_prescription('00000000-0000-4000-8000-800000000011', '')$$, '22023',
  'REASON_REQUIRED', 'cancelling needs a reason');
select lives_ok($$select api.cancel_prescription('00000000-0000-4000-8000-800000000011', 'Fever settled, not needed')$$,
  'the prescriber cancels it');
select lives_ok($$select api.cancel_prescription('00000000-0000-4000-8000-800000000011', 'Fever settled, not needed')$$,
  'sending it again is a receipt');
reset role;
set local role anon;
select is(api.verify_prescription(current_setting('tap.code')) ->> 'status', 'cancelled',
  'the public check shows it is cancelled');
select is((api.verify_prescription(current_setting('tap.code')) ->> 'valid')::boolean, false, 'and no longer valid');
reset role;
alter table clinical.medication_request disable trigger a_stamp_row;
alter table clinical.medication_request disable trigger b_guard_immutable;
update clinical.medication_request set created_at = now() - interval '91 days'
  where id = '00000000-0000-4000-8000-800000000010';
alter table clinical.medication_request enable trigger b_guard_immutable;
alter table clinical.medication_request enable trigger a_stamp_row;
select set_config('tap.code', (select verification_code from clinical.medication_request
  where id = '00000000-0000-4000-8000-800000000010'), true);
set local role anon;
select is(api.verify_prescription(current_setting('tap.code')) - 'issued_on' - 'prescriber' - 'medicine' - 'quantity'
  - 'quantity_unit',
  '{"found": true, "valid": false, "status": "expired"}'::jsonb, 'after 90 days a prescription shows as expired');
reset role;

-- ── Referrals ────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.create_referral('00000000-0000-4000-8000-800000000020', '00000000-0000-4000-8000-8f0000000001',
  '00000000-0000-4000-8000-8b0000000003', 'urgent', 'Needs surgery review', 'Suspected appendicitis')$$, '22023',
  'DESTINATION_INVALID', 'only verified facilities receive referrals');
select is(api.create_referral('00000000-0000-4000-8000-800000000020', '00000000-0000-4000-8000-8f0000000001',
  '00000000-0000-4000-8000-8b0000000002', 'urgent', 'Needs surgery review', 'RLQ pain 2 days, fever 38.5',
  'Go to Hospital B emergency today'), 'sent', 'the clinician sends a referral');
select is(api.create_referral('00000000-0000-4000-8000-800000000020', '00000000-0000-4000-8000-8f0000000001',
  '00000000-0000-4000-8000-8b0000000002', 'urgent', 'Needs surgery review', 'RLQ pain 2 days, fever 38.5'), 'sent',
  'sending the same id again is a receipt (OFF-004)');
select is(api.create_referral('00000000-0000-4000-8000-800000000021', '00000000-0000-4000-8000-8f0000000001',
  '00000000-0000-4000-8000-8b0000000002', 'routine', 'Diabetes follow-up', 'HbA1c pending', null, false), 'draft',
  'a referral can be kept as a draft');
select lives_ok($$select api.confirm_patient_identity('00000000-0000-4000-8000-8f0000000002', 'photo_id')$$,
  'identity of patient Q confirmed');
select throws_ok($$select api.create_referral('00000000-0000-4000-8000-800000000022', '00000000-0000-4000-8000-8f0000000002',
  '00000000-0000-4000-8000-8b0000000002', 'routine', 'Specialist opinion', 'Chronic cough')$$, '22023',
  'CONSENT_REQUIRED', 'a patient whose consent covers only facility A cannot be referred to B');
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000020', 'accept')$$, '42501', 'NOT_ALLOWED',
  'the referring clinician cannot accept their own referral');
reset role;

-- The receiving facility admin F sees the sent referral, not the draft.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000034","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select array_agg(status order by status) from referral.referral), array['sent'],
  'the receiving facility sees the sent referral and not the draft');
select is(jsonb_array_length(api.my_referrals('incoming')), 1, 'in its inbox');
select is(api.my_referrals('incoming') -> 0 ->> 'clinical_summary', null,
  'a facility admin sees the reason, not the clinical summary');
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000020', 'book')$$, '22023', 'NOT_NOW',
  'steps follow the order');
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000020', 'close')$$, '42501', 'NOT_ALLOWED',
  'closing belongs to the referrer');
select is(api.referral_step('00000000-0000-4000-8000-800000000020', 'accept'), 'accepted', 'the facility accepts');
select is(api.referral_step('00000000-0000-4000-8000-800000000020', 'accept'), 'accepted', 'a repeated accept is a receipt');
select is(api.referral_step('00000000-0000-4000-8000-800000000020', 'book'), 'appointment_booked',
  'the facility books the appointment');
select is(api.referral_step('00000000-0000-4000-8000-800000000020', 'attend'), 'attended', 'the patient attended');
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000020', 'outcome', 'Appendectomy done')$$,
  '42501', 'NOT_ALLOWED', 'the outcome is recorded by a clinician, not an admin');
select ok((api.open_referrals_report('00000000-0000-4000-8000-8b0000000002') -> 'incoming' ->> 'attended')::int = 1,
  'the facility report counts its open referrals');
select throws_ok($$select api.open_referrals_report('00000000-0000-4000-8000-8b0000000001')$$, '42501', 'NOT_ALLOWED',
  'but not another facility''s');
reset role;
select ok((select count(*) from audit.audit_event where entity_table = 'referral' and action = 'read'
  and actor_user_id = '00000000-0000-4000-8000-8a0000000034'
  and patient_id = '00000000-0000-4000-8000-8d0000000001') >= 1,
  'reading the inbox is audited against each patient');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000034","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from referral.referral), 0, 'the facility admin without two-step sign-in sees none');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000035","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from referral.referral), 0, 'an admin of the referring facility sees none');
reset role;
set local role anon;
select throws_ok($$select count(*) from referral.referral$$, '42501', null, 'anonymous visitors cannot read referrals');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000033","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000020', 'outcome', 'ok')$$, '22023',
  'REASON_REQUIRED', 'the outcome must be written (checked after the order)');
select is((select array_agg(status) from referral.referral), array['attended'],
  'the receiving clinician sees the referral, not the draft');
select is(api.my_referrals('incoming') -> 0 ->> 'clinical_summary', 'RLQ pain 2 days, fever 38.5',
  'and reads its clinical summary');
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000020', 'outcome', 'ok')$$, '22023',
  'REASON_REQUIRED', 'the outcome must be written');
select is(api.referral_step('00000000-0000-4000-8000-800000000020', 'outcome',
  'Appendectomy, discharged day 2. Review wound in 7 days.'), 'outcome_recorded', 'the receiving clinician records the outcome');
select is((select outcome_role_id from referral.referral where id = '00000000-0000-4000-8000-800000000020'),
  '00000000-0000-4000-8000-8e0000000006'::uuid, 'with the role that recorded it');
select is((select count(*)::int from clinical.medication_request), 0, 'the receiving facility does not see the chart');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000032","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from referral.referral), 0, 'another clinician of the referring facility sees no referral');
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000020', 'close')$$, '42501', 'NOT_ALLOWED',
  'and cannot close it');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select outcome from referral.referral where id = '00000000-0000-4000-8000-800000000020'),
  'Appendectomy, discharged day 2. Review wound in 7 days.', 'the referring clinician reads the outcome');
select is(api.referral_step('00000000-0000-4000-8000-800000000020', 'close'), 'closed', 'and closes the referral');
select is(api.referral_step('00000000-0000-4000-8000-800000000021', 'cancel', 'Patient prefers local follow-up'),
  'cancelled', 'a draft is withdrawn with a reason');
reset role;

select is((select array_agg(to_status order by seq) from referral.referral_event
  where referral_id = '00000000-0000-4000-8000-800000000020'),
  array['sent', 'accepted', 'appointment_booked', 'attended', 'outcome_recorded', 'closed'],
  'every step is in the history, in order');
select ok((select count(*) from notification.outbox where entity_table = 'referral.referral'
  and recipient_user_id = '00000000-0000-4000-8000-8a0000000001' and template_code = 'referral_status') >= 1,
  'the patient was notified of status changes');
select ok((select count(*) from notification.outbox where entity_table = 'referral.referral'
  and recipient_user_id = '00000000-0000-4000-8000-8a0000000034' and template_code = 'referral_received') = 1,
  'the receiving facility admin was told about the new referral');
select ok((select count(*) from audit.audit_event where entity_table = 'referral' and action = 'export'
  and patient_id = '00000000-0000-4000-8000-8d0000000001') >= 1, 'sending the summary is audited as a disclosure');

-- The patient and caregiver follow the referral; another patient does not.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((api.patient_referrals('00000000-0000-4000-8000-8d0000000001') -> 0 ->> 'status'), 'closed',
  'the patient sees the status');
select is(jsonb_array_length(api.patient_referrals('00000000-0000-4000-8000-8d0000000001') -> 0 -> 'events'), 6,
  'and every status change');
select is(jsonb_array_length(api.patient_referrals('00000000-0000-4000-8000-8d0000000001')), 1,
  'but not the withdrawn draft');
select is((select count(*)::int from referral.referral), 1,
  'the patient reads their referral directly');
select is((select count(*)::int from referral.referral_event
  where referral_id = '00000000-0000-4000-8000-800000000020'), 6, 'and its history');
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000020', 'close')$$, '42501', 'NOT_ALLOWED',
  'and changes nothing');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(jsonb_array_length(api.patient_referrals('00000000-0000-4000-8000-8d0000000001')), 1,
  'a caregiver with view_record follows it too');
select ok((select count(*) from referral.referral) >= 1, 'and reads it directly');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.patient_referrals('00000000-0000-4000-8000-8d0000000001'), '{"error":"not_allowed"}'::jsonb,
  'another patient is refused');
select is((select count(*)::int from referral.referral), 0, 'and reads no referral');
select is((select count(*)::int from referral.referral_event), 0, 'nor its history');
reset role;

-- ── Validity in the list, cancel by another treating clinician, notice ───────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select e ->> 'status' from jsonb_array_elements(api.patient_prescriptions('00000000-0000-4000-8000-8d0000000001')) as e
  where e ->> 'id' = '00000000-0000-4000-8000-800000000010'), 'expired',
  'the patient''s list shows a prescription older than 90 days as expired, like the public check');
reset role;
insert into clinical.care_relationship (patient_id, practitioner_role_id, basis, valid_to) values
  ('00000000-0000-4000-8000-8d0000000001', '00000000-0000-4000-8000-8e0000000004', 'appointment', now() + interval '1 day');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000032","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.cancel_prescription('00000000-0000-4000-8000-800000000010', 'Patient reports reaction, stop')$$,
  'another clinician treating the patient at the same facility can stop a prescription');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000033","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.cancel_prescription('00000000-0000-4000-8000-800000000010', 'Not my facility')$$,
  '42501', 'NOT_ALLOWED', 'a clinician of another facility cannot');
reset role;
select ok((select count(*) from notification.outbox where template_code = 'prescription_cancelled'
  and recipient_user_id = '00000000-0000-4000-8000-8a0000000001') >= 1, 'the patient is told it was cancelled');

-- ── More steps by the wrong side, decline, cancel of a sent referral, consent at sending ───────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.create_referral('00000000-0000-4000-8000-800000000024', '00000000-0000-4000-8000-8f0000000001',
  '00000000-0000-4000-8000-8b0000000002', 'routine', 'Skin review', 'Itchy rash 3 weeks'), 'sent', 'referral 24 is sent');
select is(api.create_referral('00000000-0000-4000-8000-800000000025', '00000000-0000-4000-8000-8f0000000001',
  '00000000-0000-4000-8000-8b0000000002', 'routine', 'Ear review', 'Recurrent otitis'), 'sent', 'referral 25 is sent');
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000024', 'decline', 'No capacity')$$,
  '42501', 'NOT_ALLOWED', 'the referrer cannot decline');
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000024', 'attend')$$,
  '42501', 'NOT_ALLOWED', 'nor mark attendance');
select is(api.referral_step('00000000-0000-4000-8000-800000000025', 'cancel', 'Patient improved, not needed'),
  'cancelled', 'the referrer withdraws a sent referral with a reason');
select is(api.create_referral('00000000-0000-4000-8000-800000000026', '00000000-0000-4000-8000-8f0000000002',
  '00000000-0000-4000-8000-8b0000000002', 'routine', 'Specialist opinion', 'Chronic cough', null, false), 'draft',
  'a draft for patient Q can be kept without consent');
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000026', 'send')$$, '22023',
  'CONSENT_REQUIRED', 'but not sent to a facility the consent does not cover');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000031","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000024', 'cancel', 'Changed my mind')$$,
  '42501', 'NOT_ALLOWED', 'no step without two-step sign-in');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000032","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000024', 'accept')$$,
  '42501', 'NOT_ALLOWED', 'a clinician of another facility cannot act on it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000034","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000024', 'cancel', 'Not for us here')$$,
  '42501', 'NOT_ALLOWED', 'the receiving facility cannot cancel');
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000024', 'decline')$$,
  '22023', 'REASON_REQUIRED', 'declining needs a reason');
select is(api.referral_step('00000000-0000-4000-8000-800000000024', 'decline', 'No dermatologist until March'),
  'declined', 'the receiving facility declines with a reason');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select decline_reason from referral.referral where id = '00000000-0000-4000-8000-800000000024'),
  'No dermatologist until March', 'the referrer reads why');
select is(api.referral_step('00000000-0000-4000-8000-800000000024', 'close'), 'closed',
  'and closes the declined referral');
select is(api.create_referral('00000000-0000-4000-8000-800000000027', '00000000-0000-4000-8000-8f0000000001',
  '00000000-0000-4000-8000-8b0000000002', 'emergency', 'Suspected stroke', 'Sudden left weakness 1 h ago'), 'sent',
  'an emergency referral is sent');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000034","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000027', 'decline', 'No beds tonight')$$,
  '42501', 'NOT_ALLOWED', 'a facility admin cannot decline an emergency referral (a clinician must)');
select is(api.referral_step('00000000-0000-4000-8000-800000000027', 'accept'), 'accepted', 'and accepted');
select throws_ok($$select api.referral_step('00000000-0000-4000-8000-800000000027', 'book', null,
  '00000000-0000-4000-8000-800000000099')$$, '22023', 'APPOINTMENT_INVALID',
  'booking must point to an appointment of this patient at this facility');
reset role;

-- ── Sweep: the 48-hour alert, once, and expiry ───────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.create_referral('00000000-0000-4000-8000-800000000023', '00000000-0000-4000-8000-8f0000000001',
  '00000000-0000-4000-8000-8b0000000002', 'routine', 'Eye examination', 'Blurred vision 3 months'), 'sent',
  'another referral is sent');
reset role;
select set_config('request.jwt.claims', '', true);
update referral.referral set sent_at = now() - interval '49 hours' where id = '00000000-0000-4000-8000-800000000023';
select private.referral_sweep();
select private.referral_sweep();
select is((select count(*)::int from notification.outbox where template_code = 'referral_unanswered'
  and recipient_user_id = '00000000-0000-4000-8000-8a0000000031'), 1,
  'a referral unanswered for 48 hours alerts the referring clinician once');
select ok((select count(*) from audit.audit_event where entity_table = 'referral' and actor_role = 'system'
  and reason = 'not accepted in time (alert)') >= 1, 'the alert is audited');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.create_referral('00000000-0000-4000-8000-800000000028', '00000000-0000-4000-8000-8f0000000001',
  '00000000-0000-4000-8000-8b0000000002', 'emergency', 'Severe bleeding', 'Postpartum haemorrhage'), 'sent',
  'another emergency referral is sent');
reset role;
select set_config('request.jwt.claims', '', true);
update referral.referral set sent_at = now() - interval '61 minutes' where id = '00000000-0000-4000-8000-800000000028';
select private.referral_sweep();
select ok((select alerted_at is not null from referral.referral where id = '00000000-0000-4000-8000-800000000028'),
  'an emergency referral unanswered for one hour already raises the alert');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select ok(exists (select 1 from jsonb_array_elements(api.my_referrals('outgoing')) as e
  where e ->> 'id' = '00000000-0000-4000-8000-800000000028' and (e ->> 'overdue')::boolean),
  'the referring clinician sees it flagged as not answered in time');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-8a0000000034","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((api.open_referrals_report('00000000-0000-4000-8000-8b0000000002') -> 'overdue' ->> 'emergency')::int, 1,
  'the facility report counts overdue referrals per urgency');
reset role;
select set_config('request.jwt.claims', '', true);
update referral.referral set expires_at = now() - interval '1 minute' where id = '00000000-0000-4000-8000-800000000023';
select private.referral_sweep();
select is((select status from referral.referral where id = '00000000-0000-4000-8000-800000000023'), 'expired',
  'an unanswered referral expires');
select is((select to_status from referral.referral_event where referral_id = '00000000-0000-4000-8000-800000000023'
  order by seq desc limit 1), 'expired', 'and the expiry is in its history');
select ok((select count(*) from audit.audit_event where entity_table = 'referral' and actor_role = 'system'
  and reason = 'expired') >= 1, 'the expiry is audited');
select throws_ok($$update referral.referral_event set note = 'x'$$, '42501', null, 'the history is append-only');

select * from finish();
rollback;
