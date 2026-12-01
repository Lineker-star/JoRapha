-- pgTAP: credential governance (migration 0019): sealed evidence, affiliations, ending access, renewal.
-- Run with: pnpm supabase test db   (needs the local stack: pnpm supabase start)
begin;

create extension if not exists pgtap with schema extensions;

select plan(63);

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

-- Users: 1 clinician · 2 platform admin (reviewer) · 3 facility admin · 4 unrelated patient.
select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-c00000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.gov.1@jorapha.test'),
  ('00000000-0000-4000-8000-c00000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.gov.2@jorapha.test'),
  ('00000000-0000-4000-8000-c00000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.gov.3@jorapha.test'),
  ('00000000-0000-4000-8000-c00000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.gov.4@jorapha.test');
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-ce0000000001', 'health_centre', 'TAP Gov Centre', 'verified', '00000000-0000-4000-8000-c00000000002', now(), 'active'),
  ('00000000-0000-4000-8000-ce0000000002', 'clinic', 'TAP Gov Clinic', 'verified', '00000000-0000-4000-8000-c00000000002', now(), 'active');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-c00000000002', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-c00000000003', 'facility_admin', '00000000-0000-4000-8000-ce0000000001', '00000000-0000-4000-8000-c00000000002'),
  ('00000000-0000-4000-8000-c00000000003', 'facility_admin', '00000000-0000-4000-8000-ce0000000002', '00000000-0000-4000-8000-c00000000002'),
  ('00000000-0000-4000-8000-c00000000001', 'clinician', '00000000-0000-4000-8000-ce0000000001', '00000000-0000-4000-8000-c00000000002');
insert into identity.person (id, user_account_id, family_name, given_names, sex) values
  ('00000000-0000-4000-8000-c10000000001', '00000000-0000-4000-8000-c00000000001', 'Clinician', 'Gov', 'female');
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-c20000000001', '00000000-0000-4000-8000-c10000000001', 'Dr Gov', 'active');
insert into provider.evidence_upload (user_account_id, path) values
  ('00000000-0000-4000-8000-c00000000001', '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000001.pdf'),
  ('00000000-0000-4000-8000-c00000000001', '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000002.pdf'),
  ('00000000-0000-4000-8000-c00000000001', '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000003.pdf'),
  ('00000000-0000-4000-8000-c00000000001', '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000004.pdf');
select api.record_sealed_evidence('00000000-0000-4000-8000-c00000000001', '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000001.pdf', repeat('1', 64), 100, 'application/pdf', 'clean');
insert into provider.credential (id, practitioner_id, kind, issuer, number, verification_status, verified_at,
  expires_on, evidence_object_path, evidence_version) values
  ('00000000-0000-4000-8000-c30000000001', '00000000-0000-4000-8000-c20000000001', 'registration', 'TAP council', 'TAP-1', 'verified', now(), current_date + 20, '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000001.pdf',
   repeat('1', 64));
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code) values
  ('00000000-0000-4000-8000-c40000000001', '00000000-0000-4000-8000-c20000000001', '00000000-0000-4000-8000-ce0000000001', 'doctor');
insert into provider.evidence_upload_gate (uploads_enabled) values (true)
on conflict (singleton) do update set uploads_enabled = true;
create temporary table tap_ids (name text primary key, id uuid) on commit drop;
grant select, insert on tap_ids to authenticated;

-- ── Privileges: only the Edge Function (service_role) records evidence and views ─────────────────
select ok(not has_function_privilege('authenticated', 'api.record_sealed_evidence(uuid,text,text,integer,text,text)', 'execute'),
  'clients cannot record sealed evidence');
select ok(has_function_privilege('service_role', 'api.record_sealed_evidence(uuid,text,text,integer,text,text)', 'execute'),
  'the Edge Function can');
select ok(not has_function_privilege('authenticated', 'api.record_document_view(uuid,uuid,text)', 'execute'),
  'a reviewer cannot record a view without opening the document');
select ok(has_function_privilege('service_role', 'api.record_document_view(uuid,uuid,text)', 'execute'),
  'the Edge Function can record a view');
