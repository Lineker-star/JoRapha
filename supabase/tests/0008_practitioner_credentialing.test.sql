-- pgTAP: practitioner credentialing (migration 0018, Step 2.3, RULE-01).
-- Run with: pnpm supabase test db   (needs the local stack: pnpm supabase start)
begin;

create extension if not exists pgtap with schema extensions;

select plan(161);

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

-- ── Fixtures (as postgres, no JWT) ──────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '', true);

insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-d00000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cred.applicant@jorapha.test'),
  ('00000000-0000-4000-8000-d00000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cred.reviewer@jorapha.test'),
  ('00000000-0000-4000-8000-d00000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cred.facility@jorapha.test'),
  ('00000000-0000-4000-8000-d00000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cred.patient@jorapha.test'),
  ('00000000-0000-4000-8000-d00000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cred.applicant2@jorapha.test'),
  ('00000000-0000-4000-8000-d00000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cred.otherfacility@jorapha.test'),
  ('00000000-0000-4000-8000-d00000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cred.clinician@jorapha.test'),
  ('00000000-0000-4000-8000-d00000000008', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cred.support@jorapha.test');

insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-e00000000001', 'health_centre', 'TAP Cred Centre', 'verified', '00000000-0000-4000-8000-d00000000002', now(), 'active'),
  ('00000000-0000-4000-8000-e00000000002', 'clinic', 'TAP Cred Other Clinic', 'verified', '00000000-0000-4000-8000-d00000000002', now(), 'active');

insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-d00000000002', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-d00000000008', 'platform_support', null, '00000000-0000-4000-8000-d00000000002'),
  ('00000000-0000-4000-8000-d00000000007', 'clinician', '00000000-0000-4000-8000-e00000000001', '00000000-0000-4000-8000-d00000000002'),
  ('00000000-0000-4000-8000-d00000000003', 'facility_admin', '00000000-0000-4000-8000-e00000000001', '00000000-0000-4000-8000-d00000000002'),
  ('00000000-0000-4000-8000-d00000000006', 'facility_admin', '00000000-0000-4000-8000-e00000000002', '00000000-0000-4000-8000-d00000000002');

insert into identity.person (id, user_account_id, family_name, given_names, sex) values
  ('00000000-0000-4000-8000-f00000000004', '00000000-0000-4000-8000-d00000000004', 'Patient', 'Cred', 'female'),
  ('00000000-0000-4000-8000-f00000000005', '00000000-0000-4000-8000-d00000000005', 'Applicant', 'Two', 'male'),
  ('00000000-0000-4000-8000-f00000000007', '00000000-0000-4000-8000-d00000000007', 'Clinician', 'Seven', 'female');
insert into patient.patient (id, person_id) values
  ('00000000-0000-4000-8000-f10000000004', '00000000-0000-4000-8000-f00000000004');
-- A second applicant who stays "applied" (for the staff-list check).
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-f20000000005', '00000000-0000-4000-8000-f00000000005', 'Applicant Two', 'applied');

-- An active practitioner with a verified registration, a role and a care relationship (for the suspension tests).
insert into provider.practitioner (id, person_id, display_name, status, status_reason) values
  ('00000000-0000-4000-8000-f20000000007', '00000000-0000-4000-8000-f00000000007', 'Dr Seven', 'active', 'internal note');
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, expires_on) values
  ('00000000-0000-4000-8000-f20000000007', 'registration', 'TAP council', 'TAP-7', 'verified', current_date + 365);
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code) values
  ('00000000-0000-4000-8000-f40000000007', '00000000-0000-4000-8000-f20000000007', '00000000-0000-4000-8000-e00000000001', 'doctor');
insert into clinical.care_relationship (patient_id, practitioner_role_id, basis, valid_to) values
  ('00000000-0000-4000-8000-f10000000004', '00000000-0000-4000-8000-f40000000007', 'appointment', now() + interval '1 day');
-- Since 0023 a clinician also needs the patient's active care consent.
insert into patient.consent (patient_id, purpose, policy_text_version) values
  ('00000000-0000-4000-8000-f10000000004', 'platform_care', 'v1');

-- Uploads are closed by default (0020; tested in 0010): open them here and reserve the names used below.
insert into provider.evidence_upload_gate (uploads_enabled) values (true)
on conflict (singleton) do update set uploads_enabled = true;
insert into provider.evidence_upload (user_account_id, path) values
  ('00000000-0000-4000-8000-d00000000001', '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf'),
  ('00000000-0000-4000-8000-d00000000001', '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000002.png'),
  ('00000000-0000-4000-8000-d00000000001', '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000003.pdf'),
  ('00000000-0000-4000-8000-d00000000001', '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000008.pdf');

create temporary table tap_ids (name text primary key, id uuid) on commit drop;
grant select, insert on tap_ids to authenticated;
create temporary table tap_versions (seen text) on commit drop; -- the file version a reviewer had on screen
grant select, insert on tap_versions to authenticated;

