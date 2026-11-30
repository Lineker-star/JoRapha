-- pgTAP: facility directory (migration 0021, Step 2.4).
-- Run with: pnpm supabase test db   (needs the local stack: pnpm supabase start)
begin;

create extension if not exists pgtap with schema extensions;

select plan(28);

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
insert into provider.location (id, organization_id, name, status, position, last_verified_at, last_verified_by,
  opening_hours, opening_hours_updated_at, phone) values
  ('00000000-0000-4000-8000-a10000000001', '00000000-0000-4000-8000-ae0000000001', 'TAP near', 'active',
   extensions.st_setsrid(extensions.st_makepoint(0, 0.01), 4326)::extensions.geography,
   now() - interval '10 days', '00000000-0000-4000-8000-a00000000001', '{"mon":"08:00-16:00"}', now(), '+237000000102'),
  ('00000000-0000-4000-8000-a10000000002', '00000000-0000-4000-8000-ae0000000001', 'TAP far', 'active',
   extensions.st_setsrid(extensions.st_makepoint(0, 0.1), 4326)::extensions.geography,
   now() - interval '5 days', '00000000-0000-4000-8000-a00000000001', null, null, null),
  ('00000000-0000-4000-8000-a10000000003', '00000000-0000-4000-8000-ae0000000002', 'TAP hidden org unverified', 'active',
   extensions.st_setsrid(extensions.st_makepoint(0, 0), 4326)::extensions.geography,
   now(), '00000000-0000-4000-8000-a00000000001', null, null, null),
  ('00000000-0000-4000-8000-a10000000004', '00000000-0000-4000-8000-ae0000000003', 'TAP hidden org suspended', 'active',
   extensions.st_setsrid(extensions.st_makepoint(0, 0), 4326)::extensions.geography,
   now(), '00000000-0000-4000-8000-a00000000001', null, null, null),
  ('00000000-0000-4000-8000-a10000000005', '00000000-0000-4000-8000-ae0000000001', 'TAP hidden inactive', 'inactive',
   extensions.st_setsrid(extensions.st_makepoint(0, 0), 4326)::extensions.geography,
   now(), '00000000-0000-4000-8000-a00000000001', null, null, null),
  ('00000000-0000-4000-8000-a10000000006', '00000000-0000-4000-8000-ae0000000001', 'TAP hidden unchecked', 'active',
   extensions.st_setsrid(extensions.st_makepoint(0, 0), 4326)::extensions.geography,
   null, null, null, null, null),
  ('00000000-0000-4000-8000-a10000000007', '00000000-0000-4000-8000-ae0000000001', 'TAP hidden no position', 'active',
   null, now(), '00000000-0000-4000-8000-a00000000001', null, null, null),
  ('00000000-0000-4000-8000-a10000000008', '00000000-0000-4000-8000-ae0000000004', 'TAP hidden programme', 'active',
   extensions.st_setsrid(extensions.st_makepoint(0, 0), 4326)::extensions.geography,
   now(), '00000000-0000-4000-8000-a00000000001', null, null, null);
insert into provider.healthcare_service (organization_id, location_id, category, status) values
  ('00000000-0000-4000-8000-ae0000000001', null, 'general_consultation', 'active'),
  ('00000000-0000-4000-8000-ae0000000001', '00000000-0000-4000-8000-a10000000001', 'maternity', 'active'),
  ('00000000-0000-4000-8000-ae0000000001', '00000000-0000-4000-8000-a10000000002', 'vaccination', 'inactive');

-- ── Who may call what ────────────────────────────────────────────────────────────────────────────
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc as p
   join pg_namespace as n on n.oid = p.pronamespace
   where n.nspname = 'api' and has_function_privilege('anon', p.oid, 'execute')),
  array['directory_snapshot', 'nearby_facilities'],
  'anon may execute the two public directory functions and nothing else in api');
select ok(not has_schema_privilege('anon', 'provider', 'usage'), 'anon cannot read the provider tables');
select ok(not has_schema_privilege('anon', 'private', 'usage'), 'nor the private schema');
select ok(not has_function_privilege('authenticated', 'private.directory_entries()', 'execute'),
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
select ok((select hours is not null and hours_updated_at is not null and last_verified_at is not null
  from api.nearby_facilities(0, 0, 5)), 'hours and place details come with their dates (RULE-08)');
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
  array['address', 'facility_type', 'hours', 'hours_updated_at', 'id', 'last_verified_at', 'lat', 'lng', 'name',
    'phone', 'region', 'services', 'town'], 'and only public fields (no e-mail, licence, price or account id)');
select ok((select (s ->> 'unchanged')::boolean and s -> 'facilities' = 'null'::jsonb
  from api.directory_snapshot(api.directory_snapshot() ->> 'version') as s),
  'a phone that has the current version downloads nothing again');
reset role;

create temporary table tap_version on commit drop as select api.directory_snapshot() ->> 'version' as v;
update provider.location set phone = '+237000000103' where id = '00000000-0000-4000-8000-a10000000001';
select isnt(api.directory_snapshot() ->> 'version', (select v from tap_version), 'a change gives a new version');

-- ── Columns and dates ────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-a00000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from provider.location where id = '00000000-0000-4000-8000-a10000000001'), 1,
  'signed-in users still read listed places');
select throws_ok($$select last_verified_by, created_by from provider.location$$, '42501', null,
  'but never the account ids');
reset role;
select throws_ok($$update provider.location set last_verified_by = null
  where id = '00000000-0000-4000-8000-a10000000001'$$, '23514', null, 'a check date always has its author');

-- ── Speed: 2,000 more places (the acceptance limit is 300 ms on the much smaller seed data) ───────
insert into provider.location (organization_id, name, status, position, last_verified_at, last_verified_by)
select '00000000-0000-4000-8000-ae0000000001', 'TAP bulk ' || i, 'active',
  extensions.st_setsrid(extensions.st_makepoint(1 + (i % 50) * 0.01, 1 + (i / 50) * 0.01), 4326)::extensions.geography,
  now(), '00000000-0000-4000-8000-a00000000001'
from generate_series(1, 2000) as i;
analyze provider.location;
select performs_ok($$select * from api.nearby_facilities(4.58, 13.68, 25)$$, 300,
  'the nearest-facility search answers within 300 ms');

select * from finish();
rollback;
