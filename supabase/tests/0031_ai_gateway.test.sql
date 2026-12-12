-- pgTAP: 0042_ai_gateway (playbook Step 6.1). Off by default, kill switch, policy approval, limits, retrieval from
-- approved content only, a prescription only for the patient or their caregiver, a log without text or person.
-- Synthetic data only.
--   users …f2a00000000N  1 patient · 2 another patient · 3 clinician (reviewer) · 4 caregiver of 1 · 5 suspended ·
--   8 admin and clinician · 9 platform admin
begin;

create extension if not exists pgtap with schema extensions;

select plan(102);

insert into provider.profession (code, label_fr, label_en, approval_reference, approved_on)
values ('tap_ai', 'TAP', 'TAP', 'TAP test only', current_date);
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on)
values ('tap_ai', 'doctor', 'TAP test only', current_date);
create function private.tap_ai_verify() returns trigger language plpgsql security definer set search_path = ''
as $f$ begin
  insert into provider.profession_verification (practitioner_id, profession_code, official_source, credential_ids, reviewer_id)
  values (new.id, 'tap_ai', 'TAP test only', '{}', '00000000-0000-4000-8000-f2a000000009');
  return null;
end $f$;
create trigger a_tap_ai_verify after insert on provider.practitioner
  for each row execute function private.tap_ai_verify();
select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-f2a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.ai.' || n || '@jorapha.test'
from unnest(array['1', '2', '3', '4', '5', '8', '9']) as n;
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status, phone) values
  ('00000000-0000-4000-8000-f2c000000001', 'health_centre', 'TAP Assistant Centre', 'verified',
   '00000000-0000-4000-8000-f2a000000009', now(), 'active', '+237222000011');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-f2a000000009', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-f2a000000008', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-f2a000000008', 'clinician', '00000000-0000-4000-8000-f2c000000001',
   '00000000-0000-4000-8000-f2a000000009'),
  ('00000000-0000-4000-8000-f2a000000003', 'clinician', '00000000-0000-4000-8000-f2c000000001',
   '00000000-0000-4000-8000-f2a000000009');
insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date, village_or_quarter)
select ('00000000-0000-4000-8000-f2d00000000' || n)::uuid, ('00000000-0000-4000-8000-f2a00000000' || n)::uuid,
  'Tapfamily' || n, 'Tapgiven' || n, 'female', private.douala_date(now()) - interval '30 years', 'Tapvillage' || n
from unnest(array['1', '2', '3', '4', '5', '8']) as n;
insert into patient.patient (id, person_id)
select ('00000000-0000-4000-8000-f2b00000000' || n)::uuid, ('00000000-0000-4000-8000-f2d00000000' || n)::uuid
from unnest(array['1', '2']) as n;
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-f2e000000003', '00000000-0000-4000-8000-f2d000000003', 'Dr TAP Assistant', 'active'),
  ('00000000-0000-4000-8000-f2e000000008', '00000000-0000-4000-8000-f2d000000008', 'Dr TAP Both', 'active');
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, expires_on) values
  ('00000000-0000-4000-8000-f2e000000003', 'registration', 'TAP council', 'TAP-AI3', 'verified', current_date + 365),
  ('00000000-0000-4000-8000-f2e000000008', 'registration', 'TAP council', 'TAP-AI8', 'verified', current_date + 365);
insert into patient.related_person (id, patient_id, person_id, relationship, authority_scope, verification_status,
  verified_by, verified_at) values
  ('00000000-0000-4000-8000-f2f300000001', '00000000-0000-4000-8000-f2b000000001', '00000000-0000-4000-8000-f2d000000004',
   'sibling', array['view_record'], 'verified', '00000000-0000-4000-8000-f2a000000009', now());
insert into patient.emergency_contact (patient_id, name, phone) values
  ('00000000-0000-4000-8000-f2b000000001', 'Tapcontact One', '+237677000031');
update identity.user_account set status = 'suspended' where id = '00000000-0000-4000-8000-f2a000000005';
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code) values
  ('00000000-0000-4000-8000-f2e100000003', '00000000-0000-4000-8000-f2e000000003', '00000000-0000-4000-8000-f2c000000001', 'doctor');
insert into clinical.encounter (id, patient_id, practitioner_role_id, organization_id) values
  ('00000000-0000-4000-8000-f2f200000001', '00000000-0000-4000-8000-f2b000000001',
   '00000000-0000-4000-8000-f2e100000003', '00000000-0000-4000-8000-f2c000000001');
