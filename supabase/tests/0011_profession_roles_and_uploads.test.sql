-- pgTAP: approved professions and roles, upload limit resets (migration 0021).
-- Run with: pnpm supabase test db   (needs the local stack: pnpm supabase start)
begin;

create extension if not exists pgtap with schema extensions;

select plan(63);

-- Users: 1 verified nurse (the applicant) · 2 reviewer · 3 facility admin · 4 patient · 5 second reviewer who is also
-- a verified practitioner. Professions are synthetic and exist only inside this test.
select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-e10000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.role.1@jorapha.test'),
  ('00000000-0000-4000-8000-e10000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.role.2@jorapha.test'),
  ('00000000-0000-4000-8000-e10000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.role.3@jorapha.test'),
  ('00000000-0000-4000-8000-e10000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.role.4@jorapha.test'),
  ('00000000-0000-4000-8000-e10000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.role.5@jorapha.test');
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-e2000000000e', 'health_centre', 'TAP Role Centre', 'verified', '00000000-0000-4000-8000-e10000000002', now(), 'active');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-e10000000002', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-e10000000005', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-e10000000003', 'facility_admin', '00000000-0000-4000-8000-e2000000000e', '00000000-0000-4000-8000-e10000000002');
insert into identity.person (id, user_account_id, family_name, given_names, sex) values
  ('00000000-0000-4000-8000-e40000000001', '00000000-0000-4000-8000-e10000000001', 'Nurse', 'Role', 'female'),
  ('00000000-0000-4000-8000-e40000000005', '00000000-0000-4000-8000-e10000000005', 'Reviewer', 'Role', 'male');
insert into provider.practitioner (id, person_id, display_name, status, requested_organization_id) values
  ('00000000-0000-4000-8000-e30000000001', '00000000-0000-4000-8000-e40000000001', 'Nurse Role', 'verified', '00000000-0000-4000-8000-e2000000000e'),
  ('00000000-0000-4000-8000-e30000000005', '00000000-0000-4000-8000-e40000000005', 'Reviewer Role', 'verified', '00000000-0000-4000-8000-e2000000000e');
insert into provider.evidence_file (user_account_id, path, sha256, size_bytes, mime_type, scan_status, created_by) values
  ('00000000-0000-4000-8000-e10000000001', '00000000-0000-4000-8000-e10000000001/eeeeeeee-0000-4000-8000-000000000001.pdf', repeat('a', 64), 100, 'application/pdf', 'clean', '00000000-0000-4000-8000-e10000000001');
insert into provider.credential (id, practitioner_id, kind, issuer, number, verification_status, verified_at, expires_on, evidence_object_path, evidence_version) values
  ('00000000-0000-4000-8000-e50000000001', '00000000-0000-4000-8000-e30000000001', 'registration', 'TAP council', 'ROLE-1', 'verified', now(), current_date + 100,
   '00000000-0000-4000-8000-e10000000001/eeeeeeee-0000-4000-8000-000000000001.pdf', repeat('a', 64)),
  ('00000000-0000-4000-8000-e50000000005', '00000000-0000-4000-8000-e30000000005', 'registration', 'TAP council', 'ROLE-5', 'verified', now(), current_date + 100, null, null);
insert into provider.affiliation (practitioner_id, organization_id, initiated_by, status, decided_by, decided_at)
values ('00000000-0000-4000-8000-e30000000001', '00000000-0000-4000-8000-e2000000000e', 'practitioner', 'accepted', '00000000-0000-4000-8000-e10000000003', now());

-- ── The list can only be changed by a migration ──────────────────────────────────────────────────
select is((select count(*)::int from provider.profession_role where profession_code not like 'test\_%'), 0,
  'no migration has approved a profession yet (the local seed uses test_ codes only)');
select ok(not has_any_column_privilege('service_role', 'provider.profession_role', 'insert, update')
  and not has_any_column_privilege('authenticated', 'provider.profession_role', 'insert, update')
  and not has_any_column_privilege('service_role', 'provider.profession', 'insert, update'),
  'no API role can change the list, not even service_role');
select ok(not has_any_column_privilege('service_role', 'provider.profession_verification', 'insert, update')
  and not has_any_column_privilege('authenticated', 'provider.profession_verification', 'insert, update')
  and not has_table_privilege('service_role', 'provider.evidence_quarantine', 'insert')
  and not has_any_column_privilege('service_role', 'provider.evidence_upload_reset', 'select, insert, update'),
  'nor record a verified profession, a quarantine or a reset directly');
select ok(not has_any_column_privilege('anon', 'provider.profession', 'select')
  and not has_any_column_privilege('anon', 'provider.profession_role', 'select')
  and not has_table_privilege('anon', 'provider.profession_verification', 'select'), 'anon cannot read any of it');
