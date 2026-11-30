-- 0021_facility_directory: Step 2.4 — patients find verified facilities near them (BR-001, RULE-08).
-- List only; the map waits for a tile provider.
--
-- 1. Each location has its own directory check: date, author and source (RULE-08). Without one it is not in the
--    directory functions: the organization's licence check says nothing about an address or a phone number. (Signed-in
--    users can still read active locations of listed organizations through the table.) Opening hours have their own
--    date and source. Changing a checked detail, the inherited phone or a service clears the check; new hours need
--    a new date; future dates are refused. Age limits are still to be decided by the owner.
-- 2. api.nearby_facilities: PostGIS search, nearest first. The position is rounded to 0.01 degree (about 1 km) on the
--    server too and is never stored. Our clients use POST. GET and HEAD are refused, but a gateway may already
--    have logged the URL of such a request: clients must use POST.
--    Before public launch: rate limits at the API gateway (they must not log positions) and a cached snapshot.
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
alter table provider.location add column if not exists last_verified_source text
  check (last_verified_source in ('facility_declaration', 'phone_call', 'site_visit'));
alter table provider.location add column if not exists opening_hours_source text
  check (opening_hours_source in ('facility_declaration', 'phone_call', 'site_visit'));
alter table provider.location drop constraint if exists location_verification_recorded;
alter table provider.location add constraint location_verification_recorded check (
  (last_verified_at is null) = (last_verified_by is null)
  and (last_verified_at is null) = (last_verified_source is null));
alter table provider.location drop constraint if exists location_hours_sourced;
alter table provider.location add constraint location_hours_sourced check (
  opening_hours is null or opening_hours_source is not null);

