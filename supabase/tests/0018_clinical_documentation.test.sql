-- pgTAP: 0029_clinical_documentation (playbook Step 3.3). Identity check, coded append-only entries, idempotent
-- writes, signed notes and amendments, the audited chart and access.
--   users  …7a00000000NN  01 patient P · 02 caregiver of P (view_record) · 03 other patient O ·
--                         31 clinician D (care relationship with P) · 32 clinician E (no care relationship)
begin;

create extension if not exists pgtap with schema extensions;

select plan(90);

-- Roles need an approved profession (0021). This one exists only inside this test.
insert into provider.profession (code, label_fr, label_en, approval_reference, approved_on)
values ('tap_doc', 'TAP', 'TAP', 'TAP test only', current_date);
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on)
select 'tap_doc', r, 'TAP test only', current_date from unnest(array['doctor', 'nurse']) as r;
create function private.tap_doc_verify() returns trigger language plpgsql security definer set search_path = ''
as $f$ begin
  insert into provider.profession_verification (practitioner_id, profession_code, official_source, credential_ids, reviewer_id)
  values (new.id, 'tap_doc', 'TAP test only', '{}', (select u.id from identity.user_account as u order by u.id limit 1));
  return null;
end $f$;
create trigger a_tap_doc_verify after insert on provider.practitioner
  for each row execute function private.tap_doc_verify();
select set_config('request.jwt.claims', '', true);

insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-7a0000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.doc.p@jorapha.test'),
  ('00000000-0000-4000-8000-7a0000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.doc.cg@jorapha.test'),
  ('00000000-0000-4000-8000-7a0000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.doc.o@jorapha.test'),
  ('00000000-0000-4000-8000-7a0000000031', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.doc.d@jorapha.test'),
  ('00000000-0000-4000-8000-7a0000000032', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.doc.e@jorapha.test'),
  ('00000000-0000-4000-8000-7a0000000041', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.doc.admin@jorapha.test');

insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-7b0000000001', 'health_centre', 'TAP Doc Centre', 'verified',
   '00000000-0000-4000-8000-7a0000000041', now(), 'active');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-7a0000000041', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-7a0000000031', 'clinician', '00000000-0000-4000-8000-7b0000000001', '00000000-0000-4000-8000-7a0000000041'),
  ('00000000-0000-4000-8000-7a0000000032', 'clinician', '00000000-0000-4000-8000-7b0000000001', '00000000-0000-4000-8000-7a0000000041');
insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date) values
  ('00000000-0000-4000-8000-7c0000000001', '00000000-0000-4000-8000-7a0000000001', 'Patient', 'Doc', 'female', '1990-05-01'),
  ('00000000-0000-4000-8000-7c0000000002', '00000000-0000-4000-8000-7a0000000002', 'Caregiver', 'Doc', 'male', null),
  ('00000000-0000-4000-8000-7c0000000003', '00000000-0000-4000-8000-7a0000000003', 'Other', 'Doc', 'male', null),
  ('00000000-0000-4000-8000-7c0000000031', '00000000-0000-4000-8000-7a0000000031', 'Clinician', 'Dee', 'female', null),
  ('00000000-0000-4000-8000-7c0000000032', '00000000-0000-4000-8000-7a0000000032', 'Clinician', 'Eee', 'male', null);
insert into patient.patient (id, person_id) values
  ('00000000-0000-4000-8000-7d0000000001', '00000000-0000-4000-8000-7c0000000001'),
  ('00000000-0000-4000-8000-7d0000000003', '00000000-0000-4000-8000-7c0000000003');