-- ── Evidence names and bucket policies (storage.objects) ────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select ok(private.own_evidence_path('00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf'), 'evidence <my id>/<uuid>.pdf is accepted');
select is((select count(*)::int from unnest(array[
    null, '', '00000000-0000-4000-8000-d00000000003/aaaaaaaa-0000-4000-8000-000000000001.pdf',
    '00000000-0000-4000-8000-d00000000001/../x.pdf', '00000000-0000-4000-8000-d00000000001/%2e%2e/00000000-0000-4000-8000-d00000000003/aaaaaaaa-0000-4000-8000-000000000001.pdf',
    '00000000-0000-4000-8000-d00000000001/nested/aaaaaaaa-0000-4000-8000-000000000001.pdf',
    '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf?download', '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf#x', '00000000-0000-4000-8000-d00000000001/registration.pdf',
    '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.html']) as p
  where private.own_evidence_path(p)), 0,
  'other folders, traversal (plain or encoded), nesting, queries, fragments and other names are refused');
select throws_ok($$select api.submit_practitioner_application('Ndongo', 'Paul', 'Dr Paul Ndongo', '+237650000010',
  'general_practice', '00000000-0000-4000-8000-e00000000001', '[{"kind":"registration","issuer":"Ordre National des Médecins du Cameroun","number":"ONMC-0001","evidence_path":"00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf"},{"kind":"qualification","issuer":"Université de Yaoundé I","number":"MD-2015","evidence_path":"00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000002.png"}]'::jsonb)$$, '22023', 'DOCUMENT_MISSING',
  'a document that was never uploaded is refused');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('credential-documents', '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf')$$, 'an applicant (MFA) uploads into their own folder');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('credential-documents', '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000002.png')$$, 'and a second document');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('credential-documents', '00000000-0000-4000-8000-d00000000003/aaaaaaaa-0000-4000-8000-000000000009.pdf')$$,
  '42501', null, 'an applicant cannot upload into another folder');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('credential-documents', '00000000-0000-4000-8000-d00000000001/%2e%2e/x.pdf')$$, '42501', null,
  'an encoded traversal name cannot be uploaded');
select is((select count(*)::int from storage.objects where bucket_id = 'credential-documents'
  and name = '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf'), 1, 'an applicant (MFA) reads their own document');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$insert into storage.objects (bucket_id, name) values ('credential-documents', '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000008.pdf')$$, '42501', null, 'uploading needs MFA');
select is((select count(*)::int from storage.objects where bucket_id = 'credential-documents'), 0,
  'reading documents needs MFA');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'credential-documents'
  and name = '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf'), 0, 'a reviewer has no direct Storage access');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'credential-documents'), 0,
  'a reviewer without MFA reads no document');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'credential-documents'), 0,
  'a facility admin never reads credential documents');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000008","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'credential-documents'), 0,
  'platform support never reads credential documents');
reset role;
update identity.user_account set status = 'suspended' where id = '00000000-0000-4000-8000-d00000000001';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$insert into storage.objects (bucket_id, name) values ('credential-documents', '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000008.pdf')$$, '42501', null, 'a suspended account cannot upload');
select is((select count(*)::int from storage.objects where bucket_id = 'credential-documents'), 0,
  'a suspended account reads no document');
reset role;
update identity.user_account set status = 'active' where id = '00000000-0000-4000-8000-d00000000001';

-- What the Edge Function records once it has checked and copied the files.
select api.record_sealed_evidence('00000000-0000-4000-8000-d00000000001', '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf', repeat('a', 64), 100, 'application/pdf', 'skipped_local');
select api.record_sealed_evidence('00000000-0000-4000-8000-d00000000001', '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000002.png', repeat('b', 64), 100, 'image/png', 'skipped_local');

-- ── Application ─────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.submit_practitioner_application('Ndongo', 'Paul', 'Dr Paul Ndongo', '+237650000010',
  'general_practice', '00000000-0000-4000-8000-e00000000001', '[{"kind":"registration","issuer":"Ordre National des Médecins du Cameroun","number":"ONMC-0001","evidence_path":"00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf"}]'::jsonb)$$, '42501', 'MFA_REQUIRED', 'applying needs MFA (staff account)');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.submit_practitioner_application('Ndongo', 'Paul', 'Dr Paul Ndongo', '+237650000010',
  'general_practice', '00000000-0000-4000-8000-e00000000001', '[{"kind":"qualification","issuer":"Université de Yaoundé I","number":"MD-2015","evidence_path":"00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000002.png"}]'::jsonb)$$, '22023', null, 'a registration credential is required');
select throws_ok($$select api.submit_practitioner_application('Ndongo', 'Paul', 'Dr Paul Ndongo', '+237650000010',
  'general_practice', '00000000-0000-4000-8000-e00000000001', '[{"kind":"registration","issuer":"Ordre National des Médecins du Cameroun","number":" ","evidence_path":"00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf"}]'::jsonb)$$, '22023', null, 'the registration number is required');
