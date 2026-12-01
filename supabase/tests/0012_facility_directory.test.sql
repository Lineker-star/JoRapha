-- pgTAP: facility directory (migration 0022, Step 2.4).
-- Run with: pnpm supabase test db   (needs the local stack: pnpm supabase start)
begin;

create extension if not exists pgtap with schema extensions;

select plan(109);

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

select ok(not has_function_privilege('authenticated', 'private.publish_directory(boolean)', 'execute'),
  'nor is publishing');
select ok(not has_function_privilege('anon', 'private.directory_call(text, boolean)', 'execute')
  and not has_function_privilege('anon', 'private.delete_old_directory_calls()', 'execute'),
  'nor are the call counters');
select is((select count(*)::int
  from unnest(array['anon', 'authenticated', 'service_role']) as r,
    unnest(array['provider.directory_state', 'provider.directory_call_salt', 'provider.directory_call_count']) as t
  where has_table_privilege(r, t, 'select') or has_table_privilege(r, t, 'insert')
     or has_table_privilege(r, t, 'update') or has_table_privilege(r, t, 'delete')), 0,
  'no API role can read or change the published copy or the call counters');
select is(private.publish_directory(), 'published', 'the list is published');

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

update provider.directory_state set checked_at = now() - interval '1 hour';
update tap_version set v = api.directory_snapshot() ->> 'version';
update provider.location set last_verified_at = null, last_verified_by = null, last_verified_source = null
where last_verified_at is not null;
select is(private.publish_directory(), 'empty', 'a sudden empty list is refused');
select ok((select (s ->> 'version') = (select v from tap_version) and (s ->> 'count')::int > 1800
    and s ->> 'generated_at' = private.iso_time(now() - interval '1 hour')
  from api.directory_snapshot() as s), 'phones keep the old list, with its old date');
select is((select count(*)::int from notification.outbox
  where recipient_user_id = '00000000-0000-4000-8000-a00000000002' and template_code = 'directory_held'), 2,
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
select lives_ok($$select * from api.nearby_facilities(0, 0, 5)$$, 'searches have their own limit');
update provider.directory_call_count set calls = 600;
select throws_ok($$select * from api.nearby_facilities(0, 0, 5)$$, 'PT429', 'RATE_LIMITED', 'which is enforced too');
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
