-- pgTAP: 0047_activity_report. Counts by month for facility and platform admins, small numbers hidden.
--   users …f5a00000000N  1 platform admin · 2 facility admin of A · 3 facility admin of B · 4 clinician D · 5 patient P
--   two months ago: 3 completed visits at A (hidden); last month: 7 completed at A, 5 of them by video
begin;

create extension if not exists pgtap with schema extensions;

select plan(34);

insert into provider.profession (code, label_fr, label_en, approval_reference, approved_on)
values ('tap_report', 'TAP', 'TAP', 'TAP test only', current_date);
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on)
values ('tap_report', 'doctor', 'TAP test only', current_date);
create function private.tap_report_verify() returns trigger language plpgsql security definer set search_path = ''
as $f$ begin
  insert into provider.profession_verification (practitioner_id, profession_code, official_source, credential_ids, reviewer_id)
  values (new.id, 'tap_report', 'TAP test only', '{}', (select u.id from identity.user_account as u order by u.id limit 1));
  return null;
end $f$;
create trigger a_tap_report_verify after insert on provider.practitioner
  for each row execute function private.tap_report_verify();
select set_config('request.jwt.claims', '', true);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-f5a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.report.' || n || '@jorapha.test'
from generate_series(1, 5) as n;
insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date)
select ('00000000-0000-4000-8000-f5c00000000' || n)::uuid, ('00000000-0000-4000-8000-f5a00000000' || n)::uuid,
  'Report', 'Secretperson ' || n, 'female', '1985-03-02'
from generate_series(1, 5) as n;
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status) values
  ('00000000-0000-4000-8000-f5b000000001', 'health_centre', 'TAP Report Centre', 'verified',
   '00000000-0000-4000-8000-f5a000000001', now(), 'active'),
  ('00000000-0000-4000-8000-f5b000000002', 'health_centre', 'TAP Report Other', 'verified',
   '00000000-0000-4000-8000-f5a000000001', now(), 'active');
insert into provider.location (id, organization_id, name) values
  ('00000000-0000-4000-8000-f5b100000001', '00000000-0000-4000-8000-f5b000000001', 'TAP Report site');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-f5a000000001', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-f5a000000002', 'facility_admin', '00000000-0000-4000-8000-f5b000000001',
   '00000000-0000-4000-8000-f5a000000001'),
  ('00000000-0000-4000-8000-f5a000000003', 'facility_admin', '00000000-0000-4000-8000-f5b000000002',
   '00000000-0000-4000-8000-f5a000000001'),
  ('00000000-0000-4000-8000-f5a000000004', 'clinician', '00000000-0000-4000-8000-f5b000000001',
   '00000000-0000-4000-8000-f5a000000001');
insert into patient.patient (id, person_id) values
  ('00000000-0000-4000-8000-f5d000000005', '00000000-0000-4000-8000-f5c000000005');
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-f5e000000004', '00000000-0000-4000-8000-f5c000000004', 'Dr Report', 'active');
insert into provider.practitioner_role (id, practitioner_id, organization_id, location_id, role_code) values
  ('00000000-0000-4000-8000-f5e100000004', '00000000-0000-4000-8000-f5e000000004',
   '00000000-0000-4000-8000-f5b000000001', '00000000-0000-4000-8000-f5b100000001', 'doctor');
insert into scheduling.availability_rule (id, practitioner_role_id, practitioner_id, organization_id, location_id,
  channel, weekday, start_time, end_time, slot_minutes, price_xaf, valid_from, status, decided_at, decided_by)
values ('00000000-0000-4000-8000-f5f100000004', '00000000-0000-4000-8000-f5e100000004',
  '00000000-0000-4000-8000-f5e000000004', '00000000-0000-4000-8000-f5b000000001',
  '00000000-0000-4000-8000-f5b100000001', 'in_person', 1, '08:00', '12:00', 30, 5000, current_date, 'approved',
  now(), '00000000-0000-4000-8000-f5a000000001');

-- Slots 1-3 two months ago, 4-10 last month (Cameroon months), one day apart at 10:00.
create function pg_temp.month_start(p_back integer) returns timestamptz language sql as $f$
  select (date_trunc('month', now() at time zone 'Africa/Douala') - p_back * interval '1 month')
    at time zone 'Africa/Douala';
$f$;
insert into scheduling.slot (id, rule_id, practitioner_id, starts_at, ends_at)
select ('00000000-0000-4000-8000-f5f2000000' || lpad(n::text, 2, '0'))::uuid, '00000000-0000-4000-8000-f5f100000004',
  '00000000-0000-4000-8000-f5e000000004',
  pg_temp.month_start(case when n <= 3 then 2 else 1 end) + n * interval '1 day' + interval '10 hours',
  pg_temp.month_start(case when n <= 3 then 2 else 1 end) + n * interval '1 day' + interval '10 hours 30 minutes'
