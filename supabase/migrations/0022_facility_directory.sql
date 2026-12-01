-- 0022_facility_directory: Step 2.4 — patients find verified facilities near them (BR-001, RULE-08).
-- List only; the map waits for a tile provider.
--
-- 1. Each location has its own directory check: date, author and source (RULE-08). Without one it is not in the
--    directory functions: the organization's licence check says nothing about an address or a phone number. (Signed-in
--    users can still read active locations of listed organizations through the table, but not places removed for
--    safety.) Opening hours have their own
--    date and source. Changing a checked detail, the inherited phone or a service clears the check; new hours need
--    a new date; future dates are refused. A place checked 180 days ago or more is not in the directory (owner
--    decision, 2026-12-01). Clients mark hours of 90 days or more as out of date.
-- 2. api.nearby_facilities: PostGIS search, nearest first. The position is rounded to 0.01 degree (about 1 km) on the
--    server too and is never stored. Our clients use POST. GET and HEAD are refused, but a gateway may already
--    have logged the URL of such a request: clients must use POST.
-- 3. api.directory_snapshot: a published copy of the whole public directory with a content version, for the phone's
--    offline copy (owner decision, 2026-11-27). PowerSync's access does not change. The copy is refreshed every 5
--    minutes. It is put on hold, and platform admins are told, when the list has more than 2,000 places or is
--    suddenly empty; an admin can confirm an empty list (owner decisions, 2026-12-01).
--    A very large drop is published, and platform admins are told: blocking it could delay real safety removals.
-- 4. Safety removals (owner decision, 2026-12-01): a platform admin (MFA) removes a place, with a reason. The place
--    leaves search at once. api.directory_removals and every snapshot carry the removals separately from the
--    published copy, so they reach phones during a hold too. See provider.directory_removal.
-- 5. While the directory is suddenly empty and no admin has confirmed it, search answers "unavailable", never "none".
--    A removed place is checked again with api.record_directory_check, and restored with api.restore_directory_place.
-- 6. The public functions limit calls per network address, without storing positions or addresses.
--
-- PUBLIC REFERENCE DATA: three functions are granted to anon, because anyone may look for a facility without an
-- account. anon gets USAGE on schema api but EXECUTE on these three functions only (tested). directory_removals
-- returns place ids and dates, never a reason or an admin. They return directory
-- fields only: no licence, e-mail, staff, account ids or prices.
-- Tested by supabase/tests/0012_facility_directory.test.sql.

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

-- Safety removals. Append-only: the latest row of a place counts. A removed place is hidden until an admin restores
-- it, which needs a check made after the removal. Phones also hide every copy of the place that was checked before
-- the removal, so restoring it never brings back the old details: they need the new entry. A removal never depends on
-- publishing, and nothing is removed automatically: an accidental empty list must not become a removal of everything.
create table if not exists provider.directory_removal (
  id uuid primary key default gen_random_uuid(),
  -- Order of the rows: they are added one at a time (see api.remove_directory_place).
  sequence bigint generated always as identity,
  location_id uuid not null references provider.location (id),
  action text not null check (action in ('remove', 'restore')),
  -- When the place was last removed: later than every earlier removal and every known check of the place, even after
  -- a clock error. A restore repeats the date of the removal that it ends. So phones can combine answers in any order
  -- (late ones, or from a restored database): the latest date wins, and for the same date the restore wins.
  removed_at timestamptz not null,
  reason text not null check (char_length(reason) between 3 and 500),
  acted_by uuid not null references identity.user_account (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table provider.directory_removal is
  'Append-only: places removed from the directory for safety, and restored (0022). Written only by api functions.';
create index if not exists directory_removal_location_idx
  on provider.directory_removal (location_id, sequence desc);
select private.add_row_triggers('provider.directory_removal', '{}');
alter table provider.directory_removal enable row level security;
alter table provider.directory_removal force row level security;
revoke all on provider.directory_removal from public, anon, authenticated, service_role;
grant select on provider.directory_removal to authenticated;
drop policy if exists directory_removal_select on provider.directory_removal;
create policy directory_removal_select on provider.directory_removal
  for select to authenticated
  using ((select private.is_credential_reviewer()));

-- The latest state of each place that was ever removed.
create or replace function private.directory_removal_state()
returns table (location_id uuid, removal_id uuid, removed_at timestamptz, active boolean, acted_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (r.location_id) r.location_id, r.id, r.removed_at, r.action = 'remove', r.created_at
  from provider.directory_removal as r
  order by r.location_id, r.sequence desc;
$$;
revoke execute on function private.directory_removal_state() from public, anon, authenticated;

-- Redefined (0007): signed-in users cannot read a removed place through the table either. The facility's own members
-- and platform admins (MFA) still can, to correct it. This answers only what the public list of removals already says.
create or replace function private.place_hidden_for_safety(p_location_id uuid, p_checked_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select r.action = 'remove' or p_checked_at is null or p_checked_at <= r.removed_at
    from provider.directory_removal as r
    where r.location_id = p_location_id
    order by r.sequence desc limit 1), false);
$$;
revoke execute on function private.place_hidden_for_safety(uuid, timestamptz) from public, anon;
grant execute on function private.place_hidden_for_safety(uuid, timestamptz) to authenticated;
drop policy if exists location_select on provider.location;
create policy location_select on provider.location
  for select to authenticated
  using (
    (status = 'active' and private.org_listed(organization_id)
      and not private.place_hidden_for_safety(id, last_verified_at))
    or identity.in_org(organization_id)
    or ((select identity.has_role('platform_admin')) and (select identity.aal2()))
  );

-- Nor its services. Services of the whole organization stay visible: its other places may be safe.
create or replace function private.service_hidden_for_safety(p_location_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select private.place_hidden_for_safety(l.id, l.last_verified_at)
    from provider.location as l where l.id = p_location_id), false);
$$;
revoke execute on function private.service_hidden_for_safety(uuid) from public, anon;
grant execute on function private.service_hidden_for_safety(uuid) to authenticated;
drop policy if exists healthcare_service_select on provider.healthcare_service;
create policy healthcare_service_select on provider.healthcare_service
  for select to authenticated
  using (
    (status = 'active' and private.org_listed(organization_id)
      and not private.service_hidden_for_safety(location_id))
    or identity.in_org(organization_id)
    or ((select identity.has_role('platform_admin')) and (select identity.aal2()))
  );

-- Only active places with a recent check and a position, of active and verified care organizations. p_ids limits the work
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
    and l.status = 'active' and l.last_verified_at > now() - interval '180 days' and l.position is not null
    and o.status = 'active' and o.verification_status = 'verified'
    and o.kind in ('hospital', 'health_centre', 'clinic', 'laboratory', 'pharmacy')
    and not exists (
      select 1 from private.directory_removal_state() as r
      where r.location_id = l.id and (r.active or l.last_verified_at <= r.removed_at));
$$;
revoke execute on function private.directory_entries(uuid[]) from public, anon, authenticated;

-- Is any place listed? The same conditions as directory_entries (tested), without building the list.
create or replace function private.directory_has_places()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from provider.location as l
    join provider.organization as o on o.id = l.organization_id
    where l.status = 'active' and l.last_verified_at > now() - interval '180 days' and l.position is not null
      and o.status = 'active' and o.verification_status = 'verified'
      and o.kind in ('hospital', 'health_centre', 'clinic', 'laboratory', 'pharmacy')
      and not private.place_hidden_for_safety(l.id, l.last_verified_at));
