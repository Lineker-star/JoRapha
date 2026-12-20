begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

-- Two users, each signed in with a session and a refresh token; the first owns two devices.
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-e5a000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.revoke.owner@jorapha.test'),
  ('00000000-0000-4000-8000-e5a000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.revoke.other@jorapha.test');
insert into identity.device_registration (id, user_account_id, app, platform) values
  ('00000000-0000-4000-8000-e5d000000001', '00000000-0000-4000-8000-e5a000000001', 'chw', 'android'),
  ('00000000-0000-4000-8000-e5d000000002', '00000000-0000-4000-8000-e5a000000001', 'chw', 'android'),
  ('00000000-0000-4000-8000-e5d000000003', '00000000-0000-4000-8000-e5a000000002', 'chw', 'android');
insert into auth.sessions (id, user_id) values
  ('00000000-0000-4000-8000-e5e000000001', '00000000-0000-4000-8000-e5a000000001'),
  ('00000000-0000-4000-8000-e5e000000002', '00000000-0000-4000-8000-e5a000000001'),
  ('00000000-0000-4000-8000-e5e000000003', '00000000-0000-4000-8000-e5a000000002');
insert into auth.refresh_tokens (instance_id, token, user_id, revoked, session_id) values
  ('00000000-0000-0000-0000-000000000000', 'tap-revoke-token-1', '00000000-0000-4000-8000-e5a000000001', false,
   '00000000-0000-4000-8000-e5e000000001');

-- Another user cannot revoke the owner's device, and nothing of the owner's sign-in ends.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e5a000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.revoke_device('00000000-0000-4000-8000-e5d000000001', 'not mine')$$, '42501', null,
  'another user cannot revoke the device');
reset role;
select is((select count(*)::int from auth.sessions where user_id = '00000000-0000-4000-8000-e5a000000001'), 2,
  'a refused revocation ends no session');

-- The owner revokes a lost phone: every sign-in of the owner ends, and nobody else's.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e5a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select api.revoke_device('00000000-0000-4000-8000-e5d000000001', 'lost phone')$$,
  'the owner revokes a lost phone');
reset role;
select is((select count(*)::int from auth.sessions where user_id = '00000000-0000-4000-8000-e5a000000001'), 0,
  'every session of the owner has ended');
select is((select count(*)::int from auth.refresh_tokens where session_id = '00000000-0000-4000-8000-e5e000000001'), 0,
  'the refresh tokens of those sessions are gone with them');
select is((select count(*)::int from auth.sessions where user_id = '00000000-0000-4000-8000-e5a000000002'), 1,
  'another user''s session is untouched');
select is((select trust_status from identity.device_registration where id = '00000000-0000-4000-8000-e5d000000002'), 'active',
  'the owner''s other device stays registered (it must sign in again)');

select * from finish();
rollback;