select is((select count(*)::int from pg_proc as p join pg_namespace as n on n.oid = p.pronamespace
  where n.nspname = 'private' and p.proname like '%\_core'
    and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))),
  0, 'the core functions cannot be called directly, so the new checks cannot be skipped');
select is((select count(*)::int from pg_proc as p join pg_namespace as n on n.oid = p.pronamespace
  where n.nspname = 'private' and p.proname like '%\_core'), 5, 'all five core functions were moved');
select is((select public from storage.buckets where id = 'credential-evidence'), false,
  'the sealed bucket is private');
select is((select count(*)::int from pg_policies where schemaname = 'storage'
  and (coalesce(qual, '') || coalesce(with_check, '')) like '%credential-evidence%'), 0,
  'no policy opens the sealed bucket');

-- ── Evidence rows ────────────────────────────────────────────────────────────────────────────────
select throws_ok($$select api.record_sealed_evidence('00000000-0000-4000-8000-c00000000001', '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000001.pdf', repeat('9', 64), 100,
  'application/pdf', 'clean')$$, '22023', 'DOCUMENT_CHANGED', 'a sealed path never gets a second version');
select throws_ok($$select api.record_sealed_evidence('00000000-0000-4000-8000-c00000000001', '00000000-0000-4000-8000-c00000000004/bbbbbbbb-0000-4000-8000-000000000008.pdf', repeat('9', 64), 100,
  'application/pdf', 'clean')$$, '22023', 'DOCUMENT_MISSING', 'only a name reserved for this user can be sealed');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.authorize_evidence_seal('00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000002.pdf')$$, 'a user may seal their own upload');
select throws_ok($$select api.authorize_evidence_seal('00000000-0000-4000-8000-c00000000004/bbbbbbbb-0000-4000-8000-000000000002.pdf')$$, '42501', null, 'but not another user''s');
select is((select count(*)::int from provider.evidence_file), 1, 'a user reads their own evidence rows');
select is((select count(*)::int from provider.evidence_submission), 1, 'and their own submission history');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.authorize_evidence_seal('00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000002.pdf')$$, '42501', null, 'sealing needs MFA');
select is((select count(*)::int from provider.evidence_file), 0, 'reading evidence rows needs MFA');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.evidence_file), 0, 'an unrelated user reads no evidence row');
select is((select count(*)::int from provider.evidence_submission), 0, 'nor any submission');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.evidence_file), 0, 'nor does a facility admin');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.evidence_file where user_account_id = '00000000-0000-4000-8000-c00000000001'), 1,
  'a reviewer reads evidence rows');
select is((select count(*)::int from provider.evidence_submission
  where credential_id = '00000000-0000-4000-8000-c30000000001'), 1, 'and the submission history');
reset role;

-- ── Renewal ──────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.submit_credential_renewal('TAP council', 'TAP-1', '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000002.pdf', current_date, current_date + 400)$$, '22023', 'DOCUMENT_MISSING', 'a renewal needs a sealed document');
select throws_ok($$select api.submit_credential_renewal('TAP council', 'TAP-1', '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000001.pdf', current_date, current_date + 400)$$, '22023', 'NEW_DOCUMENT_REQUIRED', 'the old certificate cannot be used again');
reset role;
select api.record_sealed_evidence('00000000-0000-4000-8000-c00000000001', '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000003.pdf', repeat('1', 64), 100, 'application/pdf', 'clean');
select api.record_sealed_evidence('00000000-0000-4000-8000-c00000000001', '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000002.pdf', repeat('2', 64), 100, 'application/pdf', 'clean');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.submit_credential_renewal('TAP council', 'TAP-1', '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000003.pdf', current_date, current_date + 400)$$, '22023', 'NEW_DOCUMENT_REQUIRED', 'nor can a fresh copy of the same file');
insert into tap_ids select 'renewal', api.submit_credential_renewal('TAP council', 'TAP-1', '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000002.pdf', current_date, current_date + 400);
select is((select verification_status from provider.credential where id = '00000000-0000-4000-8000-c30000000001'), 'verified',
  'the current registration stays valid during the review');
