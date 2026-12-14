-- pgTAP: 0044_support_incidents. Support requests (BR-009) and incidents (PRD-ID-014).
--   users …f2a00000000N  1 person P · 2 other person O · 3 support agent S · 4 platform admin A · 5 clinician C
begin;

create extension if not exists pgtap with schema extensions;

select plan(52);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-f2a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.support.' || n || '@jorapha.test'
from generate_series(1, 5) as n;
insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date)
select ('00000000-0000-4000-8000-f2c00000000' || n)::uuid, ('00000000-0000-4000-8000-f2a00000000' || n)::uuid,
  'Support', 'Person ' || n, 'female', '1985-03-02'
from generate_series(1, 5) as n;
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-f2b000000001', 'health_centre', 'TAP Support Centre', 'verified',
   '00000000-0000-4000-8000-f2a000000004', now(), 'active');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-f2a000000004', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-f2a000000003', 'platform_support', null, '00000000-0000-4000-8000-f2a000000004'),
  ('00000000-0000-4000-8000-f2a000000005', 'clinician', '00000000-0000-4000-8000-f2b000000001',
   '00000000-0000-4000-8000-f2a000000004');

create function pg_temp.as_user(p_n integer, p_aal text default 'aal1') returns void language sql as $f$
  select set_config('request.jwt.claims', format(
    '{"sub":"00000000-0000-4000-8000-f2a00000000%s","role":"authenticated","aal":"%s"}', p_n, p_aal), true);
$f$;

-- ── Privileges and RLS ──────────────────────────────────────────────────────────────────────────
select ok((select bool_and(c.relrowsecurity and c.relforcerowsecurity) and count(*) = 4 from pg_class as c
  where c.relnamespace = 'support'::regnamespace and c.relkind = 'r'), 'the four tables have forced RLS');
select is((select count(*)::int from information_schema.role_table_grants
  where table_schema = 'support' and grantee in ('anon', 'authenticated')), 0, 'and no table grant to API roles');
select ok(not has_schema_privilege('authenticated', 'support', 'usage')
  and not has_schema_privilege('anon', 'support', 'usage'), 'nor the schema');
select ok((select bool_and(not has_function_privilege('anon', f, 'execute')
    and has_function_privilege('authenticated', f, 'execute')) from unnest(array[
  'api.open_support_request(uuid, uuid, text, text, text, timestamptz)', 'api.my_support_requests()',
  'api.support_thread(uuid)', 'api.reply_support_request(uuid, uuid, text, boolean, timestamptz)',
  'api.close_support_request(uuid)', 'api.support_queue(text)', 'api.take_support_request(uuid)',
  'api.open_incident(uuid, uuid, text, text, text, text, timestamptz, uuid)',
  'api.add_incident_entry(uuid, uuid, text, text, text)', 'api.incidents()']) as f),
  'anonymous visitors can call none of the functions');
select ok((select bool_and(not has_function_privilege('authenticated', f, 'execute')) from unnest(array[
  'private.support_staff(text)', 'private.notify_platform(text, text, uuid, boolean)', 'private.person_name(uuid)',
  'private.support_request_json(support.request, boolean)']) as f), 'nor signed-in users the internal ones');

-- ── The person ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(1);
set local role authenticated;
select ok(api.open_support_request('00000000-0000-4000-8000-f2f000000001', '00000000-0000-4000-8000-f2f100000001',
  'technical', 'Cannot sign in', 'The code never arrives.') ->> 'number' is not null, 'P writes to the team');
select is(api.open_support_request('00000000-0000-4000-8000-f2f000000001', '00000000-0000-4000-8000-f2f100000001',
  'technical', 'Cannot sign in', 'The code never arrives.') ->> 'replayed', 'true', 'a resend opens nothing new (OFF-004)');
select throws_ok($$select api.open_support_request('00000000-0000-4000-8000-f2f000000001',
  '00000000-0000-4000-8000-f2f100000001', 'technical', 'Cannot sign in', 'Other text')$$, '23505', 'ID_EXISTS',
  'the same id with other content is refused');
select throws_ok($$select api.open_support_request('00000000-0000-4000-8000-f2f000000009',
  '00000000-0000-4000-8000-f2f100000009', 'diagnosis', 'Cannot sign in', 'Text')$$, '22023', 'INVALID',
  'an unknown category is refused');
select ok(api.open_support_request('00000000-0000-4000-8000-f2f000000002', '00000000-0000-4000-8000-f2f100000002',
  'complaint', 'About support', 'Nobody answered me.') ->> 'number' is not null, 'P sends a complaint');
