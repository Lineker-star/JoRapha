-- pgTAP: 0044_support_incidents. Support requests (BR-009) and incidents (PRD-ID-014).
--   users …f2a00000000N  1 person P · 2 other person O · 3 support agent S · 4 platform admin A · 5 clinician C
begin;

create extension if not exists pgtap with schema extensions;

select plan(110);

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

-- Only the staff of this file: who is told is counted below (rolled back at the end).
update identity.membership set status = 'suspended'
where role in ('platform_admin', 'platform_support') and status = 'active'
  and user_account_id not in ('00000000-0000-4000-8000-f2a000000003', '00000000-0000-4000-8000-f2a000000004');

create function pg_temp.as_user(p_n integer, p_aal text default 'aal1') returns void language sql as $f$
  select set_config('request.jwt.claims', format(
    '{"sub":"00000000-0000-4000-8000-f2a00000000%s","role":"authenticated","aal":"%s"}', p_n, p_aal), true);
$f$;

-- ── Privileges and RLS ──────────────────────────────────────────────────────────────────────────
select ok((select bool_and(c.relrowsecurity and c.relforcerowsecurity) and count(*) = 4 from pg_class as c
  where c.relnamespace = 'support'::regnamespace and c.relkind = 'r'), 'the four tables have forced RLS');
select is((select count(*)::int from information_schema.role_table_grants
  where table_schema = 'support' and grantee in ('anon', 'authenticated', 'service_role')), 0, 'and no table grant to API roles');
select ok(not has_schema_privilege('authenticated', 'support', 'usage')
  and not has_schema_privilege('anon', 'support', 'usage'), 'nor the schema');
select ok((select bool_and(not has_function_privilege('anon', f, 'execute')
    and has_function_privilege('authenticated', f, 'execute')) from unnest(array[
  'api.open_support_request(uuid, uuid, text, text, text, timestamptz)', 'api.my_support_requests()',
  'api.support_thread(uuid)', 'api.reply_support_request(uuid, uuid, text, boolean, uuid, timestamptz)',
  'api.close_support_request(uuid)', 'api.support_queue(text)', 'api.take_support_request(uuid)',
  'api.open_incident(uuid, uuid, text, text, text, text, timestamptz, uuid)',
  'api.add_incident_entry(uuid, uuid, text, text, text, text)', 'api.incidents()', 'api.pass_support_request(uuid)',
  'api.hide_support_message(uuid, text)', 'api.hide_support_subject(uuid, text)', 'api.support_overview()']) as f),
  'anonymous visitors can call none of the functions');
