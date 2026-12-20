-- pgTAP: facility directory (migration 0022, Step 2.4).
-- Run with: pnpm supabase test db   (needs the local stack: pnpm supabase start)
begin;

create extension if not exists pgtap with schema extensions;

select plan(217);

-- Fixtures sit in the Gulf of Guinea (0.00, 0.00), far from the seeded towns.
select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-a00000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.dir.1@jorapha.test');
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status, phone, email) values
  ('00000000-0000-4000-8000-ae0000000001', 'health_centre', 'TAP Dir Centre', 'verified', '00000000-0000-4000-8000-a00000000001', now(), 'active', '+237000000101', 'tap.dir@jorapha.test'),
  ('00000000-0000-4000-8000-ae0000000002', 'clinic', 'TAP Dir Unverified', 'submitted', null, null, 'active', null, null),
  ('00000000-0000-4000-8000-ae0000000003', 'clinic', 'TAP Dir Suspended', 'verified', '00000000-0000-4000-8000-a00000000001', now(), 'suspended', null, null),
  ('00000000-0000-4000-8000-ae0000000004', 'community_programme', 'TAP Dir Programme', 'verified', '00000000-0000-4000-8000-a00000000001', now(), 'active', null, null);

-- Places: near (1.1 km), far (11 km), and six that must never be listed.
insert into provider.location (id, organization_id, name, status, position, opening_hours,
  opening_hours_updated_at, opening_hours_source, phone) values
  ('00000000-0000-4000-8000-a10000000001', '00000000-0000-4000-8000-ae0000000001', 'TAP near', 'active',
   extensions.st_setsrid(extensions.st_makepoint(0, 0.01), 4326)::extensions.geography,
   '{"mon":"08:00-16:00","sun":null}', now() - interval '3 days', 'phone_call', '+237000000102'),
  ('00000000-0000-4000-8000-a10000000002', '00000000-0000-4000-8000-ae0000000001', 'TAP far', 'active',
   extensions.st_setsrid(extensions.st_makepoint(0, 0.1), 4326)::extensions.geography,
   null, null, null, null),
  ('00000000-0000-4000-8000-a10000000003', '00000000-0000-4000-8000-ae0000000002', 'TAP hidden org unverified', 'active',
   extensions.st_setsrid(extensions.st_makepoint(0, 0), 4326)::extensions.geography,
   null, null, null, null),
  ('00000000-0000-4000-8000-a10000000004', '00000000-0000-4000-8000-ae0000000003', 'TAP hidden org suspended', 'active',
   extensions.st_setsrid(extensions.st_makepoint(0, 0), 4326)::extensions.geography,
   null, null, null, null),
  ('00000000-0000-4000-8000-a10000000005', '00000000-0000-4000-8000-ae0000000001', 'TAP hidden inactive', 'inactive',
   extensions.st_setsrid(extensions.st_makepoint(0, 0), 4326)::extensions.geography,
   null, null, null, null),
  ('00000000-0000-4000-8000-a10000000006', '00000000-0000-4000-8000-ae0000000001', 'TAP hidden unchecked', 'active',
   extensions.st_setsrid(extensions.st_makepoint(0, 0), 4326)::extensions.geography,
   null, null, null, null),
  ('00000000-0000-4000-8000-a10000000007', '00000000-0000-4000-8000-ae0000000001', 'TAP hidden no position', 'active',
   null,
   null, null, null, null),
  ('00000000-0000-4000-8000-a10000000008', '00000000-0000-4000-8000-ae0000000004', 'TAP hidden programme', 'active',
   extensions.st_setsrid(extensions.st_makepoint(0, 0), 4326)::extensions.geography,
   null, null, null, null);
insert into provider.healthcare_service (organization_id, location_id, category, status) values
  ('00000000-0000-4000-8000-ae0000000001', null, 'general_consultation', 'active'),
  ('00000000-0000-4000-8000-ae0000000001', '00000000-0000-4000-8000-a10000000001', 'maternity', 'active'),
  ('00000000-0000-4000-8000-ae0000000001', '00000000-0000-4000-8000-a10000000002', 'vaccination', 'inactive');

update provider.location set last_verified_at = now() - interval '10 days', last_verified_by = '00000000-0000-4000-8000-a00000000001',
  last_verified_source = 'site_visit'
where id in ('00000000-0000-4000-8000-a10000000001', '00000000-0000-4000-8000-a10000000002', '00000000-0000-4000-8000-a10000000003', '00000000-0000-4000-8000-a10000000004', '00000000-0000-4000-8000-a10000000005', '00000000-0000-4000-8000-a10000000007', '00000000-0000-4000-8000-a10000000008');

-- The rows of a search, in order. Runs as the caller.
create function pg_temp.search(double precision, double precision, double precision, text default null)
returns table (id uuid, name text, hours jsonb, hours_updated_at timestamptz, hours_source text, phone text,
  last_verified_at timestamptz, last_verified_source text, distance_km double precision)
language sql volatile as $f$
  select r.* from jsonb_array_elements(api.nearby_facilities($1, $2, $3, $4) -> 'facilities') with ordinality as f (value, n),
    jsonb_to_record(f.value) as r (id uuid, name text, hours jsonb, hours_updated_at timestamptz, hours_source text,
      phone text, last_verified_at timestamptz, last_verified_source text, distance_km double precision)
  order by f.n
$f$;
grant execute on function pg_temp.search(double precision, double precision, double precision, text)
  to anon, authenticated;

-- ── Who may call what ────────────────────────────────────────────────────────────────────────────
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc as p
   join pg_namespace as n on n.oid = p.pronamespace
   where n.nspname = 'api' and has_function_privilege('anon', p.oid, 'execute')),
  array['app_version_policy', 'device_status', 'directory_removals', 'directory_snapshot', 'nearby_facilities', 'verify_prescription'],
  'anon may execute the three public directory functions, the prescription check, the minimum app version (0056) and the secret-bound device status (0058), nothing else in api');
select ok(not has_schema_privilege('anon', 'provider', 'usage'), 'anon cannot read the provider tables');
select ok(not has_schema_privilege('anon', 'private', 'usage'), 'nor the private schema');
select ok(not has_function_privilege('authenticated', 'private.directory_entries(uuid[])', 'execute'),
  'the base query is not callable by clients');

select ok(not has_function_privilege('authenticated', 'private.publish_directory(boolean)', 'execute'),
  'nor is publishing');
select ok(not has_function_privilege('anon', 'private.directory_call(text, boolean)', 'execute')
  and not has_function_privilege('anon', 'private.delete_old_directory_calls()', 'execute'),
  'nor are the call counters');
