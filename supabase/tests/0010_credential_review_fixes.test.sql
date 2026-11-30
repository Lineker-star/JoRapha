-- pgTAP: review fixes (migration 0020): upload gate, invitations, access that stays ended, renewals, duplicates.
-- Run with: pnpm supabase test db   (needs the local stack: pnpm supabase start)
begin;

create extension if not exists pgtap with schema extensions;

select plan(60);

-- Users: 1 active doctor · 2 reviewer · 3 facility admin · 4 patient · 5 applicant (same registration as 1)
--        6 second facility admin · 7 verified practitioner waiting for activation.
select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-b00000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.1@jorapha.test'),
  ('00000000-0000-4000-8000-b00000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.2@jorapha.test'),
  ('00000000-0000-4000-8000-b00000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.3@jorapha.test'),
  ('00000000-0000-4000-8000-b00000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.4@jorapha.test'),
  ('00000000-0000-4000-8000-b00000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.5@jorapha.test'),
  ('00000000-0000-4000-8000-b00000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.6@jorapha.test'),
  ('00000000-0000-4000-8000-b00000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.fix.7@jorapha.test');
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
  ('00000000-0000-4000-8000-b10000000007', '00000000-0000-4000-8000-b00000000007', 'Verified', 'Fix', 'female');
insert into patient.patient (id, person_id) values ('00000000-0000-4000-8000-b60000000004', '00000000-0000-4000-8000-b10000000004');
insert into provider.practitioner (id, person_id, display_name, status, requested_organization_id) values
  ('00000000-0000-4000-8000-b20000000001', '00000000-0000-4000-8000-b10000000001', 'Dr Fix', 'active', '00000000-0000-4000-8000-be0000000001'),
  ('00000000-0000-4000-8000-b20000000005', '00000000-0000-4000-8000-b10000000005', 'Dr Same Number', 'under_review', '00000000-0000-4000-8000-be0000000001'),
  ('00000000-0000-4000-8000-b20000000007', '00000000-0000-4000-8000-b10000000007', 'Dr Verified', 'verified', '00000000-0000-4000-8000-be0000000001');
select api.record_sealed_evidence('00000000-0000-4000-8000-b00000000005', '00000000-0000-4000-8000-b00000000005/cccccccc-0000-4000-8000-000000000001.pdf', repeat('5', 64), 100, 'application/pdf', 'clean');
select api.record_sealed_evidence('00000000-0000-4000-8000-b00000000001', '00000000-0000-4000-8000-b00000000001/cccccccc-0000-4000-8000-000000000001.pdf', repeat('6', 64), 100, 'application/pdf', 'clean');
insert into provider.credential (id, practitioner_id, kind, issuer, number, verification_status, verified_at,
  expires_on, evidence_object_path, evidence_version) values
  ('00000000-0000-4000-8000-b30000000001', '00000000-0000-4000-8000-b20000000001', 'registration', 'TAP Council', 'AB-12 34', 'verified', now(), current_date + 100, null, null),
  ('00000000-0000-4000-8000-b30000000005', '00000000-0000-4000-8000-b20000000005', 'registration', 'tap council', 'ab1234', 'under_review', null,
   null, '00000000-0000-4000-8000-b00000000005/cccccccc-0000-4000-8000-000000000001.pdf', repeat('5', 64)),
  ('00000000-0000-4000-8000-b30000000007', '00000000-0000-4000-8000-b20000000007', 'registration', 'TAP Council', 'ZZ-9', 'verified', now(),
   current_date + 100, null, null);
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

-- Withdrawn, expired, and sent by someone who is no longer an admin.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into tap_ids select 'withdrawn', api.invite_staff('00000000-0000-4000-8000-b20000000001', '00000000-0000-4000-8000-be0000000001', 'nurse');
select throws_ok($$select api.withdraw_affiliation((select id from tap_ids where name = 'withdrawn'), ' ')$$, '22023', null,
  'withdrawing needs a reason');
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
reset role;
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
select lives_ok($$select api.withdraw_affiliation('00000000-0000-4000-8000-b50000000007', 'offer withdrawn')$$,
  'the facility withdraws its confirmation');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-b00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.activate_practitioner('00000000-0000-4000-8000-b20000000007', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-b20000000007')), 'doctor')$$,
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
select is((select exact from api.registration_matches('00000000-0000-4000-8000-b20000000005') where practitioner_id = '00000000-0000-4000-8000-b20000000001'), true,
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
