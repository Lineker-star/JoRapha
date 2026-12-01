-- pgTAP: approved professions and roles, upload limit resets (migration 0021).
-- Run with: pnpm supabase test db   (needs the local stack: pnpm supabase start)
begin;

create extension if not exists pgtap with schema extensions;

select plan(34);

-- Users: 1 verified nurse (the applicant) · 2 reviewer · 3 facility admin · 4 patient · 5 second reviewer who is also
-- an active practitioner. Professions are synthetic and exist only inside this test.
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
  ('00000000-0000-4000-8000-e30000000005', '00000000-0000-4000-8000-e40000000005', 'Reviewer Role', 'active', '00000000-0000-4000-8000-e2000000000e');
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, verified_at, expires_on) values
  ('00000000-0000-4000-8000-e30000000001', 'registration', 'TAP council', 'ROLE-1', 'verified', now(), current_date + 100),
  ('00000000-0000-4000-8000-e30000000005', 'registration', 'TAP council', 'ROLE-5', 'verified', now(), current_date + 100);
insert into provider.affiliation (practitioner_id, organization_id, initiated_by, status, decided_by, decided_at)
values ('00000000-0000-4000-8000-e30000000001', '00000000-0000-4000-8000-e2000000000e', 'practitioner', 'accepted', '00000000-0000-4000-8000-e10000000003', now());

-- ── The list can only be changed by a migration ──────────────────────────────────────────────────
select is((select count(*)::int from provider.profession_role where profession_code not like 'test\_%'), 0,
  'no migration has approved a profession yet (the local seed uses test_ codes only)');
select ok(not has_any_column_privilege('service_role', 'provider.profession_role', 'insert, update')
  and not has_any_column_privilege('authenticated', 'provider.profession_role', 'insert, update')
  and not has_any_column_privilege('service_role', 'provider.profession', 'insert, update'),
  'no API role can change the list, not even service_role');
select ok(not has_table_privilege('anon', 'provider.profession', 'select'), 'anon cannot read it');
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
select throws_ok($$insert into provider.practitioner_role (practitioner_id, organization_id, role_code)
  values ('00000000-0000-4000-8000-e30000000001', '00000000-0000-4000-8000-e2000000000e', 'doctor')$$, '42501', 'ROLE_NOT_APPROVED', 'service code cannot add the role either');
select throws_ok($$update provider.practitioner_role set role_code = 'doctor' where practitioner_id = '00000000-0000-4000-8000-e30000000001'$$,
  '42501', 'ROLE_NOT_APPROVED', 'nor change one into it');
select throws_ok($$insert into provider.practitioner_role (practitioner_id, organization_id, role_code)
  values ('00000000-0000-4000-8000-e30000000005', '00000000-0000-4000-8000-e2000000000e', 'nurse')$$, '42501', 'ROLE_NOT_APPROVED',
  'someone without a verified profession gets no role');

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
select throws_ok($$select verified_profession_code from provider.practitioner$$, '42501', null,
  'the verified profession is not readable through the directory');
reset role;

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
