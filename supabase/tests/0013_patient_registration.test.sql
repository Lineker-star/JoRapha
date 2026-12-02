-- pgTAP: 0023_patient_registration (Step 2.2). Registration, the JoRapha ID, duplicates, caregivers, consent checks,
-- corrections, emergency contacts, CHW enrolment and merges. SYNTHETIC data only.
--
-- Acceptance (playbook Step 2.2): a caregiver sees the child's record; a caregiver cannot see an adult relative
-- without authority; withdrawn consent blocks later sharing; the duplicate check flags a near-identical record.
--
--   users  …2a00000000NN  01 P1 caregiver · 02 P2 adult relative · 03 P3 near-identical to P2 · 11 R1 and
--                         12 R2 records reviewers · 21 CHW · 31 clinician · 41 platform admin
begin;

create extension if not exists pgtap with schema extensions;

select plan(132);

-- ── Setup (as postgres) ─────────────────────────────────────────────────────────────────────────

-- Roles need an approved profession (0021; the real list is empty). This one exists only inside this test.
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
  ('00000000-0000-4000-8000-2a0000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.reg.p1@jorapha.test'),
  ('00000000-0000-4000-8000-2a0000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.reg.p2@jorapha.test'),
  ('00000000-0000-4000-8000-2a0000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.reg.p3@jorapha.test'),
  ('00000000-0000-4000-8000-2a0000000011', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.reg.r1@jorapha.test'),
  ('00000000-0000-4000-8000-2a0000000012', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.reg.r2@jorapha.test'),
  ('00000000-0000-4000-8000-2a0000000021', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.reg.chw@jorapha.test'),
  ('00000000-0000-4000-8000-2a0000000031', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.reg.clinician@jorapha.test'),
  ('00000000-0000-4000-8000-2a0000000041', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.reg.admin@jorapha.test');

insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-2b0000000001', 'health_centre', 'TAP Reg Centre', 'verified',
   '00000000-0000-4000-8000-2a0000000041', now(), 'active');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-2a0000000041', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-2a0000000011', 'records_reviewer', null, '00000000-0000-4000-8000-2a0000000041'),
  ('00000000-0000-4000-8000-2a0000000012', 'records_reviewer', null, '00000000-0000-4000-8000-2a0000000041'),
  ('00000000-0000-4000-8000-2a0000000021', 'chw', '00000000-0000-4000-8000-2b0000000001', '00000000-0000-4000-8000-2a0000000041'),
  ('00000000-0000-4000-8000-2a0000000031', 'clinician', '00000000-0000-4000-8000-2b0000000001', '00000000-0000-4000-8000-2a0000000041');

insert into community.catchment (id, organization_id, name) values
  ('00000000-0000-4000-8000-2b0000000002', '00000000-0000-4000-8000-2b0000000001', 'TAP Reg catchment');
insert into community.chw_assignment (id, user_account_id, catchment_id) values
  ('00000000-0000-4000-8000-2b0000000003', '00000000-0000-4000-8000-2a0000000021', '00000000-0000-4000-8000-2b0000000002');
insert into community.household (id, catchment_id, name_or_head) values
  ('00000000-0000-4000-8000-2b0000000004', '00000000-0000-4000-8000-2b0000000002', 'TAP Reg household');
insert into identity.device_registration (id, user_account_id, app, platform) values
  ('00000000-0000-4000-8000-2b0000000005', '00000000-0000-4000-8000-2a0000000021', 'chw', 'android');

-- A treating clinician (for the consent checks).
insert into identity.person (id, user_account_id, family_name, given_names, sex) values
  ('00000000-0000-4000-8000-2f0000000001', '00000000-0000-4000-8000-2a0000000031', 'Clinician', 'Reg', 'female');
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-2f0000000002', '00000000-0000-4000-8000-2f0000000001', 'Dr Reg', 'active');
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, expires_on) values
  ('00000000-0000-4000-8000-2f0000000002', 'registration', 'TAP council', 'TAP-REG', 'verified', current_date + 365);
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code) values
  ('00000000-0000-4000-8000-2f0000000003', '00000000-0000-4000-8000-2f0000000002', '00000000-0000-4000-8000-2b0000000001', 'doctor');

-- ── Registration is closed by default ───────────────────────────────────────────────────────────

select is((select column_default from information_schema.columns where table_schema = 'patient'
  and table_name = 'registration_policy' and column_name = 'registration_enabled'), 'false', 'registration is closed by default');
select is((select column_default from information_schema.columns where table_schema = 'patient'
  and table_name = 'registration_policy' and column_name = 'adult_age'), null, 'no adult age until counsel sets one');
-- As on a hosted project (seed.sql opens it on the local stack).
update patient.registration_policy set registration_enabled = false, assisted_enrolment_enabled = false, adult_age = null,
  privacy_notice_version = null, synthetic = false where singleton;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select * from api.register_patient('00000000-0000-4000-8000-2c0000000001', '00000000-0000-4000-8000-2d0000000001',
  'Ndongo', 'Paul', '1985-01-01', 'exact', 'male', '+237670000001', 'Kano', null, null, 'fr', 'TAP-1')$$,
  '42501', 'REGISTRATION_CLOSED', 'nobody registers while registration is closed');