select throws_ok($$select api.submit_practitioner_application('Ndongo', 'Paul', 'Dr Paul Ndongo', '+237650000010',
  'general_practice', '00000000-0000-4000-8000-e00000000001', '[{"kind":"registration","issuer":"Ordre National des Médecins du Cameroun","number":"ONMC-0001","evidence_path":"00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf"},{"kind":"registration","issuer":"Ordre National des Médecins du Cameroun","number":"ONMC-0001","evidence_path":"00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000002.png"}]'::jsonb)$$, '22023', null,
  'a second registration is refused (one decision records one expiry date)');
select throws_ok($$select api.submit_practitioner_application('Ndongo', 'Paul', 'Dr Paul Ndongo', '+237650000010',
  'general_practice', '00000000-0000-4000-8000-e00000000001', '[{"kind":"registration","issuer":"Ordre National des Médecins du Cameroun","number":"ONMC-0001","evidence_path":"00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf"},{"kind":"licence","issuer":"TAP","number":"L1","evidence_path":"00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000002.png"}]'::jsonb)$$,
  '22023', null, 'a licence is refused for the same reason');
select throws_ok($$select api.submit_practitioner_application('Ndongo', 'Paul', 'Dr Paul Ndongo', '+237650000010',
  'general_practice', '00000000-0000-4000-8000-e00000000001', '[{"kind":"registration","issuer":"Ordre National des Médecins du Cameroun","number":"ONMC-0001"}]'::jsonb)$$, '42501', null, 'a credential without a document is refused');
insert into tap_ids select 'practitioner', api.submit_practitioner_application('Ndongo', 'Paul', 'Dr Paul Ndongo', '+237650000010',
  'general_practice', '00000000-0000-4000-8000-e00000000001', '[{"kind":"registration","issuer":"Ordre National des Médecins du Cameroun","number":"ONMC-0001","evidence_path":"00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf"},{"kind":"qualification","issuer":"Université de Yaoundé I","number":"MD-2015","evidence_path":"00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000002.png"}]'::jsonb);
select is((select status from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')), 'applied', 'a new application is "applied"');
select is((select status from api.my_application()), 'applied', 'the applicant reads their own status');
select is((select can_practise from api.my_application()), false, 'and cannot practise yet');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('credential-documents', '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000008.pdf')$$, '42501', null, 'no upload after submitting');
select throws_ok($$select api.start_credential_review((select id from tap_ids where name = 'practitioner'))$$, '42501', null, 'an applicant cannot open a review');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.submit_practitioner_application('Someone Else', 'Paul', 'Dr Paul Ndongo', '+237650000010',
  'general_practice', '00000000-0000-4000-8000-e00000000001', '[{"kind":"registration","issuer":"Ordre National des Médecins du Cameroun","number":"ONMC-0001","evidence_path":"00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf"}]'::jsonb)$$, '22023', 'IDENTITY_MISMATCH',
  'a legal name different from the account''s is never dropped silently');
select is((select count(*)::int from provider.verification_review), 0, 'an unrelated user reads no review log');
reset role;

-- ── Who may review ──────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.start_credential_review((select id from tap_ids where name = 'practitioner'))$$,
  '42501', null, 'a facility admin cannot verify credentials (start review)');
select throws_ok($$select api.decide_credential_review((select id from tap_ids where name = 'practitioner'),
  'approve', 'any', 'ONMC register', current_date + 365, null)$$,
  '42501', null, 'a facility admin cannot verify credentials (decide)');
select throws_ok($$select api.activate_practitioner((select id from tap_ids where name = 'practitioner'), 'any', 'doctor', 'tap_any')$$,
  '42501', null, 'a facility admin cannot activate a practitioner');
select throws_ok($$select api.suspend_practitioner((select id from tap_ids where name = 'practitioner'), 'any reason')$$,
  '42501', null, 'a facility admin cannot suspend a practitioner');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.start_credential_review((select id from tap_ids where name = 'practitioner'))$$,
  '42501', null, 'a reviewer without MFA cannot review');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000008","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.start_credential_review((select id from tap_ids where name = 'practitioner'))$$, '42501', null, 'platform support cannot review');
select throws_ok($$select * from api.get_applicant_identity((select id from tap_ids where name = 'practitioner'))$$, '42501', null,
  'platform support cannot read an applicant''s identity');
select is((select count(*)::int from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')), 0,
  'platform support does not see applications');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')), 0,
  'a reviewer without MFA does not see applications');
select is((select count(*)::int from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner')), 0,
  'a reviewer without MFA does not see credentials');
reset role;

-- ── Applicant identity and audited document access ─────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select * from api.get_applicant_identity((select id from tap_ids where name = 'practitioner'))$$,
  '42501', null, 'a facility admin cannot read an applicant''s identity');
select throws_ok($$select api.open_credential_document('00000000-0000-4000-8000-d00000000099')$$,
  '42501', null, 'a facility admin cannot open a document');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select family_name from api.get_applicant_identity((select id from tap_ids where name = 'practitioner'))), 'Ndongo',
  'a reviewer sees the applicant''s legal name');