$$;
revoke execute on function private.directory_has_places() from public, anon, authenticated;

-- ── Call limits, without positions or addresses ─────────────────────────────────────────────────────
-- A caller is counted under an HMAC of its network address with a random salt. Each 5-minute window has its own salt,
-- and both are deleted about 10 to 15 minutes later while the cleanup job runs, so calls cannot be linked over time.
-- UNLOGGED: not in the WAL or in physical backups. Logical dumps (pg_dump) DO include these rows unless they use
-- --no-unlogged-table-data, and deleted rows stay on disk until vacuum. Check the hosted backups before launch.
-- Positions, services and account ids are never stored. No API role can read these tables.
-- These are short-lived counters, not records: they have no standard columns, and their rows are deleted.
create unlogged table if not exists provider.directory_call_salt (
  window_start timestamptz primary key,
  salt bytea not null
);
create unlogged table if not exists provider.directory_call_count (
  window_start timestamptz not null,
  caller bytea not null,
  calls integer not null,
  primary key (window_start, caller)
);
alter table provider.directory_call_salt enable row level security;
alter table provider.directory_call_salt force row level security;
alter table provider.directory_call_count enable row level security;
alter table provider.directory_call_count force row level security;
revoke all on provider.directory_call_salt, provider.directory_call_count
  from public, anon, authenticated, service_role;