select is((select count(*)::int from patient.registration_policy), 1, 'a signed-in user reads the registration switch');
select throws_ok($$update patient.registration_policy set registration_enabled = true where singleton$$, '42501', null,
  'and cannot open it');
reset role;
set local role anon;
select throws_ok($$select 1 from patient.registration_policy$$, '42501', null, 'anon cannot read it');
reset role;

-- SYNTHETIC rules for this test only (seed.sql does the same on the local stack).
update patient.registration_policy set registration_enabled = true, assisted_enrolment_enabled = true, adult_age = 18,
  privacy_notice_version = 'TAP-1', synthetic = true where singleton;

-- ── Self-registration, retries, the JoRapha ID ──────────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select * from api.register_patient('00000000-0000-4000-8000-2c0000000001', '00000000-0000-4000-8000-2d0000000001',
  'Ndongo', 'Paul', '1985-01-01', 'exact', 'male', '+237670000001', 'Kano', null, null, 'fr', 'OLD')$$,
  '22023', 'NOTICE_OUTDATED', 'the current privacy notice must be accepted');
select throws_ok($$select * from api.register_patient('00000000-0000-4000-8000-2c0000000001', '00000000-0000-4000-8000-2d0000000001',
  'Ndongo', 'Paul', '1985-01-01', 'exact', 'male', '+33600000000', 'Kano', null, null, 'fr', 'TAP-1')$$,
  '22023', 'PHONE_INVALID', 'only Cameroon phone numbers');
select lives_ok($$select * from api.register_patient('00000000-0000-4000-8000-2c0000000001', '00000000-0000-4000-8000-2d0000000001',
  'Ndongo', 'Paul', '1985-01-01', 'exact', 'male', '+237670000001', 'Kano', null, null, 'fr', 'TAP-1')$$,
  'P1 registers');
select is((select patient_id from api.register_patient('00000000-0000-4000-8000-2c0000000001', '00000000-0000-4000-8000-2d0000000001',
  'Ndongo', 'Paul', '1985-01-01', 'exact', 'male', '+237670000001', 'Kano', null, null, 'fr', 'TAP-1')),
  '00000000-0000-4000-8000-2c0000000001'::uuid, 'a retry with the same key returns the same record');
select throws_ok($$select * from api.register_patient('00000000-0000-4000-8000-2c00000000ff', '00000000-0000-4000-8000-2d0000000001',
  'Ndongo', 'Paul', '1985-01-01', 'exact', 'male', '+237670000001', 'Kano', null, null, 'fr', 'TAP-1')$$,
  '22023', 'IDEMPOTENCY_KEY_REUSED', 'a key reused for another record is refused');
select is((select patient_id from api.register_patient('00000000-0000-4000-8000-2c00000000fe', '00000000-0000-4000-8000-2d00000000fe',
  'Ndongo', 'Paul', '1985-01-01', 'exact', 'male', '+237670000001', 'Kano', null, null, 'fr', 'TAP-1')),
  '00000000-0000-4000-8000-2c0000000001'::uuid, 'registering again returns the first record, never a second one');
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-2c0000000001'), 1,
  'P1 reads their own record');
reset role;
select is((select count(*)::int from patient.patient as pa join identity.person as pe on pe.id = pa.person_id
  where pe.user_account_id = '00000000-0000-4000-8000-2a0000000001'), 1, 'one patient record for the account');
select ok((select jorapha_id from patient.patient where id = '00000000-0000-4000-8000-2c0000000001')
  ~ '^JR-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]$', 'a JoRapha ID is assigned');
