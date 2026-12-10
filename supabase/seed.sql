-- seed.sql — SYNTHETIC DATA ONLY. Never real patient data (CLAUDE.md).
--
-- Runs on the LOCAL stack only, after migrations, on `supabase start` and `supabase db reset`.
-- It is never pushed to the hosted projects (`supabase db push` does not run seeds unless
-- --include-seed is passed, which we never do).
--
-- Step 0.2 has no tables yet, so the only synthetic data is sign-in accounts in Supabase Auth:
--   * names are obviously fake: "Test Patient 001", "Test Clinician 001", …
--   * emails use the reserved .test domain (RFC 2606), so no mail can ever reach a real person
--   * fixed UUIDs, so future pgTAP tests can refer to them
--   * one shared local-only password: JoRapha-Local-Only-2026!  (12+ chars, matches config.toml)
-- Roles are only a label in user metadata; real roles arrive with the access-token hook (Step 2.1).

do $$
declare
  u record;
begin
  for u in
    select * from (values
      ('00000000-0000-4000-8000-000000000001'::uuid, 'test.patient.001@jorapha.test',  'Test Patient 001',        'patient'),
      ('00000000-0000-4000-8000-000000000002'::uuid, 'test.patient.002@jorapha.test',  'Test Patient 002',        'patient'),
      ('00000000-0000-4000-8000-000000000003'::uuid, 'test.patient.003@jorapha.test',  'Test Patient 003',        'patient'),
      ('00000000-0000-4000-8000-000000000011'::uuid, 'test.caregiver.001@jorapha.test', 'Test Caregiver 001',     'caregiver'),
      ('00000000-0000-4000-8000-000000000021'::uuid, 'test.clinician.001@jorapha.test', 'Test Clinician 001',     'clinician'),
      ('00000000-0000-4000-8000-000000000031'::uuid, 'test.chw.001@jorapha.test',       'Test CHW 001',           'chw'),
      ('00000000-0000-4000-8000-000000000041'::uuid, 'test.facility.001@jorapha.test',  'Test Facility Admin 001', 'facility_admin'),
      ('00000000-0000-4000-8000-000000000051'::uuid, 'test.admin.001@jorapha.test',     'Test Platform Admin 001', 'platform_admin'),
      ('00000000-0000-4000-8000-000000000061'::uuid, 'test.applicant.001@jorapha.test', 'Test Applicant 001',      'applicant'),
      ('00000000-0000-4000-8000-000000000062'::uuid, 'test.applicant.002@jorapha.test', 'Test Applicant 002',      'applicant'),
      ('00000000-0000-4000-8000-000000000071'::uuid, 'test.reviewer.001@jorapha.test',  'Test Records Reviewer 001', 'records_reviewer'),
      ('00000000-0000-4000-8000-000000000072'::uuid, 'test.reviewer.002@jorapha.test',  'Test Records Reviewer 002', 'records_reviewer')
    ) as t(id, email, full_name, synthetic_role)
  loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
      extensions.crypt('JoRapha-Local-Only-2026!', extensions.gen_salt('bf')), now(),
      jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
      jsonb_build_object('full_name', u.full_name, 'synthetic', true, 'synthetic_role', u.synthetic_role),
      now(), now(), '', '', '', ''
    )
    on conflict (id) do nothing;

    insert into auth.identities (
      id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    ) values (
      u.id, u.id, u.id::text,
      jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
      'email', now(), now(), now()
    )
    on conflict do nothing;
  end loop;
end
$$;

-- Step 2.1: roles for the synthetic accounts (identity.membership is what the access-token hook reads).
-- The user_account rows are created by the on-insert trigger on auth.users (migration 0006).
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status)
values ('00000000-0000-4000-8000-0000000000a1', 'health_centre', 'Test Health Centre 001 (synthetic)',
        'verified', '00000000-0000-4000-8000-000000000051', now(), 'active')