select is((select count(*)::int
  from unnest(array['anon', 'authenticated', 'service_role']) as r,
    unnest(array['provider.directory_state', 'provider.directory_call_salt',
      'provider.directory_call_count']) as t
  where has_table_privilege(r, t, 'select') or has_table_privilege(r, t, 'insert')
     or has_table_privilege(r, t, 'update') or has_table_privilege(r, t, 'delete')), 0,
  'no API role can read or change the published copy or the call counters');
select ok(not has_any_column_privilege('authenticated', 'provider.directory_removal', 'insert, update')
  and not has_any_column_privilege('service_role', 'provider.directory_removal', 'select, insert, update')
  and not has_table_privilege('authenticated', 'provider.directory_removal', 'delete')
  and not has_table_privilege('service_role', 'provider.directory_removal', 'delete')
  and not has_any_column_privilege('anon', 'provider.directory_removal', 'select, insert, update')
  and not has_function_privilege('authenticated', 'private.add_directory_removal(uuid, text, timestamptz, text)', 'execute'),
  'removals are written only by the admin functions, not even by service code');
select is(private.publish_directory(), 'published', 'the list is published');

set local role anon;
select throws_ok($$select 1 from provider.location$$, '42501', null, 'anon reads no location row directly');

-- ── Search ───────────────────────────────────────────────────────────────────────────────────────
select results_eq($$select name from pg_temp.search(0, 0, 50)$$, $$values ('TAP near'::text), ('TAP far'::text)$$,
  'only listed places are returned, nearest first');
select results_eq($$select name from pg_temp.search(0, 0, 5)$$, $$values ('TAP near'::text)$$,
  'the radius is applied');
select is((select distance_km from pg_temp.search(0, 0, 5)), 1.1::double precision, 'distance is in km');
select results_eq($$select name from pg_temp.search(0, 0, 50, 'maternity')$$, $$values ('TAP near'::text)$$,
  'a service of one place does not show up at another');
select is((select count(*)::int from pg_temp.search(0, 0, 50, 'general_consultation')), 2,
  'a service of the organization applies to all its places');
select is((select count(*)::int from pg_temp.search(0, 0, 50, 'vaccination')), 0,
  'an inactive service is not listed');
select is((select distance_km from pg_temp.search(0.0049, 0.0049, 5)),
  (select distance_km from pg_temp.search(0, 0, 5)), 'the position is rounded to about 1 km on the server');
select is((select phone from pg_temp.search(0, 0, 5)), '+237000000102', 'a place shows its own phone');
select is((select phone from pg_temp.search(0, 0, 50) where name = 'TAP far'), '+237000000101',
  'or the organization''s');
select ok((select hours is not null and hours_updated_at is not null and hours_source = 'phone_call'
    and last_verified_at is not null and last_verified_source = 'site_visit'
  from pg_temp.search(0, 0, 5)), 'hours and details come with their dates and sources (RULE-08)');
select throws_ok($$select * from pg_temp.search(0, 181, 5)$$, '22023', 'INVALID_SEARCH', 'bad longitude');
select throws_ok($$select * from pg_temp.search(0, 0, 0)$$, '22023', 'INVALID_SEARCH', 'zero radius');
select throws_ok($$select * from pg_temp.search(0, 0, -1)$$, '22023', 'INVALID_SEARCH', 'negative radius');
select throws_ok($$select * from pg_temp.search(0, 0, 'NaN')$$, '22023', 'INVALID_SEARCH', 'radius not a number');
select throws_ok($$select * from pg_temp.search(0, 0, 5, repeat('x', 101))$$, '22023', 'INVALID_SEARCH',
  'service name too long');
select set_config('request.method', 'GET', true);
select throws_ok($$select * from pg_temp.search(0, 0, 5)$$, '22023', 'USE_POST',
  'a position in a URL is refused');
select set_config('request.method', 'HEAD', true);
select throws_ok($$select * from pg_temp.search(0, 0, 5)$$, '22023', 'USE_POST', 'also with HEAD');
select set_config('request.method', 'POST', true);
select throws_ok($$select * from pg_temp.search(91, 0, 5)$$, '22023', 'INVALID_SEARCH', 'bad latitude');
select throws_ok($$select * from pg_temp.search('NaN', 0, 5)$$, '22023', 'INVALID_SEARCH', 'not a number');
select throws_ok($$select * from pg_temp.search(0, 0, 201)$$, '22023', 'INVALID_SEARCH', 'radius too large');
select throws_ok($$select * from pg_temp.search(0, 0, null)$$, '22023', 'INVALID_SEARCH', 'no radius');

-- ── Snapshot ─────────────────────────────────────────────────────────────────────────────────────
select is((select count(*)::int from jsonb_array_elements(api.directory_snapshot() -> 'facilities') as f
  where f ->> 'name' like 'TAP%'), 2, 'the snapshot holds the same listed places');
select is((select (s ->> 'count')::int from api.directory_snapshot() as s),
  (select jsonb_array_length(s -> 'facilities') from api.directory_snapshot() as s), 'with their count');
select is((select array_agg(k order by k) from jsonb_object_keys((
    select f from jsonb_array_elements(api.directory_snapshot() -> 'facilities') as f
    where f ->> 'name' = 'TAP near')) as k),
  array['address', 'facility_type', 'hours', 'hours_source', 'hours_updated_at', 'id', 'last_verified_at',
    'last_verified_source', 'lat', 'lng', 'name', 'phone', 'region', 'services', 'town'], 'and only public fields (no e-mail, licence, price or account id)');
select ok((select (s ->> 'unchanged')::boolean and s -> 'facilities' = 'null'::jsonb
  from api.directory_snapshot(api.directory_snapshot() ->> 'version') as s),
  'a phone that has the current version downloads nothing again');
reset role;

create temporary table tap_version on commit drop as select api.directory_snapshot() ->> 'version' as v;
set local timezone = 'Africa/Douala';
select is(api.directory_snapshot() ->> 'version', (select v from tap_version),
  'the version does not depend on the session time zone');
set local timezone = 'UTC';
update provider.location set phone = '+237000000103', last_verified_at = now() - interval '1 day'
where id = '00000000-0000-4000-8000-a10000000001';
select is(api.directory_snapshot() ->> 'version', (select v from tap_version), 'phones get the published copy');
select private.publish_directory();
select isnt(api.directory_snapshot() ->> 'version', (select v from tap_version), 'a change gives a new version');
set local timezone = 'Africa/Douala';
update tap_version set v = api.directory_snapshot() ->> 'version';
select private.publish_directory();
select is(api.directory_snapshot() ->> 'version', (select v from tap_version),
  'publishing in another time zone gives the same version');
set local timezone = 'UTC';

-- ── A change that was not checked unlists the place ──────────────────────────────────────────────
update provider.location set phone = '+237000000104' where id = '00000000-0000-4000-8000-a10000000001';
select is((select last_verified_at from provider.location where id = '00000000-0000-4000-8000-a10000000001'), null,
  'a new phone number without a new check clears the check');
