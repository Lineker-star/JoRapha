-- pgTAP: 0046_audit_review. Platform admins review the audit trail; every review is audited.
--   users …f4a00000000N  1 platform admin A · 2 platform support S · 3 patient P · 4 clinician C · 5 caregiver G
begin;

create extension if not exists pgtap with schema extensions;

select plan(37);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-f4a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.audit.' || n || '@jorapha.test'
from generate_series(1, 5) as n;
insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date)
select ('00000000-0000-4000-8000-f4c00000000' || n)::uuid, ('00000000-0000-4000-8000-f4a00000000' || n)::uuid,
  case n when 3 then 'Hidden' when 5 then 'Carer' else 'Audit' end,
  case n when 3 then 'Secretname' when 5 then 'Carername' else 'Person ' || n end, 'female', '1985-03-02'
from generate_series(1, 5) as n;
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-f4a000000001', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-f4a000000002', 'platform_support', null, '00000000-0000-4000-8000-f4a000000001');
insert into patient.patient (id, person_id, jorapha_id) values
  ('00000000-0000-4000-8000-f4d000000001', '00000000-0000-4000-8000-f4c000000003', private.new_jorapha_id());
select set_config('tap.jr', (select jorapha_id from patient.patient where id = '00000000-0000-4000-8000-f4d000000001'),
  true);

-- What C did with P's record (occurred_at is the server's time).
insert into audit.audit_event (actor_user_id, actor_role, action, entity_schema, entity_table, patient_id,
  purpose_of_use, outcome, reason) values
  ('00000000-0000-4000-8000-f4a000000004', 'clinician', 'read', 'clinical', 'encounter',
   '00000000-0000-4000-8000-f4d000000001', 'care', 'success', null),
  ('00000000-0000-4000-8000-f4a000000004', 'clinician', 'read', 'clinical', 'encounter',
   '00000000-0000-4000-8000-f4d000000001', 'care', 'denied', 'no care relationship'),
  ('00000000-0000-4000-8000-f4a000000004', 'clinician', 'break_glass', 'clinical', 'break_glass',
   '00000000-0000-4000-8000-f4d000000001', 'emergency', 'success', 'unconscious on arrival'),
  -- The patient acts on their own record, and a caregiver acts on their behalf.
  ('00000000-0000-4000-8000-f4a000000003', 'patient', 'read', 'patient', 'patient',
   '00000000-0000-4000-8000-f4d000000001', 'own_record', 'success', 'print');
insert into audit.audit_event (actor_user_id, actor_role, on_behalf_of_patient_id, action, entity_schema, entity_table,
  purpose_of_use) values
  ('00000000-0000-4000-8000-f4a000000005', 'caregiver', '00000000-0000-4000-8000-f4d000000001', 'read', 'patient',
   'patient', 'caregiver');

create function pg_temp.as_user(p_n integer, p_aal text default 'aal2') returns void language sql as $f$
  select set_config('request.jwt.claims', format(
    '{"sub":"00000000-0000-4000-8000-f4a00000000%s","role":"authenticated","aal":"%s"}', p_n, p_aal), true);
$f$;

select ok(not has_function_privilege('anon',
    'api.audit_review(timestamptz, timestamptz, text, text, text, text, timestamptz, uuid)', 'execute')
  and has_function_privilege('authenticated',
    'api.audit_review(timestamptz, timestamptz, text, text, text, text, timestamptz, uuid)', 'execute'),
  'anonymous visitors cannot call it');
select ok(exists (select 1 from pg_indexes where schemaname = 'audit' and indexname = 'audit_event_time_idx'),
  'the trail is indexed by time');

-- ── Who may read it ─────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(3);
set local role authenticated;
select throws_ok($$select api.audit_review()$$, '42501', 'NOT_ALLOWED', 'a patient cannot review the trail');
reset role;
select pg_temp.as_user(4);
set local role authenticated;
select throws_ok($$select api.audit_review()$$, '42501', 'NOT_ALLOWED', 'nor a clinician');
reset role;
select pg_temp.as_user(2);
set local role authenticated;
select throws_ok($$select api.audit_review()$$, '42501', 'NOT_ALLOWED', 'nor platform support');
reset role;
select pg_temp.as_user(1, 'aal1');
set local role authenticated;
select throws_ok($$select api.audit_review()$$, '42501', 'NOT_ALLOWED', 'a platform admin needs two-step sign-in');
reset role;

-- ── The platform admin ──────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(1);
set local role authenticated;
select is(jsonb_array_length(api.audit_review(p_patient_jorapha_id => current_setting('tap.jr')) -> 'events'), 5,
  'A finds what happened to one patient, also what was done on their behalf');
select is(api.audit_review(p_patient_jorapha_id => lower(current_setting('tap.jr'))) -> 'events' -> 0 ->> 'patient',
  current_setting('tap.jr'), 'the patient is shown by JoRapha ID');
select is(position('Secretname' in api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'))::text), 0,
  'never by name, also when the patient acted');
select is(position('Carername' in api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'))::text), 0,
  'and a caregiver who acted is shown by role only');
select ok((select bool_and((e ->> 'has_actor')::boolean and e ->> 'actor_name' is null)
  from jsonb_array_elements(api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'),
    p_actor_role => 'patient') -> 'events') as e), 'a patient who acted is a person, without a name');
select is(position('unconscious' in api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'))::text), 0,
  'typed reasons are not returned');
select ok((api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'), p_action => 'break_glass')
  -> 'events' -> 0 ->> 'reason_typed')::boolean, 'only the fact that one was typed');
select is(api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'), p_actor_role => 'patient')
  -> 'events' -> 0 ->> 'reason', 'print', 'fixed reasons written by the database are returned');
select is(api.audit_review(p_patient_jorapha_id => current_setting('tap.jr')) ->> 'patient_status', 'active',
  'the record''s status is returned');
select is(api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'), p_actor_role => 'clinician')
  -> 'events' -> 0 ->> 'actor_name', 'Person 4 Audit', 'the person who acted is named');
select is(jsonb_array_length(api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'),
  p_outcome => 'denied') -> 'events'), 1, 'refusals can be listed alone');
select is(jsonb_array_length(api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'),
  p_action => 'break_glass') -> 'events'), 1, 'and emergency accesses');