on conflict (id) do nothing;

insert into identity.membership (id, user_account_id, role, organization_id, granted_by)
values
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-000000000001', 'patient', null, null),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-000000000021', 'clinician',
   '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000051'),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-000000000031', 'chw',
   '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000051'),
  ('00000000-0000-4000-8000-0000000000b4', '00000000-0000-4000-8000-000000000041', 'facility_admin',
   '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000051'),
  ('00000000-0000-4000-8000-0000000000b5', '00000000-0000-4000-8000-000000000051', 'platform_admin', null, null)
on conflict (id) do nothing;

-- Step 2.3: two synthetic active clinicians with the same number at different councils (duplicate warning and
-- wrong-person tests). One block: an active practitioner needs its verified registration in the same transaction.
do $$
begin
  insert into identity.person (id, family_name, given_names) values
    ('00000000-0000-4000-8000-0000000000c1', 'Duplicate A', 'Test'),
    ('00000000-0000-4000-8000-0000000000c2', 'Duplicate B', 'Test')
  on conflict (id) do nothing;
  insert into provider.practitioner (id, person_id, display_name, status) values
    ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000c1', 'Dr Test Duplicate A', 'active'),
    ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000c2', 'Dr Test Duplicate B', 'active')
  on conflict (id) do nothing;
  insert into provider.credential (id, practitioner_id, kind, issuer, number, verification_status, verified_by,
    verified_at, expires_on) values
    ('00000000-0000-4000-8000-0000000000c5', '00000000-0000-4000-8000-0000000000c3', 'registration',
     'Test Council One', 'SEED-DUP-1', 'verified', '00000000-0000-4000-8000-000000000051', now(), current_date + 365),
    ('00000000-0000-4000-8000-0000000000c6', '00000000-0000-4000-8000-0000000000c4', 'registration',
     'Test Council Two', 'SEED-DUP-1', 'verified', '00000000-0000-4000-8000-000000000051', now(), current_date + 365)
  on conflict (id) do nothing;
end
$$;

-- Step 2.3: SYNTHETIC professions and roles so the local stack can activate someone. NOT clinically approved: the
-- real list is empty until the clinical lead approves it (migration 0021, docs/governance/decisions-needed.md).
insert into provider.profession (code, label_fr, label_en, approval_reference, approved_on) values
  ('test_doctor', 'Médecin de test (fictif)', 'Test doctor (synthetic)', 'SYNTHETIC, not approved', current_date),
  ('test_nurse', 'Infirmier de test (fictif)', 'Test nurse (synthetic)', 'SYNTHETIC, not approved', current_date)
on conflict (code) do nothing;
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on) values
  ('test_doctor', 'doctor', 'SYNTHETIC, not approved', current_date),
  ('test_nurse', 'nurse', 'SYNTHETIC, not approved', current_date)
on conflict (profession_code, role_code) do nothing;

-- Step 2.3: opens credential uploads on the LOCAL stack only (synthetic files, no malware scan). Closed by default
-- everywhere else (migration 0020); this seed is never pushed to a hosted project.
insert into provider.evidence_upload_gate (uploads_enabled) values (true)
on conflict (singleton) do update set uploads_enabled = true;