-- 600 calls per network address, function and 5 minutes: mobile networks share one address between many phones.
-- Every web search comes from the web server, so one visitor can use up the limit for the whole website: a limit per
-- visitor at the web host is needed before public launch. Cloudflare sets cf-connecting-ip on hosted projects and
-- overwrites what a client sends (check this on staging before launch). An IPv6 caller is its /64 network, except
-- addresses that contain an IPv4 address. Calls without a valid address share a limit ten times higher, so a missing
-- header cannot easily stop the directory for everyone. Raises PT429, which PostgREST turns into HTTP 429.
--
-- Called twice: first without p_count, which locks nothing, then with p_count as the last step, so the counter's lock
-- is short and slow searches do not queue behind each other. Parallel calls can go slightly over the limit. A call
-- that fails later is rolled back and not counted: a limit at the API gateway is also needed before public launch.
create or replace function private.directory_call(p_function text, p_count boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window timestamptz := date_bin('5 minutes', now(), '2000-01-01 00:00:00+00'::timestamptz);
  v_ip text := nullif(current_setting('request.headers', true), '')::jsonb ->> 'cf-connecting-ip';
  v_address inet;
  v_caller text := 'unknown';
  v_key bytea;
  v_salt bytea;
  v_calls integer;
  v_limit integer := 6000;
begin
  if v_ip is not null and pg_input_is_valid(v_ip, 'inet') then
    v_address := v_ip::inet;
    v_limit := 600;
    if family(v_address) = 4 then
      v_caller := host(v_address);
    elsif v_address <<= '::ffff:0:0/96'::inet then
      v_caller := replace(host(v_address), '::ffff:', '');
    else
      v_caller := network(set_masklen(v_address, 64))::text;
    end if;
  end if;
  -- The cleanup job creates salts in advance; this is the fallback.
  select s.salt into v_salt from provider.directory_call_salt as s where s.window_start = v_window;
  if v_salt is null then
    insert into provider.directory_call_salt (window_start, salt)
    values (v_window, extensions.gen_random_bytes(32))
    on conflict (window_start) do nothing;
    select s.salt into strict v_salt from provider.directory_call_salt as s where s.window_start = v_window;
  end if;
  v_key := extensions.hmac(convert_to(p_function || '|' || v_caller, 'UTF8'), v_salt, 'sha256');
  if p_count then
    insert into provider.directory_call_count as c (window_start, caller, calls)
    values (v_window, v_key, 1)
    on conflict (window_start, caller) do update set calls = c.calls + 1;
  else
    select c.calls into v_calls from provider.directory_call_count as c
    where c.window_start = v_window and c.caller = v_key;
    if v_calls >= v_limit then
      raise exception 'RATE_LIMITED' using errcode = 'PT429';
    end if;
  end if;
end;
$$;
revoke execute on function private.directory_call(text, boolean) from public, anon, authenticated;

create or replace function private.delete_old_directory_calls()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from provider.directory_call_count where window_start < now() - interval '10 minutes';
  delete from provider.directory_call_salt where window_start < now() - interval '10 minutes';
  -- This window and the next two, so that calls do not wait for each other to create one.
  insert into provider.directory_call_salt (window_start, salt)
  select date_bin('5 minutes', now(), '2000-01-01 00:00:00+00'::timestamptz) + i * interval '5 minutes',
    extensions.gen_random_bytes(32)
  from generate_series(0, 2) as i
  on conflict (window_start) do nothing;
$$;
revoke execute on function private.delete_old_directory_calls() from public, anon, authenticated;
select cron.schedule('directory-call-cleanup', '*/5 * * * *', $$select private.delete_old_directory_calls()$$);

-- ── Search (always live) ────────────────────────────────────────────────────────────────────────────
-- VOLATILE because it counts the call: PostgREST runs STABLE functions in a read-only transaction.
-- { status, facilities }. status is 'unavailable' when nothing at all is listed although the published copy still has
-- places: the list is suddenly empty, and no admin has confirmed it. This does not wait for the next publication. One
-- JSON value, so the call is counted: an error, or a result rejected for its number of rows, would undo the count.
create or replace function api.nearby_facilities(
  lat double precision, lng double precision, radius_km double precision default 25, service_type text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_here extensions.geography;
  v_ids uuid[];
  v_facilities jsonb;
  v_status text := 'ok';
begin
  if current_setting('request.method', true) in ('GET', 'HEAD') then
    raise exception 'USE_POST' using errcode = '22023';
  end if;
  if lat is null or lng is null or radius_km is null or not (lat between -90 and 90)
     or not (lng between -180 and 180) or not (radius_km > 0 and radius_km <= 200)
     or char_length(service_type) > 100 then
    raise exception 'INVALID_SEARCH' using errcode = '22023';
  end if;
  perform private.directory_call('search', false);
  v_here := extensions.st_setsrid(
    extensions.st_makepoint(round(lng::numeric, 2)::double precision, round(lat::numeric, 2)::double precision),
    4326)::extensions.geography;
  -- The position index finds the places first; details are built only for those.
  select coalesce(array_agg(l.id), '{}') into v_ids
  from provider.location as l
  where extensions.st_dwithin(l.position, v_here, radius_km * 1000);
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', f.id, 'name', f.name, 'facility_type', f.facility_type, 'services', f.services, 'address', f.address,
      'town', f.town, 'region', f.region, 'hours', f.hours, 'hours_updated_at', private.iso_time(f.hours_updated_at),
      'hours_source', f.hours_source, 'phone', f.phone, 'last_verified_at', private.iso_time(f.last_verified_at),
      'last_verified_source', f.last_verified_source,
      'distance_km', round((f.metres / 1000)::numeric, 1)
    ) order by f.metres, f.name, f.id), '[]'::jsonb)
  into v_facilities
  from (
    select e.*, extensions.st_distance(e.pos, v_here) as metres
    from private.directory_entries(v_ids) as e
    where service_type is null or e.services @> to_jsonb(service_type)
    order by metres, e.name, e.id
    limit 51 -- 50 to show, and one to know that there are more
  ) as f;
  if v_facilities = '[]'::jsonb
     and exists (select 1 from provider.directory_state as s where s.facility_count > 0)
     and not private.directory_has_places() then
    v_status := 'unavailable';
  end if;
  perform private.directory_call('search', true);
  return jsonb_build_object('status', v_status, 'facilities', v_facilities);
end;
$$;
revoke execute on function api.nearby_facilities(double precision, double precision, double precision, text)
  from public;
grant execute on function api.nearby_facilities(double precision, double precision, double precision, text)
  to anon, authenticated;

