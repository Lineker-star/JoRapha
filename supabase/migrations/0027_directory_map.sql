-- 0027_directory_map: playbook Step 2.4 map view. api.nearby_facilities (0022) also returns each facility's position
-- (public reference data, already in the phones' directory copy) so the web map can place it. Nothing else changes.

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
      'distance_km', round((f.metres / 1000)::numeric, 1),
      -- Public reference data, as in the phones' copy: the map places the facility.
      'lat', round(extensions.st_y(f.pos::extensions.geometry)::numeric, 5),
      'lng', round(extensions.st_x(f.pos::extensions.geometry)::numeric, 5)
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