-- Hours: an object of mon..sun, each a short text or null (closed).
create or replace function private.valid_opening_hours(p_hours jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p_hours) = 'object' then not exists (
    select 1 from jsonb_each(p_hours) as d
    where d.key not in ('mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun')
       or jsonb_typeof(d.value) not in ('string', 'null')
       or char_length(d.value #>> '{}') not between 1 and 50
  ) else false end;
$$;
revoke execute on function private.valid_opening_hours(jsonb) from public, anon, authenticated;
grant execute on function private.valid_opening_hours(jsonb) to service_role;
alter table provider.location drop constraint if exists location_hours_format;
alter table provider.location add constraint location_hours_format check (
  opening_hours is null or private.valid_opening_hours(opening_hours));

-- Known service codes only, so a filter or a label never hides or misnames one.
alter table provider.healthcare_service drop constraint if exists healthcare_service_category_known;
alter table provider.healthcare_service add constraint healthcare_service_category_known check (
  category in ('general_consultation', 'maternity', 'vaccination', 'laboratory', 'pharmacy', 'other'));

create or replace function private.guard_location_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.last_verified_at > now() or new.opening_hours_updated_at > now() then
    raise exception 'FUTURE_DATE' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then
    if new.opening_hours is not null
       and (new.opening_hours is distinct from old.opening_hours
            or new.opening_hours_source is distinct from old.opening_hours_source)
       and new.opening_hours_updated_at <= old.opening_hours_updated_at then
      raise exception 'HOURS_DATE_REQUIRED' using errcode = '22023';
    end if;
    -- A changed detail was not part of the old check, unless the same write records a newer one.
    if new.last_verified_at <= old.last_verified_at and (
      new.organization_id is distinct from old.organization_id or new.name is distinct from old.name
      or new.address_text is distinct from old.address_text or new.region is distinct from old.region
      or new.department is distinct from old.department or new.district is distinct from old.district
      or new.phone is distinct from old.phone
      or extensions.st_astext(new.position) is distinct from extensions.st_astext(old.position)
    ) then
      new.last_verified_at := null;
      new.last_verified_by := null;
      new.last_verified_source := null;
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function private.guard_location_check() from public, anon, authenticated;
create or replace trigger d_guard_location_check before insert or update on provider.location
  for each row execute function private.guard_location_check();

-- The facility type and the inherited phone are shown with the place.
create or replace function private.clear_checks_on_organization_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update provider.location as l
     set last_verified_at = null, last_verified_by = null, last_verified_source = null
   where l.organization_id = new.id and l.last_verified_at is not null
     and (new.kind is distinct from old.kind or l.phone is null);
  return null;
end;
$$;
revoke execute on function private.clear_checks_on_organization_change() from public, anon, authenticated;
create or replace trigger e_clear_location_checks after update on provider.organization
  for each row when (new.kind is distinct from old.kind or new.phone is distinct from old.phone)
  execute function private.clear_checks_on_organization_change();

-- So are the services, of one place or of the whole organization.
create or replace function private.clear_checks_on_service_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- "update of" also fires when a column is written with the same value.
  if tg_op = 'UPDATE' then
    if new.organization_id = old.organization_id and new.location_id is not distinct from old.location_id
       and new.category = old.category and new.status = old.status then
      return null;
    end if;
  end if;
  update provider.location as l
     set last_verified_at = null, last_verified_by = null, last_verified_source = null
   where l.last_verified_at is not null and (
     (l.organization_id = new.organization_id and (new.location_id is null or l.id = new.location_id))
     or (tg_op = 'UPDATE' and l.organization_id = old.organization_id
         and (old.location_id is null or l.id = old.location_id)));
  return null;
end;
$$;
revoke execute on function private.clear_checks_on_service_change() from public, anon, authenticated;
create or replace trigger e_clear_location_checks
  after insert or update of organization_id, location_id, category, status on provider.healthcare_service
  for each row execute function private.clear_checks_on_service_change();

comment on column provider.location.last_verified_at is
  'When the address, phone, services and position of this place were last checked. Null = not listed.';

-- Listed locations are readable by every signed-in user: never the account ids.
revoke select on provider.location from authenticated;
grant select (id, organization_id, name, address_text, region, department, district, position, position_source,
  opening_hours, opening_hours_updated_at, opening_hours_source, phone, last_verified_at, last_verified_source,
  status, created_at, updated_at, row_version)
  on provider.location to authenticated;

-- Only active places with a check and a position, of active and verified care organizations. p_ids limits the work
-- to places already found by position (null = all).
create or replace function private.directory_entries(p_ids uuid[] default null)
returns table (id uuid, name text, facility_type text, services jsonb, address text, town text, region text,
  hours jsonb, hours_updated_at timestamptz, hours_source text, phone text, last_verified_at timestamptz,
  last_verified_source text, pos extensions.geography)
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
    l.address_text, l.district, l.region, l.opening_hours, l.opening_hours_updated_at,
    l.opening_hours_source, coalesce(l.phone, o.phone), l.last_verified_at, l.last_verified_source, l.position
  from provider.location as l
  join provider.organization as o on o.id = l.organization_id
  where (p_ids is null or l.id = any (p_ids))
    and l.status = 'active' and l.last_verified_at is not null and l.position is not null
    and o.status = 'active' and o.verification_status = 'verified'
    and o.kind in ('hospital', 'health_centre', 'clinic', 'laboratory', 'pharmacy');
$$;
revoke execute on function private.directory_entries(uuid[]) from public, anon, authenticated;

create or replace function api.nearby_facilities(
  lat double precision, lng double precision, radius_km double precision default 25, service_type text default null
)
returns table (id uuid, name text, facility_type text, services jsonb, address text, town text, region text,
  hours jsonb, hours_updated_at timestamptz, hours_source text, phone text, last_verified_at timestamptz,
  last_verified_source text, distance_km double precision)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_here extensions.geography;
  v_ids uuid[];
begin
  if current_setting('request.method', true) in ('GET', 'HEAD') then
    raise exception 'USE_POST' using errcode = '22023';
  end if;
  if lat is null or lng is null or radius_km is null or not (lat between -90 and 90)
     or not (lng between -180 and 180) or not (radius_km > 0 and radius_km <= 200)
     or char_length(service_type) > 100 then
    raise exception 'INVALID_SEARCH' using errcode = '22023';
  end if;
  v_here := extensions.st_setsrid(
    extensions.st_makepoint(round(lng::numeric, 2)::double precision, round(lat::numeric, 2)::double precision),
    4326)::extensions.geography;
  -- The position index finds the places first; details are built only for those.
  select coalesce(array_agg(l.id), '{}') into v_ids
  from provider.location as l
  where extensions.st_dwithin(l.position, v_here, radius_km * 1000);
  return query
    select e.id, e.name, e.facility_type, e.services, e.address, e.town, e.region, e.hours, e.hours_updated_at,
      e.hours_source, e.phone, e.last_verified_at, e.last_verified_source,
      round((extensions.st_distance(e.pos, v_here) / 1000)::numeric, 1)::double precision
    from private.directory_entries(v_ids) as e
    where service_type is null or e.services @> to_jsonb(service_type)
    order by extensions.st_distance(e.pos, v_here), e.name, e.id
    limit 51; -- 50 to show, and one to know that there are more
end;
$$;
revoke execute on function api.nearby_facilities(double precision, double precision, double precision, text)
  from public;
grant execute on function api.nearby_facilities(double precision, double precision, double precision, text)
  to anon, authenticated;

-- version = hash of the format and content, always in UTC: the same data always has the same version. A phone that already has it gets only
-- the confirmation, so it can show when it last checked without downloading the list again.
create or replace function api.directory_snapshot(known_version text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set timezone = 'UTC'
as $$
declare
  v_facilities jsonb;
  v_version text;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'name', e.name, 'facility_type', e.facility_type, 'services', e.services,
      'address', e.address, 'town', e.town, 'region', e.region, 'hours', e.hours,
      'hours_updated_at', e.hours_updated_at, 'hours_source', e.hours_source, 'phone', e.phone,
      'last_verified_at', e.last_verified_at, 'last_verified_source', e.last_verified_source,
      'lat', round(extensions.st_y(e.pos::extensions.geometry)::numeric, 5),
      'lng', round(extensions.st_x(e.pos::extensions.geometry)::numeric, 5)
    ) order by e.id), '[]'::jsonb)
  into v_facilities
  from private.directory_entries() as e;
  v_version := md5('1|' || v_facilities::text);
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