-- ── Published copy for phones ───────────────────────────────────────────────────────────────────────
-- One row. While a hold is on, the copy AND checked_at stay as they were: phones keep showing the honest, older date,
-- warn after 14 days and hide the list after 60.
-- Server times for phones: always the same ISO format with milliseconds, which every JavaScript engine can read.
create or replace function private.iso_time(p_time timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select to_char(p_time at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
$$;
revoke execute on function private.iso_time(timestamptz) from public, anon, authenticated;

create table if not exists provider.directory_state (
  id uuid primary key default gen_random_uuid(),
  singleton boolean not null default true unique check (singleton),
  version text,
  facilities jsonb not null default '[]'::jsonb,
  facility_count integer not null default 0 check (facility_count between 0 and 2000),
  -- When the copy was last confirmed to match the live directory. Null = never published.
  checked_at timestamptz,
  hold_id uuid,
  hold_reason text check (hold_reason in ('empty', 'too_many')),
  hold_count integer,
  held_at timestamptz,
  -- Moves at every run, also during a hold, but not after DIRECTORY_CLOCK_ERROR: shows whether the job still works.
  last_attempt_at timestamptz,
  -- Large drops: compared with the highest count of this 24-hour window and the one before (24 to 48 hours), so a
  -- drop in steps is seen too, also when a window ends in the middle of it.
  peak_count integer not null default 0,
  previous_peak integer not null default 0,
  window_started_at timestamptz,
  -- Places that left the list in the last 48 hours and are not back: [{ id, name, left_at }].
  left_places jsonb not null default '[]'::jsonb,
  drop_id uuid,
  drop_from integer,
  drop_to integer,
  dropped_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint directory_state_published check ((version is null) = (checked_at is null)),
  constraint directory_state_hold check (
    (hold_id is null) = (hold_reason is null) and (hold_id is null) = (hold_count is null)
    and (hold_id is null) = (held_at is null)),
  constraint directory_state_drop check (
    (drop_id is null) = (drop_from is null) and (drop_id is null) = (drop_to is null)
    and (drop_id is null) = (dropped_at is null))
);
comment on table provider.directory_state is
  'The published directory copy (public fields only) and any hold. Read through api functions only.';
select private.add_row_triggers('provider.directory_state', array['version', 'facilities', 'facility_count',
  'checked_at', 'hold_id', 'hold_reason', 'hold_count', 'held_at', 'last_attempt_at', 'peak_count', 'previous_peak', 'window_started_at', 'left_places',
  'drop_id', 'drop_from', 'drop_to', 'dropped_at']);
alter table provider.directory_state enable row level security;
alter table provider.directory_state force row level security;
revoke all on provider.directory_state from public, anon, authenticated, service_role;
insert into provider.directory_state (singleton) values (true) on conflict (singleton) do nothing;

-- Why an admin confirmed an empty list. Not in the audit log, which can never be corrected.
create table if not exists provider.directory_confirmation (
  id uuid primary key default gen_random_uuid(),
  hold_id uuid not null unique,
  reason text not null check (char_length(reason) between 3 and 500),
  confirmed_by uuid not null references identity.user_account (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table provider.directory_confirmation is 'Append-only: confirmed empty directory lists (0022).';
select private.add_row_triggers('provider.directory_confirmation', '{}');
alter table provider.directory_confirmation enable row level security;
alter table provider.directory_confirmation force row level security;
revoke all on provider.directory_confirmation from public, anon, authenticated, service_role;
grant select on provider.directory_confirmation to authenticated;
drop policy if exists directory_confirmation_select on provider.directory_confirmation;
create policy directory_confirmation_select on provider.directory_confirmation
  for select to authenticated
  using ((select private.is_credential_reviewer()));

alter table notification.outbox drop constraint if exists outbox_template_code_check;
alter table notification.outbox add constraint outbox_template_code_check check (template_code in (
  'credential_expiring', 'credential_expired', 'verification_decision', 'practitioner_activated',
  'affiliation_requested', 'affiliation_decided', 'affiliation_withdrawn', 'role_ended', 'practitioner_suspended',
  'staff_activated', 'document_quarantined', 'directory_held', 'directory_dropped', 'directory_removal', 'directory_restored'));
alter table notification.outbox drop constraint if exists outbox_entity_table_check;
alter table notification.outbox add constraint outbox_entity_table_check check (entity_table in (
  'provider.credential', 'provider.practitioner', 'provider.verification_review', 'provider.affiliation',
  'provider.practitioner_role', 'provider.directory_state', 'provider.directory_removal'));

-- Publishes the live directory. Returns 'published', or why it is on hold:
--   too_many: more than 2,000 places. Never cut short, and nobody can override it.
--   empty:    no place left after a list that had some. Only api.confirm_empty_directory allows it.
-- The hold ends by itself once the live list is acceptable again. Platform admins are notified about each new hold,
-- and once a day while it lasts.
-- A large drop (at least half of the places, and at least 5) is published, with one notice: never blocked. For 24
-- hours, only a worse drop sends another one, so a count that goes up and down does not bury other notices.
-- version = hash of the format and content, always in UTC: same data, same version.
create or replace function private.publish_directory(p_allow_empty boolean default false)
returns text
language plpgsql
security definer
set search_path = ''
set timezone = 'UTC'
as $$
declare
  v_state provider.directory_state;
  v_facilities jsonb;
  v_count integer;
  v_version text;
  v_hold text;
  v_now timestamptz;
  v_peak integer;
  v_alert boolean;
begin
  -- Locked first: the list is then read after any other run has finished. Every update below has a WHERE clause:
  -- API sessions on hosted projects refuse updates without one (safeupdate).
  select * into strict v_state from provider.directory_state for update;
  -- After the lock and before the list is read: never later than what it says. now() could be earlier than a run
  -- that finished meanwhile.
  v_now := clock_timestamp();
  if v_state.checked_at > v_now + interval '5 minutes' then
    -- A wrong server clock once gave a date in the future. Phones refuse older dates, so this needs a person.
    raise exception 'DIRECTORY_CLOCK_ERROR' using errcode = '55000';
  end if;
  v_now := greatest(v_now, v_state.checked_at);
  update provider.directory_state set last_attempt_at = v_now where id = v_state.id;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'name', e.name, 'facility_type', e.facility_type, 'services', e.services,
      'address', e.address, 'town', e.town, 'region', e.region, 'hours', e.hours,
      'hours_updated_at', private.iso_time(e.hours_updated_at), 'hours_source', e.hours_source,
      'phone', e.phone, 'last_verified_at', private.iso_time(e.last_verified_at), 'last_verified_source', e.last_verified_source,
      'lat', round(extensions.st_y(e.pos::extensions.geometry)::numeric, 5),
      'lng', round(extensions.st_x(e.pos::extensions.geometry)::numeric, 5)
    ) order by e.id), '[]'::jsonb)
  into v_facilities
  from private.directory_entries() as e;
  v_count := jsonb_array_length(v_facilities);

  if v_count > 2000 then
    v_hold := 'too_many';
  elsif v_count = 0 and v_state.facility_count > 0 and not p_allow_empty then
    v_hold := 'empty';
  end if;

  if v_hold is not null then
    if v_state.hold_reason is distinct from v_hold then
      v_state.hold_id := gen_random_uuid();
      update provider.directory_state
         set hold_id = v_state.hold_id, hold_reason = v_hold, hold_count = v_count, held_at = now()
       where id = v_state.id;
      perform private.log_event('denied', 'provider', 'directory_state', v_state.id,
        p_reason => 'directory_held:' || v_hold, p_outcome => 'denied');
    elsif v_state.hold_count <> v_count then
      update provider.directory_state set hold_count = v_count where id = v_state.id;
    end if;
    perform private.notify(a.id, 'directory_held', 'provider.directory_state', v_state.hold_id, current_date)
    from private.credential_admin_ids() as a (id);
    return v_hold;
  end if;

  v_version := md5('1|' || v_facilities::text);
  if v_version is distinct from v_state.version then
    update provider.directory_state
       set left_places = (
             select coalesce(jsonb_agg(x.place order by x.place ->> 'left_at' desc, x.place ->> 'id'), '[]'::jsonb)
             from (
               select p.value as place from jsonb_array_elements(v_state.left_places) as p
               where (p.value ->> 'left_at')::timestamptz > v_now - interval '48 hours'
                 and not exists (select 1 from jsonb_array_elements(v_state.facilities) as c
                                 where c.value ->> 'id' = p.value ->> 'id')
               union all
               select jsonb_build_object('id', c.value ->> 'id', 'name', c.value ->> 'name',
                 'left_at', private.iso_time(v_now))
               from jsonb_array_elements(v_state.facilities) as c
             ) as x
             where not exists (select 1 from jsonb_array_elements(v_facilities) as n
                               where n.value ->> 'id' = x.place ->> 'id')),
           version = v_version, facilities = v_facilities, facility_count = v_count, checked_at = v_now,
           hold_id = null, hold_reason = null, hold_count = null, held_at = null
     where id = v_state.id;
  else
    -- The unchanged list is not written again.
    update provider.directory_state
       set checked_at = v_now, hold_id = null, hold_reason = null, hold_count = null, held_at = null
     where id = v_state.id;
  end if;

  v_peak := greatest(v_state.peak_count, v_state.previous_peak);
  v_alert := v_count > 0 and v_count * 2 <= v_peak and v_peak - v_count >= 5
    and (v_state.dropped_at is null or v_state.dropped_at < v_now - interval '24 hours'
         or v_count < v_state.drop_to);
  if v_count = 0 or v_alert then
    -- Reported, or an empty list that an admin has just confirmed: the comparison starts again from here.
    update provider.directory_state
       set peak_count = v_count, previous_peak = v_count, window_started_at = v_now
     where id = v_state.id;
  elsif v_state.window_started_at is null or v_state.window_started_at < v_now - interval '24 hours' then
    update provider.directory_state
       set previous_peak = case when v_state.window_started_at > v_now - interval '48 hours'
             then v_state.peak_count else v_count end,
           peak_count = v_count, window_started_at = v_now
     where id = v_state.id;
  elsif v_count > v_state.peak_count then
    update provider.directory_state set peak_count = v_count where id = v_state.id;
  end if;
  if v_alert then
    v_state.drop_id := gen_random_uuid();
    update provider.directory_state
       set drop_id = v_state.drop_id, drop_from = v_peak, drop_to = v_count, dropped_at = v_now
     where id = v_state.id;
    perform private.log_event('amend', 'provider', 'directory_state', v_state.id,
      p_reason => format('directory_large_drop:%s>%s', v_peak, v_count));
    perform private.notify(a.id, 'directory_dropped', 'provider.directory_state', v_state.drop_id, current_date)
    from private.credential_admin_ids() as a (id);
  end if;
  return 'published';
end;
$$;
revoke execute on function private.publish_directory(boolean) from public, anon, authenticated;

-- For phones. Every place that was ever removed: restored ones stay in it (active = false), because phones hide the
-- copies that were checked before the removal. Never a reason or an admin.
create or replace function private.directory_removal_list()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'places', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.location_id, 'removed_at', private.iso_time(s.removed_at), 'active', s.active) order by s.location_id)
      from private.directory_removal_state() as s), '[]'::jsonb));