select is(api.open_credential_document((select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'registration')), '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf',
  'a reviewer opens a document');
reset role;
select is((select count(*)::int from audit.audit_event where action = 'read'
  and actor_user_id = '00000000-0000-4000-8000-d00000000002' and entity_schema = 'provider'
  and entity_id in ((select id from tap_ids where name = 'practitioner'), (select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'registration'))), 2, 'both reads are in the audit trail');

-- ── Review: start, request info, answer, approve ───────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.start_credential_review((select id from tap_ids where name = 'practitioner'))$$,
  'a reviewer (MFA) opens the review');
select is((select status from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')),
  'under_review', 'status is under_review');
select throws_ok($$select api.decide_credential_review((select id from tap_ids where name = 'practitioner'),
  'approve', (select file_version from api.get_applicant_identity((select id from tap_ids where name = 'practitioner'))), '   ', current_date + 365, null)$$, '22023', null,
  'approval needs the official source checked (spaces do not count)');
select throws_ok($$select api.decide_credential_review((select id from tap_ids where name = 'practitioner'),
  'approve', (select file_version from api.get_applicant_identity((select id from tap_ids where name = 'practitioner'))), 'ONMC register', current_date + 60000, null)$$, '22023', null,
  'an expiry date more than 10 years away is refused');
insert into tap_versions select (select file_version from api.get_applicant_identity((select id from tap_ids where name = 'practitioner')));
select lives_ok($$select api.decide_credential_review((select id from tap_ids where name = 'practitioner'),
  'request_info', (select file_version from api.get_applicant_identity((select id from tap_ids where name = 'practitioner'))), null, null, 'Please upload a readable copy of your ONMC certificate')$$,
  'the reviewer requests more information');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.respond_to_info_request(
  (select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'registration'),
  '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000003.pdf', 'not uploaded')$$, '22023', 'DOCUMENT_MISSING', 'an answer needs an uploaded document');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('credential-documents', '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000003.pdf')$$, 'uploads reopen while information is requested');
reset role;
select api.record_sealed_evidence('00000000-0000-4000-8000-d00000000001', '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000003.pdf', repeat('c', 64), 100, 'application/pdf', 'skipped_local');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.respond_to_info_request(
  (select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner')
     and kind = 'registration'),
  '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000003.pdf', 'clearer scan')$$,
  'the applicant sends the requested document');
select is((select status from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')),
  'under_review', 'the application is back under review');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select message from api.get_applicant_identity((select id from tap_ids where name = 'practitioner'))), 'clearer scan',
  'the reviewer sees the applicant''s message');
select throws_ok($$select api.decide_credential_review((select id from tap_ids where name = 'practitioner'),
  'approve', (select seen from tap_versions), 'ONMC register', current_date + 365, null)$$,
  '22023', 'STALE_FILE', 'approving a file that changed since the page loaded is refused');
reset role;
update storage.objects set version = 'replaced' where name = '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000003.pdf';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.open_credential_document((select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'registration')), '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000003.pdf',
  'replacing the uploaded file changes nothing: the sealed copy is what counts');
select throws_ok($$select api.decide_credential_review((select id from tap_ids where name = 'practitioner'),
  'approve', (select file_version from api.get_applicant_identity((select id from tap_ids where name = 'practitioner'))), 'ONMC register', current_date + 365, null)$$,
  '22023', 'DOCUMENTS_NOT_CONFIRMED', 'approval needs every document confirmed');
select throws_ok($$select api.decide_credential_review((select id from tap_ids where name = 'practitioner'),
  'approve', (select file_version from api.get_applicant_identity((select id from tap_ids where name = 'practitioner'))), 'ONMC register', current_date + 365, null, array[(select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'registration')])$$,
  '22023', 'DOCUMENTS_NOT_CONFIRMED', 'confirming only some documents is not enough');
select throws_ok($$select api.decide_credential_review((select id from tap_ids where name = 'practitioner'),
  'approve', (select file_version from api.get_applicant_identity((select id from tap_ids where name = 'practitioner'))), 'ONMC register', current_date + 365, null, array[(select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'registration'), (select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'qualification')])$$,
  '22023', 'DOCUMENT_NOT_OPENED', 'a document that was confirmed but never opened blocks approval');
select is((select status from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')), 'under_review',
  'a refused approval changes nothing');
reset role;
select throws_ok($$update provider.evidence_file set sha256 = repeat('f', 64) where path = '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000003.pdf'$$,
  '42501', null, 'a sealed version is append-only');
-- Another admin's view does not count for this reviewer.
select api.record_document_view('00000000-0000-4000-8000-d00000000008', (select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'registration'), '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000003.pdf');
select api.record_document_view('00000000-0000-4000-8000-d00000000002', (select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'qualification'), '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000002.png');
select throws_ok($$select api.record_document_view('00000000-0000-4000-8000-d00000000002', (select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'registration'), '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf')$$,
  '22023', 'DOCUMENT_CHANGED', 'opening the replaced document does not count as opening the current one');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.decide_credential_review((select id from tap_ids where name = 'practitioner'),
  'approve', (select file_version from api.get_applicant_identity((select id from tap_ids where name = 'practitioner'))), 'ONMC register', current_date + 365, null, array[(select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'registration'), (select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'qualification')])$$,
  '22023', 'DOCUMENT_NOT_OPENED', 'someone else''s view does not count');