insert into clinical.medication_request (id, patient_id, encounter_id, code, dose, route, frequency, duration_days,
  quantity, quantity_unit, authorized_by_role_id, verification_code) values
  ('00000000-0000-4000-8000-f2f000000001', '00000000-0000-4000-8000-f2b000000001', '00000000-0000-4000-8000-f2f200000001',
   'paracetamol-500-tab', '500 mg', 'oral', '3 times a day', 5, 20, 'tablets',
   '00000000-0000-4000-8000-f2e100000003', 'TAPASSIST234');

-- ── Default deny ────────────────────────────────────────────────────────────────────────────────
select is((select count(*)::int from pg_class as c join pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'content' and c.relname in ('feature_flag', 'prompt_policy', 'asset_chunk', 'ai_usage', 'ai_call')
    and c.relrowsecurity and c.relforcerowsecurity), 5, 'the five tables have forced RLS');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'content'
  and table_name in ('feature_flag', 'prompt_policy', 'asset_chunk', 'ai_usage', 'ai_call')
  and grantee in ('anon', 'authenticated')), 0, 'and no API grants');
select is((select count(*)::int from information_schema.columns where table_schema = 'content' and table_name = 'ai_call'
  and column_name ~ '(user|patient|person|created_by|question|answer|text|body)'), 0,
  'the call log has no column for a person, a question or an answer');
select is((select array_agg(distinct p.proname::text) from pg_proc as p join pg_namespace as n on n.oid = p.pronamespace
  where n.nspname = 'api' and p.proname in ('ai_begin', 'ai_context', 'ai_finish', 'ai_log_escalation', 'ai_overview',
    'assistant_status', 'set_feature_flag', 'release_clinical_hold', 'approve_prompt_policy') and has_function_privilege('anon', p.oid, 'execute')),
  null, 'signed-out visitors can run none of the functions');
select ok(not has_function_privilege('authenticated', 'api.ai_context(text, text, text, uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'api.ai_finish(uuid, text, text, integer, text, uuid[], integer)', 'execute'),
  'the gateway functions are not for signed-in users');
select ok(not has_function_privilege('authenticated', 'private.ai_identifiers(uuid, uuid)', 'execute'),
  'nor is the list of names to remove');
select ok(not exists (select 1 from content.feature_flag where enabled), 'both switches start off');
select is((select status from content.prompt_policy where version = 1), 'draft', 'the first policy waits for approval');

-- ── Off ─────────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.assistant_status(), '{"available": false, "explain_document": false}'::jsonb, 'the assistant is not offered');
select is(api.ai_begin('educate', 'fr') ->> 'status', 'off', 'a call is answered "off"');
select isnt(api.ai_log_escalation('educate', 'fr', 3), null, 'a danger sign is recorded even when off');
select throws_ok($$select api.ai_begin('diagnose', 'fr')$$, '22023', 'INVALID', 'an unknown task is refused');
select throws_ok($$select api.set_feature_flag('ai_gateway', true, 'TAP reason')$$, '42501', 'NOT_ALLOWED',
  'a patient cannot turn it on');
select throws_ok($$select api.approve_prompt_policy(1, 'TAP ref', true)$$, '42501', 'NOT_ALLOWED',
  'a patient cannot approve the policy');
select throws_ok($$select api.ai_overview()$$, '42501', 'NOT_ALLOWED', 'or read the overview');
select throws_ok($$select api.ai_context('educate', 'fr', 'TAP', '00000000-0000-4000-8000-f2a000000001')$$, '42501', null, 'or the policy and sources');
reset role;

-- ── Turning it on takes two people ──────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000009","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.set_feature_flag('ai_gateway', false, 'TAP reason')$$, '42501', 'NOT_ALLOWED',
  'an admin needs two-step sign-in');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.set_feature_flag('ai_gateway', true, 'TAP reason')$$, '22023', 'POLICY_NOT_APPROVED',
  'an admin cannot turn it on before a policy is approved');
select throws_ok($$select api.approve_prompt_policy(1, 'TAP ref', true)$$, '42501', 'NOT_ALLOWED',
  'and cannot approve the policy');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.approve_prompt_policy(1, 'TAP ref', false)$$, '22023', 'INVALID',
  'the reviewer must confirm the reading');
