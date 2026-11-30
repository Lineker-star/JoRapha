-- 0021_facility_directory: Step 2.4 — patients find verified facilities near them (BR-001, RULE-08).
-- List only; the map waits for a tile provider.
--
-- 1. Each location has its own directory check date (last_verified_at). Without one it is not listed: the
--    organization's licence verification date says nothing about an address, a phone number or opening hours.
-- 2. api.nearby_facilities: PostGIS search, nearest first. The position is rounded to 0.01 degree (about 1 km) on the
--    server too, and is never stored or logged (it travels in the POST body).
-- 3. api.directory_snapshot: the whole public directory with a content version, for the phone's offline copy
--    (owner decision, 2026-11-27). PowerSync's access does not change.
--
-- PUBLIC REFERENCE DATA: both functions are granted to anon, because anyone may look for a facility without an
-- account. anon gets USAGE on schema api but EXECUTE on these two functions only (tested). They return directory
-- fields only: no licence, e-mail, staff, account ids or prices.
-- Tested by supabase/tests/0011_facility_directory.test.sql.

alter table provider.location add column if not exists phone text check (phone ~ '^\+[1-9][0-9]{6,14}$');
alter table provider.location add column if not exists last_verified_at timestamptz;
alter table provider.location add column if not exists last_verified_by uuid references identity.user_account (id);
alter table provider.location drop constraint if exists location_verification_recorded;
alter table provider.location add constraint location_verification_recorded check (
  (last_verified_at is null) = (last_verified_by is null));
comment on column provider.location.last_verified_at is
  'When the address, phone, services and position of this place were last checked. Null = not listed.';

-- Listed locations are readable by every signed-in user: never the account ids.
revoke select on provider.location from authenticated;
grant select (id, organization_id, name, address_text, region, department, district, position, position_source,
  opening_hours, opening_hours_updated_at, phone, last_verified_at, status, created_at, updated_at, row_version)
  on provider.location to authenticated;

-- Only active places with a check date and a position, of active and verified care organizations.
create or replace function private.directory_entries()
returns table (id uuid, name text, facility_type text, services jsonb, address text, town text, region text,
  hours jsonb, hours_updated_at timestamptz, phone text, last_verified_at timestamptz,
  pos extensions.geography)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.name, o.kind,
    coalesce((
      select jsonb_agg(distinct s.category order by s.category)
      from provider.healthcare_service as s
      where s.organization_id = o.id and s.status = 'active' and (s.location_id is null or s.location_id = l.id)
    ), '[]'::jsonb),
    l.address_text, l.district, l.region, l.opening_hours, l.opening_hours_updated_at, coalesce(l.phone, o.phone),
    l.last_verified_at, l.position
  from provider.location as l
  join provider.organization as o on o.id = l.organization_id
  where l.status = 'active' and l.last_verified_at is not null and l.position is not null
    and o.status = 'active' and o.verification_status = 'verified'
    and o.kind in ('hospital', 'health_centre', 'clinic', 'laboratory', 'pharmacy');
$$;
revoke execute on function private.directory_entries() from public, anon, authenticated;

create or replace function api.nearby_facilities(
  lat double precision, lng double precision, radius_km double precision default 25, service_type text default null
)
returns table (id uuid, name text, facility_type text, services jsonb, address text, town text, region text,
  hours jsonb, hours_updated_at timestamptz, phone text, last_verified_at timestamptz, distance_km double precision)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_here extensions.geography;
begin
  if lat is null or lng is null or radius_km is null or not (lat between -90 and 90)
     or not (lng between -180 and 180) or not (radius_km > 0 and radius_km <= 200)
     or char_length(service_type) > 100 then
    raise exception 'INVALID_SEARCH' using errcode = '22023';
  end if;
  v_here := extensions.st_setsrid(
    extensions.st_makepoint(round(lng::numeric, 2)::double precision, round(lat::numeric, 2)::double precision),
    4326)::extensions.geography;
  return query
    select e.id, e.name, e.facility_type, e.services, e.address, e.town, e.region, e.hours, e.hours_updated_at,
      e.phone, e.last_verified_at,
      round((extensions.st_distance(e.pos, v_here) / 1000)::numeric, 1)::double precision
    from private.directory_entries() as e
    where extensions.st_dwithin(e.pos, v_here, radius_km * 1000)
      and (service_type is null or e.services @> to_jsonb(service_type))
    order by extensions.st_distance(e.pos, v_here), e.name, e.id
    limit 50;
end;
$$;
revoke execute on function api.nearby_facilities(double precision, double precision, double precision, text)
  from public;
grant execute on function api.nearby_facilities(double precision, double precision, double precision, text)
  to anon, authenticated;

-- version = hash of the content: the same data always has the same version. A phone that already has it gets only
-- the confirmation, so it can show when it last checked without downloading the list again.
create or replace function api.directory_snapshot(known_version text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_facilities jsonb;
  v_version text;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'name', e.name, 'facility_type', e.facility_type, 'services', e.services,
      'address', e.address, 'town', e.town, 'region', e.region, 'hours', e.hours,
      'hours_updated_at', e.hours_updated_at, 'phone', e.phone, 'last_verified_at', e.last_verified_at,
      'lat', round(extensions.st_y(e.pos::extensions.geometry)::numeric, 5),
      'lng', round(extensions.st_x(e.pos::extensions.geometry)::numeric, 5)
    ) order by e.id), '[]'::jsonb)
  into v_facilities
  from private.directory_entries() as e;
  v_version := md5(v_facilities::text);
  return jsonb_build_object(
    'schema', 1,
    'version', v_version,
    'generated_at', now(),
    'count', jsonb_array_length(v_facilities),
    'unchanged', coalesce(known_version = v_version, false),
    'facilities', case when known_version = v_version then null else v_facilities end);
end;
$$;
revoke execute on function api.directory_snapshot(text) from public;
grant execute on function api.directory_snapshot(text) to anon, authenticated;

grant usage on schema api to anon;
