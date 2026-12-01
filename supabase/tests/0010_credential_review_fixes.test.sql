-- pgTAP: review fixes (migration 0020): upload gate, invitations, access that stays ended, renewals, duplicates.
-- Run with: pnpm supabase test db   (needs the local stack: pnpm supabase start)
begin;

create extension if not exists pgtap with schema extensions;

select plan(122);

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

-- Users: 1 active doctor · 2 reviewer · 3 facility admin · 4 patient · 5 applicant (same registration as 1)
--        6 second facility admin · 7 verified practitioner waiting for activation · 8 the real holder of 5's number.
--        9 doctor whose access lapsed by date · a (10) impostor who never replies.
select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-b00000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.1@jorapha.test'),
  ('00000000-0000-4000-8000-b00000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.2@jorapha.test'),
  ('00000000-0000-4000-8000-b00000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.3@jorapha.test'),
  ('00000000-0000-4000-8000-b00000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.4@jorapha.test'),
  ('00000000-0000-4000-8000-b00000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.5@jorapha.test'),
  ('00000000-0000-4000-8000-b00000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.6@jorapha.test'),
  ('00000000-0000-4000-8000-b00000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.7@jorapha.test'),
  ('00000000-0000-4000-8000-b00000000008', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.8@jorapha.test');
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-be0000000001', 'health_centre', 'TAP Fix Centre', 'verified', '00000000-0000-4000-8000-b00000000002', now(), 'active');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-b00000000002', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-b00000000003', 'facility_admin', '00000000-0000-4000-8000-be0000000001', '00000000-0000-4000-8000-b00000000002'),
  ('00000000-0000-4000-8000-b00000000006', 'facility_admin', '00000000-0000-4000-8000-be0000000001', '00000000-0000-4000-8000-b00000000002'),
  ('00000000-0000-4000-8000-b00000000001', 'clinician', '00000000-0000-4000-8000-be0000000001', '00000000-0000-4000-8000-b00000000002');
insert into identity.person (id, user_account_id, family_name, given_names, sex) values
  ('00000000-0000-4000-8000-b10000000001', '00000000-0000-4000-8000-b00000000001', 'Doctor', 'Fix', 'female'),
  ('00000000-0000-4000-8000-b10000000004', '00000000-0000-4000-8000-b00000000004', 'Patient', 'Fix', 'female'),
  ('00000000-0000-4000-8000-b10000000005', '00000000-0000-4000-8000-b00000000005', 'Applicant', 'Fix', 'female'),
  ('00000000-0000-4000-8000-b10000000007', '00000000-0000-4000-8000-b00000000007', 'Verified', 'Fix', 'female'),
  ('00000000-0000-4000-8000-b10000000008', '00000000-0000-4000-8000-b00000000008', 'Holder', 'Real', 'female');
insert into patient.patient (id, person_id) values ('00000000-0000-4000-8000-b60000000004', '00000000-0000-4000-8000-b10000000004');
insert into provider.practitioner (id, person_id, display_name, status, requested_organization_id) values
  ('00000000-0000-4000-8000-b20000000001', '00000000-0000-4000-8000-b10000000001', 'Dr Fix', 'active', '00000000-0000-4000-8000-be0000000001'),
  ('00000000-0000-4000-8000-b20000000005', '00000000-0000-4000-8000-b10000000005', 'Dr Same Number', 'under_review', '00000000-0000-4000-8000-be0000000001'),
  ('00000000-0000-4000-8000-b20000000007', '00000000-0000-4000-8000-b10000000007', 'Dr Verified', 'verified', '00000000-0000-4000-8000-be0000000001'),
  ('00000000-0000-4000-8000-b20000000008', '00000000-0000-4000-8000-b10000000008', 'Dr Real Holder', 'under_review', '00000000-0000-4000-8000-be0000000001');
insert into provider.evidence_upload (user_account_id, path) values
  ('00000000-0000-4000-8000-b00000000005', '00000000-0000-4000-8000-b00000000005/cccccccc-0000-4000-8000-000000000001.pdf'), ('00000000-0000-4000-8000-b00000000001', '00000000-0000-4000-8000-b00000000001/cccccccc-0000-4000-8000-000000000001.pdf'), ('00000000-0000-4000-8000-b00000000008', '00000000-0000-4000-8000-b00000000008/cccccccc-0000-4000-8000-000000000001.pdf');
select api.record_sealed_evidence('00000000-0000-4000-8000-b00000000008', '00000000-0000-4000-8000-b00000000008/cccccccc-0000-4000-8000-000000000001.pdf', repeat('8', 64), 100, 'application/pdf', 'clean');
select api.record_sealed_evidence('00000000-0000-4000-8000-b00000000005', '00000000-0000-4000-8000-b00000000005/cccccccc-0000-4000-8000-000000000001.pdf', repeat('5', 64), 100, 'application/pdf', 'clean');
select api.record_sealed_evidence('00000000-0000-4000-8000-b00000000001', '00000000-0000-4000-8000-b00000000001/cccccccc-0000-4000-8000-000000000001.pdf', repeat('6', 64), 100, 'application/pdf', 'clean');
insert into provider.credential (id, practitioner_id, kind, issuer, number, verification_status, verified_at,
  expires_on, evidence_object_path, evidence_version) values
  ('00000000-0000-4000-8000-b30000000001', '00000000-0000-4000-8000-b20000000001', 'registration', 'TAP Council', 'AB-12 34', 'verified', now(), current_date + 100, null, null),
  ('00000000-0000-4000-8000-b30000000005', '00000000-0000-4000-8000-b20000000005', 'registration', 'tap council', 'ab1234', 'under_review', null,
   null, '00000000-0000-4000-8000-b00000000005/cccccccc-0000-4000-8000-000000000001.pdf', repeat('5', 64)),
  ('00000000-0000-4000-8000-b30000000007', '00000000-0000-4000-8000-b20000000007', 'registration', 'TAP Council', 'ZZ-9', 'verified', now(),
   current_date + 100, null, null);
insert into provider.credential (id, practitioner_id, kind, issuer, number, verification_status,
  evidence_object_path, evidence_version) values
  ('00000000-0000-4000-8000-b30000000008', '00000000-0000-4000-8000-b20000000008', 'registration', 'Council X', 'HOLD-1', 'under_review',
   '00000000-0000-4000-8000-b00000000008/cccccccc-0000-4000-8000-000000000001.pdf', repeat('8', 64));
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code) values
  ('00000000-0000-4000-8000-b40000000001', '00000000-0000-4000-8000-b20000000001', '00000000-0000-4000-8000-be0000000001', 'doctor');
