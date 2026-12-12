-- pgTAP: 0042_ai_gateway (playbook Step 6.1). Off by default, kill switch, policy approval, limits, retrieval from
-- approved content only, a prescription only for the patient or their caregiver, a log without text or person.
-- Synthetic data only.
--   users …f2a00000000N  1 patient · 2 another patient · 3 clinician (reviewer) · 9 platform admin
begin;

create extension if not exists pgtap with schema extensions;

select plan(60);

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
from unnest(array['1', '2', '3', '9']) as n;
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status, phone) values
  ('00000000-0000-4000-8000-f2c000000001', 'health_centre', 'TAP Assistant Centre', 'verified',
   '00000000-0000-4000-8000-f2a000000009', now(), 'active', '+237222000011');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-f2a000000009', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-f2a000000003', 'clinician', '00000000-0000-4000-8000-f2c000000001',
   '00000000-0000-4000-8000-f2a000000009');
insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date, village_or_quarter)
select ('00000000-0000-4000-8000-f2d00000000' || n)::uuid, ('00000000-0000-4000-8000-f2a00000000' || n)::uuid,
  'Tapfamily' || n, 'Tapgiven' || n, 'female', private.douala_date(now()) - interval '30 years', 'Tapvillage' || n
from unnest(array['1', '2', '3']) as n;
insert into patient.patient (id, person_id)
select ('00000000-0000-4000-8000-f2b00000000' || n)::uuid, ('00000000-0000-4000-8000-f2d00000000' || n)::uuid
from unnest(array['1', '2']) as n;
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-f2e000000003', '00000000-0000-4000-8000-f2d000000003', 'Dr TAP Assistant', 'active');
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, expires_on) values
  ('00000000-0000-4000-8000-f2e000000003', 'registration', 'TAP council', 'TAP-AI3', 'verified', current_date + 365);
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
    'assistant_status', 'set_feature_flag', 'approve_prompt_policy') and has_function_privilege('anon', p.oid, 'execute')),
  null, 'signed-out visitors can run none of the functions');
select ok(not has_function_privilege('authenticated', 'api.ai_context(text, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'api.ai_finish(uuid, text, text, integer, text, uuid[], integer)', 'execute'),
  'the gateway functions are not for signed-in users');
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
select throws_ok($$select api.ai_context('educate', 'fr', 'TAP')$$, '42501', null, 'or the policy and sources');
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
select throws_ok($$select api.set_feature_flag('other', true, 'TAP approved')$$, '22023', 'NOT_FOUND', 'an unknown switch is refused');
select is(api.ai_overview() -> 'can_approve', 'false'::jsonb, 'the admin sees that they cannot approve');
reset role;
select is((select count(*)::int from audit.audit_event where entity_table in ('feature_flag', 'prompt_policy')), 2,
  'both decisions are audited');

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
select is(current_setting('tap.begin')::jsonb ->> 'age_band', '18 to 49', 'with an age band, not a birth date');
select ok(current_setting('tap.begin')::jsonb -> 'identifiers' @> '["Tapfamily1", "Tapgiven1", "Tapvillage1"]'::jsonb,
  'and the names and places to remove');
select ok(not (current_setting('tap.begin')::jsonb -> 'identifiers' @> '["Tapfamily2"]'::jsonb),
  'but nothing about another patient');

-- ── Retrieval ───────────────────────────────────────────────────────────────────────────────────
select is(private.search_words('Évitez les moustiquaires', 'fr'), private.search_words('eviter la moustiquaire', 'fr'),
  'accents, plurals and small words do not matter');
select is(extensions.vector_dims(private.words_embedding(array['tap', 'word'])), 512, 'an embedding has 512 dimensions');
insert into content.asset (id, code, version, kind, locale, title, body) values
  ('00000000-0000-4000-8000-f2f100000001', 'tap-ai-net', 1, 'text', 'fr', 'TAP moustiquaire',
   E'Dormez sous une moustiquaire chaque nuit.\n\nLavez vos mains avec du savon.'),
  ('00000000-0000-4000-8000-f2f100000002', 'tap-ai-draft', 1, 'text', 'fr', 'TAP brouillon moustiquaire',
   'Brouillon moustiquaire nuit.');
select is((select count(*)::int from content.asset_chunk where asset_id = '00000000-0000-4000-8000-f2f100000001'), 0,
  'a draft is not searchable');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f2f100000001', 'TAP ref', current_date + 90, true)$$,
  'a reviewer approves one item');