reset role;
select api.record_document_view('00000000-0000-4000-8000-d00000000002', (select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'registration'), '00000000-0000-4000-8000-d00000000001/aaaaaaaa-0000-4000-8000-000000000003.pdf');
select is((select count(*)::int from provider.evidence_submission where credential_id = (select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'registration')), 2,
  'both submitted versions stay in the history');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.decide_credential_review((select id from tap_ids where name = 'practitioner'),
  'approve', (select file_version from api.get_applicant_identity((select id from tap_ids where name = 'practitioner'))), 'ONMC public register, checked by phone', current_date + 365, null, array[(select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'registration'), (select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'qualification')])$$,
  'the reviewer approves what they opened and confirmed');
select is((select status from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')),
  'verified', 'status is verified');
select is((select count(*)::int from provider.credential
           where practitioner_id = (select id from tap_ids where name = 'practitioner')
             and verification_status = 'verified' and verified_by = '00000000-0000-4000-8000-d00000000002'
             and verification_source is not null),
  2, 'credentials record the source checked and the reviewer');
select is((select count(*)::int from provider.verification_review
           where practitioner_id = (select id from tap_ids where name = 'practitioner')),
  3, 'every review step is logged (start, request info, approve)');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.verification_review where practitioner_id = (select id from tap_ids where name = 'practitioner')), 3,
  'the applicant sees their own review log');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.verification_review), 0,
  'a facility admin does not see review logs');
reset role;

select is((select count(*)::int from notification.outbox where template_code = 'verification_decision'
  and recipient_user_id = '00000000-0000-4000-8000-d00000000001'), 2, 'two decisions on the same day send two notices');

select throws_ok($$update provider.verification_review set notes = 'changed'
  where practitioner_id = (select id from tap_ids where name = 'practitioner')$$,
  '42501', null, 'the review log is append-only');

-- ── RULE-01: an unverified (not yet active) clinician cannot start an encounter ──────────────────
insert into tap_ids select 'role', gen_random_uuid();
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code)
select (select id from tap_ids where name = 'role'), (select id from tap_ids where name = 'practitioner'),
  '00000000-0000-4000-8000-e00000000001', 'doctor';

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.start_encounter('00000000-0000-4000-8000-f10000000004',
  (select id from tap_ids where name = 'role'), '00000000-0000-4000-8000-f30000000009')$$,
  '42501', 'PRACTITIONER_NOT_ACTIVE', 'an unverified clinician''s attempt to create an encounter is refused');
reset role;

-- ── Activation ──────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.activate_practitioner((select id from tap_ids where name = 'practitioner'), (select seen from tap_versions), 'doctor', 'tap_any')$$,
  '22023', 'STALE_FILE', 'activating from an outdated page is refused');
select throws_ok($$select api.activate_practitioner((select id from tap_ids where name = 'practitioner'), (select file_version from api.get_applicant_identity((select id from tap_ids where name = 'practitioner'))), 'surgeon general', 'tap_any')$$,
  '22023', null, 'an unknown role is refused');
select throws_ok($$select api.activate_practitioner((select id from tap_ids where name = 'practitioner'), (select file_version from api.get_applicant_identity((select id from tap_ids where name = 'practitioner'))), 'doctor', 'tap_any')$$,
  '22023', 'FACILITY_NOT_CONFIRMED', 'no activation before the facility confirms');
select is((select status from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')), 'verified',
  'a refused activation changes nothing');
reset role;
insert into tap_ids select 'affiliation', id from provider.affiliation where practitioner_id = (select id from tap_ids where name = 'practitioner');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.affiliation where id = (select id from tap_ids where name = 'affiliation')), 1, 'a reviewer reads the request');
select throws_ok($$select api.respond_affiliation((select id from tap_ids where name = 'affiliation'), true)$$, '42501', null,
  'a reviewer cannot confirm for the facility');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from provider.affiliation where id = (select id from tap_ids where name = 'affiliation')), 0,
  'reading one''s own request needs MFA');
select is((select count(*)::int from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner')), 0,
  'reading one''s own credentials needs MFA');
select is((select count(*)::int from provider.verification_review where practitioner_id = (select id from tap_ids where name = 'practitioner')), 0,
  'reading one''s own review log needs MFA');
select is((select count(*)::int from provider.evidence_submission), 0,
  'reading one''s own document history needs MFA');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.verification_review), 0,
  'an unrelated user reads no review log (it has rows now)');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.affiliation where id = (select id from tap_ids where name = 'affiliation')), 1,
  'the applicant reads their own request');