select is((select private.jorapha_check_char(replace(substr(jorapha_id, 4, 9), '-', '')) = right(jorapha_id, 1)
  from patient.patient where id = '00000000-0000-4000-8000-2c0000000001'), true, 'its check character is valid');
select is(private.jorapha_check_char('ABCD2345'), private.jorapha_check_char('ABCD2345'), 'the check is stable');
select isnt(private.jorapha_check_char('ABCD2345'), private.jorapha_check_char('ABCD2354'), 'a swap changes the check');
select isnt(private.jorapha_check_char('ABCD2345'), private.jorapha_check_char('ABCD2346'), 'one wrong character changes it');
select ok(exists (select 1 from identity.membership where user_account_id = '00000000-0000-4000-8000-2a0000000001'
  and role = 'patient'), 'P1 now holds the patient role');
select is((select registration_channel || '/' || identity_confirmation_method from patient.patient
  where id = '00000000-0000-4000-8000-2c0000000001'), 'self/self_declared', 'self-registration does not prove identity');

-- P2 and P3: the same person registered twice (near-identical details).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select * from api.register_patient('00000000-0000-4000-8000-2c0000000002', '00000000-0000-4000-8000-2d0000000002',
  'Mballa', 'Jeanne', '1990-04-12', 'exact', 'female', '+237670000002', 'Kano', null, null, 'fr', 'TAP-1')$$, 'P2 registers');
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-2c0000000001'), 0,
  'P2 cannot read P1');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select * from api.register_patient('00000000-0000-4000-8000-2c0000000003', '00000000-0000-4000-8000-2d0000000003',
  'MBALLA', 'Jéanne', '1990-04-12', 'exact', 'female', '+237690000003', 'kano', null, null, 'fr', 'TAP-1')$$,
  'P3 registers with near-identical details, and is told nothing about it');
select throws_ok($$select 1 from patient.duplicate_candidate$$, '42501', null, 'patients cannot read possible duplicates');
reset role;

-- ── Acceptance: the duplicate check flags a near-identical record ───────────────────────────────

select is((select count(*)::int from patient.duplicate_candidate
  where patient_id = '00000000-0000-4000-8000-2c0000000003' and candidate_patient_id = '00000000-0000-4000-8000-2c0000000002'
    and status = 'open' and score >= 60), 1, 'ACCEPTANCE: the near-identical record is flagged for review');
select is((select count(*)::int from patient.duplicate_candidate where '00000000-0000-4000-8000-2c0000000001' in
  (patient_id, candidate_patient_id)), 0, 'an unrelated record is not flagged');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000011","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select ok((select count(*) from api.find_possible_duplicates('Mballa', 'Jeanne', '1990-04-12', 'female', 'Kano')) >= 2,
  'a records reviewer finds both records');
select ok((select bool_and(score >= 50) from api.find_possible_duplicates('Mballa', 'Jeanne', '1990-04-12', 'female', 'Kano')),
  'with a score');
select ok(jsonb_array_length(api.records_review_queue() -> 'duplicates') >= 1, 'the flag is in the review queue');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000011","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select * from api.find_possible_duplicates('Mballa', 'Jeanne')$$, '42501', null,
  'a reviewer without MFA cannot search');
select throws_ok($$select api.records_review_queue()$$, '42501', null, 'or open the queue');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select * from api.find_possible_duplicates('Mballa', 'Jeanne')$$, '42501', null,
  'a patient cannot search for other patients');
reset role;

-- ── Acceptance: a caregiver sees the child's record ─────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select * from api.register_dependant('00000000-0000-4000-8000-2c0000000004', '00000000-0000-4000-8000-2d0000000004',
  '00000000-0000-4000-8000-2e0000000001', 'parent', 'Ndongo', 'Petit', (current_date - interval '5 years')::date, 'exact',
  'male', 'Kano', 'TAP-1')$$, 'P1 adds a child');
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-2c0000000004'), 0,
  'the child''s record stays closed until a reviewer checks the evidence');
select is((select verification_status from patient.related_person where id = '00000000-0000-4000-8000-2e0000000001'),
  'pending', 'P1 sees their own pending request');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select * from api.register_dependant('00000000-0000-4000-8000-2c00000000aa', '00000000-0000-4000-8000-2d00000000aa',
  '00000000-0000-4000-8000-2e00000000aa', 'spouse', 'X', 'Y', '2020-01-01', 'exact', 'male', null, 'TAP-1')$$,
  '22023', 'RELATIONSHIP_INVALID', 'only a parent or legal guardian adds a child');
