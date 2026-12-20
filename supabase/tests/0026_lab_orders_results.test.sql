-- pgTAP: 0037_lab_orders_results (playbook Step 5.1). Order → specimen → result → validated release → clinician
-- review → patient. Acceptance: unreleased results invisible to patient and clinician; only a validator releases;
-- release creates a notification and an audit event.
--   users …d1a00000000N  1 patient P · 2 another clinician of the same centre · 3 clinician D · 5 lab staff S ·
--          6 lab validator V · 7 lab admin F · 8 lab staff X of another laboratory · 9 platform admin
begin;

create extension if not exists pgtap with schema extensions;

select plan(83);

insert into provider.profession (code, label_fr, label_en, approval_reference, approved_on)
values ('tap_lab', 'TAP', 'TAP', 'TAP test only', current_date);
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on)
values ('tap_lab', 'doctor', 'TAP test only', current_date);
create function private.tap_lab_verify() returns trigger language plpgsql security definer set search_path = ''
as $f$ begin
  insert into provider.profession_verification (practitioner_id, profession_code, official_source, credential_ids, reviewer_id)
  values (new.id, 'tap_lab', 'TAP test only', '{}', (select u.id from identity.user_account as u order by u.id limit 1));
  return null;
end $f$;
create trigger a_tap_lab_verify after insert on provider.practitioner
  for each row execute function private.tap_lab_verify();
select set_config('request.jwt.claims', '', true);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-d1a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.lab.' || n || '@jorapha.test'
from unnest(array['1', '2', '3', '5', '6', '7', '8', '9']) as n;
insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date)
select ('00000000-0000-4000-8000-d1c00000000' || n)::uuid, ('00000000-0000-4000-8000-d1a00000000' || n)::uuid,
  'Lab', 'Person ' || n, 'female', '1985-03-02'
from unnest(array['1', '2', '3', '5', '6', '7', '8']) as n;
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-d1b000000001', 'health_centre', 'TAP Lab Centre', 'verified', '00000000-0000-4000-8000-d1a000000009', now(), 'active'),
  ('00000000-0000-4000-8000-d1b000000002', 'laboratory', 'TAP Laboratory', 'verified', '00000000-0000-4000-8000-d1a000000009', now(), 'active'),
  ('00000000-0000-4000-8000-d1b000000003', 'laboratory', 'TAP Other Laboratory', 'verified', '00000000-0000-4000-8000-d1a000000009', now(), 'active');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-d1a000000009', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-d1a000000003', 'clinician', '00000000-0000-4000-8000-d1b000000001', '00000000-0000-4000-8000-d1a000000009'),
  ('00000000-0000-4000-8000-d1a000000002', 'clinician', '00000000-0000-4000-8000-d1b000000001', '00000000-0000-4000-8000-d1a000000009'),
  ('00000000-0000-4000-8000-d1a000000005', 'lab_staff', '00000000-0000-4000-8000-d1b000000002', '00000000-0000-4000-8000-d1a000000009'),
  ('00000000-0000-4000-8000-d1a000000006', 'lab_staff', '00000000-0000-4000-8000-d1b000000002', '00000000-0000-4000-8000-d1a000000009'),
  ('00000000-0000-4000-8000-d1a000000007', 'facility_admin', '00000000-0000-4000-8000-d1b000000002', '00000000-0000-4000-8000-d1a000000009'),
  ('00000000-0000-4000-8000-d1a000000008', 'lab_staff', '00000000-0000-4000-8000-d1b000000003', '00000000-0000-4000-8000-d1a000000009');
insert into patient.patient (id, person_id) values
  ('00000000-0000-4000-8000-d1d000000001', '00000000-0000-4000-8000-d1c000000001');
insert into patient.consent (patient_id, purpose, policy_text_version) values
  ('00000000-0000-4000-8000-d1d000000001', 'platform_care', 'v1');
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-d1e000000001', '00000000-0000-4000-8000-d1c000000003', 'Dr Lab Tester', 'active'),
  ('00000000-0000-4000-8000-d1e000000003', '00000000-0000-4000-8000-d1c000000002', 'Dr Lab Other', 'active');
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, expires_on) values
  ('00000000-0000-4000-8000-d1e000000001', 'registration', 'TAP council', 'TAP-LAB-1', 'verified', current_date + 365),
  ('00000000-0000-4000-8000-d1e000000003', 'registration', 'TAP council', 'TAP-LAB-2', 'verified', current_date + 365);
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code) values
  ('00000000-0000-4000-8000-d1e000000002', '00000000-0000-4000-8000-d1e000000001', '00000000-0000-4000-8000-d1b000000001', 'doctor'),
  ('00000000-0000-4000-8000-d1e000000004', '00000000-0000-4000-8000-d1e000000003', '00000000-0000-4000-8000-d1b000000001', 'doctor');
