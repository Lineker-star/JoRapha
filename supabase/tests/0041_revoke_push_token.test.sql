-- pgTAP: 0052_revoke_push_token. Only the person's own token ends; repeating is harmless; it can be turned on again.
--   users …d4a00000000N  1 and 2, each with a phone …d4d00000000N
begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-d4a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.revoke.' || n || '@jorapha.test'
from unnest(array['1', '2']) as n;
insert into identity.device_registration (id, user_account_id, app, platform)
select ('00000000-0000-4000-8000-d4d00000000' || n)::uuid, ('00000000-0000-4000-8000-d4a00000000' || n)::uuid,
  'patient', 'android'
from unnest(array['1', '2']) as n;
create function pg_temp.active(p_user text) returns integer language sql as $f$
  select count(*)::int from notification.push_token as t
  where t.user_account_id = ('00000000-0000-4000-8000-d4a00000000' || p_user)::uuid and t.status = 'active' $f$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d4a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select api.register_push_token('00000000-0000-4000-8000-d4d000000001',
  'ExponentPushToken[revoke0000000001]')$$, 'person 1 turns notices on');
reset role;

-- ── Denied ──────────────────────────────────────────────────────────────────────────────────────
select ok(not has_function_privilege('anon', 'api.revoke_push_token(uuid)', 'execute'), 'a visitor cannot call it');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select api.revoke_push_token('00000000-0000-4000-8000-d4d000000001')$$, '42501', 'NOT_ALLOWED',
  'nor a session without a person');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d4a000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.revoke_push_token('00000000-0000-4000-8000-d4d000000001')$$,
  'for another person''s phone nothing is said');
reset role;
select is(pg_temp.active('1'), 1, 'and nothing happens: person 1 still has their token');

-- ── Allowed ─────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d4a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select api.revoke_push_token('00000000-0000-4000-8000-d4d000000001')$$, 'person 1 turns notices off');
reset role;
select is(pg_temp.active('1'), 0, 'the server forgets the token');
set local role authenticated;
select lives_ok($$select api.revoke_push_token('00000000-0000-4000-8000-d4d000000001')$$, 'a retry is harmless');
select lives_ok($$select api.register_push_token('00000000-0000-4000-8000-d4d000000001',
  'ExponentPushToken[revoke0000000001]')$$, 'and the same phone can be turned on again');
reset role;
select is(pg_temp.active('1'), 1, 'with one active token');

-- ── Stopping notices is always allowed ──────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '', true);
update identity.user_account set status = 'suspended', suspended_reason = 'test'
where id = '00000000-0000-4000-8000-d4a000000001';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d4a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select api.revoke_push_token('00000000-0000-4000-8000-d4d000000001')$$,
  'a suspended account can still turn notices off');
reset role;
select is(pg_temp.active('1'), 0, 'and the server forgets the token');

select * from finish();
rollback;