select throws_ok($$select api.decide_caregiver_link('00000000-0000-4000-8000-2e0000000001', true, 'document_seen_in_person', 'seen')$$,
  '42501', null, 'a patient cannot verify a caregiver');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000011","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.decide_caregiver_link('00000000-0000-4000-8000-2e0000000001', true, null, 'birth certificate seen')$$,
  '22023', 'METHOD_REQUIRED', 'the reviewer says how the evidence was checked');
select lives_ok($$select api.decide_caregiver_link('00000000-0000-4000-8000-2e0000000001', true, 'document_seen_in_person',
  'birth certificate seen at the centre')$$, 'a records reviewer verifies the parent');
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-2c0000000004'), 0,
  'the reviewer does not gain access to the record');
reset role;
select is((select valid_to::date from patient.related_person where id = '00000000-0000-4000-8000-2e0000000001'),
  ((current_date - interval '5 years')::date + interval '18 years')::date, 'the access ends when the child becomes an adult');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-2c0000000004'), 1,
  'ACCEPTANCE: the caregiver sees the child''s record');
select is((select count(*)::int from identity.person as pe join patient.patient as pa on pa.person_id = pe.id
  where pa.id = '00000000-0000-4000-8000-2c0000000004'), 1, 'including the child''s details');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-2c0000000004'), 0,
  'another patient does not');
reset role;
update patient.registration_policy set adult_age = null where singleton;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-2c0000000004'), 0,
  'without an adult age from counsel, no guardian access at all');
reset role;
update patient.registration_policy set adult_age = 18 where singleton;

-- ── Acceptance: no access to an adult relative without authority ────────────────────────────────

select set_config('tap.p2_id', (select jorapha_id from patient.patient where id = '00000000-0000-4000-8000-2c0000000002'), true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select api.request_caregiver_access('00000000-0000-4000-8000-2e0000000002', current_setting('tap.p2_id'),
  'Wrong', 'spouse', array['view_record'])$$, 'a request with a wrong family name gets the same answer');
select lives_ok($$select api.request_caregiver_access('00000000-0000-4000-8000-2e0000000003', current_setting('tap.p2_id'),
  'Mballa', 'spouse', array['view_record'])$$, 'P1 asks P2 for access');
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-2c0000000002'), 0,
  'ACCEPTANCE: the caregiver cannot see the adult relative without authority');
select throws_ok($$select api.answer_caregiver_request('00000000-0000-4000-8000-2e0000000003', true, 12)$$, '42501', null,
  'the requester cannot approve their own request');
select throws_ok($$select api.request_caregiver_access('00000000-0000-4000-8000-2e00000000ab', current_setting('tap.p2_id'),
  'Mballa', 'spouse', array['give_consent'])$$, '22023', 'REQUEST_INVALID', 'nobody can ask to consent for an adult');
select is(jsonb_array_length(api.my_care_links() -> 'requests'), 2,
  'a matched and an unmatched request look exactly the same to the requester');
select throws_ok($$select 1 from patient.access_request$$, '42501', null, 'who cannot read the requests themselves');
select is((select count(*)::int from jsonb_array_elements(api.my_care_links() -> 'as_caregiver') as e
  where e ->> 'name' = 'Petit Ndongo'), 1, 'the child the caregiver registered is named');
reset role;
select is((select count(*)::int from patient.access_request where id = '00000000-0000-4000-8000-2e0000000002'
  and patient_id is null), 1, 'the wrong family name matched nobody');
select is((select count(*)::int from notification.outbox where template_code = 'caregiver_requested'
  and recipient_user_id = '00000000-0000-4000-8000-2a0000000002'), 1, 'P2 is told about the request');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.answer_caregiver_request('00000000-0000-4000-8000-2e0000000003', true, 12)$$, '42501', null,
  'another person cannot approve for P2');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.answer_caregiver_request('00000000-0000-4000-8000-2e0000000003', true, 13)$$, '22023',
  'DURATION_INVALID', 'access is approved for 12 months at most');
reset role;
update patient.registration_policy set adult_age = null where singleton;
set local role authenticated;
select throws_ok($$select api.answer_caregiver_request('00000000-0000-4000-8000-2e0000000003', true, 6)$$, '22023',
  'AGE_RULES_MISSING', 'nobody approves while their adulthood is not known');