reset role;
select is((select count(*)::int from content.asset_chunk where asset_id = '00000000-0000-4000-8000-f2f100000001'), 2,
  'its paragraphs are indexed');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is(api.ai_context('educate', 'fr', 'Comment utiliser une moustiquaire la nuit ?') #>> '{sources,0,code}', 'tap-ai-net',
  'the approved passage is found');
select ok(not (api.ai_context('educate', 'fr', 'moustiquaire nuit')::text like '%tap-ai-draft%'), 'a draft is never a source');
select is(api.ai_context('educate', 'fr', 'greffe du rein') -> 'sources', '[]'::jsonb, 'an unrelated question finds nothing');
select is(api.ai_context('educate', 'en', 'moustiquaire nuit') -> 'sources', '[]'::jsonb, 'nor does another language');
select is(api.ai_context('educate', 'fr', '?') -> 'sources', '[]'::jsonb, 'nor an empty question');
select is((api.ai_context('educate', 'fr', 'x') #>> '{policy,version}')::int, 1, 'the approved policy comes with it');
select ok(api.ai_finish((current_setting('tap.begin')::jsonb ->> 'call_id')::uuid, 'abstain', 'retrieval', 1, null, '{}', 12),
  'the result is recorded and the assistant is still on');
select throws_ok(format($$select api.ai_finish(%L, 'answer', 'model', 1, 'claude-opus-5-5', '{}', 12)$$,
  current_setting('tap.begin')::jsonb ->> 'call_id'), '22023', 'NOT_FOUND', 'a result is recorded once');
reset role;
select results_eq($$select outcome, abstained, escalated from content.ai_call
  where id = (current_setting('tap.begin')::jsonb ->> 'call_id')::uuid$$, $$values ('abstain', true, false)$$,
  'the log shows that it abstained');
select is((select count(*)::int from content.ai_call where escalated and decided_by = 'rules'), 1, 'and the danger sign');

-- Withdrawn content is no longer a source.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.retire_content_asset('00000000-0000-4000-8000-f2f100000001', 'TAP withdrawn')$$, 'the item is withdrawn');
select lives_ok($$select api.set_feature_flag('ai_explain_document', true, 'TAP approved')$$, 'and documents are switched on');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is(api.ai_context('educate', 'fr', 'moustiquaire nuit') -> 'sources', '[]'::jsonb, 'withdrawn content is not a source');
reset role;

-- ── Another person's document, limits, kill switch ──────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.ai_begin('explain_document', 'fr', '00000000-0000-4000-8000-f2f000000001'), '{"status": "not_found"}'::jsonb,
  'a prescription the person may not read is "not found"');
reset role;
select is((select count(*)::int from audit.audit_event where actor_user_id = '00000000-0000-4000-8000-f2a000000002'
  and entity_table = 'medication_request' and outcome = 'denied'), 1, 'and the attempt is audited');
insert into content.ai_usage (user_account_id, hour, calls)
values ('00000000-0000-4000-8000-f2a000000002', date_trunc('hour', now()), 20);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.ai_begin('navigate', 'fr') ->> 'status', 'limited', 'twenty calls an hour at most');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f2a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select set_config('tap.document', api.ai_begin('explain_document', 'en', '00000000-0000-4000-8000-f2f000000001')::text, true);
reset role;
select is(current_setting('tap.document')::jsonb #>> '{document,dose}', '500 mg', 'the patient gets their own prescription');
select ok(current_setting('tap.document')::jsonb -> 'identifiers' @> '["Dr TAP Assistant", "TAP Assistant Centre"]'::jsonb,
  'with the names of the prescriber and the facility to remove');
select is((select count(*)::int from audit.audit_event where patient_id = '00000000-0000-4000-8000-f2b000000001'
  and entity_table = 'medication_request' and action = 'read' and reason = 'ai explanation'), 1, 'and the read is audited');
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
select is(api.ai_context('educate', 'fr', 'x') -> 'policy', 'null'::jsonb, 'the gateway gets no policy either');
reset role;

select * from finish();
rollback;