select throws_ok($$select api.respond_affiliation((select id from tap_ids where name = 'affiliation'), true)$$, '42501', null,
  'an applicant cannot confirm their own request');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000006","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from api.facility_confirmation_requests()), 0,
  'another facility does not see the request');
select is((select count(*)::int from provider.affiliation), 0, 'nor its row');
select throws_ok($$select api.respond_affiliation((select id from tap_ids where name = 'affiliation'), true)$$,
  '42501', null, 'nor can it answer');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from provider.affiliation), 0, 'a facility admin without MFA reads no request');
select throws_ok($$select api.respond_affiliation((select id from tap_ids where name = 'affiliation'), true)$$,
  '42501', null, 'confirming needs MFA');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.affiliation where id = (select id from tap_ids where name = 'affiliation')), 1,
  'the requested facility reads the request');
select is((select family_name from api.facility_confirmation_requests()), 'Ndongo',
  'the requested facility sees who asks');
select lives_ok($$select api.respond_affiliation((select id from tap_ids where name = 'affiliation'), true)$$,
  'and confirms');
select throws_ok($$select api.respond_affiliation((select id from tap_ids where name = 'affiliation'), false, 'no')$$,
  '22023', null, 'an answer is final');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.activate_practitioner((select id from tap_ids where name = 'practitioner'), (select file_version from api.get_applicant_identity((select id from tap_ids where name = 'practitioner'))), 'doctor', 'tap_any')$$,
  'the reviewer activates the verified practitioner');
reset role;
select is((select status from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')),
  'active', 'status is active');
select ok(exists (select 1 from identity.membership where user_account_id = '00000000-0000-4000-8000-d00000000001'
                    and role = 'clinician' and status = 'active'),
  'activation grants the clinician role at the requested facility');
select is((select status_reason from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')), null,
  'the applicant''s message is cleared');
select throws_ok($$do $x$ begin
  insert into provider.practitioner (person_id, display_name, status)
  values ('00000000-0000-4000-8000-f00000000004', 'Dr No Credential', 'active');
  set constraints all immediate;
end $x$ $$, '42501', null, 'even service code cannot create an active practitioner without a verified registration');

-- Directory privacy (any signed-in user, no MFA).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000004","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')), 1,
  'the directory shows a practitioner who may practise');
select throws_ok($$select status_reason from provider.practitioner$$, '42501', null,
  'review notes are never readable through the directory');
select throws_ok($$select person_id, requested_organization_id, status_changed_by from provider.practitioner$$,
  '42501', null, 'nor account links, the requested facility or the reviewer');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.start_encounter('00000000-0000-4000-8000-f10000000004', (select id from tap_ids where name = 'role'), '00000000-0000-4000-8000-f30000000009')$$,
  '42501', 'NO_CARE_RELATIONSHIP', 'an active clinician without a care relationship is refused');
select throws_ok($$select api.start_encounter('00000000-0000-4000-8000-f10000000099', (select id from tap_ids where name = 'role'), '00000000-0000-4000-8000-f30000000009')$$,
  '42501', 'NO_CARE_RELATIONSHIP', 'an unknown patient id gets the same answer');
reset role;
insert into clinical.care_relationship (patient_id, practitioner_role_id, basis, valid_to)
select '00000000-0000-4000-8000-f10000000004', id, 'appointment', now() + interval '1 day'
from tap_ids where name = 'role';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.start_encounter('00000000-0000-4000-8000-f10000000004', (select id from tap_ids where name = 'role'), '00000000-0000-4000-8000-f30000000009')$$,
  '42501', 'MFA_REQUIRED', 'starting an encounter needs MFA');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into tap_ids select 'encounter', api.start_encounter('00000000-0000-4000-8000-f10000000004', (select id from tap_ids where name = 'role'), '00000000-0000-4000-8000-f30000000001');
select ok((select id from tap_ids where name = 'encounter') is not null,
  'an active clinician with a valid credential and a care relationship starts an encounter');
select is(api.start_encounter('00000000-0000-4000-8000-f10000000004', (select id from tap_ids where name = 'role'), '00000000-0000-4000-8000-f30000000001'), '00000000-0000-4000-8000-f30000000001'::uuid,
  'a retry with the same id is idempotent');
select is((select count(*)::int from clinical.encounter where id = '00000000-0000-4000-8000-f30000000001'), 1,
  'the treating clinician reads the encounter');
reset role;
select is((select count(*)::int from audit.audit_event
  where entity_table = 'encounter' and entity_id = '00000000-0000-4000-8000-f30000000001'), 1,
  'the retry writes no second audit event');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000004","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from clinical.encounter where id = '00000000-0000-4000-8000-f30000000001'), 1,
  'the patient reads their encounter');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from clinical.encounter), 0, 'a facility admin does not read encounters');
reset role;

select throws_ok($$update clinical.encounter set patient_id = patient_id, organization_id = '00000000-0000-4000-8000-e00000000002'
  where id = (select id from tap_ids where name = 'encounter')$$, '42501', null,
  'an encounter is append-only (only status and end time change)');