reset role;
update patient.registration_policy set adult_age = 18 where singleton;
set local role authenticated;
select lives_ok($$select api.answer_caregiver_request('00000000-0000-4000-8000-2e0000000003', true, 6)$$, 'P2 approves');
reset role;
select set_config('tap.link', (select link_id::text from patient.access_request
  where id = '00000000-0000-4000-8000-2e0000000003'), true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-2c0000000002'), 1,
  'with the adult''s approval, the caregiver sees the record');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select api.end_caregiver_access(current_setting('tap.link')::uuid, 'no longer needed')$$,
  'P2 ends the access at any time');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-2c0000000002'), 0,
  'ACCEPTANCE: the withdrawn consent blocks the caregiver at once');
reset role;
select is((select count(*)::int from patient.consent where recipient_related_person_id = current_setting('tap.link')::uuid
  and status = 'withdrawn'), 1, 'the withdrawal is a new consent version');
-- A person whose adulthood is not known is never asked.
update patient.registration_policy set adult_age = null where singleton;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select api.request_caregiver_access('00000000-0000-4000-8000-2e0000000004', current_setting('tap.p2_id'),
  'Mballa', 'spouse', array['view_record'])$$, 'a request while the adult age is unknown');
reset role;
update patient.registration_policy set adult_age = 18 where singleton;
select is((select patient_id from patient.access_request where id = '00000000-0000-4000-8000-2e0000000004'), null,
  'reaches nobody');

-- Guardian consent for a child, and caregiver_access only through an approval.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select api.record_consent('00000000-0000-4000-8000-2d0000000040', '00000000-0000-4000-8000-2c0000000004',
  'platform_care', 'TAP-1', p_grantor_related_person_id => '00000000-0000-4000-8000-2e0000000001')$$,
  'a verified parent consents to care for the child');
reset role;
update patient.registration_policy set adult_age = null where singleton;
set local role authenticated;
select throws_ok($$select api.record_consent('00000000-0000-4000-8000-2d0000000041', '00000000-0000-4000-8000-2c0000000004',
  'sms_contact', 'TAP-1', p_grantor_related_person_id => '00000000-0000-4000-8000-2e0000000001')$$, '42501', null,
  'without an adult age, the parent can no longer consent');
reset role;
update patient.registration_policy set adult_age = 18 where singleton;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.record_consent('00000000-0000-4000-8000-2d0000000042', '00000000-0000-4000-8000-2c0000000002',
  'caregiver_access', 'TAP-1')$$, '22023', 'CONSENT_PURPOSE_INVALID', 'caregiver access is never recorded directly');
reset role;

-- ── Acceptance: withdrawn consent blocks a clinician's later access ─────────────────────────────

insert into clinical.care_relationship (patient_id, practitioner_role_id, basis, valid_to) values
  ('00000000-0000-4000-8000-2c0000000002', '00000000-0000-4000-8000-2f0000000003', 'appointment', now() + interval '1 day');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select ok(not private.can_read_clinical('00000000-0000-4000-8000-2c0000000002'),
  'a care relationship alone does not open the record: the care consent is missing');
select throws_ok($$select api.start_encounter('00000000-0000-4000-8000-2c0000000002', '00000000-0000-4000-8000-2f0000000003',
  '00000000-0000-4000-8000-2d0000000060')$$, '42501', 'NO_CONSENT', 'nor can an encounter start');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select api.record_consent('00000000-0000-4000-8000-2d0000000050', '00000000-0000-4000-8000-2c0000000002',
  'platform_care', 'TAP-1')$$, 'P2 consents to care');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select ok(private.can_read_clinical('00000000-0000-4000-8000-2c0000000002'), 'with consent, the treating clinician reads');
select lives_ok($$select api.start_encounter('00000000-0000-4000-8000-2c0000000002', '00000000-0000-4000-8000-2f0000000003',
  '00000000-0000-4000-8000-2d0000000061')$$, 'and starts an encounter');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select api.withdraw_consent('00000000-0000-4000-8000-2d0000000050', '00000000-0000-4000-8000-2d0000000051',
  'I withdraw')$$, 'P2 withdraws the care consent');
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-2c0000000002'), 1,
  'the patient always sees their own record');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select ok(not private.can_read_clinical('00000000-0000-4000-8000-2c0000000002'),
  'ACCEPTANCE: the withdrawn consent blocks the clinician''s later access');
