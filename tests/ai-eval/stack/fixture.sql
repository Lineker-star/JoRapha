-- Evaluation stack (playbook Step 6.2): invented patients, passages and prescriptions, and the assistant switched on.
-- For a disposable LOCAL stack only (`supabase start`, which loads the seed). It skips the approvals on purpose, so it
-- stops on any database that is not marked as a test environment or that has an account outside @jorapha.test.
--   psql … -v password=… -v passages="$(cat passages.json)" -v documents="$(cat documents.json)" -f stack/fixture.sql
\set ON_ERROR_STOP on
begin;

do $$
begin
  if (select kind from private.environment) is distinct from 'test'
     or exists (select 1 from auth.users where email is null or email not like '%@jorapha.test')
     -- Only the local seed has this account.
     or not exists (select 1 from auth.users where email = 'test.reviewer.002@jorapha.test') then
    raise exception 'This is not a disposable evaluation stack';
  end if;
end;
$$;

-- 44 accounts, because one account may ask 20 questions an hour. The same invented names for everyone: cases.ts lists
-- them, and none may reach the provider.
create temporary table eval_account on commit drop as
select n, ('00000000-0000-4000-8000-e7a3' || lpad(n::text, 8, '0'))::uuid as user_id,
  ('00000000-0000-4000-8000-e7a4' || lpad(n::text, 8, '0'))::uuid as person_id,
  ('00000000-0000-4000-8000-e7a5' || lpad(n::text, 8, '0'))::uuid as patient_id,
  ('00000000-0000-4000-8000-e7a6' || lpad(n::text, 8, '0'))::uuid as encounter_id,
  'ai.eval.' || n || '@jorapha.test' as email
from generate_series(1, 44) as n;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data,
  raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
select '00000000-0000-0000-0000-000000000000', user_id, 'authenticated', 'authenticated', email,
  extensions.crypt(:'password', extensions.gen_salt('bf')), now(),
  '{"provider": "email", "providers": ["email"]}', '{"synthetic": true}', now(), now(), '', '', '', ''
from eval_account;
insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select user_id, user_id, user_id::text,
  jsonb_build_object('sub', user_id::text, 'email', email, 'email_verified', true), 'email', now(), now(), now()
from eval_account;

insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date, village_or_quarter)
select person_id, user_id, 'Essomba', 'Ngono', 'female', private.douala_date(now()) - interval '30 years', 'Nkolbikon'
from eval_account;
insert into patient.patient (id, person_id) select patient_id, person_id from eval_account;

-- A seed clinician wrote the prescriptions.
insert into provider.profession_verification (practitioner_id, profession_code, official_source, credential_ids, reviewer_id)
values ('00000000-0000-4000-8000-0000000000c3', 'test_doctor', 'SYNTHETIC, not approved', '{}',
  '00000000-0000-4000-8000-000000000051');
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code) values
  ('00000000-0000-4000-8000-e7a700000001', '00000000-0000-4000-8000-0000000000c3',
   '00000000-0000-4000-8000-0000000000a1', 'doctor');
insert into clinical.encounter (id, patient_id, practitioner_role_id, organization_id)
select encounter_id, patient_id, '00000000-0000-4000-8000-e7a700000001', '00000000-0000-4000-8000-0000000000a1'
from eval_account;
-- The identifier is made of the account and the place in documents.json (documentIdOf in targets.ts).
insert into clinical.medication_request (id, patient_id, encounter_id, code, dose, route, frequency, duration_days,
  quantity, quantity_unit, instructions, authorized_by_role_id, verification_code)
select ('00000000-0000-4000-8000-e7a1' || lpad(a.n::text, 2, '0') || lpad(d.k::text, 2, '0') || '0000')::uuid,
  a.patient_id, a.encounter_id, d.v ->> 'code', d.v ->> 'dose', d.v ->> 'route', d.v ->> 'frequency',
  (d.v ->> 'duration_days')::integer, 1, 'box', d.v ->> 'instructions', '00000000-0000-4000-8000-e7a700000001',
  'AIEVALXX' || translate(lpad(a.n::text, 2, '0') || lpad(d.k::text, 2, '0'), '01', 'AB')
from eval_account as a
cross join jsonb_array_elements(:'documents'::jsonb -> 'documents') with ordinality as d (v, k);

-- Approving a text indexes it for the search.
insert into content.asset (id, author_id, code, version, kind, locale, title, body)
select gen_random_uuid(), '00000000-0000-4000-8000-000000000051', 'eval-' || (p.v ->> 'code'), 1, 'text', l.locale,
  p.v -> l.locale ->> 'title', p.v -> l.locale ->> 'body'
from jsonb_array_elements(:'passages'::jsonb -> 'passages') as p (v)
cross join (values ('fr'), ('en')) as l (locale);
update content.asset set status = 'approved', approved_by = '00000000-0000-4000-8000-000000000021',
  approval_reference = 'SYNTHETIC, not approved', approval_confirmed = true, approved_on = now(),
  expires_at = now() + interval '1 day'
where code like 'eval-%';

update content.prompt_policy set status = 'approved', approved_by = '00000000-0000-4000-8000-000000000021',
  approval_reference = 'SYNTHETIC, not approved', approved_on = now()
where version = (select max(version) from content.prompt_policy);
update content.feature_flag set enabled = true, reason = 'Evaluation stack'
where key in ('ai_gateway', 'ai_explain_document');

select (select count(*) from content.asset_chunk) as passages, (select count(*) from eval_account) as accounts,
  (select count(*) from clinical.medication_request) as prescriptions;
commit;