select is(jsonb_array_length(api.my_support_requests()), 2, 'P sees both requests');
select ok(not (api.my_support_requests() -> 0 ? 'assigned_name'), 'without who looks after them');
reset role;

select pg_temp.as_user(2);
set local role authenticated;
select is(jsonb_array_length(api.my_support_requests()), 0, 'another person sees none');
select is(api.support_thread('00000000-0000-4000-8000-f2f000000001') ->> 'error', 'not_allowed', 'cannot open it');
select throws_ok($$select api.reply_support_request('00000000-0000-4000-8000-f2f100000003',
  '00000000-0000-4000-8000-f2f000000001', 'Hello')$$, '42501', 'NOT_ALLOWED', 'nor write in it');
select throws_ok($$select api.close_support_request('00000000-0000-4000-8000-f2f000000001')$$, '42501', 'NOT_ALLOWED',
  'nor close it');
select throws_ok($$select api.support_queue()$$, '42501', 'NOT_ALLOWED', 'nor see the queue');
select throws_ok($$select api.incidents()$$, '42501', 'NOT_ALLOWED', 'nor the incidents');
reset role;
select pg_temp.as_user(5, 'aal2');
set local role authenticated;
select throws_ok($$select api.support_queue()$$, '42501', 'NOT_ALLOWED', 'a clinician is not platform staff');
reset role;

-- ── The team ────────────────────────────────────────────────────────────────────────────────────
select is((select string_agg(right(recipient_user_id::text, 1), ',' order by recipient_user_id)
  from notification.outbox where entity_id = '00000000-0000-4000-8000-f2f000000001'
    and right(recipient_user_id::text, 12) like 'f2a00000000_'), '3,4', 'support and the admin are told of a request');
select is((select string_agg(right(recipient_user_id::text, 1), ',' order by recipient_user_id)
  from notification.outbox where entity_id = '00000000-0000-4000-8000-f2f000000002'
    and right(recipient_user_id::text, 12) like 'f2a00000000_'), '4', 'only the admin of a complaint');

select pg_temp.as_user(3, 'aal1');
set local role authenticated;
select throws_ok($$select api.support_queue()$$, '42501', 'NOT_ALLOWED', 'the queue needs two-step sign-in');
select is(api.support_thread('00000000-0000-4000-8000-f2f000000001') ->> 'error', 'not_allowed', 'and so does a request');
reset role;

select pg_temp.as_user(3, 'aal2');
set local role authenticated;
select is((select string_agg(right(r ->> 'id', 1), ',') from jsonb_array_elements(api.support_queue() -> 'requests') as r
  where r ->> 'id' like '%f2f00000000_'), '1', 'S sees the request, not the complaint');
select is(api.support_thread('00000000-0000-4000-8000-f2f000000002') ->> 'error', 'not_allowed',
  'S cannot open a complaint');
select throws_ok($$select api.take_support_request('00000000-0000-4000-8000-f2f000000002')$$, '42501', 'NOT_ALLOWED',
  'nor take it');
select throws_ok($$select api.close_support_request('00000000-0000-4000-8000-f2f000000001')$$, '22023', 'ANSWER_FIRST',
  'a request is not closed without an answer');
select is(api.take_support_request('00000000-0000-4000-8000-f2f000000001'), 'taken', 'S takes the request');
select is(api.reply_support_request('00000000-0000-4000-8000-f2f100000004', '00000000-0000-4000-8000-f2f000000001',
  'Looks like a blocked number', true), 'open', 'a staff note does not count as an answer');
select is(api.reply_support_request('00000000-0000-4000-8000-f2f100000005', '00000000-0000-4000-8000-f2f000000001',
  'Please try again now.'), 'waiting', 'S answers');
select is(api.reply_support_request('00000000-0000-4000-8000-f2f100000005', '00000000-0000-4000-8000-f2f000000001',
  'Please try again now.'), 'waiting', 'a resend adds nothing');
select is(jsonb_array_length(api.support_thread('00000000-0000-4000-8000-f2f000000001') -> 'messages'), 3,
  'S sees the note and both messages');
reset role;
select is((select count(*)::int from notification.outbox where template_code = 'support_answered'
  and recipient_user_id = '00000000-0000-4000-8000-f2a000000001'), 1, 'P is told of the answer');
select ok(exists (select 1 from audit.audit_event where action = 'read' and entity_table = 'request'
  and entity_id = '00000000-0000-4000-8000-f2f000000001'
  and actor_user_id = '00000000-0000-4000-8000-f2a000000003' and outcome = 'success'), 'and the opening by S is audited');