select is((select count(*)::int from clinical.encounter where patient_id = '00000000-0000-4000-8000-2c0000000002'), 0,
  'the earlier encounter is no longer shared');
select throws_ok($$select api.start_encounter('00000000-0000-4000-8000-2c0000000002', '00000000-0000-4000-8000-2f0000000003',
  '00000000-0000-4000-8000-2d0000000062')$$, '42501', 'NO_CONSENT', 'and no new encounter starts');
select lives_ok($$select api.break_glass('00000000-0000-4000-8000-2c0000000002', '00000000-0000-4000-8000-2f0000000003',
  'unconscious patient brought to the emergency room')$$, 'audited emergency access still works');
select ok(private.can_read_clinical('00000000-0000-4000-8000-2c0000000002'), 'so care is never delayed');
reset role;

-- ── Identity corrections and contact details ────────────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$update identity.person set family_name = 'Other' where user_account_id = auth.uid()$$, '42501', null,
  'a patient cannot change their name directly');
select lives_ok($$select api.request_identity_correction('00000000-0000-4000-8000-2d0000000070', '00000000-0000-4000-8000-2c0000000002',
  'Mballa Ngo', null, null, null, null, 'married name')$$, 'P2 asks for a correction');
select lives_ok($$select api.update_contact_details('00000000-0000-4000-8000-2c0000000002', '+237670000022', 'en', 'Kano', null, null)$$,
  'P2 changes their contact details directly');
select lives_ok($$select api.add_emergency_contact('00000000-0000-4000-8000-2d0000000080', '00000000-0000-4000-8000-2c0000000002',
  'Test Contact', '+237670000099', 'sister')$$, 'P2 adds an emergency contact');
select is((select count(*)::int from patient.emergency_contact where patient_id = '00000000-0000-4000-8000-2c0000000002'), 1,
  'P2 reads it');
select is((select count(*)::int from patient.identity_correction where patient_id = '00000000-0000-4000-8000-2c0000000002'), 1,
  'P2 reads their own correction request');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from patient.emergency_contact where patient_id = '00000000-0000-4000-8000-2c0000000002'), 0,
  'another patient does not');
select is((select count(*)::int from patient.identity_correction where patient_id = '00000000-0000-4000-8000-2c0000000002'), 0,
  'nor the correction');
select throws_ok($$select api.update_contact_details('00000000-0000-4000-8000-2c0000000002', null, 'fr', null, null, null)$$,
  '42501', null, 'nor change P2''s details');
select throws_ok($$select api.end_emergency_contact('00000000-0000-4000-8000-2d0000000080')$$, '42501', null,
  'nor remove P2''s emergency contact');
select throws_ok($$select api.decide_identity_correction('00000000-0000-4000-8000-2d0000000070', true, 'not a reviewer')$$,
  '42501', null, 'nor decide a correction');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from patient.emergency_contact where patient_id = '00000000-0000-4000-8000-2c0000000002'), 1,
  'the treating clinician reads the emergency contact');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000011","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from patient.emergency_contact where patient_id = '00000000-0000-4000-8000-2c0000000002'), 0,
  'unrelated staff do not');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select api.add_emergency_contact('00000000-0000-4000-8000-2d0000000081', '00000000-0000-4000-8000-2c0000000004',
  'Test Aunt', '+237670000098', 'aunt')$$, 'a parent adds an emergency contact for the child');
select is((select count(*)::int from patient.emergency_contact where patient_id = '00000000-0000-4000-8000-2c0000000004'), 1,
  'a caregiver allowed to manage the profile reads it');
select throws_ok($$select api.request_identity_correction('00000000-0000-4000-8000-2d0000000071', '00000000-0000-4000-8000-2c0000000002',
  'Other', null, null, null, null, 'not mine')$$, '42501', null, 'someone unrelated cannot ask for a correction');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select api.end_emergency_contact('00000000-0000-4000-8000-2d0000000080')$$,
  'P2 removes an emergency contact');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000011","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.decide_identity_correction('00000000-0000-4000-8000-2d0000000070', true, 'marriage certificate seen')$$,
  'a records reviewer applies the correction');
reset role;
select is((select family_name from identity.person where user_account_id = '00000000-0000-4000-8000-2a0000000002'),
  'Mballa Ngo', 'the name is corrected');
