-- pgTAP: 0035_chw_reference_catchments. The CHW reference gives each organization the catchments it serves.
begin;

create extension if not exists pgtap with schema extensions;

select plan(3);

select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-8000-caa000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.ref.chw@jorapha.test'),
  ('00000000-0000-4000-8000-caa000000009', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tap.ref.admin@jorapha.test');
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status, phone) values
  ('00000000-0000-4000-8000-cab000000001', 'community_programme', 'TAP Ref North', 'verified',
   '00000000-0000-4000-8000-caa000000009', now(), 'active', '+237222000011'),
  ('00000000-0000-4000-8000-cab000000002', 'community_programme', 'TAP Ref South', 'verified',
   '00000000-0000-4000-8000-caa000000009', now(), 'active', '+237222000022');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-caa000000001', 'chw', '00000000-0000-4000-8000-cab000000001', '00000000-0000-4000-8000-caa000000009'),
  ('00000000-0000-4000-8000-caa000000001', 'chw', '00000000-0000-4000-8000-cab000000002', '00000000-0000-4000-8000-caa000000009');
insert into community.catchment (id, organization_id, name) values
  ('00000000-0000-4000-8000-cac000000001', '00000000-0000-4000-8000-cab000000001', 'TAP ref catchment N'),
  ('00000000-0000-4000-8000-cac000000002', '00000000-0000-4000-8000-cab000000002', 'TAP ref catchment S');
insert into community.chw_assignment (user_account_id, catchment_id, valid_from) values
  ('00000000-0000-4000-8000-caa000000001', '00000000-0000-4000-8000-cac000000001', now()),
  ('00000000-0000-4000-8000-caa000000001', '00000000-0000-4000-8000-cac000000002', now());

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-caa000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select set_config('tap.ref', api.chw_reference()::text, true);
select is(jsonb_array_length(current_setting('tap.ref')::jsonb -> 'organizations'), 2,
  'a CHW of two organizations gets both');
select is((select o ->> 'phone' from jsonb_array_elements(current_setting('tap.ref')::jsonb -> 'organizations') as o
  where o -> 'catchment_ids' ? '00000000-0000-4000-8000-cac000000002'), '+237222000022',
  'the facility of the south catchment is the south organization');
select is((select count(*)::int from jsonb_array_elements(current_setting('tap.ref')::jsonb -> 'organizations') as o
  where o -> 'catchment_ids' ? '00000000-0000-4000-8000-cac000000001'
    and o -> 'catchment_ids' ? '00000000-0000-4000-8000-cac000000002'), 0,
  'no organization claims both catchments');
reset role;

select * from finish();
rollback;