select is((select count(*)::int from pg_temp.search(0, 0, 5)), 0, 'and the place is no longer listed');
update provider.location set last_verified_at = now(), last_verified_by = '00000000-0000-4000-8000-a00000000001',
  last_verified_source = 'phone_call' where id = '00000000-0000-4000-8000-a10000000001';
update provider.organization set phone = '+237000000109' where id = '00000000-0000-4000-8000-ae0000000001';
select is((select array_agg(id order by id) from provider.location
  where organization_id = '00000000-0000-4000-8000-ae0000000001' and last_verified_at is not null), array['00000000-0000-4000-8000-a10000000001'::uuid],
  'a new organization phone clears the places that show it, not those with their own');
insert into provider.healthcare_service (organization_id, location_id, category) values ('00000000-0000-4000-8000-ae0000000001', '00000000-0000-4000-8000-a10000000001', 'other');
select is((select last_verified_at from provider.location where id = '00000000-0000-4000-8000-a10000000001'), null, 'a new service clears the check');
update provider.location set last_verified_at = now(), last_verified_by = '00000000-0000-4000-8000-a00000000001',
  last_verified_source = 'phone_call' where id = '00000000-0000-4000-8000-a10000000001';
update provider.healthcare_service set status = status, category = category where organization_id = '00000000-0000-4000-8000-ae0000000001';
select isnt((select last_verified_at from provider.location where id = '00000000-0000-4000-8000-a10000000001'), null,
  'writing the same service values again keeps the check');
update provider.healthcare_service set status = 'inactive'
where organization_id = '00000000-0000-4000-8000-ae0000000001' and location_id = '00000000-0000-4000-8000-a10000000001' and category = 'other';
select is((select last_verified_at from provider.location where id = '00000000-0000-4000-8000-a10000000001'), null,
  'a service that stops clears the check');
update provider.location set last_verified_at = now(), last_verified_by = '00000000-0000-4000-8000-a00000000001',
  last_verified_source = 'phone_call' where id = '00000000-0000-4000-8000-a10000000001';
update provider.organization set kind = 'clinic' where id = '00000000-0000-4000-8000-ae0000000001';
select is((select last_verified_at from provider.location where id = '00000000-0000-4000-8000-a10000000001'), null,
  'a new facility type clears the check');
set local role service_role;
select lives_ok($$update provider.location set opening_hours = '{"mon":"08:00-15:00"}',
  opening_hours_source = 'phone_call', opening_hours_updated_at = now() - interval '1 hour' where id = '00000000-0000-4000-8000-a10000000001'$$,
  'service code can write valid hours');
select throws_ok($$update provider.location set opening_hours = '[]', opening_hours_updated_at = now()
  where id = '00000000-0000-4000-8000-a10000000001'$$, '23514', null, 'but not invalid ones');
reset role;
select throws_ok($$update provider.location set opening_hours = '{"mon":"09:00-12:00"}' where id = '00000000-0000-4000-8000-a10000000001'$$,
  '22023', 'HOURS_DATE_REQUIRED', 'new hours need a new date');
select throws_ok($$update provider.location set opening_hours = '{"monday":"all day"}',
  opening_hours_updated_at = now() where id = '00000000-0000-4000-8000-a10000000001'$$, '23514', null, 'hours must use the known format');
select throws_ok($$update provider.location set opening_hours_source = null, opening_hours_updated_at = now()
  where id = '00000000-0000-4000-8000-a10000000001'$$, '23514', null, 'hours need a source');
select throws_ok($$update provider.location set last_verified_at = now() + interval '1 day',
  last_verified_by = '00000000-0000-4000-8000-a00000000001', last_verified_source = 'site_visit' where id = '00000000-0000-4000-8000-a10000000001'$$,
  '22023', 'FUTURE_DATE', 'a check cannot be in the future');
select throws_ok($$update provider.location set last_verified_at = now(), last_verified_by = '00000000-0000-4000-8000-a00000000001'
  where id = '00000000-0000-4000-8000-a10000000001'$$, '23514', null, 'a check needs a source');
select throws_ok($$insert into provider.healthcare_service (organization_id, category)
  values ('00000000-0000-4000-8000-ae0000000001', 'free text')$$, '23514', null, 'only known service codes are stored');
update provider.location set last_verified_at = now(), last_verified_by = '00000000-0000-4000-8000-a00000000001',
  last_verified_source = 'phone_call' where id = '00000000-0000-4000-8000-a10000000001';

-- ── Columns and dates ────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from provider.location where id = '00000000-0000-4000-8000-a10000000001'), 1,
  'signed-in users still read listed places');
select is((select count(*)::int from pg_temp.search(0, 0, 5)), 1, 'and can search');
select ok((api.directory_snapshot() ->> 'version') ~ '^[0-9a-f]{32}$', 'and download the list');
select throws_ok($$select last_verified_by, created_by from provider.location$$, '42501', null,
  'but never the account ids');
reset role;
select throws_ok($$update provider.location set last_verified_by = null
  where id = '00000000-0000-4000-8000-a10000000001'$$, '23514', null, 'a check date always has its author');

-- ── Speed: 2,000 more places (the acceptance limit is 300 ms on the much smaller seed data) ───────
insert into provider.location (organization_id, name, status, position, last_verified_at, last_verified_by,
  last_verified_source)
select '00000000-0000-4000-8000-ae0000000001', 'TAP bulk ' || i, 'active',
  extensions.st_setsrid(extensions.st_makepoint(1 + (i % 50) * 0.01, 1 + (i / 50) * 0.01), 4326)::extensions.geography,
  now(), '00000000-0000-4000-8000-a00000000001', 'site_visit'
from generate_series(1, 2000) as i;
analyze provider.location;
select performs_ok($$select * from pg_temp.search(4.58, 13.68, 25)$$, 300,
  'the nearest-facility search answers within 300 ms');
select performs_ok($$select * from pg_temp.search(1.2, 1.2, 25)$$, 300,
  'also where there are many places');
select performs_ok($$select * from pg_temp.search(0, 0, 1, 'vaccination')$$, 300,
  'and when nothing matches in a large list');

-- ── Age limit: 180 days ─────────────────────────────────────────────────────────────────────────────
update provider.location set last_verified_at = now() - interval '179 days',
  last_verified_by = '00000000-0000-4000-8000-a00000000001', last_verified_source = 'site_visit' where id = '00000000-0000-4000-8000-a10000000002';
select is((select count(*)::int from private.directory_entries(array['00000000-0000-4000-8000-a10000000002'::uuid])), 1,
  'a place checked 179 days ago is listed');