create temporary table tap_ids (name text primary key, id uuid) on commit drop;
grant select, insert on tap_ids to authenticated;
insert into provider.affiliation (id, practitioner_id, organization_id, initiated_by) values
  ('00000000-0000-4000-8000-b50000000005', '00000000-0000-4000-8000-b20000000005', '00000000-0000-4000-8000-be0000000001', 'practitioner'),
  ('00000000-0000-4000-8000-b50000000007', '00000000-0000-4000-8000-b20000000007', '00000000-0000-4000-8000-be0000000001', 'practitioner');

-- ── Uploads are closed by default ────────────────────────────────────────────────────────────────
select is((select column_default from information_schema.columns where table_schema = 'provider'
  and table_name = 'evidence_upload_gate' and column_name = 'uploads_enabled'), 'false', 'the gate defaults to closed');
select ok(not has_table_privilege('service_role', 'provider.evidence_upload_gate', 'insert, update')
  and not has_table_privilege('authenticated', 'provider.evidence_upload_gate', 'select, insert, update'),
  'no API role can open the gate, not even service_role');
select ok(not has_table_privilege('authenticated', 'provider.evidence_upload', 'select, insert'),
  'clients cannot reserve names directly');
insert into provider.evidence_upload_gate (uploads_enabled) values (false)
on conflict (singleton) do update set uploads_enabled = false;
insert into provider.evidence_upload (user_account_id, path) values ('00000000-0000-4000-8000-b00000000004', '00000000-0000-4000-8000-b00000000004/cccccccc-0000-4000-8000-000000000001.pdf');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.reserve_evidence_upload('pdf')$$, '22023', 'SCANNER_NOT_CONFIGURED',
  'closed: no name, so no upload link');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('credential-documents', '00000000-0000-4000-8000-b00000000004/cccccccc-0000-4000-8000-000000000001.pdf')$$, '42501', null, 'closed: even a reserved name cannot be uploaded');
select throws_ok($$select api.authorize_evidence_seal('00000000-0000-4000-8000-b00000000004/cccccccc-0000-4000-8000-000000000001.pdf')$$, '22023', 'SCANNER_NOT_CONFIGURED',
  'closed: nothing is sealed');
reset role;
insert into provider.evidence_upload_gate (uploads_enabled) values (true)
on conflict (singleton) do update set uploads_enabled = true;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000004","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.reserve_evidence_upload('pdf')$$, '42501', 'MFA_REQUIRED', 'reserving needs MFA');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.reserve_evidence_upload('html')$$, '22023', 'INVALID_DOCUMENT',
  'only accepted file types are reserved');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('credential-documents', '00000000-0000-4000-8000-b00000000004/cccccccc-0000-4000-8000-000000000001.pdf')$$, 'open: a reserved name can be uploaded');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('credential-documents', '00000000-0000-4000-8000-b00000000004/cccccccc-0000-4000-8000-000000000002.pdf')$$, '42501', null, 'a name that was not reserved is refused');