from generate_series(1, 10) as n;
insert into scheduling.appointment (id, idempotency_key, slot_id, rule_id, patient_id, practitioner_id,
  practitioner_role_id, organization_id, location_id, channel, starts_at, ends_at, status, hold_expires_at, requested_by)
select gen_random_uuid(), gen_random_uuid(), s.id, s.rule_id, '00000000-0000-4000-8000-f5d000000005',
  s.practitioner_id, '00000000-0000-4000-8000-f5e100000004', '00000000-0000-4000-8000-f5b000000001',
  '00000000-0000-4000-8000-f5b100000001', case when right(s.id::text, 2)::int >= 6 then 'video' else 'in_person' end,
  s.starts_at, s.ends_at, 'completed', s.starts_at - interval '1 hour', '00000000-0000-4000-8000-f5a000000005'
from scheduling.slot as s where s.rule_id = '00000000-0000-4000-8000-f5f100000004';

create function pg_temp.as_user(p_n integer, p_aal text default 'aal2') returns void language sql as $f$
  select set_config('request.jwt.claims', format(
    '{"sub":"00000000-0000-4000-8000-f5a00000000%s","role":"authenticated","aal":"%s"}', p_n, p_aal), true);
$f$;
select set_config('tap.from', to_char(pg_temp.month_start(2) at time zone 'Africa/Douala', 'YYYY-MM-DD'), true);
select set_config('tap.to', to_char(pg_temp.month_start(1) at time zone 'Africa/Douala', 'YYYY-MM-DD'), true);
create function pg_temp.line(p_report jsonb, p_key text) returns jsonb language sql as $f$
  select l from jsonb_array_elements(p_report -> 'lines') as l where l ->> 'key' = p_key;
$f$;
grant execute on function pg_temp.line(jsonb, text) to authenticated;

select ok(not has_function_privilege('anon', 'api.activity_report(uuid, date, date)', 'execute')
  and has_function_privilege('authenticated', 'api.activity_report(uuid, date, date)', 'execute'),
  'anonymous visitors cannot call it');
select ok(not has_function_privilege('authenticated', 'private.suppressed_line(bigint[], boolean[])', 'execute'),
  'nor the suppression rule directly');

-- ── The suppression rule ────────────────────────────────────────────────────────────────────────
select is(private.suppressed_line(array[3, 7]::bigint[]),
  '{"counts": [null, 7], "total": 8, "at_least": true}'::jsonb,
  'a month from 1 to 4 is hidden; the total says only "at least" the shown months plus one');
select ok(private.suppressed_line(array[4, 11]::bigint[]) = private.suppressed_line(array[1, 11]::bigint[])
  and private.suppressed_line(array[1, 13]::bigint[]) = private.suppressed_line(array[3, 13]::bigint[]),
  'so the hidden month cannot be found from the total');
select is(private.suppressed_line(array[5, 12]::bigint[]),
  '{"counts": [5, 12], "total": 17, "at_least": false}'::jsonb, 'nothing hidden: exact counts and total');
select is(private.suppressed_line(array[0, 0]::bigint[]),
  '{"counts": [0, 0], "total": 0, "at_least": false}'::jsonb, 'zero is shown');
select is(private.suppressed_line(array[2, 0]::bigint[]),
  '{"counts": [null, 0], "total": 1, "at_least": true}'::jsonb, 'a total from 1 to 4 is never shown');
select is(private.suppressed_line(array[8, 0]::bigint[], array[true, true]),
  '{"counts": [null, 0], "total": 1, "at_least": true}'::jsonb,
  'a month can be hidden for another line''s sake, but a zero stays a zero');

-- ── Who may read it ─────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(5, 'aal1');
set local role authenticated;
select throws_ok($$select api.activity_report('00000000-0000-4000-8000-f5b000000001')$$, '42501', 'NOT_ALLOWED',
  'a patient cannot read a facility report');
select throws_ok($$select api.activity_report()$$, '42501', 'NOT_ALLOWED', 'nor the platform report');
reset role;
select pg_temp.as_user(2, 'aal1');
set local role authenticated;
select throws_ok($$select api.activity_report('00000000-0000-4000-8000-f5b000000001')$$, '42501', 'NOT_ALLOWED',
  'a facility admin needs two-step sign-in');
reset role;
select pg_temp.as_user(2);
set local role authenticated;
select throws_ok($$select api.activity_report('00000000-0000-4000-8000-f5b000000002')$$, '42501', 'NOT_ALLOWED',
  'and sees only their own facility');