update provider.location set last_verified_at = now() - interval '180 days',
  last_verified_by = '00000000-0000-4000-8000-a00000000001', last_verified_source = 'site_visit' where id = '00000000-0000-4000-8000-a10000000002';
select is((select count(*)::int from private.directory_entries(array['00000000-0000-4000-8000-a10000000002'::uuid])), 0,
  'a place checked 180 days ago is not');

-- ── Holds. checked_at is moved back first: now() does not change during a test. ───────────────────────
update provider.directory_state set checked_at = now() - interval '1 hour';
update tap_version set v = api.directory_snapshot() ->> 'version';
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-a00000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.dir.2@jorapha.test');
insert into identity.membership (user_account_id, role) values ('00000000-0000-4000-8000-a00000000002', 'platform_admin');
insert into provider.location (organization_id, name, status, position, last_verified_at, last_verified_by,
  last_verified_source)
values ('00000000-0000-4000-8000-ae0000000001', 'TAP bulk 2001', 'active',
  extensions.st_setsrid(extensions.st_makepoint(1, 1), 4326)::extensions.geography,
  now(), '00000000-0000-4000-8000-a00000000001', 'site_visit');
select is(private.publish_directory(), 'too_many', 'more than 2,000 places are refused, not cut short');
select ok((select (s ->> 'version') = (select v from tap_version)
    and s ->> 'generated_at' = private.iso_time(now() - interval '1 hour')
  from api.directory_snapshot() as s), 'phones keep the old list, with its old date');
select ok((select (s ->> 'unchanged')::boolean and (s ->> 'updates_paused')::boolean and s ->> 'generated_at' = private.iso_time(now() - interval '1 hour')
    and (s ->> 'server_time')::timestamptz >= now() - interval '1 millisecond'
  from api.directory_snapshot((select v from tap_version)) as s),
  'a phone that has the list learns that updates are paused, and the server time');
select ok((select last_attempt_at >= now() and checked_at < now() from provider.directory_state),
  'the last attempt is recorded during a hold');
select is(private.publish_directory(true), 'too_many', 'allowing an empty list does not override the limit');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.confirm_empty_directory((select hold_id from api.directory_status()), 'TAP reason')$$,
  '22023', 'DIRECTORY_CHANGED', 'nor can a platform admin');
reset role;
select is((select count(*)::int from notification.outbox
  where recipient_user_id = '00000000-0000-4000-8000-a00000000002' and template_code = 'directory_held'), 1,
  'a platform admin is notified once a day');
select is((select count(*)::int from audit.audit_event where reason = 'directory_held:too_many'), 1,
  'the hold is audited once');

update provider.location set status = 'inactive' where name like 'TAP bulk 1__';
select performs_ok($$select private.publish_directory()$$, 2000, 'a list of almost 2,000 places is published within 2 s');
select ok((select hold_id is null and hold_reason is null and checked_at >= now() and facility_count > 1800
  from provider.directory_state), 'the hold ends by itself once the list is acceptable');
select performs_ok($$select api.directory_snapshot()$$, 500, 'and downloading the copy is fast');

-- ── Large drops are published, with an alert ───────────────────────────────────────────────────────────
select is((select peak_count from provider.directory_state), (select facility_count from provider.directory_state),
  'the highest count is remembered');
update provider.location set status = 'inactive' where name like 'TAP bulk 1___';
select is(private.publish_directory(), 'published', 'a drop of about half is published');
select ok((select drop_id is not null and drop_to = facility_count and drop_from > 1800
  and peak_count = facility_count and previous_peak = facility_count
  and hold_id is null from provider.directory_state), 'and recorded');
select is(private.publish_directory(), 'published', 'the next run has nothing new to report');
select is((select count(*)::int from notification.outbox
  where recipient_user_id = '00000000-0000-4000-8000-a00000000002' and template_code = 'directory_dropped'), 1,
  'platform admins are alerted once');
select is((select count(*)::int from audit.audit_event where reason like 'directory\_large\_drop:%'), 1, 'and it is audited');
select ok((select jsonb_array_length(left_places) >= 1000
    and (left_places -> 0) ?& array['id', 'name', 'left_at'] from provider.directory_state),
  'with the places that left');
create temporary table tap_drop (n integer) on commit drop;
insert into tap_drop select facility_count from provider.directory_state;
update provider.location set status = 'inactive' where name like 'TAP bulk 2_' or name like 'TAP bulk 3_';
select private.publish_directory();
select ok((select peak_count = (select n from tap_drop) and facility_count < peak_count
  and drop_to = (select n from tap_drop) from provider.directory_state),
  'a smaller drop sends no alert, but is still compared with the highest count');

-- Exact limits. The state is set by hand, so only the numbers decide; "now" is what is listed.
create function pg_temp.alerts(p_previous integer, p_peak integer, p_started interval, p_dropped interval, p_drop_to integer)
returns boolean language plpgsql as $f$
declare v_before uuid; v_after uuid;
begin
  update provider.directory_state set peak_count = p_peak, previous_peak = p_previous,
    window_started_at = now() - p_started,
    drop_id = case when p_dropped is null then null else gen_random_uuid() end,
    drop_from = case when p_dropped is null then null else 0 end,
    drop_to = case when p_dropped is null then null else p_drop_to end,
    dropped_at = now() - p_dropped;
  select drop_id into v_before from provider.directory_state;
  perform private.publish_directory();
  select drop_id into v_after from provider.directory_state;
  return v_after is distinct from v_before;
end $f$;
truncate tap_drop;
insert into tap_drop select facility_count from provider.directory_state;
select ok(pg_temp.alerts(0, (select n * 2 from tap_drop), '1 hour', null, null), 'exactly half is a large drop');
select ok(not pg_temp.alerts(0, (select n * 2 - 1 from tap_drop), '1 hour', null, null), 'less than half is not');
select ok(pg_temp.alerts((select n * 2 from tap_drop), (select n from tap_drop), '1 hour', null, null),
  'a higher count in the window before also counts');
select ok(pg_temp.alerts(0, (select n * 2 from tap_drop), '50 hours', null, null), 'also after a long hold');
select ok(not pg_temp.alerts(0, (select n * 2 from tap_drop), '1 hour', '2 hours', (select n from tap_drop)),
  'the same drop is not reported again for 24 hours');
select ok(pg_temp.alerts(0, (select n * 2 from tap_drop), '1 hour', '2 hours', (select n + 1 from tap_drop)),
  'but a worse one is');
select ok(pg_temp.alerts(0, (select n * 2 from tap_drop), '1 hour', '25 hours', (select n from tap_drop)),
  'and after 24 hours it is reported again');
