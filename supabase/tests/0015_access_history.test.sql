-- pgTAP: 0026_access_history (playbook Step 1.3). Who used my record, logged chart reads, break-glass review.
--   users  …4a00000000NN  01 patient P · 02 caregiver of P · 03 another patient · 31 clinician · 41 platform admin ·
--                         42 platform support
begin;

create extension if not exists pgtap with schema extensions;

select plan(27);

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
  ('00000000-0000-4000-8000-4a0000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.hist.p@jorapha.test'),
  ('00000000-0000-4000-8000-4a0000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.hist.cg@jorapha.test'),
  ('00000000-0000-4000-8000-4a0000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.hist.o@jorapha.test'),
  ('00000000-0000-4000-8000-4a0000000031', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.hist.dr@jorapha.test'),
  ('00000000-0000-4000-8000-4a0000000041', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.hist.admin@jorapha.test'),
  ('00000000-0000-4000-8000-4a0000000042', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.hist.support@jorapha.test');

insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-4b0000000001', 'health_centre', 'TAP History Centre', 'verified',
   '00000000-0000-4000-8000-4a0000000041', now(), 'active');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-4a0000000041', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-4a0000000042', 'platform_support', null, '00000000-0000-4000-8000-4a0000000041'),
  ('00000000-0000-4000-8000-4a0000000031', 'clinician', '00000000-0000-4000-8000-4b0000000001', '00000000-0000-4000-8000-4a0000000041');

insert into identity.person (id, user_account_id, family_name, given_names, sex) values
  ('00000000-0000-4000-8000-4c0000000001', '00000000-0000-4000-8000-4a0000000001', 'Patient', 'History', 'female'),
  ('00000000-0000-4000-8000-4c0000000002', '00000000-0000-4000-8000-4a0000000002', 'Caregiver', 'History', 'male'),
  ('00000000-0000-4000-8000-4c0000000003', '00000000-0000-4000-8000-4a0000000003', 'Other', 'History', 'male'),
  ('00000000-0000-4000-8000-4c0000000031', '00000000-0000-4000-8000-4a0000000031', 'Clinician', 'History', 'female');
insert into patient.patient (id, person_id) values
  ('00000000-0000-4000-8000-4d0000000001', '00000000-0000-4000-8000-4c0000000001'),
  ('00000000-0000-4000-8000-4d0000000003', '00000000-0000-4000-8000-4c0000000003');
insert into patient.related_person (patient_id, person_id, relationship, authority_scope, verification_status,
  verified_by, verified_at) values
  ('00000000-0000-4000-8000-4d0000000001', '00000000-0000-4000-8000-4c0000000002', 'spouse', array['view_record'],
   'verified', '00000000-0000-4000-8000-4a0000000041', now());
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-4e0000000001', '00000000-0000-4000-8000-4c0000000031', 'Dr History', 'active');
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, expires_on) values
  ('00000000-0000-4000-8000-4e0000000001', 'registration', 'TAP council', 'TAP-HIST', 'verified', current_date + 365);
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code) values
  ('00000000-0000-4000-8000-4e0000000002', '00000000-0000-4000-8000-4e0000000001', '00000000-0000-4000-8000-4b0000000001', 'doctor');
insert into clinical.care_relationship (patient_id, practitioner_role_id, basis, valid_to) values
  ('00000000-0000-4000-8000-4d0000000001', '00000000-0000-4000-8000-4e0000000002', 'appointment', now() + interval '1 day');
insert into patient.consent (patient_id, purpose, policy_text_version) values
  ('00000000-0000-4000-8000-4d0000000001', 'platform_care', 'v1');

-- ── Chart reads are logged ──────────────────────────────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-4a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.get_patient_summary('00000000-0000-4000-8000-4d0000000001', 'curiosity')$$, '22023',
  'PURPOSE_REQUIRED', 'a read needs a purpose');
select is(api.get_patient_summary('00000000-0000-4000-8000-4d0000000001', 'care') ->> 'family_name', 'Patient',
  'the treating clinician reads the summary');
select is(api.get_patient_summary('00000000-0000-4000-8000-4d0000000003', 'care') ->> 'error', 'not_allowed',
  'but not another patient''s (a plain refusal, so it is not rolled back)');