select lives_ok($$select api.approve_prompt_policy(1, 'TAP ref', true)$$, 'the clinical reviewer approves the policy');
select throws_ok($$select api.approve_prompt_policy(1, 'TAP ref', true)$$, '22023', 'NOT_FOUND', 'only once');
select throws_ok($$select api.set_feature_flag('ai_gateway', true, 'TAP reason')$$, '42501', 'NOT_ALLOWED',
  'the reviewer cannot turn the assistant on');
reset role;
select throws_ok($$update content.prompt_policy set system_prompt = repeat('x', 300) where version = 1$$, '42501', null,
  'a policy text never changes');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.set_feature_flag('ai_gateway', true, 'TAP approved')$$, 'the admin turns it on');
reset role;
-- One person with both roles never does both steps.
insert into content.prompt_policy (version, model, effort, system_prompt)
values (902, 'claude-opus-5-5', 'low', repeat('TAP policy ', 30));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000008","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.approve_prompt_policy(902, 'TAP ref', true)$$, 'an admin who is also a clinician approves version 902');
select is(api.assistant_status() -> 'available', 'false'::jsonb, 'which turns the assistant off');
select throws_ok($$select api.set_feature_flag('ai_gateway', true, 'TAP approved')$$, '42501', 'OWN_APPROVAL',
  'and the same person cannot turn it on');
reset role;
select is((select status from content.prompt_policy where version = 1), 'retired', 'the earlier version is retired');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.ai_overview() -> 'can_approve', 'true'::jsonb, 'the reviewer sees the overview');
select throws_ok($$select api.release_clinical_hold('ai_gateway', 'TAP release')$$, '22023', 'NOT_FOUND', 'there is no clinical stop to release');
select lives_ok($$select api.set_feature_flag('ai_gateway', false, 'TAP clinical stop')$$, 'the reviewer stops the assistant');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.set_feature_flag('ai_gateway', true, 'TAP approved')$$, '42501', 'CLINICAL_HOLD',
  'an admin cannot undo a clinical stop');
select throws_ok($$select api.release_clinical_hold('ai_gateway', 'TAP release')$$, '42501', 'NOT_ALLOWED', 'or release it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.release_clinical_hold('ai_gateway', 'TAP release')$$, 'a reviewer releases it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.set_feature_flag('ai_gateway', true, 'TAP approved')$$, 'then the admin turns it on again');
select throws_ok($$select api.set_feature_flag('other', true, 'TAP approved')$$, '22023', 'NOT_FOUND', 'an unknown switch is refused');
select is(api.ai_overview() -> 'can_approve', 'false'::jsonb, 'the admin sees that they cannot approve');
reset role;
select is((select count(*)::int from audit.audit_event where entity_table in ('feature_flag', 'prompt_policy')), 7,
  'every decision is audited');

-- ── A call ──────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.assistant_status(), '{"available": true, "explain_document": false}'::jsonb,
  'it is offered; explaining documents has its own switch');
select set_config('tap.begin', api.ai_begin('educate', 'fr')::text, true);
select is(api.ai_begin('explain_document', 'fr', '00000000-0000-4000-8000-f2f000000001') ->> 'status', 'off',
  'a document is not explained while its switch is off');
reset role;
select is(current_setting('tap.begin')::jsonb ->> 'status', 'ok', 'the call starts');
select ok(not (current_setting('tap.begin')::jsonb ?| array['identifiers', 'question']), 'without any identifier');
select is(current_setting('tap.begin')::jsonb ->> 'age_band', null, 'and without an age: nobody said who it is for');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000004","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.ai_begin('prepare_visit', 'fr', null, '00000000-0000-4000-8000-f2b000000001') ->> 'age_band', '18 to 49',
  'a caregiver prepares the visit of the person they care for: an age band, not a birth date');
select is(api.ai_begin('prepare_visit', 'fr', null, '00000000-0000-4000-8000-f2b000000002'), '{"status": "not_found"}'::jsonb,
  'but not of someone else');
select throws_ok($$select api.ai_begin('educate', 'fr', null, '00000000-0000-4000-8000-f2b000000001')$$, '22023', 'INVALID',
  'and a person is only named for a visit');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000005","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.ai_begin('educate', 'fr')$$, '42501', 'NOT_ALLOWED', 'a suspended account cannot ask');