-- A window that ends in the middle of a drop in steps keeps its peak.
select ok(not pg_temp.alerts(0, (select n * 2 - 1 from tap_drop), '25 hours', null, null), 'the first step is small');
select ok((select previous_peak = (select n * 2 - 1 from tap_drop) and peak_count = (select n from tap_drop)
  from provider.directory_state), 'the new window keeps the peak of the one before');
update provider.location set status = 'inactive' where name like 'TAP bulk 4_';
select private.publish_directory();
select ok((select drop_id is not null and drop_from = (select n * 2 - 1 from tap_drop) from provider.directory_state),
  'so the second step is reported');
update provider.directory_state set window_started_at = now() - interval '50 hours';
select private.publish_directory();
select ok((select previous_peak = facility_count and peak_count = facility_count from provider.directory_state),
  'an old peak is forgotten');
select is((select count(*)::int from notification.outbox
  where recipient_user_id = '00000000-0000-4000-8000-a00000000002' and template_code = 'directory_dropped'), 7,
  'each report is one notification');
update provider.directory_state set drop_id = null, drop_from = null, drop_to = null, dropped_at = null;

-- ── Safety removals, during a hold ─────────────────────────────────────────────────────────────────────
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-a00000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.dir.3@jorapha.test');
insert into identity.membership (user_account_id, role) values ('00000000-0000-4000-8000-a00000000003', 'platform_admin');
update provider.location set last_verified_at = now() - interval '1 hour', last_verified_by = '00000000-0000-4000-8000-a00000000001',
  last_verified_source = 'site_visit' where id = '00000000-0000-4000-8000-a10000000001';
grant select on tap_version to anon;
select is(private.publish_directory(), 'published', 'the place to remove is in the copy');
select is((select count(*)::int from pg_temp.search(0, 0, 5)), 1, 'and in search');
select set_config('tap.version', md5(private.directory_place_details('00000000-0000-4000-8000-a10000000001')::text), true);
create temporary table tap_removal (id uuid) on commit drop;
grant select, insert on tap_removal to authenticated;
set local role anon;
select is(api.directory_removals() -> 'places', '[]'::jsonb, 'nothing has been removed yet');
select throws_ok($$select api.remove_directory_place('00000000-0000-4000-8000-a10000000001', current_setting('tap.version'), 'TAP unsafe')$$, '42501', null,
  'a visitor cannot remove a place');
select throws_ok($$select api.restore_directory_place(gen_random_uuid(), current_setting('tap.version'), 'TAP reason')$$, '42501', null, 'or restore one');
select throws_ok($$select api.record_directory_check(gen_random_uuid(), 'any', 'site_visit')$$, '42501', null,
  'or record a check');
select throws_ok($$select * from api.directory_places()$$, '42501', null, 'or list places by status');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.remove_directory_place('00000000-0000-4000-8000-a10000000001', current_setting('tap.version'), 'TAP unsafe')$$, '42501', null,
  'nor can a user without the role');
select throws_ok($$select api.restore_directory_place(gen_random_uuid(), current_setting('tap.version'), 'TAP reason')$$, '42501', null, 'who cannot restore one');
select throws_ok($$select api.record_directory_check(gen_random_uuid(), 'any', 'site_visit')$$, '42501', null,
  'or record a check');
select throws_ok($$select * from api.directory_places()$$, '42501', null, 'or list them');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.remove_directory_place('00000000-0000-4000-8000-a10000000001', current_setting('tap.version'), 'TAP unsafe')$$, '42501', null,
  'an admin needs MFA to remove a place');
select throws_ok($$select api.restore_directory_place(gen_random_uuid(), current_setting('tap.version'), 'TAP reason')$$, '42501', null, 'to restore one');
select throws_ok($$select api.record_directory_check(gen_random_uuid(), 'any', 'site_visit')$$, '42501', null,
  'or record a check');
select throws_ok($$select * from api.directory_places()$$, '42501', null, 'and to list them');
reset role;
-- A facility admin with MFA, for their own facility.
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-a00000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.dir.4@jorapha.test');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-a00000000004', 'facility_admin', '00000000-0000-4000-8000-ae0000000001', '00000000-0000-4000-8000-a00000000002');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.remove_directory_place('00000000-0000-4000-8000-a10000000001', current_setting('tap.version'), 'TAP own')$$, '42501', null,
  'a facility admin cannot remove their own place');
select throws_ok($$select api.restore_directory_place(gen_random_uuid(), 'any', 'TAP own')$$, '42501', null, 'or restore one');
select throws_ok($$select api.record_directory_check(gen_random_uuid(), 'any', 'site_visit')$$, '42501', null, 'or record a check');
select throws_ok($$select * from api.directory_places()$$, '42501', null, 'or list places by status');
reset role;
-- A hold: 2,001 places and more. The copy cannot change.
insert into provider.location (organization_id, name, status, position, last_verified_at, last_verified_by,
  last_verified_source)
select '00000000-0000-4000-8000-ae0000000001', 'TAP extra ' || i, 'active',
  extensions.st_setsrid(extensions.st_makepoint(1, 1), 4326)::extensions.geography,
  now(), '00000000-0000-4000-8000-a00000000001', 'site_visit'
from generate_series(1, 2001) as i;
select is(private.publish_directory(), 'too_many', 'updates are on hold');
update provider.directory_state set checked_at = now() - interval '1 hour';
update tap_version set v = api.directory_snapshot() ->> 'version';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select details ->> 'name' from api.directory_places('  tàp’NEAR ') where on_phones and listed and removal_id is null), 'TAP near',
  'an admin finds the place by name, whatever the accents and punctuation');
select is((select details_version from api.directory_places('tap near')), current_setting('tap.version'),
  'with the version of its details');
select ok((select details ?& array['name', 'organization', 'kind', 'address', 'town', 'region', 'phone', 'lat', 'lng',
    'services', 'checked_at', 'check_source', 'checked_by'] and published_name = 'TAP near' and history = '[]'::jsonb
  from api.directory_places('tap near')), 'and what is needed to recognize it');
select throws_ok($$select api.remove_directory_place('00000000-0000-4000-8000-a10000000001', 'old', 'TAP unsafe')$$, '22023', 'DIRECTORY_CHANGED',
  'details that changed since the page was opened are refused');
select throws_ok($$select * from api.directory_places('x')$$, '22023', 'INVALID_SEARCH', 'with at least two letters');
select throws_ok($$select api.remove_directory_place('00000000-0000-4000-8000-a10000000001', current_setting('tap.version'), ' ')$$, '22023', null,
  'a reason is required');
select throws_ok($$select api.remove_directory_place(gen_random_uuid(), current_setting('tap.version'), 'TAP unsafe')$$, '22023', 'DIRECTORY_CHANGED',
  'the place must exist');
select lives_ok($$select api.remove_directory_place('00000000-0000-4000-8000-a10000000001', current_setting('tap.version'), 'TAP unsafe')$$,
  'a platform admin with MFA removes a place during a hold');