insert into clinical.care_relationship (patient_id, practitioner_role_id, basis, valid_to) values
  ('00000000-0000-4000-8000-d1d000000001', '00000000-0000-4000-8000-d1e000000002', 'appointment', now() + interval '1 day');
insert into clinical.encounter (id, patient_id, practitioner_role_id, organization_id) values
  ('00000000-0000-4000-8000-d1f000000001', '00000000-0000-4000-8000-d1d000000001',
   '00000000-0000-4000-8000-d1e000000002', '00000000-0000-4000-8000-d1b000000001');

-- ── Catalogue and validators (lab admin) ────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.upsert_lab_test('00000000-0000-4000-8000-d1b000000002', 'FBC', 'NFS', 'Full blood count', 'blood', false, 3000)$$,
  '42501', null, 'lab staff cannot change the catalogue');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000007","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select set_config('tap.fbc', api.upsert_lab_test('00000000-0000-4000-8000-d1b000000002', 'FBC', 'NFS',
  'Full blood count', 'blood', false, 3000)::text, true);
select set_config('tap.hiv', api.upsert_lab_test('00000000-0000-4000-8000-d1b000000002', 'HIV', 'Sérologie VIH',
  'HIV serology', 'blood', true, 2000)::text, true);
select ok(current_setting('tap.fbc') ~ '^[0-9a-f-]{36}$', 'the lab admin adds tests with a dated price');
select lives_ok($$select api.set_lab_validator('00000000-0000-4000-8000-d1b000000002', '00000000-0000-4000-8000-d1a000000006', true)$$,
  'and makes V a validator');
select throws_ok($$select api.set_lab_validator('00000000-0000-4000-8000-d1b000000002', '00000000-0000-4000-8000-d1a000000007', true)$$,
  '42501', null, 'but cannot make themselves one');
reset role;

-- ── Saving an existing code (0054) ──────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000007","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.upsert_lab_test('00000000-0000-4000-8000-d1b000000002', 'HIV', 'Sérologie VIH',
  'HIV serology', 'urine', true, 2000)$$, '22023', 'SPECIMEN_FIXED', 'a new specimen for an existing test is refused, not ignored');
select lives_ok($$select api.upsert_lab_test('00000000-0000-4000-8000-d1b000000002', 'hiv', 'Sérologie VIH',
  'HIV serology', 'blood', true, null)$$, 'a blank price on an existing test is accepted');
reset role;
select is((select price_xaf from lab.service_catalogue where organization_id = '00000000-0000-4000-8000-d1b000000002'
  and code = 'HIV'), 2000, 'and keeps the published price');
set local role authenticated;
select lives_ok($$select api.upsert_lab_test('00000000-0000-4000-8000-d1b000000002', 'HIV', null, null, 'blood',
  null, null, false)$$, 'the lab admin retires a test (names and flag not sent)');
reset role;
select is((select status from lab.service_catalogue where organization_id = '00000000-0000-4000-8000-d1b000000002'
  and code = 'HIV'), 'retired', 'the test is retired');
set local role authenticated;
select lives_ok($$select api.upsert_lab_test('00000000-0000-4000-8000-d1b000000002', 'HIV', null, null, 'blood',
  null, null, true)$$, 'and restores it');
reset role;
select is((select status from lab.service_catalogue where organization_id = '00000000-0000-4000-8000-d1b000000002'
  and code = 'HIV'), 'active', 'the test is active again');
select ok((select sensitive and name_en = 'HIV serology' from lab.service_catalogue
  where organization_id = '00000000-0000-4000-8000-d1b000000002' and code = 'HIV'),
  'a save without the flag or names keeps the test sensitive and named');

-- ── Ordering (clinician D) ──────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.confirm_patient_identity('00000000-0000-4000-8000-d1f000000001', 'photo_id')$$,
  'the clinician confirms the patient''s identity');
