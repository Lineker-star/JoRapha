-- pgTAP: playbook Step 2.4 exit check, "nearest-facility query < 300 ms on seed data".
-- Times api.nearby_facilities on the seed data, then on a synthetic load far larger than the pilot (5,000 places,
-- 2,000 of them within 25 km of Bertoua, so every search fills its 50 results). Each case runs 40 times after
-- one warm-up call; the 95th percentile must stay under 300 ms. The timings are raised as notices, so the
-- CI log holds the numbers recorded in docs/perf/directory.md. Everything is rolled back.
--
-- The function is security definer, so the caller's role does not change its plan; it is timed as the test owner.
begin;

create extension if not exists pgtap with schema extensions;

select plan(5);

create temporary table timing (label text not null, ms double precision not null);

create function pg_temp.time_search(p_label text, p_lat double precision, p_lng double precision,
  p_radius double precision, p_service text, p_runs integer)
returns void
language plpgsql
as $$
declare
  v_start timestamptz;
begin
  perform api.nearby_facilities(p_lat, p_lng, p_radius, p_service); -- warm-up
  for i in 1..p_runs loop
    v_start := clock_timestamp();
    -- A slightly different point each time, as different patients would send.
    perform api.nearby_facilities(p_lat + (i % 7) * 0.01, p_lng - (i % 5) * 0.01, p_radius, p_service);
    insert into pg_temp.timing values (p_label, extract(epoch from clock_timestamp() - v_start) * 1000);
  end loop;
end;
$$;

create function pg_temp.p95(p_label text)
returns double precision
language sql
as $$
  select percentile_cont(0.95) within group (order by t.ms) from pg_temp.timing as t where t.label = p_label;
$$;

-- 1. Seed data only.
select pg_temp.time_search('seed', 4.58, 13.68, 25, null, 40);
select ok(pg_temp.p95('seed') < 300,
  format('seed data: 95th percentile under 300 ms (%s ms)', round(pg_temp.p95('seed')::numeric, 1)));

-- 2. Synthetic load: 5,000 verified, active places. Fake names and undiallable +2370… numbers.
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status, phone)
select ('00000000-0000-4000-9000-' || lpad(to_hex(g), 12, '0'))::uuid,
  (array['hospital', 'health_centre', 'clinic', 'laboratory', 'pharmacy'])[1 + g % 5],
  'Load test place ' || g || ' (synthetic)', 'verified', '00000000-0000-4000-8000-000000000051', now(), 'active',
  '+2370' || lpad(g::text, 8, '0')
from generate_series(1, 5000) as g;

-- Services before places, as in seed.sql.
insert into provider.healthcare_service (organization_id, category)
select ('00000000-0000-4000-9000-' || lpad(to_hex(g), 12, '0'))::uuid,
  (array['general_consultation', 'maternity', 'vaccination', 'laboratory', 'pharmacy'])[1 + g % 5]
from generate_series(1, 5000) as g;

-- 2,000 within about 25 km of Bertoua; 3,000 spread over the East, Adamawa and North regions.
insert into provider.location (organization_id, name, address_text, district, region, position, position_source,
  last_verified_at, last_verified_by, last_verified_source)
select ('00000000-0000-4000-9000-' || lpad(to_hex(g), 12, '0'))::uuid, 'Load test place ' || g || ' (synthetic)',
  'Synthetic address', 'Synthetic', 'Est',
  extensions.st_setsrid(case
    when g <= 2000 then extensions.st_makepoint(13.68 + ((g * 37) % 400 - 200) / 1000.0,
                                                 4.58 + ((g * 53) % 400 - 200) / 1000.0)
    else extensions.st_makepoint(12.0 + ((g * 31) % 3000) / 1000.0, 3.0 + ((g * 17) % 8000) / 1000.0)
  end, 4326)::extensions.geography,
  'synthetic load test', now() - interval '3 days', '00000000-0000-4000-8000-000000000051', 'phone_call'
from generate_series(1, 5000) as g;

analyze provider.organization;
analyze provider.location;
analyze provider.healthcare_service;

select cmp_ok(
  (select count(*) from private.directory_entries(null)), '>=', 5000::bigint,
  'the synthetic places are listed in the directory'
);
select is(
  jsonb_array_length(api.nearby_facilities(4.58, 13.68, 25) -> 'facilities'), 51,
  'a search near Bertoua now fills its 50 results (and one to know there are more)'
);

select pg_temp.time_search('load-25km', 4.58, 13.68, 25, null, 40);
select ok(pg_temp.p95('load-25km') < 300,
  format('5,000 places, 25 km around Bertoua: 95th percentile under 300 ms (%s ms)',
    round(pg_temp.p95('load-25km')::numeric, 1)));

select pg_temp.time_search('load-200km-service', 4.58, 13.68, 200, 'maternity', 40);
select ok(pg_temp.p95('load-200km-service') < 300,
  format('5,000 places, widest search (200 km) with a service filter: 95th percentile under 300 ms (%s ms)',
    round(pg_temp.p95('load-200km-service')::numeric, 1)));

-- The numbers for docs/perf/directory.md, as notices in the CI log (pg_prove hides passing test names).
do $$
declare
  r record;
begin
  for r in
    select t.label, round(percentile_cont(0.5) within group (order by t.ms)::numeric, 1) as median,
      round(percentile_cont(0.95) within group (order by t.ms)::numeric, 1) as p95, round(max(t.ms)::numeric, 1) as worst
    from pg_temp.timing as t group by t.label order by t.label
  loop
    raise notice 'directory latency %: median % ms, p95 % ms, max % ms', r.label, r.median, r.p95, r.worst;
  end loop;
end;
$$;

select * from finish();
rollback;