select throws_ok($$select api.remove_directory_place('00000000-0000-4000-8000-a10000000001', current_setting('tap.version'), 'TAP again')$$, '22023',
  'DIRECTORY_CHANGED', 'but not twice');
insert into tap_removal select removal_id from api.directory_places()
  where details ->> 'name' = 'TAP near' and on_phones and not listed;
select ok((select history -> 0 ->> 'reason' = 'TAP unsafe' and history -> 0 ->> 'action' = 'remove'
    and history -> 0 ->> 'acted_by' = '00000000-0000-4000-8000-a00000000002' from api.directory_places('tap near')),
  'with the reason and the admin');
select isnt((select id from tap_removal), null, 'removed places are listed first, without a search');
reset role;
set local role anon;
select is((select count(*)::int from pg_temp.search(0, 0, 5)), 0, 'the place leaves web search at once');
select ok((select p ->> 'id' = '00000000-0000-4000-8000-a10000000001' and (p ->> 'active')::boolean
    and (select array_agg(k order by k) from jsonb_object_keys(p) as k) = array['active', 'id', 'removed_at']
  from jsonb_array_elements(api.directory_removals() -> 'places') as p),
  'phones are told during the hold, without the reason or the admin');
select ok((select s -> 'removals' = api.directory_removals() and (s ->> 'version') = (select v from tap_version)
    and (s ->> 'unchanged')::boolean and (s ->> 'updates_paused')::boolean
    and s ->> 'generated_at' = private_time from (select api.directory_snapshot((select v from tap_version)) as s,
      to_char((now() - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as private_time) as x),
  'also with an unchanged list, whose date does not move');
reset role;
select is((select count(*)::int from audit.audit_event where reason = 'directory_safety_remove'
  and entity_id = '00000000-0000-4000-8000-a10000000001' and actor_user_id = '00000000-0000-4000-8000-a00000000002'), 1,
  'the removal is audited, without the free text');
select ok((select count(*) = 1 and bool_and(recipient_user_id = '00000000-0000-4000-8000-a00000000003')
  from notification.outbox where template_code = 'directory_removal'
    and recipient_user_id in ('00000000-0000-4000-8000-a00000000002', '00000000-0000-4000-8000-a00000000003')),
  'and the other admins are told');
select throws_ok($$update provider.directory_removal set reason = 'changed'$$, '42501', null, 'the record is append-only');
set local role authenticated;
select is((select reason from provider.directory_removal), 'TAP unsafe', 'platform admins read the reason');
select throws_ok($$select api.restore_directory_place((select id from tap_removal), current_setting('tap.version'), 'TAP fixed')$$, '22023',
  'NEW_CHECK_REQUIRED', 'a place needs a new check before it is restored');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from provider.directory_removal), 0, 'only with MFA');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.directory_removal), 0, 'and not other users');
select is((select count(*)::int from provider.location where id = '00000000-0000-4000-8000-a10000000001'), 0,
  'who cannot read a removed place through the table either');
select is((select count(*)::int from provider.healthcare_service where location_id = '00000000-0000-4000-8000-a10000000001'), 0, 'or its services');
select ok((select count(*) > 0 from provider.healthcare_service
  where organization_id = '00000000-0000-4000-8000-ae0000000001' and location_id is null),
  'but still the services of the whole organization');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from provider.location where id = '00000000-0000-4000-8000-a10000000001'), 0,
  'nor can a platform admin without MFA');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.location where id = '00000000-0000-4000-8000-a10000000001')
  + (select least(count(*), 1)::int from provider.healthcare_service where location_id = '00000000-0000-4000-8000-a10000000001'), 2,
  'a platform admin with MFA reads both');
reset role;
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-a00000000003', 'facility_admin', '00000000-0000-4000-8000-ae0000000001', '00000000-0000-4000-8000-a00000000002');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from provider.location where id = '00000000-0000-4000-8000-a10000000001'), 1,
  'the facility still reads its own place, to correct it');
reset role;
-- now() does not move in a test: a fixture moves the removal back, so that a check made now is newer.
alter table provider.directory_removal disable trigger b_guard_immutable;
update provider.directory_removal set removed_at = now() - interval '30 minutes';
alter table provider.directory_removal enable trigger b_guard_immutable;
select set_config('tap.version', md5(private.directory_place_details('00000000-0000-4000-8000-a10000000001')::text), true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.record_directory_check((select id from tap_removal), current_setting('tap.version'), 'guess')$$,
  '22023', null, 'a check needs a known source');
select throws_ok($$select api.record_directory_check((select id from tap_removal), 'old', 'site_visit')$$,
  '22023', 'DIRECTORY_CHANGED', 'and the details that are current');
select throws_ok($$select api.record_directory_check(gen_random_uuid(), current_setting('tap.version'), 'site_visit')$$,
  '22023', 'DIRECTORY_CHANGED', 'and a removal that is active');
select lives_ok($$select api.record_directory_check((select id from tap_removal), current_setting('tap.version'), 'site_visit')$$,
  'a platform admin with MFA records a new check');
select throws_ok($$select api.restore_directory_place((select id from tap_removal), current_setting('tap.version'), 'TAP fixed')$$,
  '22023', 'DIRECTORY_CHANGED', 'a restore needs a page that shows the new check');
reset role;
select ok((select last_verified_at = now() and last_verified_by = '00000000-0000-4000-8000-a00000000002'
    and last_verified_source = 'site_visit' from provider.location where id = '00000000-0000-4000-8000-a10000000001'), 'the check has its author and source');
select is((select count(*)::int from audit.audit_event where reason = 'directory_check:site_visit' and entity_id = '00000000-0000-4000-8000-a10000000001'), 1,
  'and is audited');
select set_config('tap.version', md5(private.directory_place_details('00000000-0000-4000-8000-a10000000001')::text), true);
select is((select count(*)::int from pg_temp.search(0, 0, 5)), 0, 'a new check alone does not bring it back');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select can_restore from api.directory_places('tap near')), true, 'the page shows that it can be restored');
select throws_ok($$select api.restore_directory_place(gen_random_uuid(), current_setting('tap.version'), 'TAP fixed')$$, '22023', 'DIRECTORY_CHANGED',
  'only the removal that was shown can be ended');
select throws_ok($$select api.restore_directory_place((select id from tap_removal), current_setting('tap.version'), ' ')$$, '22023', null,
  'a reason is required');
select lives_ok($$select api.restore_directory_place((select id from tap_removal), current_setting('tap.version'), 'TAP fixed')$$,
  'a platform admin with MFA restores it after a new check');
select throws_ok($$select api.restore_directory_place((select id from tap_removal), current_setting('tap.version'), 'TAP twice')$$,
  '22023', 'DIRECTORY_CHANGED', 'the same removal cannot be ended twice');