select ok((api.order_lab_test('00000000-0000-4000-8000-d19000000001', '00000000-0000-4000-8000-d1f000000001',
  current_setting('tap.fbc')::uuid) ->> 'label_code') ~ '^[A-HJ-NP-Z2-9]{10}$', 'an order gets a printable label code');
select is(api.order_lab_test('00000000-0000-4000-8000-d19000000001', '00000000-0000-4000-8000-d1f000000001',
  current_setting('tap.fbc')::uuid) ->> 'replayed', 'true', 'a resent order is the same order (OFF-004)');
select lives_ok($$select api.order_lab_test('00000000-0000-4000-8000-d19000000002', '00000000-0000-4000-8000-d1f000000001',
  current_setting('tap.hiv')::uuid, 'urgent')$$, 'a sensitive test is ordered too');
select lives_ok($$select api.lab_step('00000000-0000-4000-8000-d19000000001', 'collected')$$,
  'the clinician records the specimen as collected');
reset role;

-- ── Laboratory work ─────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000008","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.lab_worklist('00000000-0000-4000-8000-d1b000000002')$$, '42501', null,
  'staff of another laboratory cannot see this worklist');
select throws_ok($$select api.lab_step('00000000-0000-4000-8000-d19000000001', 'received')$$, '42501', null,
  'nor act on its specimens');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(jsonb_array_length(api.lab_worklist('00000000-0000-4000-8000-d1b000000002') -> 'requests'), 2,
  'the laboratory sees its two requests');
select is(api.lab_worklist('00000000-0000-4000-8000-d1b000000002') -> 'requests' -> 0 ->> 'priority', 'urgent',
  'urgent first');
select lives_ok($$select api.lab_step('00000000-0000-4000-8000-d19000000001', 'received');
  select api.lab_step('00000000-0000-4000-8000-d19000000001', 'processing');
  select api.lab_step('00000000-0000-4000-8000-d19000000002', 'received')$$, 'S receives and processes');
select throws_ok($$select api.lab_step('00000000-0000-4000-8000-d19000000002', 'rejected', '')$$, '22023',
  'REASON_REQUIRED', 'a rejection needs a reason');
select lives_ok($$select api.enter_lab_results('00000000-0000-4000-8000-d19000000001',
  '[{"code":"HB","label":"Hemoglobin","value":"9.1","unit":"g/dL","reference_range":"12-16","flag":"low"}]');
  select api.enter_lab_results('00000000-0000-4000-8000-d19000000002',
  '[{"code":"HIV","label":"HIV 1/2","value":"negative"}]')$$, 'S enters structured results');
select throws_ok($$select api.release_lab_result('00000000-0000-4000-8000-d19000000001')$$, '42501', null,
  'lab staff who is not a validator cannot release');
reset role;

-- ── Unreleased results are invisible ────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.clinician_lab_results('00000000-0000-4000-8000-d1d000000001') -> 'requests' -> 0 -> 'results', 'null'::jsonb,
  'the clinician does not see unreleased results');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from jsonb_array_elements(api.my_lab_results() -> 'requests') as r
  where r -> 'results' <> 'null'::jsonb), 0, 'nor does the patient');
select throws_ok($$select * from clinical.service_request$$, '42501', null, 'no direct table access');
reset role;

-- ── Release (validator V, four eyes) ────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000006","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.release_lab_result('00000000-0000-4000-8000-d19000000001');
  select api.release_lab_result('00000000-0000-4000-8000-d19000000002')$$, 'the validator releases both');
reset role;
select ok(exists (select 1 from notification.outbox where template_code = 'lab_result_released'
  and recipient_user_id = '00000000-0000-4000-8000-d1a000000003'
  and entity_id = '00000000-0000-4000-8000-d19000000001'), 'release notifies the ordering clinician');
select ok(exists (select 1 from audit.audit_event where reason = 'lab:released'
  and entity_id = '00000000-0000-4000-8000-d19000000001'
  and actor_user_id = '00000000-0000-4000-8000-d1a000000006'), 'and is audited');
