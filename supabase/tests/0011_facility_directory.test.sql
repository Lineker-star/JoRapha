-- pgTAP: facility directory (migration 0021, Step 2.4).
-- Run with: pnpm supabase test db   (needs the local stack: pnpm supabase start)
begin;

create extension if not exists pgtap with schema extensions;

select plan(55);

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

-- ── Who may call what ────────────────────────────────────────────────────────────────────────────
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc as p
   join pg_namespace as n on n.oid = p.pronamespace
   where n.nspname = 'api' and has_function_privilege('anon', p.oid, 'execute')),
  array['directory_snapshot', 'nearby_facilities'],
  'anon may execute the two public directory functions and nothing else in api');
select ok(not has_schema_privilege('anon', 'provider', 'usage'), 'anon cannot read the provider tables');
select ok(not has_schema_privilege('anon', 'private', 'usage'), 'nor the private schema');
select ok(not has_function_privilege('authenticated', 'private.directory_entries(uuid[])', 'execute'),
  'the base query is not callable by clients');

set local role anon;
select throws_ok($$select 1 from provider.location$$, '42501', null, 'anon reads no location row directly');

-- ── Search ───────────────────────────────────────────────────────────────────────────────────────
select results_eq($$select name from api.nearby_facilities(0, 0, 50)$$, $$values ('TAP near'::text), ('TAP far'::text)$$,
  'only listed places are returned, nearest first');
select results_eq($$select name from api.nearby_facilities(0, 0, 5)$$, $$values ('TAP near'::text)$$,
  'the radius is applied');
select is((select distance_km from api.nearby_facilities(0, 0, 5)), 1.1::double precision, 'distance is in km');
select results_eq($$select name from api.nearby_facilities(0, 0, 50, 'maternity')$$, $$values ('TAP near'::text)$$,
  'a service of one place does not show up at another');
select is((select count(*)::int from api.nearby_facilities(0, 0, 50, 'general_consultation')), 2,
  'a service of the organization applies to all its places');
select is((select count(*)::int from api.nearby_facilities(0, 0, 50, 'vaccination')), 0,
  'an inactive service is not listed');
select is((select distance_km from api.nearby_facilities(0.0049, 0.0049, 5)),
  (select distance_km from api.nearby_facilities(0, 0, 5)), 'the position is rounded to about 1 km on the server');
select is((select phone from api.nearby_facilities(0, 0, 5)), '+237000000102', 'a place shows its own phone');
select is((select phone from api.nearby_facilities(0, 0, 50) where name = 'TAP far'), '+237000000101',
  'or the organization''s');
select ok((select hours is not null and hours_updated_at is not null and hours_source = 'phone_call'
    and last_verified_at is not null and last_verified_source = 'site_visit'
  from api.nearby_facilities(0, 0, 5)), 'hours and details come with their dates and sources (RULE-08)');
select throws_ok($$select * from api.nearby_facilities(0, 181, 5)$$, '22023', 'INVALID_SEARCH', 'bad longitude');
select throws_ok($$select * from api.nearby_facilities(0, 0, 0)$$, '22023', 'INVALID_SEARCH', 'zero radius');
select throws_ok($$select * from api.nearby_facilities(0, 0, -1)$$, '22023', 'INVALID_SEARCH', 'negative radius');
select throws_ok($$select * from api.nearby_facilities(0, 0, 'NaN')$$, '22023', 'INVALID_SEARCH', 'radius not a number');
select throws_ok($$select * from api.nearby_facilities(0, 0, 5, repeat('x', 101))$$, '22023', 'INVALID_SEARCH',
  'service name too long');
select set_config('request.method', 'GET', true);
select throws_ok($$select * from api.nearby_facilities(0, 0, 5)$$, '22023', 'USE_POST',
  'a position in a URL is refused');
select set_config('request.method', 'HEAD', true);
select throws_ok($$select * from api.nearby_facilities(0, 0, 5)$$, '22023', 'USE_POST', 'also with HEAD');
select set_config('request.method', 'POST', true);
select throws_ok($$select * from api.nearby_facilities(91, 0, 5)$$, '22023', 'INVALID_SEARCH', 'bad latitude');
select throws_ok($$select * from api.nearby_facilities('NaN', 0, 5)$$, '22023', 'INVALID_SEARCH', 'not a number');
select throws_ok($$select * from api.nearby_facilities(0, 0, 201)$$, '22023', 'INVALID_SEARCH', 'radius too large');
select throws_ok($$select * from api.nearby_facilities(0, 0, null)$$, '22023', 'INVALID_SEARCH', 'no radius');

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
select isnt(api.directory_snapshot() ->> 'version', (select v from tap_version), 'a change gives a new version');

-- ── A change that was not checked unlists the place ──────────────────────────────────────────────
update provider.location set phone = '+237000000104' where id = '00000000-0000-4000-8000-a10000000001';
select is((select last_verified_at from provider.location where id = '00000000-0000-4000-8000-a10000000001'), null,
  'a new phone number without a new check clears the check');
select is((select count(*)::int from api.nearby_facilities(0, 0, 5)), 0, 'and the place is no longer listed');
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
select is((select count(*)::int from api.nearby_facilities(0, 0, 5)), 1, 'and can search');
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
select performs_ok($$select * from api.nearby_facilities(4.58, 13.68, 25)$$, 300,
  'the nearest-facility search answers within 300 ms');
select performs_ok($$select * from api.nearby_facilities(1.2, 1.2, 25)$$, 300,
  'also where there are many places');
select performs_ok($$select api.directory_snapshot()$$, 2000,
  'a list of 2,000 places (a test size, not a limit) is built within 2 s');

select * from finish();
rollback;