select ok((select removal_id is null and jsonb_array_length(history) = 2 from api.directory_places()
  where location_id = '00000000-0000-4000-8000-a10000000001'), 'a recent restore stays on the default page, with its history');
reset role;
select is((select count(*)::int from notification.outbox where template_code = 'directory_restored'
  and recipient_user_id = '00000000-0000-4000-8000-a00000000003'), 1, 'and has its own notification');
select is((select count(*)::int from pg_temp.search(0, 0, 5)), 1, 'and it is back in search');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.location where id = '00000000-0000-4000-8000-a10000000001'), 1,
  'and signed-in users read it again');
reset role;
select ok((select not (p ->> 'active')::boolean and p ->> 'removed_at' = private.iso_time(now() - interval '30 minutes')
  from jsonb_array_elements(api.directory_removals() -> 'places') as p),
  'phones still hide copies that were checked before the removal');
select is((select count(*)::int from provider.directory_removal), 2, 'both records are kept');
-- A second removal, after a clock error: the current check and the published copy are dated ahead of the clock.
alter table provider.location disable trigger d_guard_location_check;
update provider.location set last_verified_at = now() + interval '1 hour' where id = '00000000-0000-4000-8000-a10000000001';
alter table provider.location enable trigger d_guard_location_check;
update provider.directory_state set facilities = (
  select jsonb_agg(case when f.value ->> 'id' = '00000000-0000-4000-8000-a10000000001'
    then f.value || jsonb_build_object('last_verified_at', private.iso_time(now() + interval '2 hours')) else f.value end)
  from jsonb_array_elements(facilities) as f);
select set_config('tap.version', md5(private.directory_place_details('00000000-0000-4000-8000-a10000000001')::text), true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.remove_directory_place('00000000-0000-4000-8000-a10000000001', current_setting('tap.version'), 'TAP unsafe again')$$,
  'a restored place can be removed again');
select throws_ok($$select api.restore_directory_place((select id from tap_removal), current_setting('tap.version'), 'TAP old')$$,
  '22023', 'DIRECTORY_CHANGED', 'the first removal cannot end the second one');
select throws_ok($$select api.restore_directory_place((select removal_id from api.directory_places('tap near')),
  current_setting('tap.version'), 'TAP clock')$$, '22023', 'NEW_CHECK_REQUIRED',
  'a check dated ahead by a clock error is never a new check');
select throws_ok($$select api.record_directory_check((select removal_id from api.directory_places('tap near')),
  current_setting('tap.version'), 'site_visit')$$, '22023', 'NEW_CHECK_REQUIRED',
  'and none can be recorded before the date of the removal');
reset role;
select ok((select r.removed_at > now() + interval '2 hours' - interval '1 millisecond' and r.active
    and r.removed_at > (select min(x.removed_at) from provider.directory_removal as x)
  from private.directory_removal_state() as r where r.location_id = '00000000-0000-4000-8000-a10000000001'),
  'the removal is later than every known check and every earlier removal');
select is((select count(*)::int from pg_temp.search(0, 0, 5)), 0, 'and the place is hidden');
select throws_ok($$delete from provider.directory_removal$$, '42501', null, 'removals are never deleted');
select is(private.directory_has_places(), exists (select 1 from private.directory_entries()),
  'the light check agrees with the list');
-- End of the second removal, for the tests below (there is no API to do this before its date).
insert into provider.directory_removal (location_id, action, removed_at, reason, acted_by)
values ('00000000-0000-4000-8000-a10000000001', 'restore', now() - interval '30 minutes', 'TAP fixture', '00000000-0000-4000-8000-a00000000002');
update provider.location set last_verified_at = now() - interval '40 minutes' where id = '00000000-0000-4000-8000-a10000000001';
select is((select count(*)::int from pg_temp.search(0, 0, 5)), 0, 'a check older than the removal never lists the place');
update provider.location set status = 'inactive' where name like 'TAP extra%';
select is(private.publish_directory(), 'published', 'the hold ends');

update provider.directory_state set checked_at = now() - interval '1 hour';
update tap_version set v = api.directory_snapshot() ->> 'version';
create temporary table tap_count on commit drop as select facility_count as n from provider.directory_state;
grant select on tap_count to anon;
select is(api.nearby_facilities(0, 0, 1) ->> 'status', 'ok', 'no result nearby is a normal answer while others are listed');
update provider.location set last_verified_at = null, last_verified_by = null, last_verified_source = null
where last_verified_at is not null;
select is(private.directory_has_places(), exists (select 1 from private.directory_entries()),
  'the light check also agrees when nothing is listed');
select is(api.nearby_facilities(0, 0, 5), '{"status": "unavailable", "facilities": []}'::jsonb,
  'a sudden empty directory is "unavailable" at once, before the next publication');
delete from provider.directory_call_count;
select api.nearby_facilities(0, 0, 5);
select is((select array_agg(calls) from provider.directory_call_count), array[1], 'and that answer is counted too');
select is(private.publish_directory(), 'empty', 'a sudden empty list is refused');
select is(api.nearby_facilities(0, 0, 5) ->> 'status', 'unavailable', 'search stays unavailable during the hold');
select ok((select (s ->> 'version') = (select v from tap_version) and (s ->> 'count')::int = (select n from tap_count)
    and s ->> 'generated_at' = private.iso_time(now() - interval '1 hour')
  from api.directory_snapshot() as s), 'phones keep the old list, with its old date');
select is((select count(*)::int from notification.outbox
  where recipient_user_id = '00000000-0000-4000-8000-a00000000002' and template_code = 'directory_held'), 3,
  'a new hold sends a new notification, even on the same day');
create temporary table tap_hold on commit drop as select hold_id as id from provider.directory_state;
grant select on tap_hold to authenticated, anon;

set local role anon;
select throws_ok($$select * from api.directory_status()$$, '42501', null, 'a visitor cannot see the hold');
select throws_ok($$select api.confirm_empty_directory((select id from tap_hold), 'TAP reason')$$, '42501', null,
  'or confirm an empty list');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select * from api.directory_status()$$, '42501', null, 'nor can a user without the role');
select throws_ok($$select api.confirm_empty_directory((select id from tap_hold), 'TAP reason')$$, '42501', null,
  'who cannot confirm it either');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000002","role":"authenticated","aal":"aal1","app_roles":["platform_admin"]}', true);
set local role authenticated;
select throws_ok($$select * from api.directory_status()$$, '42501', null, 'an admin without MFA cannot see it');
select throws_ok($$select api.confirm_empty_directory((select id from tap_hold), 'TAP reason')$$, '42501', null,
  'or confirm it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000002","role":"authenticated","aal":"aal2","app_roles":["platform_admin"]}', true);