select ok((select can_practise from api.my_application()), 'and the clinician keeps practising');
reset role;
select api.record_sealed_evidence('00000000-0000-4000-8000-c00000000001', '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000004.pdf', repeat('4', 64), 100, 'application/pdf', 'clean');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.submit_credential_renewal('TAP council', 'TAP-1', '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000004.pdf', current_date, current_date + 400)$$, '22023', 'RENEWAL_EXISTS', 'one renewal at a time');
select throws_ok($$select api.decide_credential_renewal((select id from tap_ids where name = 'renewal'), 'approve', 'any', 'TAP register', current_date + 400, null, array[(select id from tap_ids where name = 'renewal')])$$, '42501', null, 'a clinician cannot approve a renewal');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.decide_credential_renewal((select id from tap_ids where name = 'renewal'), 'approve', 'any', 'TAP register', current_date + 400, null, array[(select id from tap_ids where name = 'renewal')])$$, '42501', null, 'nor can a facility admin');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.decide_credential_renewal((select id from tap_ids where name = 'renewal'), 'approve', 'any', 'TAP register', current_date + 400, null, array[(select id from tap_ids where name = 'renewal')])$$, '42501', null, 'nor a reviewer without MFA');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.decide_credential_renewal((select id from tap_ids where name = 'renewal'), 'approve', 'old', 'TAP register', current_date + 400, null, array[(select id from tap_ids where name = 'renewal')])$$, '22023', 'STALE_FILE', 'an outdated page is refused');
select throws_ok($$select api.decide_credential_renewal((select id from tap_ids where name = 'renewal'), 'approve', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-c20000000001')), 'TAP register', current_date + 10, null, array[(select id from tap_ids where name = 'renewal')])$$, '22023', null,
  'a renewal cannot shorten the registration');
select throws_ok($$select api.decide_credential_renewal((select id from tap_ids where name = 'renewal'), 'approve', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-c20000000001')), 'TAP register', current_date + 400, null, '{}')$$, '22023', 'DOCUMENTS_NOT_CONFIRMED',
  'the new document must be confirmed');
select throws_ok($$select api.decide_credential_renewal((select id from tap_ids where name = 'renewal'), 'approve', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-c20000000001')), 'TAP register', current_date + 400, null, array[(select id from tap_ids where name = 'renewal')])$$, '22023', 'DOCUMENT_NOT_OPENED', 'and opened');
reset role;
select api.record_document_view('00000000-0000-4000-8000-c00000000002', (select id from tap_ids where name = 'renewal'), '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000002.pdf');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.evidence_view), 0, 'a clinician never sees who opened their documents');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.evidence_view), 0, 'nor does a facility admin');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from provider.evidence_view), 0, 'nor a reviewer without MFA');
reset role;

-- The facility ends the role before the renewal is approved: the renewal must not bring it back.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.end_staff_role('00000000-0000-4000-8000-c40000000001', 'not mine')$$,
  '42501', null, 'an unrelated user cannot end a role');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.end_staff_role('00000000-0000-4000-8000-c40000000001', 'left the centre')$$,
  'the facility ends the last role');
reset role;
select is((select status from identity.membership where user_account_id = '00000000-0000-4000-8000-c00000000001' and role = 'clinician'), 'ended',
  'the clinician membership at that facility ends with it');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.evidence_view), 1, 'reviewers see who opened what');