select throws_ok($$select api.authorize_evidence_seal('00000000-0000-4000-8000-b00000000004/cccccccc-0000-4000-8000-000000000002.pdf')$$, '42501', null, 'and cannot be sealed');
select ok(not private.evidence_reserved('00000000-0000-4000-8000-b00000000005/cccccccc-0000-4000-8000-000000000001.pdf'), 'someone else''s reservation does not count');
select ok(private.own_evidence_path(api.reserve_evidence_upload('pdf')), 'a reserved name follows the strict format');
reset role;
insert into provider.evidence_upload (user_account_id, path)
select '00000000-0000-4000-8000-b00000000004', '00000000-0000-4000-8000-b00000000004/' || gen_random_uuid() || '.pdf' from generate_series(1, 58);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.reserve_evidence_upload('pdf')$$, '22023', 'UPLOAD_LIMIT',
  'the limit counts reserved names, used or not');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.reserve_evidence_upload('pdf')$$, '42501', null, 'no upload while under review');
reset role;

-- ── Ended access stays ended ─────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from api.my_workplaces()), 1, 'the doctor sees where they can work');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into tap_ids select 'old', api.invite_staff('00000000-0000-4000-8000-b20000000001', '00000000-0000-4000-8000-be0000000001', 'consultant');
select is((select count(*)::int from api.facility_staff() where can_practise), 1, 'the facility sees who can practise');
select lives_ok($$select api.end_staff_role('00000000-0000-4000-8000-b40000000001', 'ended for cause')$$, 'the facility ends the doctor''s role');
reset role;
select is((select status from provider.affiliation where id = (select id from tap_ids where name = 'old')), 'cancelled',
  'the open invitation is cancelled with it');
select is((select count(*)::int from notification.outbox where template_code = 'role_ended'
  and recipient_user_id = '00000000-0000-4000-8000-b00000000001'), 1, 'and the clinician is told that the role ended');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.respond_affiliation((select id from tap_ids where name = 'old'), true)$$, '22023', null, 'an old invitation cannot bring the access back');
select throws_ok($$select api.break_glass('00000000-0000-4000-8000-b60000000004', '00000000-0000-4000-8000-b40000000001', 'synthetic emergency reason, long enough')$$,
  '42501', null, 'break-glass is refused');
select is((select count(*)::int from api.my_workplaces()), 0, 'and the screen shows no workplace');
reset role;
select is((select count(*)::int from provider.practitioner_role where practitioner_id = '00000000-0000-4000-8000-b20000000001'
  and status = 'active'), 0, 'no role was created');
select is((select count(*)::int from identity.membership where user_account_id = '00000000-0000-4000-8000-b00000000001' and role = 'clinician'
  and status = 'active'), 0, 'nor any membership');
select throws_ok($$update provider.practitioner_role set status = 'active' where id = '00000000-0000-4000-8000-b40000000001'$$, '42501', null,
  'an ended role cannot be reopened, even by service code');

-- The same through api.end_membership.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into tap_ids select 'again', api.invite_staff('00000000-0000-4000-8000-b20000000001', '00000000-0000-4000-8000-be0000000001', 'doctor');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.respond_affiliation((select id from tap_ids where name = 'again'), true)$$, 'a NEW invitation gives access again');
select throws_ok($$select created_by, approved_by, end_reason from provider.practitioner_role$$, '42501', null,
  'account ids and reasons on roles are not readable');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into tap_ids select 'second', api.invite_staff('00000000-0000-4000-8000-b20000000001', '00000000-0000-4000-8000-be0000000001', 'nurse');
select lives_ok($$select api.end_membership((select id from identity.membership
  where user_account_id = '00000000-0000-4000-8000-b00000000001' and role = 'clinician' and status = 'active'), 'access ended')$$,
  'the facility ends the clinician membership');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.respond_affiliation((select id from tap_ids where name = 'second'), true)$$, '22023', null, 'its open invitation is cancelled too');
reset role;
select is((select reason_code from provider.affiliation where id = (select id from tap_ids where name = 'second')),
  'access_ended', 'with a code the app translates');
select is((select count(*)::int from provider.practitioner_role where practitioner_id = '00000000-0000-4000-8000-b20000000001'
  and status in ('active', 'suspended')), 0, 'ending the membership ends the roles there');
insert into tap_ids select 'olddoctor', id from provider.practitioner_role
where practitioner_id = '00000000-0000-4000-8000-b20000000001' and role_code = 'doctor' and id <> '00000000-0000-4000-8000-b40000000001';
insert into clinical.care_relationship (patient_id, practitioner_role_id, basis, valid_to)
select '00000000-0000-4000-8000-b60000000004', id, 'appointment', now() + interval '1 day' from tap_ids where name = 'olddoctor';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into tap_ids select 'nurse', api.invite_staff('00000000-0000-4000-8000-b20000000001', '00000000-0000-4000-8000-be0000000001', 'nurse');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.respond_affiliation((select id from tap_ids where name = 'nurse'), true)$$,
  'the former doctor accepts a new nurse invitation');
select results_eq($$select role_code from api.my_workplaces()$$, $$values ('nurse'::text)$$,
  'only the nurse role works');
select throws_ok($$select api.start_encounter('00000000-0000-4000-8000-b60000000004', (select id from tap_ids where name = 'olddoctor'),
  '00000000-0000-4000-8000-b80000000001')$$, '42501', null, 'the old doctor role cannot start an encounter');
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-b60000000004'), 0, 'nor open the patient it used to treat');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.end_staff_role((select id from provider.practitioner_role
  where practitioner_id = '00000000-0000-4000-8000-b20000000001' and role_code = 'nurse' and status = 'active'), 'end of test role')$$,
  'the nurse role is ended again');