set local role authenticated;
select is((select hold_reason from api.directory_status()), 'empty', 'a platform admin with MFA sees the hold');
select throws_ok($$select api.confirm_empty_directory((select id from tap_hold), ' ')$$, '22023', null,
  'a reason is required');
select throws_ok($$select api.confirm_empty_directory(gen_random_uuid(), 'TAP reason')$$, '22023', 'DIRECTORY_CHANGED',
  'only the hold that was shown can be confirmed');
reset role;
update provider.location set last_verified_at = now(), last_verified_by = '00000000-0000-4000-8000-a00000000001',
  last_verified_source = 'phone_call' where id = '00000000-0000-4000-8000-a10000000001';
set local role authenticated;
select throws_ok($$select api.confirm_empty_directory((select id from tap_hold), 'TAP reason')$$, '22023',
  'DIRECTORY_CHANGED', 'not when a place is listed again');
reset role;
select is(api.nearby_facilities(0, 0, 1) ->> 'status', 'ok', 'and search works again at once');
update provider.location set last_verified_at = null, last_verified_by = null, last_verified_source = null
where id = '00000000-0000-4000-8000-a10000000001';
set local role authenticated;
select lives_ok($$select api.confirm_empty_directory((select id from tap_hold), 'TAP reason')$$,
  'a platform admin with MFA confirms the empty list');
reset role;
select ok((select (s ->> 'count')::int = 0 and s -> 'facilities' = '[]'::jsonb
    and (s ->> 'generated_at')::timestamptz >= now() - interval '1 millisecond'
    and not (s ->> 'updates_paused')::boolean
  from api.directory_snapshot() as s), 'phones now get the empty list');
select is(api.nearby_facilities(0, 0, 5), '{"status": "ok", "facilities": []}'::jsonb,
  'and after the confirmation, an empty search is a normal answer');
select is((select count(*)::int from notification.outbox
  where recipient_user_id = '00000000-0000-4000-8000-a00000000002' and template_code = 'directory_dropped'), 7,
  'a confirmed empty list sends no extra alert');
select is((select count(*)::int from audit.audit_event where reason = 'empty_directory_confirmed'
  and actor_user_id = '00000000-0000-4000-8000-a00000000002'), 1, 'the confirmation is audited, without the free text');
select is((select reason from provider.directory_confirmation), 'TAP reason', 'which is kept separately');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.directory_confirmation), 0, 'and not readable by other users');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from provider.directory_confirmation), 1, 'but platform admins read it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from provider.directory_confirmation), 0, 'only with MFA');
reset role;
select throws_ok($$update provider.directory_confirmation set reason = 'changed'$$, '42501', null,
  'and it is append-only');
select is(private.publish_directory(), 'published', 'and it stays published');
update provider.directory_state set checked_at = now() + interval '1 hour';
select throws_ok($$select private.publish_directory()$$, '55000', 'DIRECTORY_CLOCK_ERROR',
  'a date in the future stops publishing');
select ok((select (s ->> 'updates_paused')::boolean and (s ->> 'server_time')::timestamptz < now() + interval '30 minutes'
  from api.directory_snapshot() as s), 'phones are told, and still get the real time');
update provider.directory_state set checked_at = now() - interval '31 minutes';
select ok((api.directory_snapshot() ->> 'updates_paused')::boolean, 'phones also learn when publishing has stopped');

-- ── Call limits ─────────────────────────────────────────────────────────────────────────────────────
select set_config('request.headers', '{"cf-connecting-ip":"203.0.113.7"}', true);
delete from provider.directory_call_count;
select api.directory_snapshot();
update provider.directory_call_count set calls = 600;
select throws_ok($$select api.directory_snapshot()$$, 'PT429', 'RATE_LIMITED', 'the 601st call is refused');
select lives_ok($$select * from pg_temp.search(0, 0, 5)$$, 'searches have their own limit');
update provider.directory_call_count set calls = 600;
select throws_ok($$select * from pg_temp.search(0, 0, 5)$$, 'PT429', 'RATE_LIMITED', 'which is enforced too');
select lives_ok($$select api.directory_removals()$$, 'removals have their own limit, so other calls never block them');
update provider.directory_call_count set calls = 600;
select throws_ok($$select api.directory_removals()$$, 'PT429', 'RATE_LIMITED', 'which is enforced too');
select set_config('request.headers', '{"cf-connecting-ip":"203.0.113.8"}', true);
select lives_ok($$select api.directory_snapshot()$$, 'another address is not affected');
select ok(not exists (select 1 from provider.directory_call_count as c
    where position(convert_to('203.0.113', 'UTF8') in c.caller) > 0 or octet_length(c.caller) <> 32),
  'addresses are stored only as a salted hash');
delete from provider.directory_call_count;
select set_config('request.headers', '{"cf-connecting-ip":"2001:db8::1"}', true);
select api.directory_snapshot();
select set_config('request.headers', '{"cf-connecting-ip":"2001:db8::ffff"}', true);
select api.directory_snapshot();
select is((select array_agg(calls) from provider.directory_call_count), array[2], 'one IPv6 /64 network is one caller');
delete from provider.directory_call_count;
select set_config('request.headers', '{"cf-connecting-ip":"203.0.113.9"}', true);
select api.directory_snapshot();
select set_config('request.headers', '{"cf-connecting-ip":"::ffff:203.0.113.9"}', true);
select api.directory_snapshot();
select set_config('request.headers', '{"cf-connecting-ip":"::ffff:203.0.113.10"}', true);
select api.directory_snapshot();
select is((select array_agg(calls order by calls) from provider.directory_call_count), array[1, 2],
  'an IPv4 address written as IPv6 is the same caller, and different ones stay separate');
delete from provider.directory_call_count;
select set_config('request.headers', '{"cf-connecting-ip":"not an address"}', true);
select api.directory_snapshot();
update provider.directory_call_count set calls = 600;
select lives_ok($$select api.directory_snapshot()$$, 'calls without a valid address share a higher limit');
update provider.directory_call_count set calls = 6000;
select throws_ok($$select api.directory_snapshot()$$, 'PT429', 'RATE_LIMITED', 'but they are limited too');
update provider.directory_call_count set window_start = now() - interval '11 minutes';
insert into provider.directory_call_salt values (now() - interval '11 minutes', extensions.gen_random_bytes(32));
select private.delete_old_directory_calls();
select is((select count(*)::int from provider.directory_call_count)
  + (select count(*)::int from provider.directory_call_salt where window_start < now() - interval '10 minutes'), 0,
  'old counters and salts are deleted');
select is((select count(*)::int from provider.directory_call_salt
  where window_start > now() and window_start <= now() + interval '10 minutes'), 2,
  'and salts for the next windows are ready');

select * from finish();
rollback;