select lives_ok($$select api.decide_credential_renewal((select id from tap_ids where name = 'renewal'), 'approve', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-c20000000001')), 'TAP register', current_date + 400, null, array[(select id from tap_ids where name = 'renewal')])$$, 'the reviewer approves the renewal');
select throws_ok($$select api.decide_credential_renewal((select id from tap_ids where name = 'renewal'), 'approve', (select file_version from api.get_applicant_identity('00000000-0000-4000-8000-c20000000001')), 'TAP register', current_date + 400, null, array[(select id from tap_ids where name = 'renewal')])$$, '22023', null, 'a renewal is decided once');
reset role;
select is((select verification_status from provider.credential where id = '00000000-0000-4000-8000-c30000000001'), 'superseded',
  'the old registration is kept as superseded');
select is((select verification_status from provider.credential where id = (select id from tap_ids where name = 'renewal')), 'verified',
  'the new one is verified');
select is((select expires_on from provider.credential where id = '00000000-0000-4000-8000-c30000000001'), current_date + 20,
  'and the old expiry date is unchanged');
select is((select count(*)::int from provider.practitioner_role where practitioner_id = '00000000-0000-4000-8000-c20000000001'
  and status in ('active', 'suspended')), 0, 'the renewal restores no role');
select is((select count(*)::int from identity.membership where user_account_id = '00000000-0000-4000-8000-c00000000001' and role = 'clinician'
  and status = 'active'), 0, 'and no membership');
select is((select credential_id from provider.verification_review where practitioner_id = '00000000-0000-4000-8000-c20000000001'), (select id from tap_ids where name = 'renewal')::uuid,
  'the review names the credential it decided');
select ok(private.can_practise('00000000-0000-4000-8000-c20000000001'), 'the renewed clinician may practise');

-- ── Invitations ──────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.invite_staff('00000000-0000-4000-8000-c20000000001', '00000000-0000-4000-8000-ce0000000002', 'doctor')$$, '42501', null, 'only a facility admin invites');
select throws_ok($$select * from api.facility_confirmation_requests()$$, '42501', null,
  'only a facility admin lists requests');
select is((select count(*)::int from api.my_invitations()), 0, 'nobody sees someone else''s invitations');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into tap_ids select 'declined', api.invite_staff('00000000-0000-4000-8000-c20000000001', '00000000-0000-4000-8000-ce0000000002', 'doctor');
select throws_ok($$select api.invite_staff('00000000-0000-4000-8000-c20000000001', '00000000-0000-4000-8000-ce0000000002', 'doctor')$$, '22023', 'ROLE_EXISTS',
  'the same invitation is not sent twice');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.respond_affiliation((select id from tap_ids where name = 'declined'), false)$$,
  '22023', null, 'declining needs a reason');
select lives_ok($$select api.respond_affiliation((select id from tap_ids where name = 'declined'), false, 'not working there')$$,
  'a practitioner declines an invitation');
reset role;
select is((select count(*)::int from provider.practitioner_role where organization_id = '00000000-0000-4000-8000-ce0000000002'), 0,
  'declining gives no role');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into tap_ids select 'accepted', api.invite_staff('00000000-0000-4000-8000-c20000000001', '00000000-0000-4000-8000-ce0000000002', 'doctor');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.respond_affiliation((select id from tap_ids where name = 'accepted'), true)$$,
  '42501', null, 'accepting needs MFA');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.respond_affiliation((select id from tap_ids where name = 'accepted'), true)$$,
  'the practitioner accepts a new invitation');
reset role;
select ok(exists (select 1 from identity.membership where user_account_id = '00000000-0000-4000-8000-c00000000001' and role = 'clinician'
  and organization_id = '00000000-0000-4000-8000-ce0000000002' and status = 'active'), 'accepting gives the role the membership it needs');

-- ── No renewal after an expiry ───────────────────────────────────────────────────────────────────
update provider.credential set expires_on = current_date - 1, issued_on = null
where id = '00000000-0000-4000-8000-c30000000001';
select private.credential_expiry_sweep(current_date);
select is((select status from provider.practitioner where id = '00000000-0000-4000-8000-c20000000001'), 'active',
  'a superseded registration whose date has passed never expires a renewed clinician');
select ok(private.can_practise('00000000-0000-4000-8000-c20000000001'), 'who may still practise');
update provider.credential set expires_on = current_date - 1, issued_on = null where id = (select id from tap_ids where name = 'renewal');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-c00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.submit_credential_renewal('TAP council', 'TAP-1', '00000000-0000-4000-8000-c00000000001/bbbbbbbb-0000-4000-8000-000000000004.pdf', current_date, current_date + 400)$$, '42501', 'PRACTITIONER_NOT_ACTIVE',
  'after an expiry, renewal is closed (reinstatement rules are not defined yet)');
reset role;

select * from finish();
rollback;