insert into patient.related_person (patient_id, person_id, relationship, authority_scope, verification_status,
  verified_by, verified_at) values
  ('00000000-0000-4000-8000-7d0000000001', '00000000-0000-4000-8000-7c0000000002', 'spouse',
   array['view_record'], 'verified', '00000000-0000-4000-8000-7a0000000041', now());
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-7e0000000001', '00000000-0000-4000-8000-7c0000000031', 'Dr Dee', 'active'),
  ('00000000-0000-4000-8000-7e0000000003', '00000000-0000-4000-8000-7c0000000032', 'Dr Eee', 'active');
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, expires_on) values
  ('00000000-0000-4000-8000-7e0000000001', 'registration', 'TAP council', 'TAP-DOC-D', 'verified', current_date + 365),
  ('00000000-0000-4000-8000-7e0000000003', 'registration', 'TAP council', 'TAP-DOC-E', 'verified', current_date + 365);
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code) values
  ('00000000-0000-4000-8000-7e0000000002', '00000000-0000-4000-8000-7e0000000001', '00000000-0000-4000-8000-7b0000000001', 'doctor'),
  ('00000000-0000-4000-8000-7e0000000004', '00000000-0000-4000-8000-7e0000000003', '00000000-0000-4000-8000-7b0000000001', 'doctor');
insert into patient.consent (patient_id, purpose, policy_text_version) values
  ('00000000-0000-4000-8000-7d0000000001', 'platform_care', 'v1');
insert into clinical.care_relationship (patient_id, practitioner_role_id, basis, valid_to) values
  ('00000000-0000-4000-8000-7d0000000001', '00000000-0000-4000-8000-7e0000000002', 'appointment', now() + interval '1 day');
-- D's encounter with P (in progress), and an old one closed three days ago.
insert into clinical.encounter (id, patient_id, practitioner_role_id, organization_id) values
  ('00000000-0000-4000-8000-7f0000000001', '00000000-0000-4000-8000-7d0000000001',
   '00000000-0000-4000-8000-7e0000000002', '00000000-0000-4000-8000-7b0000000001');
insert into clinical.encounter (id, patient_id, practitioner_role_id, organization_id, status, started_at, ended_at) values
  ('00000000-0000-4000-8000-7f0000000002', '00000000-0000-4000-8000-7d0000000001',
   '00000000-0000-4000-8000-7e0000000002', '00000000-0000-4000-8000-7b0000000001', 'finished',
   now() - interval '3 days', now() - interval '3 days');

-- ── Governed codes ───────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select ok((select count(*) from api.code_options('icd10', 'paludisme')) >= 2, 'code search finds ICD-10 malaria codes in French');
select is((select count(*)::int from api.code_options('icd10', '%')), (select count(*)::int from api.code_options('icd10')),
  'a % in the search is not a wildcard injection');
select throws_ok($$select api.record_clinical_entry('condition', '00000000-0000-4000-8000-700000000099',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"B54"}')$$, '42501', 'NOT_ALLOWED', 'a patient cannot record entries');
reset role;

-- ── Identity first, then coded entries (clinician D, MFA) ────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000031","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.confirm_patient_identity('00000000-0000-4000-8000-7f0000000001', 'photo_id')$$,
  '42501', 'NOT_ALLOWED', 'documenting needs two-step sign-in');
select is(api.encounter_context('00000000-0000-4000-8000-7f0000000001'), '{"error":"mfa_required"}'::jsonb,
  'the encounter''s clinician is told to use two-step sign-in, and sees nothing of the patient');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.record_clinical_entry('observation', '00000000-0000-4000-8000-700000000001',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"temperature","value_quantity":38.5}')$$, '22023',
  'IDENTITY_NOT_CONFIRMED', 'nothing is recorded before the patient''s identity is confirmed');
select throws_ok($$select api.confirm_patient_identity('00000000-0000-4000-8000-7f0000000001', 'looks_familiar')$$,
  '22023', 'METHOD_INVALID', 'the identity method must be a known one');
select lives_ok($$select api.confirm_patient_identity('00000000-0000-4000-8000-7f0000000001', 'jorapha_id_and_birth_date')$$,
  'the clinician confirms the identity');
select lives_ok($$select api.confirm_patient_identity('00000000-0000-4000-8000-7f0000000001', 'photo_id')$$,
  'confirming again is harmless');
select is(api.record_clinical_entry('observation', '00000000-0000-4000-8000-700000000001',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"temperature","value_quantity":38.5}'),
  '00000000-0000-4000-8000-700000000001'::uuid, 'an observation is recorded');
