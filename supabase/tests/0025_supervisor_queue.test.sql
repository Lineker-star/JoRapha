-- pgTAP: 0036_supervisor_queue_followups. A follow-up stays open; "all" is most recent first; history is returned.
begin;

create extension if not exists pgtap with schema extensions;

select plan(5);

select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-cba00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.queue.' || n || '@jorapha.test'
from unnest(array['1', '5', '9']) as n;
insert into identity.person (user_account_id, family_name, given_names, sex)
select ('00000000-0000-4000-8000-cba00000000' || n)::uuid, 'Queue', 'Person ' || n, 'female'
from unnest(array['1', '5']) as n;
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-cbb000000001', 'community_programme', 'TAP Queue Programme', 'verified',
   '00000000-0000-4000-8000-cba000000009', now(), 'active');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-cba000000001', 'chw', '00000000-0000-4000-8000-cbb000000001', '00000000-0000-4000-8000-cba000000009'),
  ('00000000-0000-4000-8000-cba000000005', 'chw_supervisor', '00000000-0000-4000-8000-cbb000000001', '00000000-0000-4000-8000-cba000000009');
insert into community.catchment (id, organization_id, name) values
  ('00000000-0000-4000-8000-cbc000000001', '00000000-0000-4000-8000-cbb000000001', 'TAP queue catchment');
insert into community.chw_assignment (user_account_id, catchment_id, valid_from) values
  ('00000000-0000-4000-8000-cba000000001', '00000000-0000-4000-8000-cbc000000001', now());
insert into community.household (id, catchment_id, name_or_head) values
  ('00000000-0000-4000-8000-cbf000000001', '00000000-0000-4000-8000-cbc000000001', 'Queue household');
-- Approve the starter content directly (fixture) and insert two visits as the database owner.
update content.form_definition set status = 'approved', approval_reference = 'TAP', approved_by = '00000000-0000-4000-8000-cba000000009',
  approved_on = current_date where code = 'household_screening' and version = 1;
update community.activity_type set status = 'approved', approval_reference = 'TAP', approved_by = '00000000-0000-4000-8000-cba000000009',
  approved_on = current_date where code = 'household_visit';
-- The row stamp sets created_at itself: switched off for this fixture so the two visits have different times.
alter table community.visit disable trigger a_stamp_row;
insert into community.visit (id, household_id, catchment_id, chw_user_id, activity_code, form_id, answers, danger_signs, created_at)
select ('00000000-0000-4000-8000-cb900000000' || n)::uuid, '00000000-0000-4000-8000-cbf000000001',
  '00000000-0000-4000-8000-cbc000000001', '00000000-0000-4000-8000-cba000000001', 'household_visit',
  (select id from content.form_definition where code = 'household_screening' and version = 1),
  case when n = 1 then '{"convulsions": true}'::jsonb else '{}'::jsonb end,
  case when n = 1 then array['convulsions'] else '{}'::text[] end,
  now() - (n || ' hours')::interval
from generate_series(1, 2) as n;
alter table community.visit enable trigger a_stamp_row;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-cba000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.review_visit('00000000-0000-4000-8000-cb9000000001', 'follow_up', 'Go back tomorrow')$$,
  'the supervisor asks for follow-up on the danger-sign visit');
select is(api.supervisor_visits() -> 'visits' -> 0 ->> 'id', '00000000-0000-4000-8000-cb9000000001',
  'a follow-up stays in the open queue, danger signs first');
select is((api.supervisor_overview() -> 'chws' -> 0 ->> 'danger_to_review')::int, 1,
  'and in the overview counts');
select is(api.supervisor_visits('all', 1) -> 'visits' -> 0 ->> 'id', '00000000-0000-4000-8000-cb9000000001',
  '"all" lists the most recent first');
select is((api.supervisor_visits('all', 1) ->> 'has_more')::boolean, true, 'and says when more exist');
reset role;

select * from finish();
rollback;
