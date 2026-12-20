-- pgTAP: 0058. Revoking a device ends every sign-in of its owner; a token whose session ended cannot register a device;
-- a signed-out phone learns that it was revoked only with its own secret.
--   users …e5a00000000N  1 owner · 2 other user · 9 platform admin
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-e5a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.revoke.' || n || '@jorapha.test'
from unnest(array['1', '2', '9']) as n;
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-e5a000000009', 'platform_admin', null, null);
insert into identity.device_registration (id, user_account_id, app, platform) values
  ('00000000-0000-4000-8000-e5d000000001', '00000000-0000-4000-8000-e5a000000001', 'chw', 'android'),
  ('00000000-0000-4000-8000-e5d000000002', '00000000-0000-4000-8000-e5a000000001', 'chw', 'android'),
  ('00000000-0000-4000-8000-e5d000000003', '00000000-0000-4000-8000-e5a000000002', 'patient', 'android');
insert into auth.sessions (id, user_id) values
  ('00000000-0000-4000-8000-e5e000000001', '00000000-0000-4000-8000-e5a000000001'),
  ('00000000-0000-4000-8000-e5e000000002', '00000000-0000-4000-8000-e5a000000001'),
  ('00000000-0000-4000-8000-e5e000000003', '00000000-0000-4000-8000-e5a000000002'),
  ('00000000-0000-4000-8000-e5e000000009', '00000000-0000-4000-8000-e5a000000009');
insert into auth.refresh_tokens (instance_id, token, user_id, revoked, session_id) values
  ('00000000-0000-0000-0000-000000000000', 'tap-revoke-token-1', '00000000-0000-4000-8000-e5a000000001', false,
   '00000000-0000-4000-8000-e5e000000001');

-- ── The owner's phone records the hash of its secret (sha256 of 'tap-secret-0123456789-0123456789-01') ───────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e5a000000001","role":"authenticated","aal":"aal1","session_id":"00000000-0000-4000-8000-e5e000000001"}', true);
set local role authenticated;
select lives_ok(format($$select api.set_device_check('00000000-0000-4000-8000-e5d000000001', %L)$$,
  encode(extensions.digest('tap-secret-0123456789-0123456789-01', 'sha256'), 'hex')), 'the owner records the check of a phone');
select lives_ok(format($$select api.set_device_check('00000000-0000-4000-8000-e5d000000001', %L)$$,
  encode(extensions.digest('tap-secret-0123456789-0123456789-01', 'sha256'), 'hex')), 'the same check again is a harmless retry');
select throws_ok(format($$select api.set_device_check('00000000-0000-4000-8000-e5d000000001', %L)$$,
  encode(extensions.digest('another-secret-0123456789-0123456789', 'sha256'), 'hex')), '22023', 'CHECK_ALREADY_SET',
  'a different check cannot replace it');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e5a000000002","role":"authenticated","aal":"aal1","session_id":"00000000-0000-4000-8000-e5e000000003"}', true);
set local role authenticated;
select throws_ok($$select api.set_device_check('00000000-0000-4000-8000-e5d000000002', repeat('a', 64))$$, '42501', null,
  'nobody sets the check of another person''s phone');
-- ── Denied revocation ends nothing ───────────────────────────────────────────────────────────────────────────────
select throws_ok($$select api.revoke_device('00000000-0000-4000-8000-e5d000000001', 'not mine')$$, '42501', null,
  'another user cannot revoke the device');
reset role;
select is((select count(*)::int from auth.sessions where user_id = '00000000-0000-4000-8000-e5a000000001'), 2,
  'a refused revocation ends no session');

-- ── A signed-out phone asks with its secret ──────────────────────────────────────────────────────────────────────
-- Device 3 gets the hash of a secret that is too short: it matches, so only the length rule can refuse it.
update identity.device_registration set check_hash = encode(extensions.digest('short-secret', 'sha256'), 'hex')
  where id = '00000000-0000-4000-8000-e5d000000003';
set local role anon;
select is(api.device_status('00000000-0000-4000-8000-e5d000000001', 'tap-secret-0123456789-0123456789-01'), 'active',
  'with its secret, a phone learns it is still active, even without a session');
select is(api.device_status('00000000-0000-4000-8000-e5d000000001', 'wrong-secret-0123456789-0123456789'), 'unknown',
  'a wrong secret learns nothing');
select is(api.device_status('00000000-0000-4000-8000-e5d000000002', 'tap-secret-0123456789-0123456789-01'), 'unknown',
  'a phone without a recorded check learns nothing');
select is(api.device_status('00000000-0000-4000-8000-e5d000000003', 'short-secret'), 'unknown',
  'a secret shorter than 32 characters learns nothing');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e5a000000002","role":"authenticated","aal":"aal1","session_id":"00000000-0000-4000-8000-e5e000000003"}', true);
set local role authenticated;
select is(api.device_status('00000000-0000-4000-8000-e5d000000001', 'wrong-secret-0123456789-0123456789'), 'unknown',
  'a signed-in user asking about another person''s phone with a wrong secret learns nothing');
reset role;

-- ── The owner revokes a lost phone ───────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e5a000000001","role":"authenticated","aal":"aal1","session_id":"00000000-0000-4000-8000-e5e000000001"}', true);
set local role authenticated;
select lives_ok($$select api.revoke_device('00000000-0000-4000-8000-e5d000000001', 'lost phone')$$,
  'the owner revokes a lost phone');
-- The token in hand still carries the ended session: it cannot register a fresh device.
select throws_ok($$select api.register_device('00000000-0000-4000-8000-e5d000000004', 'chw', 'android')$$, '42501', null,
  'a token whose session ended cannot register a new device');
reset role;
select is((select count(*)::int from auth.sessions where user_id = '00000000-0000-4000-8000-e5a000000001'), 0,
  'every session of the owner has ended');
select is((select count(*)::int from auth.refresh_tokens where session_id = '00000000-0000-4000-8000-e5e000000001'), 0,
  'their refresh tokens are gone with them');
select is((select count(*)::int from auth.sessions where user_id = '00000000-0000-4000-8000-e5a000000002'), 1,
  'another user''s session is untouched');
select is((select trust_status from identity.device_registration where id = '00000000-0000-4000-8000-e5d000000002'), 'active',
  'the owner''s other device stays registered (it signs in again)');
set local role anon;
select is(api.device_status('00000000-0000-4000-8000-e5d000000001', 'tap-secret-0123456789-0123456789-01'), 'revoked',
  'the stolen phone, signed out, learns that it was revoked and wipes itself');
reset role;

-- ── A platform admin (second factor) revokes someone else's phone: the owner's sign-ins end, not the admin's ─────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e5a000000009","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-e5e000000009"}', true);
set local role authenticated;
select lives_ok($$select api.revoke_device('00000000-0000-4000-8000-e5d000000003', 'reported stolen')$$,
  'a platform admin revokes another person''s phone');
reset role;
select ok((select count(*)::int from auth.sessions where user_id = '00000000-0000-4000-8000-e5a000000002') = 0
  and (select count(*)::int from auth.sessions where user_id = '00000000-0000-4000-8000-e5a000000009') = 1,
  'the owner''s sign-ins end; the admin''s does not');

select * from finish();
rollback;