reset role;

-- Withdrawn, expired, and sent by someone who is no longer an admin.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into tap_ids select 'withdrawn', api.invite_staff('00000000-0000-4000-8000-b20000000001', '00000000-0000-4000-8000-be0000000001', 'nurse');
select throws_ok($$select api.withdraw_affiliation((select id from tap_ids where name = 'withdrawn'), ' ')$$, '22023', null,
  'withdrawing needs a reason');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.withdraw_affiliation((select id from tap_ids where name = 'withdrawn'), 'no MFA')$$,
  '42501', null, 'withdrawing needs MFA');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.withdraw_affiliation((select id from tap_ids where name = 'withdrawn'), 'not my facility')$$,
  '42501', null, 'and an admin role at that facility');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.withdraw_affiliation((select id from tap_ids where name = 'withdrawn'), 'sent by mistake')$$,
  'a facility withdraws an invitation');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.respond_affiliation((select id from tap_ids where name = 'withdrawn'), true)$$, '22023', null, 'a withdrawn invitation cannot be accepted');
select throws_ok($$select api.withdraw_affiliation('00000000-0000-4000-8000-b50000000005', 'not mine')$$,
  '42501', null, 'a practitioner cannot withdraw for a facility');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
insert into provider.affiliation (id, practitioner_id, organization_id, initiated_by, role_code, expires_at) values
  ('00000000-0000-4000-8000-b50000000009', '00000000-0000-4000-8000-b20000000001', '00000000-0000-4000-8000-be0000000001', 'facility', 'midwife', now() - interval '1 minute');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from api.my_invitations()), 0, 'an expired invitation is not offered');
select throws_ok($$select api.respond_affiliation('00000000-0000-4000-8000-b50000000009', true)$$,
  '22023', 'INVITATION_EXPIRED', 'nor can it be accepted');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000006","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into tap_ids select 'orphan', api.invite_staff('00000000-0000-4000-8000-b20000000001', '00000000-0000-4000-8000-be0000000001', 'midwife');
select isnt((select id from tap_ids where name = 'orphan'), null, 'an expired invitation does not block a new one');
reset role;
update identity.membership set status = 'ended', valid_to = now(), end_reason = 'left'
where user_account_id = '00000000-0000-4000-8000-b00000000006';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.respond_affiliation((select id from tap_ids where name = 'orphan'), true)$$, '22023', 'INVITATION_EXPIRED',
  'an invitation from a former admin cannot be accepted');
reset role;

-- A suspended membership is never worked around.
insert into identity.membership (id, user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-b70000000001', '00000000-0000-4000-8000-b00000000001', 'clinician', '00000000-0000-4000-8000-be0000000001', '00000000-0000-4000-8000-b00000000002');
update identity.membership set status = 'suspended' where id = '00000000-0000-4000-8000-b70000000001';
select is((select status from provider.affiliation where id = (select id from tap_ids where name = 'orphan')), 'cancelled',
  'suspending the membership cancels open invitations');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.invite_staff('00000000-0000-4000-8000-b20000000001', '00000000-0000-4000-8000-be0000000001', 'consultant')$$, '42501', 'ACCESS_SUSPENDED',
  'nobody with suspended access can be invited');
select throws_ok($$select api.grant_membership('00000000-0000-4000-8000-b00000000001', 'clinician', '00000000-0000-4000-8000-be0000000001')$$, '42501', 'ACCESS_SUSPENDED',
  'nor given a second membership');
select throws_ok($$select api.end_membership('00000000-0000-4000-8000-b70000000001', 'clearing the suspension')$$, '42501', 'ACCESS_SUSPENDED',
  'and the suspension cannot be cleared by ending it');
reset role;
select throws_ok($$insert into identity.membership (user_account_id, role, organization_id, granted_by)
  values ('00000000-0000-4000-8000-b00000000001', 'clinician', '00000000-0000-4000-8000-be0000000001', '00000000-0000-4000-8000-b00000000002')$$, '42501', 'ACCESS_SUSPENDED', 'not even by service code');
select throws_ok($$update identity.membership set status = 'active' where id = '00000000-0000-4000-8000-b70000000001'$$,
  '42501', 'ACCESS_SUSPENDED', 'which cannot reactivate it either');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
insert into provider.affiliation (id, practitioner_id, organization_id, initiated_by, role_code) values
  ('00000000-0000-4000-8000-b50000000010', '00000000-0000-4000-8000-b20000000001', '00000000-0000-4000-8000-be0000000001', 'facility', 'consultant');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.respond_affiliation('00000000-0000-4000-8000-b50000000010', true)$$,
  '42501', 'ACCESS_SUSPENDED', 'nor accept an invitation that still exists');
reset role;