select ok((select bool_and(not has_function_privilege('authenticated', f, 'execute')) from unnest(array[
  'private.support_staff(boolean)', 'private.notify_platform(text, text, uuid, boolean)', 'private.person_name(uuid)',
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
select throws_ok($$select api.take_support_request('00000000-0000-4000-8000-f2f000000001')$$, '42501', 'NOT_ALLOWED', 'nor take a request');
select throws_ok($$select api.pass_support_request('00000000-0000-4000-8000-f2f000000001')$$, '42501', 'NOT_ALLOWED', 'nor pass it on');
select throws_ok($$select api.hide_support_message('00000000-0000-4000-8000-f2f100000001', 'A reason')$$, '42501', 'NOT_ALLOWED', 'nor hide a message');
select throws_ok($$select api.support_overview()$$, '42501', 'NOT_ALLOWED', 'nor see the overview');
select throws_ok($$select api.open_incident('00000000-0000-4000-8000-f2f400000009', '00000000-0000-4000-8000-f2f500000009', 'other', 'low', 'Not staff', 'Some text', now())$$, '42501', 'NOT_ALLOWED', 'nor record an incident');
reset role;
select pg_temp.as_user(5, 'aal2');
set local role authenticated;
select throws_ok($$select api.support_queue()$$, '42501', 'NOT_ALLOWED', 'a clinician is not platform staff');
select throws_ok($$select api.add_incident_entry('00000000-0000-4000-8000-f2f500000009', '00000000-0000-4000-8000-f2f400000001', 'Some text', 'other', 'open', 'low')$$, '42501', 'NOT_ALLOWED', 'and does not follow incidents');
reset role;

-- ── The team ────────────────────────────────────────────────────────────────────────────────────
select is((select string_agg(right(recipient_user_id::text, 1), ',' order by recipient_user_id)
  from notification.outbox where entity_id = '00000000-0000-4000-8000-f2f100000001'
    and right(recipient_user_id::text, 12) like 'f2a00000000_'), '3,4', 'support and the admin are told of a request');
select is((select string_agg(right(recipient_user_id::text, 1), ',' order by recipient_user_id)
  from notification.outbox where entity_id = '00000000-0000-4000-8000-f2f100000002'
    and right(recipient_user_id::text, 12) like 'f2a00000000_'), '4', 'only the admin of a complaint');

select pg_temp.as_user(3, 'aal1');
set local role authenticated;
select throws_ok($$select api.support_queue()$$, '42501', 'NOT_ALLOWED', 'the queue needs two-step sign-in');
select is(api.support_thread('00000000-0000-4000-8000-f2f000000001') ->> 'error', 'not_allowed', 'and so does a request');
select throws_ok($$select api.reply_support_request('00000000-0000-4000-8000-f2f100000009', '00000000-0000-4000-8000-f2f000000001', 'Hello')$$, '42501', 'NOT_ALLOWED', 'an answer');
select throws_ok($$select api.take_support_request('00000000-0000-4000-8000-f2f000000001')$$, '42501', 'NOT_ALLOWED', 'taking it');
select throws_ok($$select api.close_support_request('00000000-0000-4000-8000-f2f000000001')$$, '42501', 'NOT_ALLOWED', 'closing it');
select throws_ok($$select api.open_incident('00000000-0000-4000-8000-f2f400000009', '00000000-0000-4000-8000-f2f500000009', 'other', 'low', 'No second step', 'Some text', now())$$, '42501', 'NOT_ALLOWED', 'and an incident');
reset role;

select pg_temp.as_user(3, 'aal2');
set local role authenticated;
select is((select string_agg(right(r ->> 'id', 1), ',') from jsonb_array_elements(api.support_queue() -> 'requests') as r
  where r ->> 'id' like '%f2f00000000_'), '1', 'S sees the request, not the complaint');
select is(api.support_thread('00000000-0000-4000-8000-f2f000000002') ->> 'error', 'not_allowed',
  'S cannot open a complaint');
select throws_ok($$select api.take_support_request('00000000-0000-4000-8000-f2f000000002')$$, '42501', 'NOT_ALLOWED',
  'nor take it');
select throws_ok($$select api.reply_support_request('00000000-0000-4000-8000-f2f100000009', '00000000-0000-4000-8000-f2f000000002', 'Hello')$$, '42501', 'NOT_ALLOWED', 'nor answer it');
select throws_ok($$select api.close_support_request('00000000-0000-4000-8000-f2f000000002')$$, '42501', 'NOT_ALLOWED', 'nor close it');
select throws_ok($$select api.close_support_request('00000000-0000-4000-8000-f2f000000001')$$, '22023', 'ANSWER_FIRST',
  'a request is not closed without an answer');
select is(api.take_support_request('00000000-0000-4000-8000-f2f000000001'), 'taken', 'S takes the request');
select is(api.reply_support_request('00000000-0000-4000-8000-f2f100000004', '00000000-0000-4000-8000-f2f000000001',
  'Looks like a blocked number', true), 'open', 'a staff note does not count as an answer');
reset role;
-- P adds something while S is writing: P keeps the place in the queue, and the answer does not hide the message.
select set_config('request.jwt.claims', '', true);
update support.request set waiting_since = now() - interval '2 hours' where id = '00000000-0000-4000-8000-f2f000000001';
select pg_temp.as_user(1, 'aal1');
set local role authenticated;
select is(api.reply_support_request('00000000-0000-4000-8000-f2f100000008', '00000000-0000-4000-8000-f2f000000001',
  'Still nothing.'), 'open', 'P adds a message');
reset role;
select is((select waiting_since from support.request where id = '00000000-0000-4000-8000-f2f000000001'),
  now() - interval '2 hours', 'and keeps the place in the queue');
select pg_temp.as_user(3, 'aal2');
set local role authenticated;
select is(api.reply_support_request('00000000-0000-4000-8000-f2f100000005', '00000000-0000-4000-8000-f2f000000001',
  'We are looking.', false, '00000000-0000-4000-8000-f2f100000001'), 'newer', 'an answer that has not seen it leaves the request open');
select is(api.support_queue() -> 'requests' -> 0 ->> 'id', '00000000-0000-4000-8000-f2f000000001', 'it is still to be answered');
select ok((api.support_queue() -> 'requests' -> 0 ->> 'unanswered')::int >= 1, 'and the unseen message is counted');
select is(api.reply_support_request('00000000-0000-4000-8000-f2f100000010', '00000000-0000-4000-8000-f2f000000001',
  'Please try again now.', false, '00000000-0000-4000-8000-f2f100000005'), 'waiting', 'S answers');
select is(api.reply_support_request('00000000-0000-4000-8000-f2f100000010', '00000000-0000-4000-8000-f2f000000001',
  'Please try again now.', false, '00000000-0000-4000-8000-f2f100000005'), 'waiting', 'a resend adds nothing');
select is(jsonb_array_length(api.support_thread('00000000-0000-4000-8000-f2f000000001') -> 'messages'), 5,
  'S sees the note and the four messages');
reset role;
select is((select count(*)::int from notification.outbox where template_code = 'support_answered'
  and recipient_user_id = '00000000-0000-4000-8000-f2a000000001'), 2,
  'P is told of each answer, on the same day too');
select ok(exists (select 1 from audit.audit_event where action = 'read' and entity_table = 'request'
  and entity_id = '00000000-0000-4000-8000-f2f000000001'
  and actor_user_id = '00000000-0000-4000-8000-f2a000000003' and outcome = 'success'), 'and the opening by S is audited');

select pg_temp.as_user(1);
set local role authenticated;
select is((select row(jsonb_array_length(t -> 'messages'), t::text like '%blocked number%', t::text like '%author_name%')::text
  from api.support_thread('00000000-0000-4000-8000-f2f000000001') as t), row(4, false, false)::text,
  'P sees neither the note nor a staff name');
select throws_ok($$select api.reply_support_request('00000000-0000-4000-8000-f2f100000006',
  '00000000-0000-4000-8000-f2f000000001', 'A note', true)$$, '42501', 'NOT_ALLOWED', 'P cannot write a staff note');
select is(api.close_support_request('00000000-0000-4000-8000-f2f000000001'), 'closed', 'P closes the request');
select is(api.reply_support_request('00000000-0000-4000-8000-f2f100000007', '00000000-0000-4000-8000-f2f000000001',
  'It happens again.'), 'open', 'and a new message opens it again');
reset role;
select is((select count(*)::int from notification.outbox where entity_id = '00000000-0000-4000-8000-f2f100000007'
  and right(recipient_user_id::text, 12) like 'f2a00000000_'), 2, 'the team is told again, on the same day too');
select throws_ok($$update support.message set body = 'changed'
  where id = '00000000-0000-4000-8000-f2f100000001'$$, null, null, 'a message cannot be changed');

-- Limits: five open requests for one person.
select pg_temp.as_user(1);
set local role authenticated;
select lives_ok($$select api.open_support_request(('00000000-0000-4000-8000-f2f20000000' || n)::uuid,
  ('00000000-0000-4000-8000-f2f30000000' || n)::uuid, 'other', 'Question ' || n, 'Text') from generate_series(1, 4) as n$$,
  'P opens four more');
select throws_ok($$select api.open_support_request('00000000-0000-4000-8000-f2f200000005',
  '00000000-0000-4000-8000-f2f300000005', 'other', 'One more', 'Text')$$, '22023', 'TOO_MANY', 'a sixth one is refused');
select lives_ok($$select api.open_support_request('00000000-0000-4000-8000-f2f200000006',
  '00000000-0000-4000-8000-f2f300000006', 'care', 'During my visit', 'Something went wrong')$$,
  'but never a problem with care');
select lives_ok($$select api.open_support_request(('00000000-0000-4000-8000-f2f20000001' || n)::uuid,
  ('00000000-0000-4000-8000-f2f30000001' || n)::uuid, 'complaint', 'Complaint ' || n, 'Text') from generate_series(1, 8) as n$$,
  'nor a complaint');
select throws_ok($$select api.open_support_request('00000000-0000-4000-8000-f2f200000019',
  '00000000-0000-4000-8000-f2f300000019', 'complaint', 'Eleventh', 'Text')$$, '22023', 'TOO_MANY',
  'ten complaints and care problems in a day are the limit');
reset role;
select pg_temp.as_user(2, 'aal1');
set local role authenticated;
select lives_ok($$select api.open_support_request('00000000-0000-4000-8000-f2f000000005', '00000000-0000-4000-8000-f2f100000051',
  'other', 'Many messages', 'Text')$$, 'O writes a request');
select lives_ok($$select api.reply_support_request(('00000000-0000-4000-8000-f2f6000000' || n)::uuid,
  '00000000-0000-4000-8000-f2f000000005', 'Message ' || n) from generate_series(10, 48) as n$$, 'and 39 more messages');
select throws_ok($$select api.reply_support_request('00000000-0000-4000-8000-f2f600000099', '00000000-0000-4000-8000-f2f000000005', 'One more')$$,
  '22023', 'TOO_MANY', 'forty messages in a day are the limit');
reset role;

-- A staff member is an ordinary person on their own request.
select pg_temp.as_user(3, 'aal2');
set local role authenticated;
select lives_ok($$select api.open_support_request('00000000-0000-4000-8000-f2f000000003',
  '00000000-0000-4000-8000-f2f100000031', 'account', 'My own account', 'Text')$$, 'S writes a request of their own');
select throws_ok($$select api.take_support_request('00000000-0000-4000-8000-f2f000000003')$$, '42501', 'NOT_ALLOWED', 'S cannot take it');
select ok(not exists (select 1 from jsonb_array_elements(api.support_queue() -> 'requests') as r
  where r ->> 'id' = '00000000-0000-4000-8000-f2f000000003'), 'nor see it in the queue');
reset role;
select pg_temp.as_user(4, 'aal2');
set local role authenticated;
select is(api.reply_support_request('00000000-0000-4000-8000-f2f100000032', '00000000-0000-4000-8000-f2f000000003',
  'Secret note', true), 'open', 'A leaves a note');
reset role;
select pg_temp.as_user(3, 'aal2');
set local role authenticated;
select is((select row(t ->> 'mine', t::text like '%Secret note%')::text
  from api.support_thread('00000000-0000-4000-8000-f2f000000003') as t), row('true', false)::text, 'that S does not see');

-- Passing to the admins, and hiding a message.
reset role;
select pg_temp.as_user(3, 'aal1');
set local role authenticated;
select throws_ok($$select api.pass_support_request('00000000-0000-4000-8000-f2f200000001')$$, '42501', 'NOT_ALLOWED',
  'passing on needs two-step sign-in');
reset role;
select pg_temp.as_user(4, 'aal1');
set local role authenticated;
select throws_ok($$select api.hide_support_message('00000000-0000-4000-8000-f2f100000001', 'A reason')$$, '42501', 'NOT_ALLOWED',
  'and so does hiding');
reset role;
select pg_temp.as_user(3, 'aal2');
set local role authenticated;
select is(api.pass_support_request('00000000-0000-4000-8000-f2f200000001'), 'passed', 'S passes a request to the admins');
select is(api.support_thread('00000000-0000-4000-8000-f2f200000001') ->> 'error', 'not_allowed', 'and no longer sees it');
select throws_ok($$select api.hide_support_message('00000000-0000-4000-8000-f2f100000001', 'A reason')$$, '42501', 'NOT_ALLOWED', 'S cannot hide a message');
select throws_ok($$select api.hide_support_subject('00000000-0000-4000-8000-f2f000000001', 'A reason')$$, '42501',
  'NOT_ALLOWED', 'nor a subject');
reset role;
select pg_temp.as_user(4, 'aal2');
set local role authenticated;
select ok((select bool_or(r ->> 'id' = '00000000-0000-4000-8000-f2f000000002')
    and bool_or(r ->> 'id' = '00000000-0000-4000-8000-f2f200000001')
  from jsonb_array_elements(api.support_queue() -> 'requests') as r), 'the admin sees the complaint and what was passed on');
select is(api.hide_support_message('00000000-0000-4000-8000-f2f100000001', 'Health information'), 'hidden', 'the admin hides a message');
select is(api.hide_support_subject('00000000-0000-4000-8000-f2f000000001', 'Health information'), 'hidden', 'and a subject');
select is(api.support_thread('00000000-0000-4000-8000-f2f000000001') -> 'request' ->> 'subject', null, 'which is no longer shown');
select is((select m ->> 'body' from jsonb_array_elements(
  api.support_thread('00000000-0000-4000-8000-f2f000000001') -> 'messages') as m
  where m ->> 'id' = '00000000-0000-4000-8000-f2f100000001'), null, 'its text is no longer shown');
select throws_ok($$select api.close_support_request('00000000-0000-4000-8000-f2f000000001')$$, '22023', 'ANSWER_FIRST',
  'the reopened request still needs an answer');
select is(api.reply_support_request('00000000-0000-4000-8000-f2f100000033', '00000000-0000-4000-8000-f2f000000001',
  'Solved now.', false, '00000000-0000-4000-8000-f2f100000007'), 'waiting', 'the admin answers');
select is(api.close_support_request('00000000-0000-4000-8000-f2f000000001'), 'closed', 'and closes it');
reset role;
select is((select body from support.message where id = '00000000-0000-4000-8000-f2f100000001'), 'The code never arrives.',
  'the original is kept');
select pg_temp.as_user(1, 'aal1');
set local role authenticated;
select is((select row(t -> 'request' ->> 'subject', m ->> 'body', m ->> 'hidden')::text
  from api.support_thread('00000000-0000-4000-8000-f2f000000001') as t, jsonb_array_elements(t -> 'messages') as m
  where m ->> 'id' = '00000000-0000-4000-8000-f2f100000001'), row(null::text, null::text, 'true')::text,
  'the person does not see the hidden texts either');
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
  '00000000-0000-4000-8000-f2f400000001', 'Closed by support', 'outage', 'resolved', 'low')$$, '42501', 'NOT_ALLOWED',
  'S cannot follow it up');
reset role;
select is((select count(*)::int from notification.outbox where template_code = 'incident_opened'
  and recipient_user_id = '00000000-0000-4000-8000-f2a000000004'), 1, 'the admin is told');
select pg_temp.as_user(3, 'aal2');
set local role authenticated;
select throws_ok($$select api.open_incident('00000000-0000-4000-8000-f2f400000001', '00000000-0000-4000-8000-f2f500000001',
  'outage', 'critical', 'Codes not sent', 'No code was sent since this morning.', now() - interval '1 hour',
  '00000000-0000-4000-8000-f2f000000001')$$, '23505', 'ID_EXISTS', 'a severity changed before a resend is not dropped in silence');
select is(api.open_incident('00000000-0000-4000-8000-f2f400000001', '00000000-0000-4000-8000-f2f500000001',
  'outage', 'high', 'Codes not sent', 'No code was sent since this morning.', now() - interval '1 hour',
  '00000000-0000-4000-8000-f2f000000001') ->> 'replayed', 'true', 'the same one is recognised');
reset role;
select pg_temp.as_user(4, 'aal1');
set local role authenticated;
select throws_ok($$select api.incidents()$$, '42501', 'NOT_ALLOWED', 'incidents need two-step sign-in');
reset role;
select pg_temp.as_user(4, 'aal2');
set local role authenticated;
select is(api.add_incident_entry('00000000-0000-4000-8000-f2f500000004', '00000000-0000-4000-8000-f2f400000001',
  'The provider was down.', 'security', 'investigating', 'critical'), '{"status":"investigating","told":0}'::jsonb,
  'the admin follows it up, and learns that there is no other admin to tell that it is critical');
select is(api.add_incident_entry('00000000-0000-4000-8000-f2f500000004', '00000000-0000-4000-8000-f2f400000001',
  'The provider was down.', 'security', 'investigating', 'critical') ->> 'replayed', 'true', 'a resend adds nothing');
select is((api.support_overview() ->> 'serious_incidents')::int >= 1, true, 'the home page counts it');
select is(api.add_incident_entry('00000000-0000-4000-8000-f2f500000005', '00000000-0000-4000-8000-f2f400000001',
  'Codes are sent again.', 'outage', 'resolved', 'critical') ->> 'status', 'resolved', 'and resolves it');
select throws_ok($$select api.add_incident_entry('00000000-0000-4000-8000-f2f500000006',
  '00000000-0000-4000-8000-f2f400000001', 'Back to open', 'outage', 'open', 'low')$$, '22023', 'INVALID',
  'it never goes back to not started');
select is((select jsonb_array_length(i -> 'entries') from jsonb_array_elements(api.incidents() -> 'incidents') as i
  where i ->> 'id' = '00000000-0000-4000-8000-f2f400000001'), 3, 'with its whole history');
select lives_ok($$select api.open_incident('00000000-0000-4000-8000-f2f400000003', '00000000-0000-4000-8000-f2f500000031',
  'privacy', 'low', 'Seen by the admin', 'Some text', now())$$, 'the admin records another one');
select ok(api.support_thread('00000000-0000-4000-8000-f2f000000002') ? 'messages', 'the admin opens the complaint');
reset role;
-- Without any admin a request stays with support, and the person learns that nobody can read a complaint.
select pg_temp.as_user(4, 'aal2');
set local role authenticated;
select is(api.open_support_request('00000000-0000-4000-8000-f2f000000004', '00000000-0000-4000-8000-f2f100000041',
  'complaint', 'From the only admin', 'Text') ->> 'told', '0', 'a complaint that nobody else can read says so');
select throws_ok($$select api.hide_support_message('00000000-0000-4000-8000-f2f100000041', 'A reason')$$, '42501', 'NOT_ALLOWED',
  'an admin hides nothing in a request of their own');
reset role;

-- A second admin: raised or opened again, the others are told.
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-f2a000000002', 'platform_admin', null, '00000000-0000-4000-8000-f2a000000004');
select pg_temp.as_user(4, 'aal2');
set local role authenticated;
select is(api.add_incident_entry('00000000-0000-4000-8000-f2f500000032', '00000000-0000-4000-8000-f2f400000003',
  'More people are affected.', 'privacy', 'investigating', 'high') ->> 'told', '1', 'told when it becomes high');
select is(api.add_incident_entry('00000000-0000-4000-8000-f2f500000033', '00000000-0000-4000-8000-f2f400000001',
  'It started again.', 'outage', 'investigating', 'critical') ->> 'told', '1', 'and when it is opened again');
reset role;
select pg_temp.as_user(3, 'aal2');
set local role authenticated;
select is((select string_agg(right(i ->> 'id', 1), ',') from jsonb_array_elements(api.incidents() -> 'incidents') as i), '1',
  'support sees only the incidents it recorded');
reset role;
select set_config('request.jwt.claims', '', true);
update identity.user_account set status = 'suspended' where id = '00000000-0000-4000-8000-f2a000000001';
update identity.membership set status = 'suspended' where role = 'platform_admin' and status = 'active';
select pg_temp.as_user(3, 'aal2');
set local role authenticated;
select throws_ok($$select api.pass_support_request('00000000-0000-4000-8000-f2f200000002')$$, '22023', 'NO_ADMIN',
  'a request is not passed on when no admin can receive it');
select ok(api.support_thread('00000000-0000-4000-8000-f2f200000002') ? 'messages', 'and stays with support');
reset role;
select pg_temp.as_user(1, 'aal1');
set local role authenticated;
select throws_ok($$select api.my_support_requests()$$, '42501', 'NOT_ALLOWED', 'a suspended account cannot use it');
reset role;
select throws_ok($$update support.incident_entry set body = 'Nothing happened'
  where id = '00000000-0000-4000-8000-f2f500000001'$$, null, null, 'an incident entry cannot be changed');

select * from finish();
rollback;