select ok(to_regprocedure('api.activate_practitioner(uuid,text,text)') is null,
  'the earlier activation function is gone');
select throws_ok($$insert into provider.credential (practitioner_id, kind, issuer, number, verification_status)
  values ('00000000-0000-4000-8000-e30000000001', 'licence', 'TAP council', 'ROLE-' || chr(1040), 'submitted')$$, '23514', null,
  'a lookalike letter from another alphabet is refused in a number');
select is(private.normalize_registration(chr(65297) || chr(65298)), '12', 'full-width digits match ordinary ones');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(id)::int from provider.profession), 0, 'a patient reads no profession');
select is((select count(id)::int from provider.profession_role), 0, 'nor any approved role');
reset role;

-- ── Nothing approved: nobody is activated ────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.activate_practitioner('00000000-0000-4000-8000-e30000000001', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-e30000000001')), 'nurse', 'tap_nurse')$$,
  '42501', 'ROLE_NOT_APPROVED', 'without an approved profession nobody is activated');
select is((select status from provider.practitioner where id = '00000000-0000-4000-8000-e30000000001'), 'verified', 'and nothing changes');
reset role;
insert into provider.profession (code, label_fr, label_en, approval_reference, approved_on) values
  ('tap_nurse', 'TAP infirmier', 'TAP nurse', 'TAP test only', current_date);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(id)::int from provider.profession where code = 'tap_nurse'), 1,
  'reviewers read the professions');
select throws_ok($$select api.activate_practitioner('00000000-0000-4000-8000-e30000000001', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-e30000000001')), 'nurse', 'tap_nurse')$$,
  '42501', 'ROLE_NOT_APPROVED', 'a profession without an approved role is not enough');
reset role;
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on) values
  ('tap_nurse', 'nurse', 'TAP test only', current_date);

-- ── The profession is verified from the documents ──────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.verify_profession('00000000-0000-4000-8000-e30000000001', 'any', 'tap_nurse', 'TAP register', '{}')$$, '42501', null,
  'verifying a profession needs MFA');
select is((select count(id)::int from provider.profession), 0, 'and so does reading the professions');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.verify_profession('00000000-0000-4000-8000-e30000000001', 'any', 'tap_nurse', 'TAP register', '{}')$$, '42501', null,
  'a facility admin cannot verify a profession');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.verify_profession('00000000-0000-4000-8000-e30000000005', 'any', 'tap_nurse', 'TAP register', '{}')$$, '42501', null,
  'nor can a reviewer verify their own');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.activate_practitioner('00000000-0000-4000-8000-e30000000001', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-e30000000001')), 'nurse', 'tap_nurse')$$, '42501', 'ROLE_NOT_APPROVED',
  'an approved profession that was not verified is not enough');
select throws_ok($$select api.verify_profession('00000000-0000-4000-8000-e30000000001', 'old', 'tap_nurse', 'TAP register', (select array_agg(id) from provider.credential where practitioner_id = '00000000-0000-4000-8000-e30000000001'))$$, '22023', 'STALE_FILE',
  'the file must be the one the reviewer saw');
select throws_ok($$select api.verify_profession('00000000-0000-4000-8000-e30000000001', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-e30000000001')), 'tap_nurse', 'TAP register', '{}')$$, '22023',
  'DOCUMENTS_NOT_CONFIRMED', 'every document must be confirmed');
select throws_ok($$select api.verify_profession('00000000-0000-4000-8000-e30000000001', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-e30000000001')), 'tap_nurse', 'TAP register', (select array_agg(id) from provider.credential where practitioner_id = '00000000-0000-4000-8000-e30000000001'))$$, '22023',
  'DOCUMENT_NOT_OPENED', 'and opened by this reviewer');
reset role;
insert into provider.evidence_view (credential_id, evidence_version, reviewer_id) values
  ('00000000-0000-4000-8000-e50000000001', repeat('a', 64), '00000000-0000-4000-8000-e10000000002');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.verify_profession('00000000-0000-4000-8000-e30000000001', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-e30000000001')), 'tap_nurse', ' ', (select array_agg(id) from provider.credential where practitioner_id = '00000000-0000-4000-8000-e30000000001'))$$, '22023', null,
  'an official source is required');
select lives_ok($$select api.verify_profession('00000000-0000-4000-8000-e30000000001', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-e30000000001')), 'tap_nurse', 'TAP register', (select array_agg(id) from provider.credential where practitioner_id = '00000000-0000-4000-8000-e30000000001'))$$,
  'a reviewer verifies the profession');
select is((select reviewer_id from provider.profession_verification where practitioner_id = '00000000-0000-4000-8000-e30000000001'),
  '00000000-0000-4000-8000-e10000000002'::uuid, 'reviewers see who did it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.profession_verification), 0, 'the person does not read the record');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.profession_verification), 0, 'nor does a facility admin');
reset role;
select throws_ok($$update provider.profession_verification set profession_code = 'tap_nurse', official_source = 'changed'$$,
  '42501', null, 'the record is append-only');
set local role service_role;
select throws_ok($$insert into provider.profession_verification (practitioner_id, profession_code, official_source, credential_ids, reviewer_id, created_by)
  values ('00000000-0000-4000-8000-e30000000001', 'tap_nurse', 'TAP forged', '{}', '00000000-0000-4000-8000-e10000000002', '00000000-0000-4000-8000-e10000000002')$$,
  '42501', null, 'service code cannot write the record');
select throws_ok($$update provider.practitioner set status = 'active' where id = '00000000-0000-4000-8000-e30000000005'$$,
  '42501', 'ROLE_NOT_APPROVED', 'or activate someone without one');
reset role;

-- ── A nurse cannot become a doctor, whoever writes it ────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(id)::int from provider.profession_role), 0, 'reading the list needs MFA');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(id)::int from provider.profession_role where profession_code = 'tap_nurse'), 1,
  'facility admins read the approved roles');