-- ── Confirmation withdrawn before activation ─────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from api.facility_confirmation_requests()), 2, 'the facility sees both requests');
select lives_ok($$select api.respond_affiliation('00000000-0000-4000-8000-b50000000007', true)$$, 'and confirms one');
select is((select can_withdraw from api.facility_affiliations()
  where id = '00000000-0000-4000-8000-b50000000007'), true, 'which it can still withdraw');
select is((select legal_name from api.facility_affiliations() where id = '00000000-0000-4000-8000-b50000000007'), 'Verified Fix',
  'shown with the legal name that was confirmed');
reset role;
update identity.user_account set status = 'suspended' where id = '00000000-0000-4000-8000-b00000000007';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.activate_practitioner('00000000-0000-4000-8000-b20000000007', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-b20000000007')), 'doctor', 'tap_any')$$,
  '22023', 'ACCOUNT_NOT_ACTIVE', 'a suspended account cannot be activated');
select is(api.review_can_practise('00000000-0000-4000-8000-b20000000001'), true, 'a reviewer reads live eligibility');
reset role;
select is((select count(*)::int from provider.practitioner_role where practitioner_id = '00000000-0000-4000-8000-b20000000007')
  + (select count(*)::int from identity.membership where user_account_id = '00000000-0000-4000-8000-b00000000007'), 0,
  'and the refused activation leaves no role or membership');
update identity.user_account set status = 'active' where id = '00000000-0000-4000-8000-b00000000007';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.withdraw_affiliation('00000000-0000-4000-8000-b50000000007', 'offer withdrawn')$$,
  'the facility withdraws its confirmation');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.activate_practitioner('00000000-0000-4000-8000-b20000000007', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-b20000000007')), 'doctor', 'tap_any')$$,
  '22023', 'FACILITY_NOT_CONFIRMED', 'activation is refused after a withdrawal');
reset role;

-- ── Same registration ────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.submit_credential_renewal('TAP Council', 'OTHER-1', '00000000-0000-4000-8000-b00000000001/cccccccc-0000-4000-8000-000000000001.pdf')$$,
  '22023', 'REGISTRATION_MISMATCH', 'a renewal cannot change the number');
select throws_ok($$select api.submit_credential_renewal('Other Council', 'AB-12 34', '00000000-0000-4000-8000-b00000000001/cccccccc-0000-4000-8000-000000000001.pdf')$$,
  '22023', 'REGISTRATION_MISMATCH', 'nor the council');
select lives_ok($$select api.submit_credential_renewal('tap council', 'AB1234', '00000000-0000-4000-8000-b00000000001/cccccccc-0000-4000-8000-000000000001.pdf')$$,
  'spelling differences (case, spaces, dashes) are accepted');
select throws_ok($$select * from api.registration_matches('00000000-0000-4000-8000-b20000000005')$$, '42501', null,
  'only reviewers see duplicate registrations');
select throws_ok($$select api.review_can_practise('00000000-0000-4000-8000-b20000000005')$$, '42501', null, 'or someone''s live eligibility');
reset role;
select api.record_document_view('00000000-0000-4000-8000-b00000000002', '00000000-0000-4000-8000-b30000000005', '00000000-0000-4000-8000-b00000000005/cccccccc-0000-4000-8000-000000000001.pdf');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select blocks from api.registration_matches('00000000-0000-4000-8000-b20000000005') where practitioner_id = '00000000-0000-4000-8000-b20000000001'), true,
  'a reviewer is warned about the same council and number');
select throws_ok($$select api.decide_credential_review('00000000-0000-4000-8000-b20000000005', 'approve', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-b20000000005')), 'TAP register',
  current_date + 300, null, array['00000000-0000-4000-8000-b30000000005'::uuid])$$,
  '22023', 'DUPLICATE_REGISTRATION', 'and cannot approve it');
select is((select status from provider.practitioner where id = '00000000-0000-4000-8000-b20000000005'), 'under_review',
  'the refused approval changes nothing');
select lives_ok($$select api.decide_credential_review('00000000-0000-4000-8000-b20000000005', 'reject', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-b20000000005')), null, null,
  'registration belongs to someone else')$$, 'the reviewer rejects the application');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from api.facility_confirmation_requests()), 0,
  'the facility no longer sees a rejected applicant''s legal name');
reset role;

-- A refused impostor who used the real holder's council and number.
insert into provider.credential (id, practitioner_id, kind, issuer, number, verification_status) values
  ('00000000-0000-4000-8000-b30000000009', '00000000-0000-4000-8000-b20000000005', 'registration', 'Council X', 'HOLD 1', 'rejected');
select api.record_document_view('00000000-0000-4000-8000-b00000000002', '00000000-0000-4000-8000-b30000000008', '00000000-0000-4000-8000-b00000000008/cccccccc-0000-4000-8000-000000000001.pdf');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select blocks from api.registration_matches('00000000-0000-4000-8000-b20000000008') where practitioner_id = '00000000-0000-4000-8000-b20000000005'), false,
  'a refused claim that was never verified only warns');