select is(api.record_clinical_entry('observation', '00000000-0000-4000-8000-700000000001',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"temperature","value_quantity":38.5}'),
  '00000000-0000-4000-8000-700000000001'::uuid, 'sending the same id again returns it (OFF-004)');
select is((select count(*)::int from clinical.observation where id = '00000000-0000-4000-8000-700000000001'), 1,
  'and creates no second row');
select is((select unit from clinical.observation where id = '00000000-0000-4000-8000-700000000001'), '°C',
  'the unit comes from the code set');
select throws_ok($$select api.record_clinical_entry('observation', '00000000-0000-4000-8000-700000000002',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"temperature","value_quantity":60}')$$, '22023',
  'VALUE_OUT_OF_RANGE', 'an implausible value is refused');
select throws_ok($$select api.record_clinical_entry('observation', '00000000-0000-4000-8000-700000000003',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"malaria-rdt"}')$$, '22023', 'VALUE_INVALID',
  'a test without a result is refused');
select throws_ok($$select api.record_clinical_entry('condition', '00000000-0000-4000-8000-700000000004',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"NOT-A-CODE","note":"free text alone"}')$$, '22023',
  'CODE_INVALID', 'free text needs a governed code');
select throws_ok($$select api.record_clinical_entry('condition', '00000000-0000-4000-8000-700000000005',
  '00000000-0000-4000-8000-7f0000000001', '{"note":"no code at all"}')$$, '22023', 'CODE_INVALID',
  'an entry without a code is refused');
select lives_ok($$select api.record_clinical_entry('condition', '00000000-0000-4000-8000-700000000010',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"B54","verification_status":"provisional","note":"RDT pending"}')$$,
  'a condition is recorded with an ICD-10 code');
select lives_ok($$select api.record_clinical_entry('allergy', '00000000-0000-4000-8000-700000000020',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"penicillins","criticality":"high","reaction":"rash"}')$$,
  'an allergy is recorded');
select lives_ok($$select api.record_clinical_entry('medication', '00000000-0000-4000-8000-700000000030',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"metformin-500-tab","dosage_text":"1 tablet twice daily"}')$$,
  'a current medication is recorded');
select lives_ok($$select api.record_clinical_entry('immunization', '00000000-0000-4000-8000-700000000040',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"yf","occurrence_date":"2020-01-15"}')$$,
  'a vaccination is recorded');

-- Documents: the file is uploaded first (private bucket), then recorded.
select throws_ok($$select api.record_clinical_entry('document', '00000000-0000-4000-8000-700000000060',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"lab-report","title":"FBC","content_type":"application/pdf",
  "storage_path":"00000000-0000-4000-8000-7d0000000001/00000000-0000-4000-8000-700000000060.pdf"}')$$, '22023', 'FILE_MISSING', 'a document is recorded only after its file is uploaded');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('clinical-documents',
  '00000000-0000-4000-8000-7d0000000003/00000000-0000-4000-8000-700000000061.pdf')$$, '42501', null,
  'the clinician cannot upload into another patient''s folder');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('clinical-documents', '00000000-0000-4000-8000-7d0000000001/../x.pdf')$$,
  '42501', null, 'a malformed name is refused');
-- Clinical-document uploads need the malware-scanner gate (0057). Closed here explicitly: the local seed may open it.
reset role;
insert into provider.evidence_upload_gate (uploads_enabled) values (false)
on conflict (singleton) do update set uploads_enabled = false;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$insert into storage.objects (bucket_id, name) values ('clinical-documents', '00000000-0000-4000-8000-7d0000000001/00000000-0000-4000-8000-700000000060.pdf')$$,
  '42501', null, 'while the scanner gate is closed, even the clinician of the encounter cannot upload');
reset role;
insert into provider.evidence_upload_gate (uploads_enabled) values (true)
on conflict (singleton) do update set uploads_enabled = true;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$insert into storage.objects (bucket_id, name) values ('clinical-documents', '00000000-0000-4000-8000-7d0000000001/00000000-0000-4000-8000-700000000060.pdf')$$,
  'the clinician of the encounter uploads the file');