select throws_ok($$select api.activate_practitioner('00000000-0000-4000-8000-e30000000001', 'any', 'nurse', 'tap_nurse')$$,
  '42501', null, 'but cannot activate anyone');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.activate_practitioner('00000000-0000-4000-8000-e30000000001', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-e30000000001')), 'doctor', 'tap_nurse')$$,
  '42501', 'ROLE_NOT_APPROVED', 'a nurse cannot be activated as a doctor');
select throws_ok($$select api.activate_practitioner('00000000-0000-4000-8000-e30000000001', 'old', 'nurse', 'tap_nurse')$$,
  '22023', 'STALE_FILE', 'an outdated page is refused');
select lives_ok($$select api.activate_practitioner('00000000-0000-4000-8000-e30000000001', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-e30000000001')), 'nurse', 'tap_nurse')$$,
  'a nurse is activated as a nurse');
reset role;
select is((select profession_code from provider.verification_review
  where practitioner_id = '00000000-0000-4000-8000-e30000000001' and decision = 'activate'), 'tap_nurse',
  'the review log keeps the profession');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.invite_staff('00000000-0000-4000-8000-e30000000001', '00000000-0000-4000-8000-e2000000000e', 'doctor')$$,
  '42501', 'ROLE_NOT_APPROVED', 'a facility cannot invite a nurse as a doctor');
reset role;
set local role service_role;
select throws_ok($$insert into provider.practitioner_role (practitioner_id, organization_id, role_code, created_by)
  values ('00000000-0000-4000-8000-e30000000001', '00000000-0000-4000-8000-e2000000000e', 'doctor', '00000000-0000-4000-8000-e10000000002')$$, '42501', 'ROLE_NOT_APPROVED', 'service code cannot add the role either');
select throws_ok($$update provider.practitioner_role set role_code = 'doctor' where practitioner_id = '00000000-0000-4000-8000-e30000000001'$$,
  '42501', 'ROLE_NOT_APPROVED', 'nor change one into it');
select throws_ok($$insert into provider.practitioner_role (practitioner_id, organization_id, role_code, created_by)
  values ('00000000-0000-4000-8000-e30000000005', '00000000-0000-4000-8000-e2000000000e', 'nurse', '00000000-0000-4000-8000-e10000000002')$$, '42501', 'ROLE_NOT_APPROVED',
  'someone without a verified profession gets no role');
reset role;

-- After an approval is withdrawn, a role can be shortened but not moved or extended.
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-e2000000000f', 'health_centre', 'TAP Other Centre', 'verified', '00000000-0000-4000-8000-e10000000002', now(), 'active');
update provider.profession_role set status = 'withdrawn' where role_code = 'nurse' and profession_code = 'tap_nurse';
set local role service_role;
select throws_ok($$update provider.practitioner_role set organization_id = '00000000-0000-4000-8000-e2000000000f' where practitioner_id = '00000000-0000-4000-8000-e30000000001'$$,
  '42501', 'ROLE_NOT_APPROVED', 'a role whose approval was withdrawn cannot be moved');
select lives_ok($$update provider.practitioner_role set valid_to = now() + interval '10 days' where practitioner_id = '00000000-0000-4000-8000-e30000000001'$$,
  'it can be shortened');
select throws_ok($$update provider.practitioner_role set valid_to = null where practitioner_id = '00000000-0000-4000-8000-e30000000001'$$,
  '42501', 'ROLE_NOT_APPROVED', 'but not extended again');