select is((select phone from identity.person where user_account_id = '00000000-0000-4000-8000-2a0000000002'),
  '+237670000022', 'and the phone changed');

-- ── CHW enrolment ───────────────────────────────────────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select * from api.enrol_patient('00000000-0000-4000-8000-2c0000000005', '00000000-0000-4000-8000-2d0000000005',
  '00000000-0000-4000-8000-2b0000000004', null, 'Mballa', 'Jeanne', '1990-04-12', 'exact', 'female', null, 'Kano',
  'known_to_worker', 'household visit', '00000000-0000-4000-8000-2d0000000090', 'TAP-1', 'consent/tap.pdf',
  '00000000-0000-4000-8000-2b0000000005')$$, '42501', null, 'only the CHW of the catchment enrols');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000021","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select * from api.enrol_patient('00000000-0000-4000-8000-2c0000000005', '00000000-0000-4000-8000-2d0000000005',
  '00000000-0000-4000-8000-2b0000000004', null, 'Mballa', 'Jeanne', '1990-04-12', 'exact', 'female', null, 'Kano',
  'known_to_worker', 'household visit', '00000000-0000-4000-8000-2d0000000090', 'TAP-1', '',
  '00000000-0000-4000-8000-2b0000000005')$$, '22023', 'CONSENT_EVIDENCE_REQUIRED', 'assisted consent needs evidence');
select lives_ok($$select * from api.enrol_patient('00000000-0000-4000-8000-2c0000000005', '00000000-0000-4000-8000-2d0000000005',
  '00000000-0000-4000-8000-2b0000000004', null, 'Mballa', 'Jeanne', '1990-04-12', 'exact', 'female', null, 'Kano',
  'known_to_worker', 'household visit', '00000000-0000-4000-8000-2d0000000090', 'TAP-1', 'consent/tap.pdf',
  '00000000-0000-4000-8000-2b0000000005')$$, 'the CHW enrols a person without a login');
select lives_ok($$select * from api.enrol_patient('00000000-0000-4000-8000-2c0000000005', '00000000-0000-4000-8000-2d0000000005',
  '00000000-0000-4000-8000-2b0000000004', null, 'Mballa', 'Jeanne', '1990-04-12', 'exact', 'female', null, 'Kano',
  'known_to_worker', 'household visit', '00000000-0000-4000-8000-2d0000000090', 'TAP-1', 'consent/tap.pdf',
  '00000000-0000-4000-8000-2b0000000005')$$, 'a retry is accepted');
select ok((select count(*) from api.find_possible_duplicates('Mballa', 'Jeanne', '1990-04-12', 'female', 'Kano')) = 1,
  'a CHW finds possible duplicates only in their own catchment');
reset role;
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-2c0000000005'), 1,
  'one record after the retry');
select is((select assisted_by_user_id::text || '/' || identity_confirmation_method from patient.patient
  where id = '00000000-0000-4000-8000-2c0000000005'), '00000000-0000-4000-8000-2a0000000021/known_to_worker',
  'the record shows who helped and how identity was confirmed');
select is((select count(*)::int from community.household_member where patient_id = '00000000-0000-4000-8000-2c0000000005')
  + (select count(*)::int from patient.consent where patient_id = '00000000-0000-4000-8000-2c0000000005'
     and grantor_kind = 'assisted_chw'), 2, 'the household link and the consent were saved with it');

-- ── Legal documents over an adult without an account ────────────────────────────────────────────

select set_config('tap.enrolled_id', (select jorapha_id from patient.patient where id = '00000000-0000-4000-8000-2c0000000005'), true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select api.request_caregiver_access('00000000-0000-4000-8000-2e0000000005',
  current_setting('tap.enrolled_id'), 'Mballa', 'legal_guardian', array['view_record'],
  'synthetic court decision naming the guardian')$$, 'P1 asks with legal documents');
reset role;
select is((select patient_id from patient.access_request where id = '00000000-0000-4000-8000-2e0000000005'), '00000000-0000-4000-8000-2c0000000005'::uuid,
  'legal documents can reach an adult without an account');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000011","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.decide_access_request('00000000-0000-4000-8000-2e0000000005', true, 'document_file_checked',
  'court decision')$$, '22023', 'METHOD_REQUIRED', 'only an original seen in person counts while no file can be stored');
