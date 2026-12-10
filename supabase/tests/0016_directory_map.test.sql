-- pgTAP: 0027_directory_map. The web search also returns each facility's position, for the map (Step 2.4).
-- Uses the synthetic facilities of seed.sql (Bertoua, Batouri, Abong-Mbang).
begin;

create extension if not exists pgtap with schema extensions;

select plan(3);

set local role anon;
select ok(jsonb_array_length(api.nearby_facilities(4.58, 13.68, 50) -> 'facilities') > 0,
  'a visitor finds the seeded facilities near Bertoua');
select ok((select bool_and((f ->> 'lat') is not null and (f ->> 'lng') is not null)
  from jsonb_array_elements(api.nearby_facilities(4.58, 13.68, 50) -> 'facilities') as f),
  'every result carries its position for the map');
select ok((select bool_and(abs((f ->> 'lat')::numeric - 4.58) < 1 and abs((f ->> 'lng')::numeric - 13.68) < 1)
  from jsonb_array_elements(api.nearby_facilities(4.58, 13.68, 50) -> 'facilities') as f),
  'and the positions are the real ones, near the search');
reset role;

select * from finish();
rollback;
