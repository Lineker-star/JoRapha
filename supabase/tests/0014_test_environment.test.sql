-- pgTAP: 0024_test_environment. One-time setup of a hosted test project, the production lock, and the test-only
-- tools of a platform administrator. SYNTHETIC data only.
--   users  …3a00000000NN  01 first administrator · 02 another account · 03 a tester to give a role
begin;

create extension if not exists pgtap with schema extensions;

select plan(26);

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-3a0000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.env.admin@jorapha.test', now()),
  ('00000000-0000-4000-8000-3a0000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.env.other@jorapha.test', now()),
  ('00000000-0000-4000-8000-3a0000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.env.tester@jorapha.test', now());

-- As on a fresh hosted project: nothing decided, and no administrator (seed.sql has one locally: expire it here).
update private.environment set kind = 'unset' where singleton;
update identity.membership set valid_to = now() where role = 'platform_admin' and valid_to is null;
update patient.registration_policy set registration_enabled = false, assisted_enrolment_enabled = false, adult_age = null,
  privacy_notice_version = null, synthetic = false where singleton;

-- ── Only the secret key can run the setup ───────────────────────────────────────────────────────

select ok(not has_function_privilege('authenticated', 'api.bootstrap_test_environment(text)', 'execute'),
  'a signed-in user cannot run the setup');
select ok(not has_function_privilege('anon', 'api.bootstrap_test_environment(text)', 'execute'), 'nor can a visitor');
select ok(has_function_privilege('service_role', 'api.bootstrap_test_environment(text)', 'execute'),
  'the secret key can');
select ok(not has_function_privilege('authenticated', 'api.lock_production_environment()', 'execute'),
  'nobody signed in can lock production');
set local role authenticated;
select throws_ok($$select 1 from private.environment$$, '42501', null, 'the environment marker is not readable');
reset role;

-- ── The setup ───────────────────────────────────────────────────────────────────────────────────

set local role service_role;
select set_config('request.headers', '{"host":"another-project.supabase.co"}', true);
select throws_ok($$select api.bootstrap_test_environment('tap.env.admin@jorapha.test')$$, '42501', 'NOT_A_TEST_PROJECT',
  'only the dev project can become a test environment');
select set_config('request.headers', '{"host":"rdozfdblandlqixixczr.supabase.co"}', true);
select throws_ok($$select api.bootstrap_test_environment('tap.env.admin@jorapha.test')$$, '42501', 'NOT_A_TEST_PROJECT',
  'nor the old dev project');
select set_config('request.headers', '{"host":"okniddsbpzjflpdgtyax.supabase.co"}', true);
select throws_ok($$select api.bootstrap_test_environment('nobody@jorapha.test')$$, '22023', 'ACCOUNT_NOT_FOUND',
  'the account must exist first');
select is(api.bootstrap_test_environment('TAP.ENV.ADMIN@jorapha.test') ->> 'environment', 'test',
  'the setup marks the database as a test environment');
select is(api.bootstrap_test_environment('tap.env.admin@jorapha.test') ->> 'platform_admin',
  '00000000-0000-4000-8000-3a0000000001', 'running it again changes nothing');
select throws_ok($$select api.bootstrap_test_environment('tap.env.other@jorapha.test')$$, '42501', 'ADMIN_EXISTS',
  'it never adds a second administrator');
reset role;
select is((select count(*)::int from identity.membership where user_account_id = '00000000-0000-4000-8000-3a0000000001'
  and role = 'platform_admin'), 1, 'one platform administrator, once');
select is(private.environment_kind(), 'test', 'the database is a test environment');

-- ── Test-only tools ─────────────────────────────────────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-3a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.set_test_registration(true)$$, '42501', null, 'the administrator needs MFA');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-3a0000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.set_test_registration(true)$$, '42501', null, 'another account cannot open registration');
select throws_ok($$select api.test_grant_role('tap.env.tester@jorapha.test', 'records_reviewer')$$, '42501', null,
  'nor grant roles');
select throws_ok($$select api.test_environment_status()$$, '42501', null, 'nor read the status');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-3a0000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.set_test_registration(true)$$, 'the administrator opens registration');
select is((select synthetic and registration_enabled and privacy_notice_version = 'SYNTHETIC-NOT-APPROVED-1'
  from patient.registration_policy), true, 'with visibly synthetic rules');
select lives_ok($$select api.test_grant_role('tap.env.tester@jorapha.test', 'records_reviewer')$$,
  'the administrator grants a test role by e-mail');
select throws_ok($$select api.test_grant_role('tap.env.tester@jorapha.test', 'records_reviewer')$$, '22023', 'ROLE_EXISTS',
  'not twice');
select throws_ok($$select api.test_grant_role('tap.env.admin@jorapha.test', 'records_reviewer')$$, '42501', null,
  'and never to themselves');
select lives_ok($$select api.set_test_registration(false)$$, 'and closes registration again');
reset role;

-- ── A production database refuses all of it ─────────────────────────────────────────────────────

update private.environment set kind = 'unset' where singleton;
set local role service_role;
select is(api.lock_production_environment(), 'production', 'the production project is locked');
select throws_ok($$select api.bootstrap_test_environment('tap.env.admin@jorapha.test')$$, '42501',
  'PRODUCTION_ENVIRONMENT', 'the setup is refused on production');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-3a0000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.set_test_registration(true)$$, '42501', 'NOT_A_TEST_ENVIRONMENT',
  'and so are the test tools');
reset role;

select * from finish();
rollback;