-- Step 2.4: synthetic facilities. Fake names, addresses and phone numbers (+237 0… cannot be dialled); the town
-- coordinates are real, the offsets from the centre are made up.
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status, phone)
values
  ('00000000-0000-4000-8000-00000000d001', 'hospital', 'Test Hospital Bertoua (synthetic)', 'verified', '00000000-0000-4000-8000-000000000051', now(), 'active', '+237000000001'),
  ('00000000-0000-4000-8000-00000000d002', 'health_centre', 'Test Health Centre Bertoua (synthetic)', 'verified', '00000000-0000-4000-8000-000000000051', now(), 'active', '+237000000002'),
  ('00000000-0000-4000-8000-00000000d003', 'pharmacy', 'Test Pharmacy Bertoua (synthetic)', 'verified', '00000000-0000-4000-8000-000000000051', now(), 'active', '+237000000003'),
  ('00000000-0000-4000-8000-00000000d004', 'health_centre', 'Test Health Centre Batouri (synthetic)', 'verified', '00000000-0000-4000-8000-000000000051', now(), 'active', '+237000000004'),
  ('00000000-0000-4000-8000-00000000d005', 'laboratory', 'Test Laboratory Batouri (synthetic)', 'verified', '00000000-0000-4000-8000-000000000051', now(), 'active', '+237000000005'),
  ('00000000-0000-4000-8000-00000000d006', 'clinic', 'Test Clinic Abong-Mbang (synthetic)', 'verified', '00000000-0000-4000-8000-000000000051', now(), 'active', '+237000000006')
on conflict (id) do nothing;

-- Services before places: a new service clears the check of the places that offer it.
insert into provider.healthcare_service (id, organization_id, category)
values
  ('00000000-0000-4000-8000-00000000f010', '00000000-0000-4000-8000-00000000d001', 'general_consultation'),
  ('00000000-0000-4000-8000-00000000f011', '00000000-0000-4000-8000-00000000d001', 'maternity'),
  ('00000000-0000-4000-8000-00000000f012', '00000000-0000-4000-8000-00000000d001', 'laboratory'),
  ('00000000-0000-4000-8000-00000000f020', '00000000-0000-4000-8000-00000000d002', 'general_consultation'),
  ('00000000-0000-4000-8000-00000000f021', '00000000-0000-4000-8000-00000000d002', 'vaccination'),
  ('00000000-0000-4000-8000-00000000f030', '00000000-0000-4000-8000-00000000d003', 'pharmacy'),
  ('00000000-0000-4000-8000-00000000f040', '00000000-0000-4000-8000-00000000d004', 'general_consultation'),
  ('00000000-0000-4000-8000-00000000f041', '00000000-0000-4000-8000-00000000d004', 'maternity'),
  ('00000000-0000-4000-8000-00000000f042', '00000000-0000-4000-8000-00000000d004', 'vaccination'),
  ('00000000-0000-4000-8000-00000000f050', '00000000-0000-4000-8000-00000000d005', 'laboratory'),
  ('00000000-0000-4000-8000-00000000f060', '00000000-0000-4000-8000-00000000d006', 'general_consultation'),
  ('00000000-0000-4000-8000-00000000f061', '00000000-0000-4000-8000-00000000d006', 'vaccination')
on conflict (id) do nothing;

insert into provider.location (id, organization_id, name, address_text, district, region, position, position_source,
  opening_hours, opening_hours_updated_at, opening_hours_source, last_verified_at, last_verified_by,
  last_verified_source)