select is((select count(*)::int from storage.objects where bucket_id = 'clinical-documents'), 0,
  'an upload that was never recorded cannot be read');
select throws_ok($$select api.record_clinical_entry('document', '00000000-0000-4000-8000-700000000062',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"lab-report","title":"FBC","content_type":"application/pdf",
  "storage_path":"00000000-0000-4000-8000-7d0000000001/00000000-0000-4000-8000-700000000060.pdf"}')$$, '22023', 'PATH_INVALID', 'the file name must be the document id');
select lives_ok($$select api.record_clinical_entry('document', '00000000-0000-4000-8000-700000000060',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"lab-report","title":"FBC","content_type":"application/pdf",
  "storage_path":"00000000-0000-4000-8000-7d0000000001/00000000-0000-4000-8000-700000000060.pdf"}')$$, 'the document is recorded');
select is((select count(*)::int from storage.objects where bucket_id = 'clinical-documents'), 1,
  'and its file can now be read');
select throws_ok($$select api.record_clinical_entry('condition', '00000000-0000-4000-8000-700000000011',
  '00000000-0000-4000-8000-7f0000000002', '{"code":"I10"}')$$, '22023', 'ENCOUNTER_CLOSED',
  'an encounter closed more than 24 hours ago takes no new entries');

-- ── Notes: draft -> signed, then only amendments ─────────────────────────────────────────────────
select is(api.save_note_draft('00000000-0000-4000-8000-700000000050', '00000000-0000-4000-8000-7f0000000001',
  'Fever for 2 days.'), '00000000-0000-4000-8000-700000000050'::uuid, 'a draft note is saved');
select lives_ok($$select api.save_note_draft('00000000-0000-4000-8000-700000000050',
  '00000000-0000-4000-8000-7f0000000001', 'Fever for 2 days. No danger signs.')$$, 'the author edits the draft');
select isnt(api.sign_note('00000000-0000-4000-8000-700000000050'), null, 'the author signs it');
select throws_ok($$select api.save_note_draft('00000000-0000-4000-8000-700000000050',
  '00000000-0000-4000-8000-7f0000000001', 'Changed after signing')$$, '42501', 'SIGNED_NOTE_IMMUTABLE',
  'a signed note cannot be edited through the API');
select is(api.save_note_draft('00000000-0000-4000-8000-700000000050', '00000000-0000-4000-8000-7f0000000001',
  'Fever for 2 days. No danger signs.'), '00000000-0000-4000-8000-700000000050'::uuid,
  '"save and sign" sent again after a lost answer gets a receipt (OFF-004)');
select is(api.save_note_draft('00000000-0000-4000-8000-700000000051', '00000000-0000-4000-8000-7f0000000001',
  'Unfinished draft'), '00000000-0000-4000-8000-700000000051'::uuid, 'a second draft stays unsigned');
reset role;

select throws_ok($$update clinical.note set body = 'Rewritten' where id = '00000000-0000-4000-8000-700000000050'$$,
  '42501', 'SIGNED_NOTE_IMMUTABLE', 'updating a signed note fails at the database level, even for the table owner');
select throws_ok($$update clinical.observation set note = 'edited' where id = '00000000-0000-4000-8000-700000000001'$$,
  '42501', null, 'entries are append-only');
select throws_ok($$delete from clinical.condition where id = '00000000-0000-4000-8000-700000000010'$$,
  '42501', null, 'entries are never deleted');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.amend_note('00000000-0000-4000-8000-700000000052', '00000000-0000-4000-8000-700000000050',
  '00000000-0000-4000-8000-7f0000000001', 'Fever for 3 days.', '')$$, '22023', 'REASON_REQUIRED',
  'an amendment needs a reason');
select throws_ok($$select api.amend_note('00000000-0000-4000-8000-700000000053', '00000000-0000-4000-8000-700000000051',
  '00000000-0000-4000-8000-7f0000000001', 'x', 'wrong target')$$, '22023', 'NOT_SIGNED',
  'only signed notes are amended (drafts are edited)');
select is(api.amend_note('00000000-0000-4000-8000-700000000052', '00000000-0000-4000-8000-700000000050',
  '00000000-0000-4000-8000-7f0000000001', 'Fever for 3 days. No danger signs.', 'Duration corrected by patient'),
  '00000000-0000-4000-8000-700000000052'::uuid, 'the signed note is amended');
select is((select reason from clinical.amendment where entity_table = 'note'
  and target_id = '00000000-0000-4000-8000-700000000050'), 'Duration corrected by patient',
  'the amendment keeps its reason and link');
select results_eq($$select author_role_id, created_by from clinical.amendment where entity_table = 'note'
  and target_id = '00000000-0000-4000-8000-700000000050'$$,
  $$values ('00000000-0000-4000-8000-7e0000000002'::uuid, '00000000-0000-4000-8000-7a0000000031'::uuid)$$,
  'the amendment names its author: the clinician''s role and account (safety case 4.4)');
select is((select body from clinical.note where id = '00000000-0000-4000-8000-700000000050'),
  'Fever for 2 days. No danger signs.', 'the original note is unchanged');
select throws_ok($$select api.amend_note('00000000-0000-4000-8000-700000000054', '00000000-0000-4000-8000-700000000050',
  '00000000-0000-4000-8000-7f0000000001', 'again', 'second amendment')$$, '22023', 'ALREADY_AMENDED',
  'a note is amended once; later changes amend the amendment');
select lives_ok($$select api.record_clinical_entry('condition', '00000000-0000-4000-8000-700000000012',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"B50.9"}', '00000000-0000-4000-8000-700000000010',
  'RDT positive for falciparum')$$, 'a condition is corrected by a new entry');