select throws_ok($$select api.decide_credential_review('00000000-0000-4000-8000-b20000000008', 'approve', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-b20000000008')), 'TAP register',
  current_date + 300, null, array['00000000-0000-4000-8000-b30000000008'::uuid])$$,
  '22023', 'STALE_FILE', 'approving without having seen the match is refused');
select throws_ok($$select api.decide_credential_review('00000000-0000-4000-8000-b20000000008', 'approve', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-b20000000008')), 'TAP register',
  current_date + 300, null, array['00000000-0000-4000-8000-b30000000008'::uuid], array['00000000-0000-4000-8000-b20000000005'::uuid], 'short')$$,
  '22023', 'MATCH_REASON_REQUIRED', 'and so is approving without an explanation');
reset role;
-- The same number at ANOTHER council, held by someone whose registration expired.
insert into provider.credential (id, practitioner_id, kind, issuer, number, verification_status, verified_at, expires_on) values
  ('00000000-0000-4000-8000-b30000000010', '00000000-0000-4000-8000-b20000000007', 'licence', 'Differently spelled council', 'HOLD-1', 'expired', now(), current_date - 1);
update provider.practitioner set status = 'expired' where id = '00000000-0000-4000-8000-b20000000007';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select blocks from api.registration_matches('00000000-0000-4000-8000-b20000000008') where practitioner_id = '00000000-0000-4000-8000-b20000000007'), true,
  'an expired holder blocks whatever the council is called');
select throws_ok($$select api.decide_credential_review('00000000-0000-4000-8000-b20000000008', 'approve', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-b20000000008')), 'TAP register',
  current_date + 300, null, array['00000000-0000-4000-8000-b30000000008'::uuid],
  array['00000000-0000-4000-8000-b20000000005'::uuid, '00000000-0000-4000-8000-b20000000007'::uuid], 'a long enough explanation')$$,
  '22023', 'DUPLICATE_REGISTRATION', 'and no explanation gets around that');
reset role;
update provider.credential set number = 'UNRELATED-7' where id = '00000000-0000-4000-8000-b30000000010';
-- An active clinician who holds the number as verified, with the council written differently.
insert into provider.credential (id, practitioner_id, kind, issuer, number, verification_status, verified_at, expires_on) values
  ('00000000-0000-4000-8000-b3000000000e', '00000000-0000-4000-8000-b20000000001', 'licence', 'C. X. (full name of the council)', 'HOLD-1', 'verified', now(), current_date + 100);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select blocks from api.registration_matches('00000000-0000-4000-8000-b20000000008') where practitioner_id = '00000000-0000-4000-8000-b20000000001'), true,
  'a verified holder blocks however the council is spelled');
select throws_ok($$select api.decide_credential_review('00000000-0000-4000-8000-b20000000008', 'approve',
  (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-b20000000008')), 'TAP register', current_date + 300, null,
  array['00000000-0000-4000-8000-b30000000008'::uuid], array['00000000-0000-4000-8000-b20000000005'::uuid, '00000000-0000-4000-8000-b20000000001'::uuid],
  'a long enough explanation')$$, '22023', 'DUPLICATE_REGISTRATION',
  'and no explanation gets around a verified holder');
reset role;
update provider.credential set number = 'UNRELATED-1' where id = '00000000-0000-4000-8000-b3000000000e';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.decide_credential_review('00000000-0000-4000-8000-b20000000008', 'approve', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-b20000000008')), 'TAP register',
  current_date + 300, null, array['00000000-0000-4000-8000-b30000000008'::uuid], array['00000000-0000-4000-8000-b20000000005'::uuid],
  'the other claim was refused as an impostor')$$, 'the real holder can be approved with an explanation');
select is((select count(*)::int from provider.registration_match_review where practitioner_id = '00000000-0000-4000-8000-b20000000008'), 1,
  'which reviewers can read');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000008","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.registration_match_review), 0,
  'but not the applicant: it names someone else');
select throws_ok($$select decided_by, created_by from provider.affiliation$$, '42501', null,
  'account ids on affiliations are not readable');
select throws_ok($$select verified_by from provider.organization$$, '42501', null, 'nor on organizations');
select throws_ok($$select created_by from provider.healthcare_service$$, '42501', null, 'nor on services');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from provider.registration_match_review), 0, 'nor a reviewer without MFA');
reset role;

-- ── Access that lapsed by date ───────────────────────────────────────────────────────────────────
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-b00000000009', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.9@jorapha.test'),
  ('00000000-0000-4000-8000-b0000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.10@jorapha.test');
insert into identity.person (id, user_account_id, family_name, given_names, sex) values
  ('00000000-0000-4000-8000-b10000000009', '00000000-0000-4000-8000-b00000000009', 'Lapsed', 'Fix', 'male'),
  ('00000000-0000-4000-8000-b1000000000a', '00000000-0000-4000-8000-b0000000000a', 'Silent', 'Fix', 'male');
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-b20000000009', '00000000-0000-4000-8000-b10000000009', 'Dr Lapsed', 'active'),
  ('00000000-0000-4000-8000-b2000000000a', '00000000-0000-4000-8000-b1000000000a', 'Dr Silent', 'under_review');