select lives_ok($$select api.decide_access_request('00000000-0000-4000-8000-2e0000000005', true, 'document_seen_in_person',
  'court decision seen at the centre', current_date + 30)$$, 'a records reviewer verifies the legal documents');
reset role;
select set_config('tap.legal_link', (select link_id::text from patient.access_request
  where id = '00000000-0000-4000-8000-2e0000000005'), true);
select is((select (valid_to::date - current_date) from patient.related_person where id = current_setting('tap.legal_link')::uuid),
  30, 'until the documents end');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-2c0000000005'), 1, 'the legal guardian sees the record');
select throws_ok($$select api.end_caregiver_access(current_setting('tap.legal_link')::uuid, 'mine')$$, '42501', null,
  'and cannot end a legal authority themselves');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000011","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.revoke_caregiver_link(current_setting('tap.legal_link')::uuid, 'documents withdrawn')$$,
  'a records reviewer ends it early');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-2c0000000005'), 0, 'the access ends at once');
reset role;

-- ── Duplicates that are different people ────────────────────────────────────────────────────────

select set_config('tap.dup', (select id::text from patient.duplicate_candidate
  where patient_id = '00000000-0000-4000-8000-2c0000000003' and candidate_patient_id = '00000000-0000-4000-8000-2c0000000002'), true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.close_duplicate_candidate(current_setting('tap.dup')::uuid, 'not the same')$$, '42501', null,
  'a patient cannot close a possible duplicate');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000011","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.close_duplicate_candidate(current_setting('tap.dup')::uuid, 'different phone owners')$$,
  'a reviewer records that two records are different people');
reset role;
select is((select status from patient.duplicate_candidate where id = current_setting('tap.dup')::uuid), 'not_duplicate',
  'the flag is closed, nothing is merged');

-- ── Merges need two reviewers and never lose data ───────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000011","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.propose_merge('00000000-0000-4000-8000-2d00000000a1', '00000000-0000-4000-8000-2c0000000005',
  '00000000-0000-4000-8000-2c0000000002', 'same person, checked during a visit')$$, '22023', 'MERGE_CLINICAL_DATA',
  'a record with clinical data is never merged');
select throws_ok($$select api.propose_merge('00000000-0000-4000-8000-2d00000000a2', '00000000-0000-4000-8000-2c0000000003',
  '00000000-0000-4000-8000-2c0000000005', 'same person, checked during a visit')$$, '22023', 'MERGE_ACCOUNTS',
  'a record with an account is never merged away');
select lives_ok($$select api.propose_merge('00000000-0000-4000-8000-2d00000000a3', '00000000-0000-4000-8000-2c0000000005',
  '00000000-0000-4000-8000-2c0000000003', 'same person, checked during a visit')$$, 'a reviewer proposes a merge');
select throws_ok($$select api.decide_merge('00000000-0000-4000-8000-2d00000000a3', true, 'agreed')$$, '42501',
  'SECOND_REVIEWER_REQUIRED', 'the same reviewer cannot approve it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000012","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.decide_merge('00000000-0000-4000-8000-2d00000000a3', false, 'not convinced yet'), 'rejected',
  'a second reviewer can refuse it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000011","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.propose_merge('00000000-0000-4000-8000-2d00000000a6', '00000000-0000-4000-8000-2c0000000005',
  '00000000-0000-4000-8000-2c0000000003', 'same person, confirmed by a second visit')$$, 'and it is proposed again');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000012","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.decide_merge('00000000-0000-4000-8000-2d00000000a6', true, 'checked the visit note'), 'approved',
  'a second reviewer approves');
reset role;
select is((select status || '>' || merged_into_id::text from patient.patient where id = '00000000-0000-4000-8000-2c0000000005'),
  'merged>00000000-0000-4000-8000-2c0000000003', 'the duplicate points to the record that stays');
select is((select count(*)::int from patient.consent where patient_id = '00000000-0000-4000-8000-2c0000000003'), 0,
  'no consent is copied to the record that stays');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-2a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.propose_merge('00000000-0000-4000-8000-2d00000000a4', '00000000-0000-4000-8000-2c0000000003',
  '00000000-0000-4000-8000-2c0000000002', 'same person')$$, '42501', null, 'a patient cannot propose a merge');
select throws_ok($$select 1 from patient.merge_request$$, '42501', null, 'or read merge requests');
reset role;

select * from finish();
rollback;