$$;
revoke execute on function private.directory_removal_list() from public, anon, authenticated;

-- Small and separate from the copy, so it arrives during a hold and on slow networks.
create or replace function api.directory_removals()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_answer jsonb;
begin
  perform private.directory_call('removals', false);
  v_answer := private.directory_removal_list();
  perform private.directory_call('removals', true);
  return v_answer;
end;
$$;
revoke execute on function api.directory_removals() from public;
grant execute on function api.directory_removals() to anon, authenticated;

-- A phone that already has this version gets only the confirmation, so it can show when the list was last checked
-- without downloading it again. generated_at = checked_at, never the time of the call. updates_paused: on hold, not
-- checked for 30 minutes, or dated in the future. server_time only measures the error of the phone's clock and is never shown as a date.
create or replace function api.directory_snapshot(known_version text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set timezone = 'UTC'
as $$
declare
  v_answer jsonb;
begin
  perform private.directory_call('snapshot', false);
  select jsonb_build_object(
    'schema', 1,
    'version', s.version,
    'generated_at', private.iso_time(s.checked_at),
    'server_time', private.iso_time(clock_timestamp()),
    'updates_paused', s.hold_id is not null
      or s.checked_at < clock_timestamp() - interval '30 minutes'
      -- Publishing has stopped with DIRECTORY_CLOCK_ERROR.
      or s.checked_at > clock_timestamp() + interval '5 minutes',
    'removals', private.directory_removal_list(),
    'count', s.facility_count,
    'unchanged', coalesce(known_version = s.version, false),
    'facilities', case when known_version = s.version then null else s.facilities end)
  into v_answer
  from provider.directory_state as s
  where s.checked_at is not null;
  if v_answer is null then
    raise exception 'DIRECTORY_NOT_PUBLISHED' using errcode = '55000';
  end if;
  perform private.directory_call('snapshot', true);
  return v_answer;
end;
$$;
revoke execute on function api.directory_snapshot(text) from public;
grant execute on function api.directory_snapshot(text) to anon, authenticated;

-- ── Platform admin (MFA): state of the copy, and confirming an empty list ───────────────────────────
create or replace function api.directory_status()
returns table (facility_count integer, checked_at timestamptz, hold_id uuid, hold_reason text, hold_count integer,
  held_at timestamptz, last_attempt_at timestamptz, drop_from integer, drop_to integer, dropped_at timestamptz,
  left_places jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select s.facility_count, s.checked_at, s.hold_id, s.hold_reason, s.hold_count, s.held_at,
      s.last_attempt_at, s.drop_from, s.drop_to, s.dropped_at,
      (select coalesce(jsonb_agg(p.value), '[]'::jsonb) from jsonb_array_elements(s.left_places) as p
       where (p.value ->> 'left_at')::timestamptz > clock_timestamp() - interval '48 hours')
    from provider.directory_state as s;
end;
$$;
revoke execute on function api.directory_status() from public, anon;
grant execute on function api.directory_status() to authenticated;

-- Only for the hold the admin was shown, and only if the live list is still empty now.
create or replace function api.confirm_empty_directory(p_hold_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state provider.directory_state;
  v_result text;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_reason is null or char_length(v_reason) < 3 then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  select * into strict v_state from provider.directory_state for update;
  if p_hold_id is null or v_state.hold_id is distinct from p_hold_id or v_state.hold_reason <> 'empty'
     or exists (select 1 from private.directory_entries()) then
    raise exception 'DIRECTORY_CHANGED' using errcode = '22023';
  end if;
  -- If a place was listed since that check, everything is undone: nobody confirmed that list.
  -- Two statements: one statement cannot see what its own function call changed.
  v_result := private.publish_directory(true);
  if v_result <> 'published'
     or not exists (select 1 from provider.directory_state as s where s.facility_count = 0) then
    raise exception 'DIRECTORY_CHANGED' using errcode = '22023';
  end if;
  insert into provider.directory_confirmation (hold_id, reason, confirmed_by)
  values (p_hold_id, left(v_reason, 500), auth.uid());
  perform private.log_event('amend', 'provider', 'directory_state', v_state.id,
    p_reason => 'empty_directory_confirmed', p_actor_role => 'platform_admin');
end;
$$;
revoke execute on function api.confirm_empty_directory(uuid, text) from public, anon;
grant execute on function api.confirm_empty_directory(uuid, text) to authenticated;

-- Names without accents, apostrophes or punctuation, so "hopital" finds "Hôpital" and any apostrophe matches.
create or replace function private.search_text(p_text text)
returns text
language sql
stable
set search_path = ''
as $$
  select trim(regexp_replace(
    regexp_replace(normalize(lower(coalesce(p_text, '')), nfkd), '[\u0300-\u036f]', '', 'g'),
    '[^[:alnum:]]+', ' ', 'g'));
$$;
revoke execute on function private.search_text(text) from public, anon, authenticated;

-- What an admin sees of a place, as one value: a decision about details that have changed since is refused.
create or replace function private.directory_place_details(p_location_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'name', l.name, 'organization', o.name, 'kind', o.kind, 'address', l.address_text, 'town', l.district,
    'region', l.region, 'phone', coalesce(l.phone, o.phone),
    'lat', round(extensions.st_y(l.position::extensions.geometry)::numeric, 5),
    'lng', round(extensions.st_x(l.position::extensions.geometry)::numeric, 5),
    'services', coalesce((
      select jsonb_agg(distinct s.category order by s.category) from provider.healthcare_service as s
      where s.organization_id = o.id and s.status = 'active' and (s.location_id is null or s.location_id = l.id)
    ), '[]'::jsonb),
    'checked_at', private.iso_time(l.last_verified_at), 'check_source', l.last_verified_source,
    'checked_by', l.last_verified_by)
  from provider.location as l
  join provider.organization as o on o.id = l.organization_id
  where l.id = p_location_id;
$$;
revoke execute on function private.directory_place_details(uuid) from public, anon, authenticated;

-- Places by name (the current name, or the one on phones), whatever their status: a place that has already left the
-- current data can still be on phones. Without a name: removed places, places removed or restored in the last 30
-- days, and places that are only in the published copy. history: every removal and restore, newest first.
create or replace function api.directory_places(p_name text default null)
returns table (location_id uuid, details jsonb, details_version text, published_name text, listed boolean,
  on_phones boolean, removal_id uuid, removed_at timestamptz, can_restore boolean, history jsonb, total bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_name text := private.search_text(p_name);
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_name is not null and char_length(v_name) not between 2 and 100 then
    raise exception 'INVALID_SEARCH' using errcode = '22023';
  end if;
  return query
    with copy as (
      select (f.value ->> 'id')::uuid as place_id, f.value ->> 'name' as copy_name
      from provider.directory_state as s, jsonb_array_elements(s.facilities) as f
    ), live as (
      select e.id as place_id from private.directory_entries() as e
    ), found as (
      select l.id as place_id, l.name as place_name, c.copy_name, o.name as org_name,
        v.place_id is not null as is_live, c.place_id is not null as in_copy,
        r.removal_id as rid, r.removed_at as rat, coalesce(r.active, false) as is_removed, r.acted_at as acted,
        l.last_verified_at > r.removed_at as rechecked
      from provider.location as l
      join provider.organization as o on o.id = l.organization_id
      left join copy as c on c.place_id = l.id
      left join live as v on v.place_id = l.id
      left join private.directory_removal_state() as r on r.location_id = l.id
    ), matching as (
      select f.*, count(*) over () as found_total
      from found as f
      where case when p_name is null
        then f.is_removed or coalesce(f.acted > now() - interval '30 days', false) or (f.in_copy and not f.is_live)
        else strpos(private.search_text(f.place_name), v_name) > 0
          or strpos(private.search_text(f.copy_name), v_name) > 0
          or strpos(private.search_text(f.org_name), v_name) > 0 end
      order by f.is_removed desc, f.acted desc nulls last, f.place_name, f.place_id
      limit 50
    )
    select m.place_id, d.value, md5(d.value::text), m.copy_name, m.is_live, m.in_copy,
      case when m.is_removed then m.rid end, case when m.is_removed then m.rat end,
      coalesce(m.is_removed and m.rechecked, false),
      (select coalesce(jsonb_agg(jsonb_build_object('action', h.action, 'reason', h.reason, 'acted_by', h.acted_by,
         'acted_at', private.iso_time(h.created_at)) order by h.sequence desc), '[]'::jsonb)
       from provider.directory_removal as h where h.location_id = m.place_id),
      m.found_total
    from matching as m
    cross join lateral (select private.directory_place_details(m.place_id) as value) as d
    order by m.is_removed desc, m.acted desc nulls last, m.place_name, m.place_id;
end;
$$;
revoke execute on function api.directory_places(text) from public, anon;
grant execute on function api.directory_places(text) to authenticated;

-- Shared by the two functions below, which run one at a time. It does not publish: a hold or a
-- publishing error must never stop a removal. The reason stays out of the permanent audit log.
create or replace function private.add_directory_removal(
  p_location_id uuid, p_action text, p_removed_at timestamptz, p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into provider.directory_removal (location_id, action, removed_at, reason, acted_by)
  values (p_location_id, p_action, p_removed_at, p_reason, auth.uid())
  returning id into v_id;
  perform private.log_event(case when p_action = 'remove' then 'revoke' else 'grant' end, 'provider', 'location',
    p_location_id, p_reason => 'directory_safety_' || p_action, p_actor_role => 'platform_admin');
  -- The other admins can check it.
  perform private.notify(a.id, case when p_action = 'remove' then 'directory_removal' else 'directory_restored' end,
    'provider.directory_removal', v_id, current_date)
  from private.credential_admin_ids() as a (id)
  where a.id <> auth.uid();
end;
$$;
revoke execute on function private.add_directory_removal(uuid, text, timestamptz, text)
  from public, anon, authenticated;

create or replace function api.remove_directory_place(p_location_id uuid, p_details_version text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_removed_at timestamptz;
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_reason is null or char_length(v_reason) < 3 then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('directory_removal', 0));
  if p_details_version is null
     or p_details_version is distinct from md5(private.directory_place_details(p_location_id)::text)
     or exists (select 1 from private.directory_removal_state() as r where r.location_id = p_location_id and r.active) then
    raise exception 'DIRECTORY_CHANGED' using errcode = '22023';
  end if;
  -- After the lock, and later than every check and removal that is known: the server's clock may once have been ahead.
  -- The published copy is read without a lock, so a removal never waits for publishing. Not covered: a check dated in
  -- the future that was published, replaced before this removal, and is still on an offline phone.
  select greatest(
      clock_timestamp(),
      l.last_verified_at,
      (select max((f.value ->> 'last_verified_at')::timestamptz) + interval '1 millisecond'
       from provider.directory_state as s, jsonb_array_elements(s.facilities) as f
       where f.value ->> 'id' = p_location_id::text),
      (select max(r.removed_at) + interval '1 millisecond' from provider.directory_removal as r
       where r.location_id = p_location_id))
    into strict v_removed_at
  from provider.location as l where l.id = p_location_id;
  perform private.add_directory_removal(p_location_id, 'remove', v_removed_at, left(v_reason, 500));
end;
$$;
revoke execute on function api.remove_directory_place(uuid, text, text) from public, anon;
grant execute on function api.remove_directory_place(uuid, text, text) to authenticated;

-- Records that a removed place was checked again: only for the removal and the details that the admin was shown. It
-- changes no detail (a wrong one must be corrected first) and does not restore the place.
create or replace function api.record_directory_check(p_removal_id uuid, p_details_version text, p_source text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place uuid;
  v_removed_at timestamptz;
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_source is null or p_source not in ('facility_declaration', 'phone_call', 'site_visit') then
    raise exception 'a source is required' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('directory_removal', 0));
  select r.location_id, r.removed_at into v_place, v_removed_at
  from private.directory_removal_state() as r where r.removal_id = p_removal_id and r.active;
  if v_place is null then
    raise exception 'DIRECTORY_CHANGED' using errcode = '22023';
  end if;
  perform 1 from provider.location as l where l.id = v_place for update;
  if p_details_version is null
     or p_details_version is distinct from md5(private.directory_place_details(v_place)::text) then
    raise exception 'DIRECTORY_CHANGED' using errcode = '22023';
  end if;
  if now() <= v_removed_at then
    -- Only after a clock error: the removal is dated in the future.
    raise exception 'NEW_CHECK_REQUIRED' using errcode = '22023';
  end if;
  update provider.location
     set last_verified_at = now(), last_verified_by = auth.uid(), last_verified_source = p_source
   where id = v_place;
  perform private.log_event('amend', 'provider', 'location', v_place,
    p_reason => 'directory_check:' || p_source, p_actor_role => 'platform_admin');
end;
$$;
revoke execute on function api.record_directory_check(uuid, text, text) from public, anon;
grant execute on function api.record_directory_check(uuid, text, text) to authenticated;

-- Only the removal and the details (with the new check) that the admin was shown.
create or replace function api.restore_directory_place(p_removal_id uuid, p_details_version text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place uuid;
  v_removed_at timestamptz;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_reason is null or char_length(v_reason) < 3 then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('directory_removal', 0));
  select r.location_id, r.removed_at into v_place, v_removed_at
  from private.directory_removal_state() as r where r.removal_id = p_removal_id and r.active;
  if v_place is null then
    raise exception 'DIRECTORY_CHANGED' using errcode = '22023';
  end if;
  perform 1 from provider.location as l where l.id = v_place for update;
  if p_details_version is null
     or p_details_version is distinct from md5(private.directory_place_details(v_place)::text) then
    raise exception 'DIRECTORY_CHANGED' using errcode = '22023';
  end if;
  if not exists (select 1 from provider.location as l where l.id = v_place and l.last_verified_at > v_removed_at) then
    raise exception 'NEW_CHECK_REQUIRED' using errcode = '22023';
  end if;
  perform private.add_directory_removal(v_place, 'restore', v_removed_at, left(v_reason, 500));
end;
$$;
revoke execute on function api.restore_directory_place(uuid, text, text) from public, anon;
grant execute on function api.restore_directory_place(uuid, text, text) to authenticated;

select private.delete_old_directory_calls();
select private.publish_directory();
select cron.schedule('publish-directory', '*/5 * * * *', $$select private.publish_directory()$$);

grant usage on schema api to anon;