select ok(exists (select 1 from notification.outbox where template_code = 'lab_result_available'
  and recipient_user_id = '00000000-0000-4000-8000-d1a000000001'
  and entity_id = '00000000-0000-4000-8000-d19000000001'), 'the patient is told the routine result is available');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select r -> 'results' -> 0 ->> 'value' from jsonb_array_elements(api.my_lab_results() -> 'requests') as r
  where r -> 'test' ->> 'code' = 'FBC'), '9.1', 'the patient sees the released routine result');
select is((select r -> 'results' from jsonb_array_elements(api.my_lab_results() -> 'requests') as r
  where (r ->> 'waiting_review')::boolean), 'null'::jsonb, 'but not the sensitive one before the clinician''s review');
select is((select count(*)::int from jsonb_array_elements(api.my_lab_results() -> 'requests') as r
  where r -> 'test' ->> 'code' = 'HIV'), 0, 'whose test name is not shown to the patient side before the review');
select ok((select bool_and(r ->> 'clinical_note' is null) from jsonb_array_elements(api.my_lab_results() -> 'requests') as r),
  'the clinician''s note to the laboratory is never shown to the patient side');
select throws_ok($$select api.review_lab_result('00000000-0000-4000-8000-d19000000002')$$, '42501', null,
  'a patient cannot review a result');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select r -> 'results' -> 0 ->> 'value' from jsonb_array_elements(
  api.clinician_lab_results('00000000-0000-4000-8000-d1d000000001') -> 'requests') as r where r -> 'test' ->> 'code' = 'HIV'),
  'negative', 'the clinician sees released results');
select lives_ok($$select api.review_lab_result('00000000-0000-4000-8000-d19000000002', 'Discussed with the patient')$$,
  'and reviews the sensitive one');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select r -> 'results' -> 0 ->> 'value' from jsonb_array_elements(api.my_lab_results() -> 'requests') as r
  where r -> 'test' ->> 'code' = 'HIV'), 'negative', 'after the review the patient sees it');
reset role;

-- ── Four eyes: the validator cannot release a result they entered ───────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.order_lab_test('00000000-0000-4000-8000-d19000000004', '00000000-0000-4000-8000-d1f000000001',
  current_setting('tap.fbc')::uuid)$$, 'a third order');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000006","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.lab_step('00000000-0000-4000-8000-d19000000004', 'received');
  select api.enter_lab_results('00000000-0000-4000-8000-d19000000004', '[{"code":"HB","label":"Hemoglobin","value":"13"}]')$$,
  'the validator enters this result themselves');
select throws_ok($$select api.release_lab_result('00000000-0000-4000-8000-d19000000004')$$, '22023', 'FOUR_EYES',
  'and so cannot release it');
reset role;

-- ── PDF documents: storage rules (gate closed by default, then opened) ──────────────────────────
insert into provider.evidence_upload_gate (uploads_enabled) values (false)
on conflict (singleton) do update set uploads_enabled = false;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$insert into storage.objects (bucket_id, name, owner_id) values ('lab-results',
  '00000000-0000-4000-8000-d19000000004/aaaaaaaa-0000-4000-8000-0000000000d1.pdf', '00000000-0000-4000-8000-d1a000000005')$$,
  '42501', null, 'no PDF upload while the malware-scanner gate is closed');
reset role;
insert into provider.evidence_upload_gate (uploads_enabled) values (true)
on conflict (singleton) do update set uploads_enabled = true;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$insert into storage.objects (bucket_id, name, owner_id) values ('lab-results',
  '00000000-0000-4000-8000-d19000000004/aaaaaaaa-0000-4000-8000-0000000000d1.pdf', '00000000-0000-4000-8000-d1a000000005')$$,
  'lab staff upload a PDF for an unreleased result once the gate is open');
select is((select count(*)::int from storage.objects where bucket_id = 'lab-results'), 1, 'and can read it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000008","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$insert into storage.objects (bucket_id, name, owner_id) values ('lab-results',
  '00000000-0000-4000-8000-d19000000004/aaaaaaaa-0000-4000-8000-0000000000d2.pdf', '00000000-0000-4000-8000-d1a000000008')$$,
  '42501', null, 'staff of another laboratory cannot upload');
select is((select count(*)::int from storage.objects where bucket_id = 'lab-results'), 0, 'nor read');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'lab-results'), 0,
  'the clinician cannot read the PDF of an unreleased result');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'lab-results'), 0, 'nor the patient');
reset role;