select throws_ok($$select api.assistant_status()$$, '42501', 'NOT_ALLOWED', 'or see the status');
select throws_ok($$select api.ai_log_escalation('educate', 'fr', 3)$$, '42501', 'NOT_ALLOWED', 'or write in the log');
reset role;
select ok(private.ai_identifiers('00000000-0000-4000-8000-f2a000000001', null)
  @> '["Tapfamily1", "Tapgiven1", "Tapvillage1", "Tapfamily4", "Tapcontact One", "+237677000031"]'::jsonb,
  'the gateway gets the names and places to remove: own, caregiver, emergency contact');
select ok(private.ai_identifiers('00000000-0000-4000-8000-f2a000000004', null) @> '["Tapfamily1", "Tapcontact One"]'::jsonb,
  'for a caregiver too');
select ok(not (private.ai_identifiers('00000000-0000-4000-8000-f2a000000001', null) @> '["Tapfamily2"]'::jsonb),
  'but nothing about another patient');

-- ── Retrieval ───────────────────────────────────────────────────────────────────────────────────
select is(private.search_words('Évitez les moustiquaires', 'fr'), private.search_words('eviter la moustiquaire', 'fr'),
  'accents, plurals and small words do not matter');
select is(extensions.vector_dims(private.words_embedding(array['tap', 'word'])), 512, 'an embedding has 512 dimensions');
insert into content.asset (id, author_id, code, version, kind, locale, title, body) values
  ('00000000-0000-4000-8000-f2f100000001', '00000000-0000-4000-8000-f2a000000009', 'tap-ai-net', 1, 'text', 'fr', 'TAP moustiquaire',
   E'Dormez sous une moustiquaire chaque nuit.\n\nLavez vos mains avec du savon.'),
  ('00000000-0000-4000-8000-f2f100000002', '00000000-0000-4000-8000-f2a000000009', 'tap-ai-draft', 1, 'text', 'fr', 'TAP brouillon moustiquaire',
   'Brouillon moustiquaire nuit.'),
  ('00000000-0000-4000-8000-f2f100000003', '00000000-0000-4000-8000-f2a000000009', 'tap-ai-long', 1, 'text', 'en', 'TAP long',
   repeat('Do not share this synthetic sentence with anybody else. ', 60));
select is((select count(*)::int from content.asset_chunk where asset_id = '00000000-0000-4000-8000-f2f100000001'), 0,
  'a draft is not searchable');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f2f100000001', 'TAP ref', current_date + 90, true)$$,
  'a reviewer approves one item');
select lives_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f2f100000003', 'TAP ref', current_date + 90, true)$$,
  'and a long one');
reset role;
select is((select count(*)::int from content.asset_chunk where asset_id = '00000000-0000-4000-8000-f2f100000001'), 2,
  'its paragraphs are indexed');
select ok((select count(*) > 1 and bool_and(body ~ '^Do not.*else\.$') from content.asset_chunk
  where asset_id = '00000000-0000-4000-8000-f2f100000003'), 'a long paragraph is cut between sentences only');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is(api.ai_context('educate', 'fr', 'Comment utiliser une moustiquaire la nuit ?', '00000000-0000-4000-8000-f2a000000001') #>> '{sources,0,code}', 'tap-ai-net',
  'the approved passage is found');
select throws_ok($$select api.ai_context('educate', 'fr', 'moustiquaire', null)$$, '22023', 'INVALID',
  'without the person there is no list of names, so nothing is returned');