select lives_ok($$select api.mark_entered_in_error('observation', '00000000-0000-4000-8000-700000000001',
  '00000000-0000-4000-8000-7f0000000001', 'Recorded for the wrong time', '00000000-0000-4000-8000-700000000070')$$,
  'an observation is marked entered in error');
select lives_ok($$select api.mark_entered_in_error('observation', '00000000-0000-4000-8000-700000000001',
  '00000000-0000-4000-8000-7f0000000001', 'Recorded for the wrong time', '00000000-0000-4000-8000-700000000070')$$,
  'sending it again with the same id gets a receipt (OFF-004)');
select throws_ok($$select api.mark_entered_in_error('observation', '00000000-0000-4000-8000-700000000001',
  '00000000-0000-4000-8000-7f0000000001', 'Recorded for the wrong time', '00000000-0000-4000-8000-700000000071')$$,
  '22023', 'ALREADY_AMENDED', 'a new request for an entry already marked is refused');

select is((api.encounter_context('00000000-0000-4000-8000-7f0000000001') ->> 'patient_id'),
  '00000000-0000-4000-8000-7d0000000001', 'the clinician opens their encounter');
select is((api.encounter_context('00000000-0000-4000-8000-7f0000000001') ->> 'identity_method'),
  'jorapha_id_and_birth_date', 'with the identity check that was made');
select is((api.patient_chart('00000000-0000-4000-8000-7d0000000001', 'care') -> 'allergies' -> 0 -> 'code' ->> 'code'),
  'penicillins', 'the chart lists the allergy');
select is(jsonb_array_length(api.patient_chart('00000000-0000-4000-8000-7d0000000001', 'care') -> 'conditions'), 1,
  'the chart shows only the current version of a corrected condition');
select is((api.patient_chart('00000000-0000-4000-8000-7d0000000001', 'care') -> 'conditions' -> 0 -> 'code' ->> 'code'),
  'B50.9', 'which is the correction');
select is(jsonb_array_length(api.patient_chart('00000000-0000-4000-8000-7d0000000001', 'care') -> 'observations'), 0,
  'an entry in error leaves the chart');
select is(jsonb_array_length(api.patient_chart('00000000-0000-4000-8000-7d0000000001', 'care') -> 'amendments'), 3,
  'and the amendment history keeps all three corrections');