select pg_temp.as_user(1);
set local role authenticated;
select is((select row(jsonb_array_length(t -> 'messages'), t::text like '%blocked number%', t::text like '%author_name%')::text
  from api.support_thread('00000000-0000-4000-8000-f2f000000001') as t), row(2, false, false)::text,
  'P sees neither the note nor a staff name');
select throws_ok($$select api.reply_support_request('00000000-0000-4000-8000-f2f100000006',
  '00000000-0000-4000-8000-f2f000000001', 'A note', true)$$, '42501', 'NOT_ALLOWED', 'P cannot write a staff note');
select is(api.close_support_request('00000000-0000-4000-8000-f2f000000001'), 'closed', 'P closes the request');
select is(api.reply_support_request('00000000-0000-4000-8000-f2f100000007', '00000000-0000-4000-8000-f2f000000001',
  'It happens again.'), 'open', 'and a new message opens it again');
reset role;
select throws_ok($$update support.message set body = 'changed'
  where id = '00000000-0000-4000-8000-f2f100000001'$$, null, null, 'a message cannot be changed');

-- Limits: five open requests for one person.
select pg_temp.as_user(1);
set local role authenticated;
select lives_ok($$select api.open_support_request(('00000000-0000-4000-8000-f2f20000000' || n)::uuid,
  ('00000000-0000-4000-8000-f2f30000000' || n)::uuid, 'other', 'Question ' || n, 'Text') from generate_series(1, 3) as n$$,
  'P opens three more');
select throws_ok($$select api.open_support_request('00000000-0000-4000-8000-f2f200000004',
  '00000000-0000-4000-8000-f2f300000004', 'other', 'One more', 'Text')$$, '22023', 'TOO_MANY', 'a sixth one is refused');
reset role;

-- ── Incidents ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(3, 'aal2');
set local role authenticated;
select ok(api.open_incident('00000000-0000-4000-8000-f2f400000001', '00000000-0000-4000-8000-f2f500000001', 'outage',
  'high', 'Codes not sent', 'No code was sent since this morning.', now() - interval '1 hour',
  '00000000-0000-4000-8000-f2f000000001') ->> 'number' is not null, 'S records an incident');
select throws_ok($$select api.open_incident('00000000-0000-4000-8000-f2f400000002', '00000000-0000-4000-8000-f2f500000002',
  'other', 'low', 'From a complaint', 'Nobody answered.', now() - interval '1 hour',
  '00000000-0000-4000-8000-f2f000000002')$$, '42501', 'NOT_ALLOWED', 'but not from a complaint');
select throws_ok($$select api.add_incident_entry('00000000-0000-4000-8000-f2f500000003',
  '00000000-0000-4000-8000-f2f400000001', 'Closed by support', 'resolved', 'low')$$, '42501', 'NOT_ALLOWED',
  'S cannot follow it up');
reset role;
select is((select count(*)::int from notification.outbox where template_code = 'incident_opened'
  and recipient_user_id = '00000000-0000-4000-8000-f2a000000004'), 1, 'the admin is told');
select pg_temp.as_user(4, 'aal1');
set local role authenticated;
select throws_ok($$select api.incidents()$$, '42501', 'NOT_ALLOWED', 'incidents need two-step sign-in');
reset role;
select pg_temp.as_user(4, 'aal2');
set local role authenticated;
select is(api.add_incident_entry('00000000-0000-4000-8000-f2f500000004', '00000000-0000-4000-8000-f2f400000001',
  'The provider was down.', 'investigating', 'critical'), 'investigating', 'the admin follows it up');
select is(api.add_incident_entry('00000000-0000-4000-8000-f2f500000005', '00000000-0000-4000-8000-f2f400000001',
  'Codes are sent again.', 'resolved', 'critical'), 'resolved', 'and resolves it');
select throws_ok($$select api.add_incident_entry('00000000-0000-4000-8000-f2f500000006',
  '00000000-0000-4000-8000-f2f400000001', 'Back to open', 'open', 'low')$$, '22023', 'INVALID',
  'it never goes back to not started');
select is((select jsonb_array_length(i -> 'entries') from jsonb_array_elements(api.incidents()) as i
  where i ->> 'id' = '00000000-0000-4000-8000-f2f400000001'), 3, 'with its whole history');
select ok(api.support_thread('00000000-0000-4000-8000-f2f000000002') ? 'messages', 'the admin opens the complaint');
reset role;
select throws_ok($$update support.incident_entry set body = 'Nothing happened'
  where id = '00000000-0000-4000-8000-f2f500000001'$$, null, null, 'an incident entry cannot be changed');

select * from finish();
rollback;