-- ── The label (name, birth date, test): only that laboratory and the ordering clinician ──────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.lab_label('00000000-0000-4000-8000-d19000000001') -> 'patient' ->> 'birth_date', '1985-03-02', 'staff of that laboratory read the label');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.lab_label('00000000-0000-4000-8000-d19000000001') -> 'patient' ->> 'given_names', 'Person 1', 'and so does the ordering clinician');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000005","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.lab_label('00000000-0000-4000-8000-d19000000001')$$, '42501', 'NOT_ALLOWED', 'lab staff without two-step sign-in do not');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.lab_label('00000000-0000-4000-8000-d19000000001')$$, '42501', 'NOT_ALLOWED', 'nor the clinician without it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000008","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.lab_label('00000000-0000-4000-8000-d19000000001')$$, '42501', 'NOT_ALLOWED', 'nor staff of another laboratory');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.lab_label('00000000-0000-4000-8000-d19000000001')$$, '42501', 'NOT_ALLOWED',
  'nor another clinician of the same centre who did not order the test');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.lab_label('00000000-0000-4000-8000-d19000000001')$$, '42501', 'NOT_ALLOWED', 'nor the patient');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.lab_label('00000000-0000-4000-8000-d19000000001')$$, '42501', 'NOT_ALLOWED', 'nor a platform administrator');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.lab_label('00000000-0000-4000-8000-d19000009999')$$, '42501', 'NOT_ALLOWED',
  'an unknown order gets the same refusal');
reset role;
select ok(not has_function_privilege('anon', 'api.lab_label(uuid)', 'execute'), 'a visitor cannot call it');
select is((select count(*)::int from audit.audit_event where reason = 'lab_label'
  and entity_id = '00000000-0000-4000-8000-d19000000001'), 2, 'each reading of the label is recorded, and only those');

-- ── Correcting a released result (0053) ──────────────────────────────────────────────────────────
-- A PDF of the released result, as if attached before its release.
insert into storage.objects (bucket_id, name, owner_id) values ('lab-results', '00000000-0000-4000-8000-d19000000001/aaaaaaaa-0000-4000-8000-0000000000d9.pdf',
  '00000000-0000-4000-8000-d1a000000005');
insert into lab.result_document (service_request_id, path, uploaded_by) values
  ('00000000-0000-4000-8000-d19000000001', '00000000-0000-4000-8000-d19000000001/aaaaaaaa-0000-4000-8000-0000000000d9.pdf', '00000000-0000-4000-8000-d1a000000005');
select ok(not has_function_privilege('anon', 'api.correct_lab_result(uuid, jsonb, text)', 'execute'),
  'a visitor cannot correct a result');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.correct_lab_result('00000000-0000-4000-8000-d19000000001', '[{"code":"HB","label":"Hemoglobin","value":"11.4","unit":"g/dL","reference_range":"12-16","flag":"low"}]', 'Wrong tube')$$, '42501', 'NOT_ALLOWED',
  'the clinician cannot correct a laboratory result');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000008","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.correct_lab_result('00000000-0000-4000-8000-d19000000001', '[{"code":"HB","label":"Hemoglobin","value":"11.4","unit":"g/dL","reference_range":"12-16","flag":"low"}]', 'Wrong tube')$$, '42501', 'NOT_ALLOWED',
  'nor staff of another laboratory');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.correct_lab_result('00000000-0000-4000-8000-d19000000001', '[{"code":"HB","label":"Hemoglobin","value":"11.4","unit":"g/dL","reference_range":"12-16","flag":"low"}]', 'Wrong tube')$$, '42501', 'NOT_ALLOWED',
  'nor the patient');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.correct_lab_result('00000000-0000-4000-8000-d19000000001', '[{"code":"HB","label":"Hemoglobin","value":"11.4","unit":"g/dL","reference_range":"12-16","flag":"low"}]', 'no')$$, '22023', 'REASON_REQUIRED',
  'a correction needs a reason');
select throws_ok($$select api.correct_lab_result('00000000-0000-4000-8000-d19000000001',
  '[{"code":"HB","label":"Hemoglobin","value":"9.1","unit":"g/dL","reference_range":"12-16","flag":"low"}]', 'Nothing really')$$,
  '22023', 'NOTHING_CHANGED', 'a "correction" that changes nothing is refused, so no value is marked corrected for nothing');