select is((select a -> 'target' -> 'code' ->> 'code'
  from jsonb_array_elements(api.patient_chart('00000000-0000-4000-8000-7d0000000001', 'care') -> 'amendments') as a
  where a ->> 'entity_table' = 'observation'), 'temperature', 'with what each correction changed');
select is(array[(select count(*) from clinical.observation), (select count(*) from clinical.condition),
  (select count(*) from clinical.allergy_intolerance), (select count(*) from clinical.medication_statement),
  (select count(*) from clinical.immunization), (select count(*) from clinical.document_reference),
  (select count(*) from clinical.amendment), (select count(*) from clinical.identity_check),
  (select count(*) from clinical.note), (select count(*) from storage.objects where bucket_id = 'clinical-documents')]::int[], array[1, 2, 1, 1, 1, 1, 3, 1, 3, 1],
  'the treating clinician reads every table directly, including their own draft note');
select is((api.clinical_entry_history('condition', '00000000-0000-4000-8000-700000000010') -> 'code')::text, '"B54"',
  'and the version a correction replaced');
select ok((select count(*) from content.code_system) > 50, 'signed-in users read the code lists');
reset role;

set local role anon;
select throws_ok($$select count(*) from content.code_system$$, '42501', null, 'anonymous visitors cannot read the code lists');
reset role;

select ok((select count(*) from audit.audit_event where entity_table = 'patient_chart' and outcome = 'success'
  and actor_user_id = '00000000-0000-4000-8000-7a0000000031'
  and patient_id = '00000000-0000-4000-8000-7d0000000001') >= 5, 'every chart read is logged');

-- ── Denied: a clinician with no care relationship ────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000032","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.patient_chart('00000000-0000-4000-8000-7d0000000001', 'care'), '{"error":"not_allowed"}'::jsonb,
  'a clinician with no care relationship is refused');
select throws_ok($$select api.record_clinical_entry('condition', '00000000-0000-4000-8000-700000000013',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"I10"}')$$, '42501', 'NOT_ALLOWED',
  'and cannot write into another clinician''s encounter');
select is((select count(*)::int from clinical.condition), 0, 'and reads no entries directly');
select is(api.encounter_context('00000000-0000-4000-8000-7f0000000001'), '{"error":"not_allowed"}'::jsonb,
  'and cannot open another clinician''s encounter');
select is(array[(select count(*) from clinical.observation), (select count(*) from clinical.condition),
  (select count(*) from clinical.allergy_intolerance), (select count(*) from clinical.medication_statement),
  (select count(*) from clinical.immunization), (select count(*) from clinical.document_reference),
  (select count(*) from clinical.amendment), (select count(*) from clinical.identity_check),
  (select count(*) from clinical.note), (select count(*) from storage.objects where bucket_id = 'clinical-documents')]::int[], array[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'and reads nothing from any table or the file store');
select throws_ok($$select api.sign_note('00000000-0000-4000-8000-700000000051')$$, '42501', 'NOT_ALLOWED',
  'and cannot sign another clinician''s draft');
select throws_ok($$select api.save_note_draft('00000000-0000-4000-8000-700000000051',
  '00000000-0000-4000-8000-7f0000000001', 'edited')$$, '42501', 'NOT_ALLOWED', 'or edit it');
select throws_ok($$select api.amend_note('00000000-0000-4000-8000-700000000055', '00000000-0000-4000-8000-700000000052',
  '00000000-0000-4000-8000-7f0000000001', 'x', 'not mine to amend')$$, '42501', 'NOT_ALLOWED', 'or amend a note');
select throws_ok($$select api.mark_entered_in_error('condition', '00000000-0000-4000-8000-700000000012',
  '00000000-0000-4000-8000-7f0000000001', 'not mine to mark')$$, '42501', 'NOT_ALLOWED', 'or mark an entry in error');
select throws_ok($$select api.finish_encounter('00000000-0000-4000-8000-7f0000000001')$$, '42501', 'NOT_ALLOWED',
  'or end the encounter');
select is(api.clinical_entry_history('condition', '00000000-0000-4000-8000-700000000010'),
  '{"error":"not_allowed"}'::jsonb, 'or read an entry''s history');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('clinical-documents',
  '00000000-0000-4000-8000-7d0000000001/00000000-0000-4000-8000-700000000063.pdf')$$, '42501', null, 'or upload a file for the patient');