insert into provider.credential (id, practitioner_id, kind, issuer, number, verification_status, verified_at, expires_on) values
  ('00000000-0000-4000-8000-b3000000000b', '00000000-0000-4000-8000-b20000000009', 'registration', 'Council Nine', 'WAIT-1', 'verified', now(), current_date + 100),
  ('00000000-0000-4000-8000-b3000000000c', '00000000-0000-4000-8000-b2000000000a', 'registration', 'Council X', 'WAIT-1', 'under_review', null, null);
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code) values
  ('00000000-0000-4000-8000-b40000000009', '00000000-0000-4000-8000-b20000000009', '00000000-0000-4000-8000-be0000000001', 'doctor');
insert into clinical.care_relationship (patient_id, practitioner_role_id, basis, valid_to) values
  ('00000000-0000-4000-8000-b60000000004', '00000000-0000-4000-8000-b40000000009', 'appointment', now() + interval '1 day');
insert into identity.membership (user_account_id, role, organization_id, granted_by, valid_from, valid_to) values
  ('00000000-0000-4000-8000-b00000000009', 'clinician', '00000000-0000-4000-8000-be0000000001', '00000000-0000-4000-8000-b00000000002', now() - interval '10 days', now() - interval '1 day');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into tap_ids select 'lapsednurse', api.invite_staff('00000000-0000-4000-8000-b20000000009', '00000000-0000-4000-8000-be0000000001', 'nurse');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from api.my_workplaces()), 0, 'access that lapsed by date gives no workplace');
select lives_ok($$select api.respond_affiliation((select id from tap_ids where name = 'lapsednurse'), true)$$,
  'the former doctor accepts a nurse invitation');
select results_eq($$select role_code from api.my_workplaces()$$, $$values ('nurse'::text)$$,
  'only the new role works, and it was not ended by the clean-up');
select throws_ok($$select api.start_encounter('00000000-0000-4000-8000-b60000000004', '00000000-0000-4000-8000-b40000000009', '00000000-0000-4000-8000-b80000000002')$$,
  '42501', null, 'the lapsed doctor role cannot start an encounter');
select is((select count(*)::int from patient.patient where id = '00000000-0000-4000-8000-b60000000004'), 0, 'or read its former patient');
select throws_ok($$select api.break_glass('00000000-0000-4000-8000-b60000000004', '00000000-0000-4000-8000-b40000000009', 'synthetic emergency reason, long enough')$$,
  '42501', null, 'or break the glass');
reset role;
select is((select status from provider.practitioner_role where id = '00000000-0000-4000-8000-b40000000009'), 'ended', 'it has ended');

-- The same when an admin grants access directly.
update identity.membership set valid_to = now()
where user_account_id = '00000000-0000-4000-8000-b00000000009' and role = 'clinician' and valid_to is null;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.grant_membership('00000000-0000-4000-8000-b00000000009', 'clinician', '00000000-0000-4000-8000-be0000000001')$$,
  'an admin grants access again after it lapsed');
reset role;
select is((select count(*)::int from provider.practitioner_role where practitioner_id = '00000000-0000-4000-8000-b20000000009'
  and status in ('active', 'suspended')), 0, 'which brings no old role back');

-- Several memberships, repeated requests and suspension.
insert into tap_ids select 'current9', id from identity.membership
where user_account_id = '00000000-0000-4000-8000-b00000000009' and role = 'clinician' and valid_to is null;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.grant_membership('00000000-0000-4000-8000-b00000000009', 'clinician', '00000000-0000-4000-8000-be0000000001')$$, 'a second membership is granted');
select lives_ok($$select api.end_membership((select id from tap_ids where name = 'current9'), 'ended')$$,
  'ending one');
reset role;
select is((select count(*)::int from identity.membership where user_account_id = '00000000-0000-4000-8000-b00000000009'
  and role = 'clinician' and status = 'active' and valid_to is null), 0, 'ends every current one');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.grant_membership('00000000-0000-4000-8000-b00000000009', 'clinician', '00000000-0000-4000-8000-be0000000001')$$, 'access is granted later');
select lives_ok($$select api.end_membership((select id from tap_ids where name = 'current9'), 'sent again')$$,
  'the old request is sent again');
reset role;
select is((select count(*)::int from identity.membership where user_account_id = '00000000-0000-4000-8000-b00000000009'
  and role = 'clinician' and status = 'active' and valid_to is null), 1, 'and does not end the newer access');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-b00000000009', 'clinician', '00000000-0000-4000-8000-be0000000001', '00000000-0000-4000-8000-b00000000002');
update identity.membership set status = 'suspended' where id = (select id from identity.membership where user_account_id = '00000000-0000-4000-8000-b00000000009' and role = 'clinician' and status = 'active' and valid_to is null order by id limit 1);
select is((select count(*)::int from identity.membership where user_account_id = '00000000-0000-4000-8000-b00000000009'
  and role = 'clinician' and status = 'active'), 0, 'suspending one membership suspends the others there');