select throws_ok($$select api.activity_report()$$, '42501', 'NOT_ALLOWED', 'never the whole platform');
reset role;
select pg_temp.as_user(1, 'aal1');
set local role authenticated;
select throws_ok($$select api.activity_report()$$, '42501', 'NOT_ALLOWED', 'a platform admin needs two-step sign-in');
reset role;

-- ── The facility admin of A ─────────────────────────────────────────────────────────────────────
select pg_temp.as_user(2);
set local role authenticated;
select is(jsonb_array_length(api.activity_report('00000000-0000-4000-8000-f5b000000001') -> 'months'), 6,
  'by default the last 6 months');
select is(api.activity_report('00000000-0000-4000-8000-f5b000000001') ->> 'partial_month',
  to_char(now() at time zone 'Africa/Douala', 'YYYY-MM'), 'and this month is marked as counted so far');
select set_config('tap.report', api.activity_report('00000000-0000-4000-8000-f5b000000001',
  current_setting('tap.from')::date, current_setting('tap.to')::date)::text, true);
select is(current_setting('tap.report')::jsonb -> 'months', jsonb_build_array(
  left(current_setting('tap.from'), 7), left(current_setting('tap.to'), 7)), 'the months asked for');
select is(pg_temp.line(current_setting('tap.report')::jsonb, 'appointments_completed') -> 'counts',
  '[null, 7]'::jsonb, '3 visits are hidden, 7 are shown');
select is(pg_temp.line(current_setting('tap.report')::jsonb, 'appointments_completed') -> 'total', '8'::jsonb,
  'the total is at least the shown months plus one');
select ok((pg_temp.line(current_setting('tap.report')::jsonb, 'appointments_completed') ->> 'at_least')::boolean,
  'and marked as such');
select is(pg_temp.line(current_setting('tap.report')::jsonb, 'appointments_remote') -> 'counts', '[0, null]'::jsonb,
  '5 video visits of 7 are hidden: they would show the 2 in person');
select is(pg_temp.line(current_setting('tap.report')::jsonb, 'appointments_remote') -> 'total', '1'::jsonb,
  'and their total says only at least 1');
select is(current_setting('tap.report')::jsonb -> 'partial_month', 'null'::jsonb,
  'a report of past months has no month counted so far');
select is(pg_temp.line(current_setting('tap.report')::jsonb, 'appointments_no_show') -> 'counts', '[0, 0]'::jsonb,
  'no missed visit: zero');
select is(jsonb_array_length(current_setting('tap.report')::jsonb -> 'lines'), 10, 'ten lines');
select ok(position('f5d000000005' in current_setting('tap.report')) = 0
  and position('Secretperson' in current_setting('tap.report')) = 0, 'no patient and no person in it');
select is(current_setting('tap.report')::jsonb -> 'facilities', 'null'::jsonb, 'no list of other facilities');
select throws_ok(format($$select api.activity_report('00000000-0000-4000-8000-f5b000000001', %L::date - 365, %L)$$,
  current_setting('tap.to'), current_setting('tap.to')), '22023', 'INVALID', 'at most 12 months');
select throws_ok($$select api.activity_report('00000000-0000-4000-8000-f5b000000001', null,
  (current_date + 40))$$, '22023', 'INVALID', 'never a month to come');
select throws_ok(format($$select api.activity_report('00000000-0000-4000-8000-f5b000000001', %L, %L)$$,
  current_setting('tap.to'), current_setting('tap.from')), '22023', 'INVALID', 'and a period in order');
reset role;
select ok(exists (select 1 from audit.audit_event where actor_user_id = '00000000-0000-4000-8000-f5a000000002'
  and action = 'read' and entity_table = 'organization' and entity_id = '00000000-0000-4000-8000-f5b000000001'
  and purpose_of_use = 'operations'), 'each report is recorded');

-- ── The platform admin ──────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(1);
set local role authenticated;
select ok(api.activity_report() -> 'facilities' @> '[{"name": "TAP Report Centre"}]'::jsonb,
  'sees the whole platform, and can choose a facility');
select is(pg_temp.line(api.activity_report('00000000-0000-4000-8000-f5b000000002', current_setting('tap.from')::date,
  current_setting('tap.to')::date), 'appointments_completed') -> 'counts', '[0, 0]'::jsonb, 'or one facility');
select throws_ok($$select api.activity_report('00000000-0000-4000-8000-f5b0000000ff')$$, '22023', 'UNKNOWN_FACILITY',
  'an unknown facility is said so');
reset role;

select * from finish();
rollback;