reset role;
select is((select count(*)::int from audit.audit_event where entity_table = 'patient_chart' and outcome = 'denied'
  and actor_user_id = '00000000-0000-4000-8000-7a0000000032'), 1, 'the refused read is written to the audit trail');

-- ── The patient, the caregiver and another patient ───────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((api.patient_chart('00000000-0000-4000-8000-7d0000000001', 'care') ->> 'viewer'), 'patient',
  'the patient reads their own chart');
select is((select count(*)::int from clinical.note where status = 'draft'), 0, 'but never a draft note');
select is((select count(*)::int from clinical.note where status = 'signed'), 2, 'only signed notes');
select is(array[(select count(*) from clinical.observation), (select count(*) from clinical.condition),
  (select count(*) from clinical.allergy_intolerance), (select count(*) from clinical.medication_statement),
  (select count(*) from clinical.immunization), (select count(*) from clinical.document_reference),
  (select count(*) from clinical.amendment), (select count(*) from clinical.identity_check),
  (select count(*) from clinical.note), (select count(*) from storage.objects where bucket_id = 'clinical-documents')]::int[], array[1, 2, 1, 1, 1, 1, 3, 1, 2, 1], 'the patient reads every part of their record and the file');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('clinical-documents',
  '00000000-0000-4000-8000-7d0000000001/00000000-0000-4000-8000-700000000064.pdf')$$, '42501', null, 'but cannot upload clinical files');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((api.patient_chart('00000000-0000-4000-8000-7d0000000001', 'care') ->> 'viewer'), 'caregiver',
  'a caregiver with view_record reads the chart');
select is(array[(select count(*) from clinical.observation), (select count(*) from clinical.condition),
  (select count(*) from clinical.allergy_intolerance), (select count(*) from clinical.medication_statement),
  (select count(*) from clinical.immunization), (select count(*) from clinical.document_reference),
  (select count(*) from clinical.amendment), (select count(*) from clinical.identity_check),
  (select count(*) from clinical.note), (select count(*) from storage.objects where bucket_id = 'clinical-documents')]::int[], array[1, 2, 1, 1, 1, 1, 3, 1, 2, 1], 'and every part of the record, without draft notes');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.patient_chart('00000000-0000-4000-8000-7d0000000001', 'own_record'), '{"error":"not_allowed"}'::jsonb,
  'another patient is refused');
select is(array[(select count(*) from clinical.observation), (select count(*) from clinical.condition),
  (select count(*) from clinical.allergy_intolerance), (select count(*) from clinical.medication_statement),
  (select count(*) from clinical.immunization), (select count(*) from clinical.document_reference),
  (select count(*) from clinical.amendment), (select count(*) from clinical.identity_check),
  (select count(*) from clinical.note), (select count(*) from storage.objects where bucket_id = 'clinical-documents')]::int[], array[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'and reads nothing');
reset role;

-- The clinician ends the encounter; late entries stay possible for 24 hours.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.finish_encounter('00000000-0000-4000-8000-7f0000000001')$$, 'the clinician ends the encounter');
select is((api.encounter_context('00000000-0000-4000-8000-7f0000000001') ->> 'status'), 'finished', 'it is finished');
select lives_ok($$select api.record_clinical_entry('medication', '00000000-0000-4000-8000-700000000031',
  '00000000-0000-4000-8000-7f0000000001', '{"code":"paracetamol-500-tab"}')$$, 'a late entry is still accepted');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('clinical-documents',
  '00000000-0000-4000-8000-7d0000000001/00000000-0000-4000-8000-700000000065.pdf')$$, '42501', null, 'but files are uploaded only during the encounter');
reset role;

select * from finish();
rollback;