select ok(not (api.ai_context('educate', 'fr', 'moustiquaire nuit', '00000000-0000-4000-8000-f2a000000001')::text like '%tap-ai-draft%'), 'a draft is never a source');
select is(api.ai_context('educate', 'fr', 'greffe du rein', '00000000-0000-4000-8000-f2a000000001') -> 'sources', '[]'::jsonb, 'an unrelated question finds nothing');
select is(api.ai_context('educate', 'en', 'moustiquaire nuit', '00000000-0000-4000-8000-f2a000000001') -> 'sources', '[]'::jsonb, 'nor does another language');
select is(api.ai_context('educate', 'fr', '?', '00000000-0000-4000-8000-f2a000000001') -> 'sources', '[]'::jsonb, 'nor an empty question');
select is((api.ai_context('educate', 'fr', 'x', '00000000-0000-4000-8000-f2a000000001') #>> '{policy,version}')::int, 902, 'the approved policy comes with it');
select ok(api.ai_finish((current_setting('tap.begin')::jsonb ->> 'call_id')::uuid, 'abstain', 'retrieval', 902, null, '{}', 12),
  'the result is recorded and the assistant is still on');
select throws_ok(format($$select api.ai_finish(%L, 'answer', 'model', 1, 'claude-opus-5-5', '{}', 12)$$,
  current_setting('tap.begin')::jsonb ->> 'call_id'), '22023', 'NOT_FOUND', 'a result is recorded once');
reset role;
select throws_ok($$update content.ai_call set outcome = 'answer' where outcome = 'abstain'$$, '42501', null, 'and never changes');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000001","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$select api.ai_context('educate', 'fr', 'x', '00000000-0000-4000-8000-f2a000000001')$$, '42501', 'NOT_ALLOWED',
  'the gateway functions check the key themselves');
select throws_ok($$select api.ai_finish(gen_random_uuid(), 'answer', 'model', 902, null, '{}', 1)$$, '42501', 'NOT_ALLOWED', 'both of them');
insert into content.ai_call (id, task, locale) values ('00000000-0000-4000-8000-f2f400000001', 'educate', 'fr'),
  ('00000000-0000-4000-8000-f2f400000002', 'educate', 'fr'), ('00000000-0000-4000-8000-f2f400000003', 'educate', 'fr');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select ok(api.ai_finish('00000000-0000-4000-8000-f2f400000001', 'answer', 'model', 902, 'claude-opus-5-5',
  array['00000000-0000-4000-8000-f2f100000001']::uuid[], 5), 'an answer from a live source may be shown');
select ok(not api.ai_finish('00000000-0000-4000-8000-f2f400000002', 'answer', 'model', 1, 'claude-opus-5-5', '{}', 5),
  'not one made under rules that were replaced');
select results_eq($$select outcome, abstained, escalated from content.ai_call
  where id = (current_setting('tap.begin')::jsonb ->> 'call_id')::uuid$$, $$values ('abstain', true, false)$$,
  'the log shows that it abstained');
select is((select count(*)::int from content.ai_call where escalated and decided_by = 'rules'), 1, 'and the danger sign');
select set_config('request.jwt.claims', '', true);

-- Withdrawn content is no longer a source.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.retire_content_asset('00000000-0000-4000-8000-f2f100000001', 'TAP withdrawn')$$, 'the item is withdrawn');
select lives_ok($$select api.set_feature_flag('ai_explain_document', true, 'TAP approved')$$, 'and documents are switched on');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is(api.ai_context('educate', 'fr', 'moustiquaire nuit', '00000000-0000-4000-8000-f2a000000001') -> 'sources', '[]'::jsonb, 'withdrawn content is not a source');
select ok(not api.ai_finish('00000000-0000-4000-8000-f2f400000003', 'answer', 'model', 902, 'claude-opus-5-5',
  array['00000000-0000-4000-8000-f2f100000001']::uuid[], 5), 'nor is an answer that used it shown');
reset role;

-- ── Another person's document, limits, kill switch ──────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.ai_begin('explain_document', 'fr', '00000000-0000-4000-8000-f2f000000001'), '{"status": "not_found"}'::jsonb,
  'a prescription the person may not read is "not found"');
reset role;
select is((select count(*)::int from audit.audit_event where actor_user_id = '00000000-0000-4000-8000-f2a000000002'
  and entity_table = 'medication_request' and outcome = 'denied'), 1, 'and the attempt is audited');
select is((select calls from content.ai_usage where user_account_id = '00000000-0000-4000-8000-f2a000000002'), 1,
  'and counts for the limit');
update content.ai_usage set calls = 20 where user_account_id = '00000000-0000-4000-8000-f2a000000002';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.ai_begin('navigate', 'fr') ->> 'status', 'limited', 'twenty calls an hour at most');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select set_config('tap.document', api.ai_begin('explain_document', 'en', '00000000-0000-4000-8000-f2f000000001')::text, true);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000004","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.ai_begin('explain_document', 'en', '00000000-0000-4000-8000-f2f000000001') ->> 'status', 'ok',
  'a caregiver with "view record" may have it explained');
reset role;
insert into patient.related_person (id, patient_id, person_id, relationship, authority_scope, verification_status,
  verified_by, verified_at) values
  ('00000000-0000-4000-8000-f2f300000002', '00000000-0000-4000-8000-f2b000000001', '00000000-0000-4000-8000-f2d000000003',
   'other', array['book_appointments'], 'verified', '00000000-0000-4000-8000-f2a000000009', now());
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.ai_begin('explain_document', 'en', '00000000-0000-4000-8000-f2f000000001') ->> 'status', 'not_found',
  'nor does a caregiver who may only book');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000004","role":"authenticated","aal":"aal1"}', true);