select lives_ok($$select api.correct_lab_result('00000000-0000-4000-8000-d19000000001', '[{"code":"HB","label":"Hemoglobin","value":"11.4","unit":"g/dL","reference_range":"12-16","flag":"low"}]', 'Typo in the value: 9.1 instead of 11.4')$$,
  'lab staff correct a released result with a reason');
select throws_ok($$select api.correct_lab_result('00000000-0000-4000-8000-d19000000001', '[{"code":"HB","label":"Hemoglobin","value":"11.4","unit":"g/dL","reference_range":"12-16","flag":"low"}]', 'Again, by mistake')$$, '22023', 'NOT_NOW',
  'until it is released again, it is corrected by entering results, not by a correction');
reset role;
select is((select status from clinical.service_request where id = '00000000-0000-4000-8000-d19000000001'), 'resulted',
  'the corrected result must be released again');
select is((select count(*)::int from lab.result_document_withdrawal as w join lab.result_document as d on d.id = w.document_id
  where d.path = '00000000-0000-4000-8000-d19000000001/aaaaaaaa-0000-4000-8000-0000000000d9.pdf'), 1, 'the PDF showing the wrong value is withdrawn with it');
select is((select count(*)::int from lab.result_observation where service_request_id = '00000000-0000-4000-8000-d19000000001' and code = 'HB'), 2,
  'the earlier value is kept, replaced but not deleted');
select ok(exists (select 1 from notification.outbox where template_code = 'lab_result_corrected'
  and recipient_user_id = '00000000-0000-4000-8000-d1a000000003' and entity_id = '00000000-0000-4000-8000-d19000000001'),
  'the ordering clinician is told');
select ok(exists (select 1 from notification.outbox where template_code = 'lab_result_corrected'
  and recipient_user_id = '00000000-0000-4000-8000-d1a000000001' and entity_id = '00000000-0000-4000-8000-d19000000001'),
  'and so is the patient, who may have seen the routine result');
select ok(exists (select 1 from audit.audit_event where reason = 'lab:corrected' and entity_id = '00000000-0000-4000-8000-d19000000001'
  and actor_user_id = '00000000-0000-4000-8000-d1a000000005'), 'the correction is audited');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select r -> 'results' from jsonb_array_elements(api.my_lab_results() -> 'requests') as r
  where r ->> 'id' = '00000000-0000-4000-8000-d19000000001'), 'null'::jsonb,
  'the wrong value is withdrawn from the patient at once');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select r -> 'results' from jsonb_array_elements(
  api.clinician_lab_results('00000000-0000-4000-8000-d1d000000001') -> 'requests') as r
  where r ->> 'id' = '00000000-0000-4000-8000-d19000000001'), 'null'::jsonb, 'and from the clinician');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000006","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.release_lab_result('00000000-0000-4000-8000-d19000000001')$$, 'a validator who did not enter it releases it again');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select r ->> 'correction_reason' from jsonb_array_elements(
  api.clinician_lab_results('00000000-0000-4000-8000-d1d000000001') -> 'requests') as r
  where r ->> 'id' = '00000000-0000-4000-8000-d19000000001'), 'Typo in the value: 9.1 instead of 11.4',
  'the clinician sees the corrected value''s reason');
select is((select jsonb_array_length(r -> 'documents') from jsonb_array_elements(
  api.clinician_lab_results('00000000-0000-4000-8000-d1d000000001') -> 'requests') as r
  where r ->> 'id' = '00000000-0000-4000-8000-d19000000001'), 0, 'the withdrawn PDF is no longer listed after release');
select is((select count(*)::int from storage.objects where name = '00000000-0000-4000-8000-d19000000001/aaaaaaaa-0000-4000-8000-0000000000d9.pdf'), 0, 'nor can the clinician read it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select r -> 'results' -> 0 ->> 'value' from jsonb_array_elements(api.my_lab_results() -> 'requests') as r
  where r ->> 'id' = '00000000-0000-4000-8000-d19000000001'), '11.4', 'the patient sees the corrected value');
select ok((select r ->> 'correction_reason' is null and r ->> 'corrected_at' is not null
  from jsonb_array_elements(api.my_lab_results() -> 'requests') as r
  where r ->> 'id' = '00000000-0000-4000-8000-d19000000001'),
  'is told it was corrected, but not the laboratory''s reason');
reset role;

select * from finish();
rollback;