select is(jsonb_array_length(api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'),
  p_actor_role => 'chw') -> 'events'), 0, 'or one role');
select ok((api.audit_review() -> 'summary' ->> 'break_glass')::int >= 1
  and (api.audit_review() -> 'summary' ->> 'denied')::int >= 1, 'the summary counts them');
select is((api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'), p_outcome => 'denied')
  -> 'summary' ->> 'total')::int, 1, 'the summary follows the filters');
select ok(api.audit_review() -> 'summary' -> 'roles' ? 'clinician', 'and lists the roles seen');
select is(jsonb_array_length(api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'),
  p_before => now() - interval '1 second') -> 'events'), 0, 'older pages hold only older events');
select is(jsonb_array_length(api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'), p_before => now(),
  p_actor_role => 'clinician') -> 'events'), 3, 'a page start without an id includes the events of that instant');
select throws_ok($$select api.audit_review(now() - interval '40 days', now())$$, '22023', 'INVALID',
  'a review covers at most 31 days');
select throws_ok($$select api.audit_review(now(), now() - interval '1 day')$$, '22023', 'INVALID',
  'and a period that ends after it starts');
select throws_ok($$select api.audit_review(p_action => 'delete')$$, '22023', 'INVALID', 'with known actions');
select throws_ok($$select api.audit_review(p_actor_role => repeat('x', 51))$$, '22023', 'INVALID',
  'and a role of reasonable length');
select throws_ok($$select api.audit_review(p_patient_jorapha_id => 'JR-ZZZZ-ZZZZ-Z')$$, '22023', 'UNKNOWN_PATIENT',
  'an unknown JoRapha ID is said so');
reset role;

-- 55 more events: 50 per page, and the page says that there are more.
insert into audit.audit_event (actor_user_id, actor_role, action, entity_schema, entity_table, patient_id)
select '00000000-0000-4000-8000-f4a000000004', 'clinician', 'export', 'clinical', 'encounter',
  '00000000-0000-4000-8000-f4d000000001'
from generate_series(1, 55);
select pg_temp.as_user(1);
set local role authenticated;
select ok(jsonb_array_length(api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'),
  p_action => 'export') -> 'events') = 50
  and (api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'), p_action => 'export') ->> 'more')::boolean,
  '50 events per page, and more to come');
select is(jsonb_array_length(api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'), p_action => 'export',
  p_before => (api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'), p_action => 'export')
    -> 'events' -> 49 ->> 'occurred_at')::timestamptz,
  p_before_id => (api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'), p_action => 'export')
    -> 'events' -> 49 ->> 'id')::uuid) -> 'events'), 5,
  'the next page has the other 5, all of the same instant');
reset role;

-- ── Every review is audited ─────────────────────────────────────────────────────────────────────
select ok(exists (select 1 from audit.audit_event where actor_user_id = '00000000-0000-4000-8000-f4a000000001'
  and action = 'read' and entity_table = 'audit_event' and purpose_of_use = 'audit_review'), 'a review is recorded');
select ok(exists (select 1 from audit.audit_event where actor_user_id = '00000000-0000-4000-8000-f4a000000001'
  and entity_table = 'audit_event' and patient_id = '00000000-0000-4000-8000-f4d000000001'),
  'a review about one patient is recorded against that patient');
select pg_temp.as_user(3, 'aal1');
set local role authenticated;
select ok(exists (select 1 from api.my_access_history() as h where h.purpose = 'audit_review'),
  'and the patient sees it in their access history');
reset role;

-- A typed reason of one word is still hidden, and an emergency access never shows its reason.
insert into audit.audit_event (actor_user_id, actor_role, action, entity_schema, entity_table, patient_id, reason)
values ('00000000-0000-4000-8000-f4a000000004', 'clinician', 'amend', 'clinical', 'note',
   '00000000-0000-4000-8000-f4d000000001', 'overdose'),
  ('00000000-0000-4000-8000-f4a000000004', 'clinician', 'break_glass', 'clinical', 'break_glass',
   '00000000-0000-4000-8000-f4d000000001', 'expired');
select pg_temp.as_user(1);
set local role authenticated;
select is(position('overdose' in api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'),
  p_action => 'amend')::text), 0, 'a one-word typed reason is not returned');
select ok((select bool_and(e ->> 'reason' is null and (e ->> 'reason_typed')::boolean)
  from jsonb_array_elements(api.audit_review(p_patient_jorapha_id => current_setting('tap.jr'),
    p_action => 'break_glass') -> 'events') as e), 'nor the reason of an emergency access');
reset role;

-- A suspended platform admin is refused.
update identity.user_account set status = 'suspended' where id = '00000000-0000-4000-8000-f4a000000001';
select pg_temp.as_user(1);
set local role authenticated;
select throws_ok($$select api.audit_review()$$, '42501', 'NOT_ALLOWED', 'a suspended platform admin is refused');
reset role;

select * from finish();
rollback;