update patient.related_person set verification_status = 'revoked', revoked_at = now(),
  revoked_by = '00000000-0000-4000-8000-f2a000000009' where id = '00000000-0000-4000-8000-f2f300000001';
set local role authenticated;
select is(api.ai_begin('explain_document', 'en', '00000000-0000-4000-8000-f2f000000001') ->> 'status', 'not_found',
  'no longer once the link is revoked');
reset role;
select is(current_setting('tap.document')::jsonb #>> '{document,dose}', '500 mg', 'the patient gets their own prescription');
select ok(private.ai_identifiers('00000000-0000-4000-8000-f2a000000001', '00000000-0000-4000-8000-f2f000000001')
  @> '["Dr TAP Assistant", "TAP Assistant Centre"]'::jsonb, 'the prescriber and the facility are names to remove');
select is((select count(*)::int from audit.audit_event where patient_id = '00000000-0000-4000-8000-f2b000000001'
  and entity_table = 'medication_request' and action = 'read' and reason = 'ai explanation'), 2, 'and each read is audited');
select is((select count(*)::int from audit.audit_event where actor_user_id = '00000000-0000-4000-8000-f2a000000004'
  and entity_table = 'patient' and outcome = 'denied'), 1, 'a refused person is audited too');
-- The database sets created_at itself: the old date is only possible with its trigger off.
alter table clinical.medication_request disable trigger a_stamp_row;
insert into clinical.medication_request (id, patient_id, encounter_id, code, dose, route, frequency, duration_days,
  quantity, quantity_unit, authorized_by_role_id, verification_code, created_at) values
  ('00000000-0000-4000-8000-f2f000000002', '00000000-0000-4000-8000-f2b000000001', '00000000-0000-4000-8000-f2f200000001',
   'paracetamol-500-tab', '500 mg', 'oral', '3 times a day', 5, 20, 'tablets',
   '00000000-0000-4000-8000-f2e100000003', 'TAPASSIST235', now() - interval '91 days');
alter table clinical.medication_request enable trigger a_stamp_row;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.ai_begin('explain_document', 'en', '00000000-0000-4000-8000-f2f000000002') ->> 'status', 'not_found',
  'a prescription older than 90 days is not explained');
reset role;
update clinical.medication_request set status = 'cancelled', status_reason = 'TAP cancelled', status_changed_at = now()
where id = '00000000-0000-4000-8000-f2f000000001';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.ai_begin('explain_document', 'en', '00000000-0000-4000-8000-f2f000000001') ->> 'status', 'not_found',
  'a cancelled prescription is not explained');
reset role;
insert into content.ai_usage (user_account_id, hour, calls) values
  ('00000000-0000-4000-8000-f2a000000003', date_trunc('hour', now()) - interval '3 hours', 60),
  ('00000000-0000-4000-8000-f2a000000009', date_trunc('hour', now()), 100);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000003","role":"authenticated","aal":"aal1"}', true);
select is(api.ai_begin('navigate', 'fr') ->> 'status', 'limited', 'sixty calls a day at most');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000009","role":"authenticated","aal":"aal1"}', true);
select is(api.ai_log_escalation('navigate', 'fr', 3), null, 'the escalation log stops after a hundred in an hour');
select throws_ok($$select api.ai_log_escalation('other', 'fr', 3)$$, '22023', 'INVALID', 'and refuses an unknown task');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.set_feature_flag('ai_gateway', false, 'TAP stop')$$, 'a clinical reviewer can stop the assistant');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.ai_begin('educate', 'fr') ->> 'status', 'off', 'and the next call is refused');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is(api.ai_context('educate', 'fr', 'x', '00000000-0000-4000-8000-f2a000000001') -> 'policy', 'null'::jsonb, 'the gateway gets no policy either');
reset role;

-- The person who releases a clinical stop does not turn the assistant on either, even when someone else approved.
insert into content.prompt_policy (version, model, effort, system_prompt)
values (903, 'claude-opus-5-5', 'low', repeat('TAP policy ', 30));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.approve_prompt_policy(903, 'TAP ref', true)$$, 'the reviewer approves version 903');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000008","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.release_clinical_hold('ai_gateway', 'TAP release')$$, 'another person releases the stop');
select throws_ok($$select api.set_feature_flag('ai_gateway', true, 'TAP approved')$$, '42501', 'OWN_APPROVAL',
  'and cannot turn the assistant on');
reset role;

select * from finish();
rollback;