select throws_ok($$update provider.practitioner set status = 'applied'
  where id = (select id from tap_ids where name = 'practitioner')$$, '42501', null,
  'the lifecycle refuses invalid transitions (active -> applied)');

-- ── Suspension ──────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000007","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-f10000000004'), 1,
  'before suspension, the treating clinician reads the patient');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.suspend_practitioner('00000000-0000-4000-8000-f20000000007', 'synthetic complaint')$$,
  'a reviewer suspends a practitioner');
reset role;
select is((select status from provider.practitioner_role where id = '00000000-0000-4000-8000-f40000000007'),
  'suspended', 'their roles are suspended');
select is((select reason from audit.audit_event where action = 'revoke'
  and entity_id = '00000000-0000-4000-8000-f20000000007'), 'suspended', 'the audit trail holds no free text');
select throws_ok($$update provider.practitioner_role set status = 'active'
  where id = '00000000-0000-4000-8000-f40000000007'$$, '42501', null, 'a suspended role cannot be made active again');
select is((select count(*)::int from notification.outbox where template_code = 'practitioner_suspended'
  and recipient_user_id = '00000000-0000-4000-8000-d00000000007'), 1, 'the suspended clinician is told');
-- A second, active role on purpose: the practitioner's own status must be enough to block care.
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code) values
  ('00000000-0000-4000-8000-f40000000008', '00000000-0000-4000-8000-f20000000007', '00000000-0000-4000-8000-e00000000001', 'nurse');
insert into clinical.care_relationship (patient_id, practitioner_role_id, basis, valid_to) values
  ('00000000-0000-4000-8000-f10000000004', '00000000-0000-4000-8000-f40000000008', 'appointment', now() + interval '1 day');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000007","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.start_encounter('00000000-0000-4000-8000-f10000000004', '00000000-0000-4000-8000-f40000000008', '00000000-0000-4000-8000-f30000000009')$$,
  '42501', 'PRACTITIONER_NOT_ACTIVE', 'a suspended clinician cannot start an encounter');
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-f10000000004'), 0,
  'a suspended clinician no longer reads the patient');
select throws_ok($$select api.break_glass('00000000-0000-4000-8000-f10000000004', '00000000-0000-4000-8000-f40000000008',
  'synthetic emergency reason, long enough')$$, '42501', null, 'a suspended clinician cannot break the glass');
reset role;
select throws_ok($$update provider.practitioner set status = 'active'
  where id = '00000000-0000-4000-8000-f20000000007'$$, '42501', null, 'reinstatement is closed, even to service code');

-- ── Facility staff list ─────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into tap_ids select 'invitation', api.invite_staff((select id from tap_ids where name = 'practitioner'), '00000000-0000-4000-8000-e00000000001', 'consultant');
select is((select count(*)::int from provider.practitioner_role where practitioner_id = (select id from tap_ids where name = 'practitioner')
  and role_code = 'consultant'), 0, 'an invitation alone gives no role');
select throws_ok($$select api.respond_affiliation((select id from tap_ids where name = 'invitation'), true)$$,
  '42501', null, 'a facility cannot accept its own invitation');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select role_code from api.my_invitations()), 'consultant', 'the practitioner sees the invitation');
select lives_ok($$select api.respond_affiliation((select id from tap_ids where name = 'invitation'), true)$$,
  'and accepts it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner')), 0,
  'adding someone to the staff list does not open their credentials');
select throws_ok($$select api.invite_staff((select id from tap_ids where name = 'practitioner'), '00000000-0000-4000-8000-e00000000001', 'consultant')$$, '22023', 'ROLE_EXISTS',
  'the same role cannot be added twice');
select throws_ok($$select api.invite_staff((select id from tap_ids where name = 'practitioner'), '00000000-0000-4000-8000-e00000000001', 'anything')$$, '22023', null,
  'an unknown staff role is refused');
select lives_ok($$select api.end_staff_role((select id from provider.practitioner_role
  where practitioner_id = (select id from tap_ids where name = 'practitioner') and role_code = 'consultant'), 'left the centre')$$,
  'a facility admin ends a role');
select throws_ok($$select api.end_staff_role((select id from provider.practitioner_role
  where practitioner_id = (select id from tap_ids where name = 'practitioner') and role_code = 'consultant'), 'again')$$, '22023', null,
  'ending a role twice is reported, not logged as done');
select throws_ok($$select api.invite_staff('00000000-0000-4000-8000-f20000000005',
  '00000000-0000-4000-8000-e00000000001', 'doctor')$$, '42501', 'PRACTITIONER_NOT_ACTIVE',
  'a facility admin cannot add an unverified applicant');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000006","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.invite_staff((select id from tap_ids where name = 'practitioner'),
  '00000000-0000-4000-8000-e00000000001', 'doctor')$$, '42501', null,
  'an admin of another facility cannot change this staff list');
select throws_ok($$select api.end_staff_role((select id from tap_ids where name = 'role'), 'not my facility')$$, '42501', null,
  'nor end its roles');
