-- pgTAP: 0056_app_version_policy. Anyone reads the minimum app version; only a platform admin with a second factor
-- sets it, with a valid version and a reason; the table itself stays closed.
--   users …d5a00000000N  1 ordinary user · 9 platform admin
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-d5a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.appversion.' || n || '@jorapha.test'
from unnest(array['1', '9']) as n;
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-d5a000000009', 'platform_admin', null, null);

-- ── Reading (allowed to everyone, version numbers only) ─────────────────────────────────────────
set local role anon;
select is(api.app_version_policy('chw') ->> 'minimum_version', '0.0.0', 'a visitor reads the CHW app minimum');
select is(api.app_version_policy('unknown'), null, 'an unknown app gives nothing');
select throws_ok($$select * from sync.app_version_policy$$, '42501', null, 'the table itself is closed to visitors');
reset role;

-- ── Denied ──────────────────────────────────────────────────────────────────────────────────────
select ok(not has_function_privilege('anon', 'api.set_app_minimum_version(text, text, text)', 'execute'),
  'a visitor cannot set a minimum');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d5a000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.set_app_minimum_version('chw', '1.2.0', 'Sync v3 needed')$$, '42501', null,
  'an ordinary user cannot set a minimum');
select throws_ok($$select api.app_version_policies()$$, '42501', null, 'nor list them for the admin page');
select throws_ok($$select * from sync.app_version_policy$$, '42501', null, 'nor read the table');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d5a000000009","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.set_app_minimum_version('chw', '1.2.0', 'Sync v3 needed')$$, '42501', null,
  'an admin without the second factor cannot');
reset role;

-- ── Allowed ─────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d5a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.set_app_minimum_version('chw', '1.2', 'Sync v3 needed')$$, '22023', null,
  'a version must be x.y.z');
select throws_ok($$select api.set_app_minimum_version('chw', '1.2.0', 'no')$$, '22023', null, 'a reason is required');
select throws_ok($$select api.set_app_minimum_version('desktop', '1.2.0', 'Sync v3 needed')$$, '22023', null,
  'only the two phone apps');
select lives_ok($$select api.set_app_minimum_version('chw', '1.2.0', 'Sync v3 needed')$$, 'the admin sets it');
select is(jsonb_array_length(api.app_version_policies()), 2, 'and lists both apps');
reset role;
set local role anon;
select is(api.app_version_policy('chw') ->> 'minimum_version', '1.2.0', 'phones now read the new minimum');
reset role;

select * from finish();
rollback;
