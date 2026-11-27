-- pgTAP: practitioner credentialing (migration 0018, Step 2.3, RULE-01).
-- Run with: pnpm supabase test db   (needs the local stack: pnpm supabase start)
begin;

create extension if not exists pgtap with schema extensions;

select plan(45);

-- ── Fixtures (as postgres, no JWT) ──────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '', true);

insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-d00000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cred.applicant@jorapha.test'),
  ('00000000-0000-4000-8000-d00000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cred.reviewer@jorapha.test'),
  ('00000000-0000-4000-8000-d00000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cred.facility@jorapha.test'),
  ('00000000-0000-4000-8000-d00000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cred.patient@jorapha.test'),
  ('00000000-0000-4000-8000-d00000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cred.applicant2@jorapha.test'),
  ('00000000-0000-4000-8000-d00000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.cred.otherfacility@jorapha.test');

insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-e00000000001', 'health_centre', 'TAP Cred Centre', 'verified', '00000000-0000-4000-8000-d00000000002', now(), 'active'),
  ('00000000-0000-4000-8000-e00000000002', 'clinic', 'TAP Cred Other Clinic', 'verified', '00000000-0000-4000-8000-d00000000002', now(), 'active');

insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-d00000000002', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-d00000000003', 'facility_admin', '00000000-0000-4000-8000-e00000000001', '00000000-0000-4000-8000-d00000000002'),
  ('00000000-0000-4000-8000-d00000000006', 'facility_admin', '00000000-0000-4000-8000-e00000000002', '00000000-0000-4000-8000-d00000000002');

insert into identity.person (id, user_account_id, family_name, given_names, sex) values
  ('00000000-0000-4000-8000-f00000000004', '00000000-0000-4000-8000-d00000000004', 'Patient', 'Cred', 'female'),
  ('00000000-0000-4000-8000-f00000000005', '00000000-0000-4000-8000-d00000000005', 'Applicant', 'Two', 'male');
insert into patient.patient (id, person_id) values
  ('00000000-0000-4000-8000-f10000000004', '00000000-0000-4000-8000-f00000000004');
-- A second applicant who stays "applied" (for the staff-list check).
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-f20000000005', '00000000-0000-4000-8000-f00000000005', 'Applicant Two', 'applied');

create temporary table tap_ids (name text primary key, id uuid) on commit drop;
grant select, insert on tap_ids to authenticated;

-- ── Application ─────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.submit_practitioner_application('Ndongo', 'Paul', 'Dr Paul Ndongo', '+237650000010',
  'general_practice', '00000000-0000-4000-8000-e00000000001',
  '[{"kind":"registration","issuer":"Ordre National des Médecins du Cameroun","number":"ONMC-0001"}]'::jsonb)$$,
  '42501', 'MFA_REQUIRED', 'applying needs MFA (staff account)');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select ok(private.own_evidence_path('00000000-0000-4000-8000-d00000000001/registration.pdf'),
  'evidence in my own folder is accepted');
select ok(not private.own_evidence_path('00000000-0000-4000-8000-d00000000003/registration.pdf'),
  'evidence in another user''s folder is refused');
select ok(not private.own_evidence_path('00000000-0000-4000-8000-d00000000001/../x.pdf'),
  'path traversal in evidence paths is refused');
select throws_ok($$select api.submit_practitioner_application('Ndongo', 'Paul', 'Dr Paul Ndongo', null,
  'general_practice', '00000000-0000-4000-8000-e00000000001',
  '[{"kind":"qualification","issuer":"Université de Yaoundé I"}]'::jsonb)$$,
  '22023', null, 'a registration credential is required');
insert into tap_ids select 'practitioner', api.submit_practitioner_application('Ndongo', 'Paul', 'Dr Paul Ndongo',
  '+237650000010', 'general_practice', '00000000-0000-4000-8000-e00000000001',
  '[{"kind":"registration","issuer":"Ordre National des Médecins du Cameroun","number":"ONMC-0001",
     "evidence_path":"00000000-0000-4000-8000-d00000000001/registration.pdf"},
    {"kind":"qualification","issuer":"Université de Yaoundé I","number":"MD-2015"}]'::jsonb);
select is((select status from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')),
  'applied', 'a new application is "applied"');
select throws_ok($$select api.start_credential_review((select id from tap_ids where name = 'practitioner'))$$,
  '42501', null, 'an applicant cannot open a review');
reset role;

-- ── Who may review ──────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.start_credential_review((select id from tap_ids where name = 'practitioner'))$$,
  '42501', null, 'a facility admin cannot verify credentials (start review)');