reset role;
update provider.organization set status = 'suspended' where id = '00000000-0000-4000-8000-e00000000001';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.invite_staff((select id from tap_ids where name = 'practitioner'), '00000000-0000-4000-8000-e00000000001', 'nurse')$$, '42501', null,
  'a suspended facility cannot add staff');
reset role;
update provider.organization set status = 'active' where id = '00000000-0000-4000-8000-e00000000001';

-- ── Daily expiry sweep ──────────────────────────────────────────────────────────────────────────
select ok(exists (select 1 from cron.job where jobname = 'credential-expiry-sweep'), 'the daily sweep is scheduled');

update provider.credential set expires_on = current_date + 10
where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'registration';
select private.credential_expiry_sweep();
select private.credential_expiry_sweep(); -- twice: no duplicate notices
select is((select count(*)::int from notification.outbox where template_code = 'credential_expiring'
           and recipient_user_id = '00000000-0000-4000-8000-d00000000001'), 1,
  'a credential expiring within 30 days notifies the clinician once');
select is((select count(*)::int from notification.outbox where template_code = 'credential_expiring'
           and recipient_user_id = '00000000-0000-4000-8000-d00000000002'), 1,
  'and the platform admins');
select is((select count(*)::int from notification.outbox
           where entity_table not in ('provider.credential', 'provider.practitioner', 'provider.verification_review',
             'provider.affiliation', 'provider.practitioner_role')), 0,
  'notices carry entity ids only');

update provider.credential set expires_on = current_date - 1
where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'registration';
-- Expired today, sweep not run yet: status and role still say "active", but nothing clinical works.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.start_encounter('00000000-0000-4000-8000-f10000000004', (select id from tap_ids where name = 'role'), '00000000-0000-4000-8000-f30000000009')$$, '42501', 'PRACTITIONER_NOT_ACTIVE',
  'an expired credential blocks new encounters before the sweep runs');
select is(api.start_encounter('00000000-0000-4000-8000-f10000000004', (select id from tap_ids where name = 'role'), '00000000-0000-4000-8000-f30000000001'),
  '00000000-0000-4000-8000-f30000000001'::uuid, 'but a retry of a saved encounter still gets its receipt (OFF-004)');
select is((select count(*)::int from clinical.encounter), 0, 'encounters are no longer readable');
select throws_ok($$select api.break_glass('00000000-0000-4000-8000-f10000000004', (select id from tap_ids where name = 'role'), 'synthetic emergency reason, long enough')$$,
  '42501', null, 'nor can the glass be broken');
select is((select can_practise from api.my_application()), false, 'the clinician is told they cannot practise');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000004","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')), 0,
  'the directory no longer lists them');
reset role;
select is((private.credential_expiry_sweep() ->> 'practitioners_expired')::int, 1,
  'the sweep flips a practitioner with an expired credential');
select is((select status from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')),
  'expired', 'status is expired');
select is((select count(*)::int from provider.practitioner_role
           where practitioner_id = (select id from tap_ids where name = 'practitioner') and status = 'active'), 0,
  'clinical roles are suspended');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.start_encounter('00000000-0000-4000-8000-f10000000004',
  (select id from tap_ids where name = 'role'), '00000000-0000-4000-8000-f30000000009')$$, '42501', null,
  'an expired clinician cannot start an encounter');
select is((select count(*)::int from clinical.encounter), 0,
  'an expired clinician no longer reads encounters');
select ok((select count(*) from api.my_notifications()) >= 2, 'the clinician sees their notices');
reset role;

-- Renewal is closed until it is designed: the old evidence can never be approved again with a new date.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.start_credential_review((select id from tap_ids where name = 'practitioner'))$$, '22023', null,
  'an expired practitioner cannot be reopened');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000004","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from api.my_notifications()), 0, 'nobody sees another person''s notices');
reset role;
insert into tap_ids select 'notice', id from notification.outbox where recipient_user_id = '00000000-0000-4000-8000-d00000000001' limit 1;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000004","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select api.mark_notification_read((select id from tap_ids where name = 'notice'));
reset role;
select is((select read_at from notification.outbox where id = (select id from tap_ids where name = 'notice')), null,
  'nobody marks another person''s notice as read');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select api.mark_notification_read((select id from tap_ids where name = 'notice'));
reset role;
select isnt((select read_at from notification.outbox where id = (select id from tap_ids where name = 'notice')), null,
  'the recipient marks it as read');

-- ── Privileges and documents bucket ─────────────────────────────────────────────────────────────
select ok(not has_function_privilege('anon', 'api.submit_practitioner_application(text,text,text,text,text,uuid,jsonb)', 'execute'),
  'anon cannot apply');
select ok(not has_function_privilege('authenticated', 'private.credential_expiry_sweep(date)', 'execute'),
  'clients cannot run the expiry sweep');
select ok(not has_schema_privilege('authenticated', 'notification', 'usage'),
  'the outbox is reachable only through api functions');
select is((select public from storage.buckets where id = 'credential-documents'), false,
  'the documents bucket is private');

select * from finish();
rollback;