select throws_ok($$select api.get_patient_summary('00000000-0000-4000-8000-4d0000000001', 'emergency')$$, '22023',
  'PURPOSE_REQUIRED', 'a clinician says emergency only during a break-glass access');
reset role;
select is((select count(*)::int from audit.audit_event where entity_table = 'patient_summary' and outcome = 'success'
  and patient_id = '00000000-0000-4000-8000-4d0000000001' and purpose_of_use = 'care'), 1, 'the read is recorded with its purpose');
select is((select count(*)::int from audit.audit_event where entity_table = 'patient_summary' and outcome = 'denied'
  and patient_id is null), 1, 'the refused read too, without confirming the record');

-- ── Who used my record ──────────────────────────────────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-4a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from api.my_access_history() where actor_name = 'Dr History' and purpose = 'care'
  and action = 'read'), 1, 'the patient sees that their clinician read the record, and why');
select is(api.get_patient_summary('00000000-0000-4000-8000-4d0000000001', 'own_record') ->> 'given_names', 'History',
  'the patient reads their own summary');
select is((select count(*)::int from api.my_access_history() where by_me), 1, 'and sees their own read as theirs');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-4a0000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select ok((select count(*) from api.my_access_history('00000000-0000-4000-8000-4d0000000001')) >= 2,
  'a caregiver sees the history of the person they help');
select throws_ok($$select * from api.my_access_history('00000000-0000-4000-8000-4d0000000003')$$, '42501', null,
  'but not of anyone else');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-4a0000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select * from api.my_access_history('00000000-0000-4000-8000-4d0000000001')$$, '42501', null,
  'another patient cannot see it');
select is((select count(*)::int from api.my_access_history() where actor_name = 'Dr History'), 0,
  'and their own history shows nothing of P');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-4a0000000042","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select * from api.my_access_history('00000000-0000-4000-8000-4d0000000001')$$, '42501', null,
  'platform support cannot see a patient''s history');
reset role;

-- ── Break-glass: 60 minutes, then a review ──────────────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-4a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select set_config('tap.bg', api.break_glass('00000000-0000-4000-8000-4d0000000003', '00000000-0000-4000-8000-4e0000000002',
  'unconscious patient brought in by family')::text, true);
select throws_ok($$select api.review_break_glass(current_setting('tap.bg')::uuid, 'appropriate', 'fine')$$, '42501', null,
  'a clinician cannot review break-glass');
select is(api.get_patient_summary('00000000-0000-4000-8000-4d0000000003', 'emergency') ->> 'family_name', 'Other',
  'during break-glass the clinician reads for an emergency');
reset role;
select is((select valid_to - created_at from clinical.care_relationship where id = current_setting('tap.bg')::uuid),
  interval '60 minutes', 'break-glass lasts 60 minutes');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-4a0000000041","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select * from api.break_glass_queue()$$, '42501', null, 'an administrator without MFA cannot open the queue');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-4a0000000042","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select * from api.break_glass_queue()$$, '42501', null, 'nor can platform support');
select throws_ok($$select api.review_break_glass(current_setting('tap.bg')::uuid, 'appropriate', 'fine')$$, '42501', null,
  'or review it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-4a0000000041","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select patient_jorapha_id is not distinct from (select jorapha_id from patient.patient
  where id = '00000000-0000-4000-8000-4d0000000003') from api.break_glass_queue()
  where care_relationship_id = current_setting('tap.bg')::uuid), true, 'it waits in the review queue');
select throws_ok($$select api.review_break_glass(current_setting('tap.bg')::uuid, 'maybe', 'unsure')$$, '22023',
  'OUTCOME_REQUIRED', 'the outcome is one of two values');
select lives_ok($$select api.review_break_glass(current_setting('tap.bg')::uuid, 'appropriate', 'reason matches the emergency')$$,
  'a platform administrator reviews it');
select throws_ok($$select api.review_break_glass(current_setting('tap.bg')::uuid, 'appropriate', 'again')$$, '22023',
  'ALREADY_DECIDED', 'once');
select is((select count(*)::int from api.break_glass_queue() where care_relationship_id = current_setting('tap.bg')::uuid),
  0, 'and it leaves the waiting list');
select throws_ok($$select 1 from clinical.break_glass_review$$, '42501', null, 'the review table is not readable directly');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-4a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select * from api.break_glass_queue()$$, '42501', null, 'a patient cannot open the queue');
reset role;

select * from finish();
rollback;