select throws_ok($$insert into identity.membership (user_account_id, role, organization_id, granted_by, status)
  values ('00000000-0000-4000-8000-b00000000004', 'clinician', '00000000-0000-4000-8000-be0000000001', '00000000-0000-4000-8000-b00000000002', 'suspended')$$, '22023', null,
  'new clinician access cannot start suspended');

-- ── An impostor who never replies, and live expiry ───────────────────────────────────────────────
update provider.credential set issuer = 'Council X', number = 'WAIT-1'
where id = '00000000-0000-4000-8000-b30000000010';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select blocks from api.registration_matches('00000000-0000-4000-8000-b20000000007') where practitioner_id = '00000000-0000-4000-8000-b2000000000a'), true,
  'an open claim blocks the holder');
select is((select blocks from api.registration_matches('00000000-0000-4000-8000-b2000000000a') where practitioner_id = '00000000-0000-4000-8000-b20000000009'), true,
  'a current verified holder at another council blocks');
select lives_ok($$select api.decide_credential_review('00000000-0000-4000-8000-b2000000000a', 'request_info', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-b2000000000a')), null, null,
  'Please send your certificate')$$, 'the reviewer asks for information');
select throws_ok($$select api.decide_credential_review('00000000-0000-4000-8000-b2000000000a', 'approve', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-b2000000000a')), 'TAP register',
  current_date + 300)$$, '22023', 'application is not under review', 'approval is refused before a reply');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.decide_credential_review('00000000-0000-4000-8000-b2000000000a', 'reject', 'any', null, null, 'no reply')$$,
  '42501', null, 'a facility admin cannot reject it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.decide_credential_review('00000000-0000-4000-8000-b2000000000a', 'reject', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-b2000000000a')), null, null, ' ')$$,
  '22023', null, 'rejecting without a reason is refused');
select lives_ok($$select api.decide_credential_review('00000000-0000-4000-8000-b2000000000a', 'reject', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-b2000000000a')), null, null,
  'the applicant never replied')$$, 'the reviewer rejects an applicant who never replied');
select is((select blocks from api.registration_matches('00000000-0000-4000-8000-b20000000007') where practitioner_id = '00000000-0000-4000-8000-b2000000000a'), false,
  'and the holder is no longer blocked');
reset role;
select is((select verification_status from provider.credential where id = '00000000-0000-4000-8000-b3000000000c'), 'rejected', 'the claim is closed');
-- Live expiry on its own: the matching claim was refused, and only the holder's other registration expires.
update provider.credential set number = 'NINE-9' where id = '00000000-0000-4000-8000-b3000000000b';
insert into provider.credential (id, practitioner_id, kind, issuer, number, verification_status) values
  ('00000000-0000-4000-8000-b3000000000d', '00000000-0000-4000-8000-b20000000009', 'registration', 'Council Nine', 'WAIT-1', 'rejected');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select blocks from api.registration_matches('00000000-0000-4000-8000-b2000000000a') where practitioner_id = '00000000-0000-4000-8000-b20000000009'), false,
  'before the expiry, the refused claim alone only warns');
reset role;
update provider.credential set expires_on = current_date - 1, issued_on = null where id = '00000000-0000-4000-8000-b3000000000b';
select is((select status from provider.practitioner where id = '00000000-0000-4000-8000-b20000000009'), 'active', 'before the daily job runs');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select blocks from api.registration_matches('00000000-0000-4000-8000-b2000000000a') where practitioner_id = '00000000-0000-4000-8000-b20000000009'), true,
  'a holder whose registration has expired already blocks, whatever the council');
reset role;
-- Legal names only while the facility is listed.
insert into provider.affiliation (id, practitioner_id, organization_id, initiated_by, status, decided_by, decided_at)
values ('00000000-0000-4000-8000-b50000000011', '00000000-0000-4000-8000-b20000000008', '00000000-0000-4000-8000-be0000000001', 'practitioner',
  'accepted', '00000000-0000-4000-8000-b00000000003', now());
update provider.organization set status = 'suspended' where id = '00000000-0000-4000-8000-be0000000001';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from api.facility_affiliations()
  where id = '00000000-0000-4000-8000-b50000000011' and legal_name is null and can_withdraw), 1,
  'an unlisted facility can still withdraw, without seeing the legal name');
reset role;
update provider.organization set status = 'active' where id = '00000000-0000-4000-8000-be0000000001';

-- ── Notices and staff lists ──────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from api.my_unread_notifications()), 0, 'nobody reads another person''s notices');
select throws_ok($$select * from api.facility_staff()$$, '42501', null, 'only facility admins list staff');
select throws_ok($$select * from api.facility_affiliations()$$, '42501', null, 'or invitations');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select ok((select count(*) from api.my_unread_notifications(1)) = 1
  and (select unread_total from api.my_unread_notifications(1)) > 1, 'unread notices come with their total');
select is((select count(*)::int from api.my_unread_notifications(100) where practitioner_id is not null), 0,
  'only reviewers get the practitioner id');
reset role;

select * from finish();
rollback;