reset role;

-- Withdrawn between the invitation and the answer.
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on) values
  ('tap_nurse', 'midwife', 'TAP test only', current_date);
create temporary table tap_ids (name text primary key, id uuid) on commit drop;
grant select, insert on tap_ids to authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into tap_ids select 'midwife', api.invite_staff('00000000-0000-4000-8000-e30000000001', '00000000-0000-4000-8000-e2000000000e', 'midwife');
reset role;
update provider.profession_role set status = 'withdrawn' where role_code = 'midwife' and profession_code = 'tap_nurse';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.respond_affiliation((select id from tap_ids where name = 'midwife'), true)$$,
  '42501', 'ROLE_NOT_APPROVED', 'an approval withdrawn after the invitation stops the acceptance');
reset role;

-- ── A sealed document found infected later ──────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.quarantine_evidence('any', repeat('a', 64))$$, '42501', null,
  'only the Edge Function quarantines a document');
reset role;
select set_config('request.jwt.claims', '', true);
set local role service_role;
select lives_ok($$select api.quarantine_evidence('00000000-0000-4000-8000-e10000000001/eeeeeeee-0000-4000-8000-000000000001.pdf', repeat('a', 64))$$,
  'the Edge Function quarantines a sealed document');
select throws_ok($$select api.record_document_view('00000000-0000-4000-8000-e10000000002', '00000000-0000-4000-8000-e50000000001',
  '00000000-0000-4000-8000-e10000000001/eeeeeeee-0000-4000-8000-000000000001.pdf')$$, '22023', 'DOCUMENT_QUARANTINED',
  'it can no longer be opened');
reset role;
select throws_ok($$select private.check_not_quarantined('00000000-0000-4000-8000-e30000000001')$$, '22023', 'DOCUMENT_QUARANTINED',
  'nor used to verify a profession or activate someone');
select is((select count(*)::int from notification.outbox where template_code = 'document_quarantined'
  and recipient_user_id = '00000000-0000-4000-8000-e10000000002' and entity_id = '00000000-0000-4000-8000-e50000000001'), 1,
  'and reviewers are told which credential it belongs to');

-- ── Upload limit resets ──────────────────────────────────────────────────────────────────────────
insert into provider.evidence_upload_gate (uploads_enabled) values (true)
on conflict (singleton) do update set uploads_enabled = true;
insert into provider.evidence_upload (user_account_id, path)
select '00000000-0000-4000-8000-e10000000001', '00000000-0000-4000-8000-e10000000001/' || gen_random_uuid() || '.pdf' from generate_series(1, 60);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.reserve_evidence_upload('pdf')$$, '22023', 'UPLOAD_LIMIT', 'the limit is reached');
select throws_ok($$select api.reset_evidence_uploads('00000000-0000-4000-8000-e30000000001', 'my own reset')$$, '42501', null,
  'nobody resets their own limit');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.reset_evidence_uploads('00000000-0000-4000-8000-e30000000001', 'by the facility')$$, '42501', null,
  'nor does a facility admin');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.reset_evidence_uploads('00000000-0000-4000-8000-e30000000001', 'without MFA')$$, '42501', null,
  'a reviewer needs MFA');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.reset_evidence_uploads('00000000-0000-4000-8000-e30000000005', 'my own file')$$, '42501', null,
  'a reviewer cannot reset their own limit');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.reset_evidence_uploads('00000000-0000-4000-8000-e30000000001', ' ')$$, '22023', null, 'a reason is required');
select lives_ok($$select api.reset_evidence_uploads('00000000-0000-4000-8000-e30000000001', 'several failed scans')$$, 'a reviewer resets the limit');
select is((select count(*)::int from provider.evidence_upload_reset where user_account_id = '00000000-0000-4000-8000-e10000000001'), 1,
  'reviewers read the resets');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.evidence_upload_reset), 0, 'a facility admin does not');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from provider.evidence_upload_reset), 0, 'nor a reviewer without MFA');
reset role;
select is((select count(*)::int from audit.audit_event where reason = 'upload_limit_reset'
  and entity_id = '00000000-0000-4000-8000-e30000000001' and actor_user_id = '00000000-0000-4000-8000-e10000000002'), 1, 'and each one is audited, without the free text');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e10000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.reserve_evidence_upload('pdf')$$, 'uploads work again');
select is((select count(*)::int from provider.evidence_upload_reset), 0, 'the person does not read the resets');
reset role;
select throws_ok($$update provider.evidence_upload_reset set reason = 'changed'$$, '42501', null,
  'resets are append-only');

select * from finish();
rollback;