select throws_ok($$select api.decide_credential_review((select id from tap_ids where name = 'practitioner'),
  'approve', 'ONMC register', current_date + 365, null)$$,
  '42501', null, 'a facility admin cannot verify credentials (decide)');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.start_credential_review((select id from tap_ids where name = 'practitioner'))$$,
  '42501', null, 'a reviewer without MFA cannot review');
reset role;

-- ── Review: start, request info, answer, approve ───────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.start_credential_review((select id from tap_ids where name = 'practitioner'))$$,
  'a reviewer (MFA) opens the review');
select is((select status from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')),
  'under_review', 'status is under_review');
select throws_ok($$select api.decide_credential_review((select id from tap_ids where name = 'practitioner'),
  'approve', null, current_date + 365, null)$$, '22023', null,
  'approval needs the official source checked');
select lives_ok($$select api.decide_credential_review((select id from tap_ids where name = 'practitioner'),
  'request_info', null, null, 'Please upload a readable copy of your ONMC certificate')$$,
  'the reviewer requests more information');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.respond_to_info_request(
  (select id from provider.credential where practitioner_id = (select id from tap_ids where name = 'practitioner')
     and kind = 'registration'),
  '00000000-0000-4000-8000-d00000000001/registration-v2.pdf', 'clearer scan')$$,
  'the applicant sends the requested document');
select is((select status from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')),
  'under_review', 'the application is back under review');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.decide_credential_review((select id from tap_ids where name = 'practitioner'),
  'approve', 'ONMC public register, checked by phone', current_date + 365, null)$$,
  'the reviewer approves with the official source and an expiry');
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
  (select id from tap_ids where name = 'role'))$$,
  '42501', 'PRACTITIONER_NOT_ACTIVE', 'an unverified clinician''s attempt to create an encounter is refused');
reset role;

-- ── Activation ──────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.activate_practitioner((select id from tap_ids where name = 'practitioner'))$$,
  'the reviewer activates the verified practitioner');
reset role;
select is((select status from provider.practitioner where id = (select id from tap_ids where name = 'practitioner')),
  'active', 'status is active');
select ok(exists (select 1 from identity.membership where user_account_id = '00000000-0000-4000-8000-d00000000001'
                    and role = 'clinician' and status = 'active'),
  'activation grants the clinician role at the requested facility');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into tap_ids select 'encounter', api.start_encounter('00000000-0000-4000-8000-f10000000004',
  (select id from tap_ids where name = 'role'));
select ok((select id from tap_ids where name = 'encounter') is not null,
  'an active clinician with a valid credential starts an encounter');
reset role;

select throws_ok($$update clinical.encounter set patient_id = patient_id, organization_id = '00000000-0000-4000-8000-e00000000002'
  where id = (select id from tap_ids where name = 'encounter')$$, '42501', null,
  'an encounter is append-only (only status and end time change)');
select throws_ok($$update provider.practitioner set status = 'applied'
  where id = (select id from tap_ids where name = 'practitioner')$$, '42501', null,
  'the lifecycle refuses invalid transitions (active -> applied)');

-- ── Facility staff list ─────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.add_staff_role((select id from tap_ids where name = 'practitioner'),
  '00000000-0000-4000-8000-e00000000001', 'consultant')$$,
  'a facility admin adds an active practitioner to the staff list');
select throws_ok($$select api.add_staff_role('00000000-0000-4000-8000-f20000000005',
  '00000000-0000-4000-8000-e00000000001', 'doctor')$$, '42501', 'PRACTITIONER_NOT_ACTIVE',
  'a facility admin cannot add an unverified applicant');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000006","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.add_staff_role((select id from tap_ids where name = 'practitioner'),
  '00000000-0000-4000-8000-e00000000001', 'doctor')$$, '42501', null,
  'an admin of another facility cannot change this staff list');
reset role;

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
           where entity_table not in ('provider.credential', 'provider.practitioner')), 0,
  'notices carry entity ids only');

update provider.credential set expires_on = current_date - 1
where practitioner_id = (select id from tap_ids where name = 'practitioner') and kind = 'registration';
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
  (select id from tap_ids where name = 'role'))$$, '42501', null,
  'an expired clinician cannot start an encounter');
select ok((select count(*) from api.my_notifications()) >= 2, 'the clinician sees their notices');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d00000000004","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from api.my_notifications()), 0, 'nobody sees another person''s notices');
reset role;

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