values
  ('00000000-0000-4000-8000-00000000e001', '00000000-0000-4000-8000-00000000d001', 'Test Hospital Bertoua (synthetic)', 'Synthetic address', 'Bertoua', 'Est',
   extensions.st_setsrid(extensions.st_makepoint(13.6846, 4.5773), 4326)::extensions.geography, 'town centre (synthetic)',
   '{"mon":"07:30-15:30","tue":"07:30-15:30","wed":"07:30-15:30","thu":"07:30-15:30","fri":"07:30-15:30","sat":null,"sun":null}'::jsonb, now() - interval '2 days', 'facility_declaration', now() - interval '5 days', '00000000-0000-4000-8000-000000000051', 'phone_call'),
  ('00000000-0000-4000-8000-00000000e002', '00000000-0000-4000-8000-00000000d002', 'Test Health Centre Bertoua (synthetic)', 'Synthetic address', 'Bertoua', 'Est',
   extensions.st_setsrid(extensions.st_makepoint(13.6702, 4.5905), 4326)::extensions.geography, 'town centre (synthetic)',
   '{"mon":"07:30-15:30","tue":"07:30-15:30","wed":"07:30-15:30","thu":"07:30-15:30","fri":"07:30-15:30","sat":null,"sun":null}'::jsonb, now() - interval '3 days', 'facility_declaration', now() - interval '10 days', '00000000-0000-4000-8000-000000000051', 'phone_call'),
  ('00000000-0000-4000-8000-00000000e003', '00000000-0000-4000-8000-00000000d003', 'Test Pharmacy Bertoua (synthetic)', 'Synthetic address', 'Bertoua', 'Est',
   extensions.st_setsrid(extensions.st_makepoint(13.6915, 4.5721), 4326)::extensions.geography, 'town centre (synthetic)',
   null, null, null, now() - interval '15 days', '00000000-0000-4000-8000-000000000051', 'phone_call'),
  ('00000000-0000-4000-8000-00000000e004', '00000000-0000-4000-8000-00000000d004', 'Test Health Centre Batouri (synthetic)', 'Synthetic address', 'Batouri', 'Est',
   extensions.st_setsrid(extensions.st_makepoint(14.3667, 4.4333), 4326)::extensions.geography, 'town centre (synthetic)',
   '{"mon":"07:30-15:30","tue":"07:30-15:30","wed":"07:30-15:30","thu":"07:30-15:30","fri":"07:30-15:30","sat":null,"sun":null}'::jsonb, now() - interval '5 days', 'facility_declaration', now() - interval '20 days', '00000000-0000-4000-8000-000000000051', 'phone_call'),
  ('00000000-0000-4000-8000-00000000e005', '00000000-0000-4000-8000-00000000d005', 'Test Laboratory Batouri (synthetic)', 'Synthetic address', 'Batouri', 'Est',
   extensions.st_setsrid(extensions.st_makepoint(14.3592, 4.4391), 4326)::extensions.geography, 'town centre (synthetic)',
   null, null, null, now() - interval '25 days', '00000000-0000-4000-8000-000000000051', 'phone_call'),
  ('00000000-0000-4000-8000-00000000e006', '00000000-0000-4000-8000-00000000d006', 'Test Clinic Abong-Mbang (synthetic)', 'Synthetic address', 'Abong-Mbang', 'Est',
   extensions.st_setsrid(extensions.st_makepoint(13.1667, 3.9833), 4326)::extensions.geography, 'town centre (synthetic)',
   '{"mon":"07:30-15:30","tue":"07:30-15:30","wed":"07:30-15:30","thu":"07:30-15:30","fri":"07:30-15:30","sat":null,"sun":null}'::jsonb, now() - interval '7 days', 'facility_declaration', now() - interval '30 days', '00000000-0000-4000-8000-000000000051', 'phone_call')
on conflict (id) do nothing;

-- The phones' copy is normally refreshed every 5 minutes.
select private.publish_directory();

-- Step 2.2: two SYNTHETIC records reviewers (a merge needs two people) and SYNTHETIC registration rules so the local
-- stack can register people. NOT approved: the adult age and the notice version are placeholders until counsel and
-- the product owner decide (migration 0023, docs/governance/decisions-needed.md). Never on a hosted project.
insert into identity.membership (id, user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-0000000000b6', '00000000-0000-4000-8000-000000000071', 'records_reviewer', null,
   '00000000-0000-4000-8000-000000000051'),
  ('00000000-0000-4000-8000-0000000000b7', '00000000-0000-4000-8000-000000000072', 'records_reviewer', null,
   '00000000-0000-4000-8000-000000000051')
on conflict (id) do nothing;
update patient.registration_policy set registration_enabled = true, assisted_enrolment_enabled = true, adult_age = 18,
  privacy_notice_version = 'SYNTHETIC-NOT-APPROVED-1', synthetic = true
where singleton;

-- Step 2.5: the local stack is a test environment (migration 0024), so the test-only admin tools work here.
update private.environment set kind = 'test' where singleton;
