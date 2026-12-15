-- 0047: activity report (PRD-ID-014 "operational dashboards; aggregate reports with access controls"; BRS BO-07).
--
-- Decisions (recommended options; the owner asked on 2026-12-12 to build the remaining PRD features):
--   1. Counts only, by calendar month in Cameroon time, over 1 to 12 months (by default the last 6, this month
--      included). No patient, person or record appears in the report.
--   2. A facility admin with two-step sign-in sees their own facility. A platform admin with two-step sign-in sees
--      one facility or the whole platform.
--   3. Small-number suppression: a count from 1 to 4 is never shown ("fewer than 5"). When a month of a line is
--      hidden, the line's total is rounded to the nearest 10 and marked "about", so the hidden month cannot be
--      worked out by subtraction. Zero is shown. Suppression works within one report; combining several reports
--      (one facility against the platform) is a governance matter (decisions-needed §13).
--   4. Each report is audited ('read' on provider.organization, purpose 'operations').

-- One line of a report: counts by month in order. Counts from 1 to 4 become null; the total is exact when no month
-- is hidden, null when it is itself from 1 to 4, and otherwise rounded to the nearest 10 with about = true.
create or replace function private.suppressed_line(p_counts bigint[])
returns jsonb
language sql
immutable
set search_path = ''
as $$
  with c as (select coalesce(sum(n), 0) as total, coalesce(bool_or(n between 1 and 4), false) as hidden
    from unnest(p_counts) as n)
  select jsonb_build_object(
    'counts', coalesce((select jsonb_agg(case when n between 1 and 4 then null else n end order by i)
      from unnest(p_counts) with ordinality as u(n, i)), '[]'::jsonb),
    'total', case when c.total between 1 and 4 then null
      when c.hidden then (round(c.total / 10.0) * 10)::bigint else c.total end,
    'about', c.hidden and c.total >= 5)
  from c;
$$;
revoke execute on function private.suppressed_line(bigint[]) from public, anon, authenticated;

create or replace function api.activity_report(p_organization_id uuid default null, p_from date default null,
  p_to date default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_platform boolean := private.is_credential_reviewer();
  v_this_month date := date_trunc('month', (now() at time zone 'Africa/Douala'))::date;
  v_to date := date_trunc('month', coalesce(p_to, v_this_month))::date;
  v_from date := date_trunc('month', coalesce(p_from, (v_to - interval '5 months')::date))::date;
  v_start timestamptz := v_from::timestamp at time zone 'Africa/Douala';
  v_end timestamptz := (v_to + interval '1 month')::timestamp at time zone 'Africa/Douala';
  v_org uuid := p_organization_id;
  v_lines jsonb;
begin
  if v_org is null then
    if not v_platform then
      raise exception 'NOT_ALLOWED' using errcode = '42501';
    end if;
  elsif not v_platform then
    perform private.require_facility_admin(v_org);
  elsif not exists (select 1 from provider.organization as o where o.id = v_org) then
    raise exception 'UNKNOWN_FACILITY' using errcode = '22023';
  end if;
  if v_from > v_to or v_to > v_this_month or v_from < (v_to - interval '11 months')::date then -- at most 12 months
    raise exception 'INVALID' using errcode = '22023';
  end if;

  with months as (
    select m::date as m from generate_series(v_from, v_to, interval '1 month') as m
  ), keys as (
    select k, ord from unnest(array['appointments_completed', 'appointments_remote', 'appointments_no_show',
      'appointments_cancelled', 'referrals_sent', 'referrals_received', 'lab_results_released', 'dispenses',
      'chw_visits', 'chw_visits_danger']) with ordinality as t(k, ord)
  ), events as (
    select 'appointments_completed' as k, a.starts_at as at from scheduling.appointment as a
      where a.status = 'completed' and (v_org is null or a.organization_id = v_org)
        and a.starts_at >= v_start and a.starts_at < v_end
    union all
    select 'appointments_remote', a.starts_at from scheduling.appointment as a
      where a.status = 'completed' and a.channel <> 'in_person' and (v_org is null or a.organization_id = v_org)
        and a.starts_at >= v_start and a.starts_at < v_end
    union all
    select 'appointments_no_show', a.starts_at from scheduling.appointment as a
      where a.status = 'no_show' and (v_org is null or a.organization_id = v_org)
        and a.starts_at >= v_start and a.starts_at < v_end
    union all
    select 'appointments_cancelled', a.starts_at from scheduling.appointment as a
      where a.status in ('cancelled', 'declined') and (v_org is null or a.organization_id = v_org)
        and a.starts_at >= v_start and a.starts_at < v_end
    union all
    select 'referrals_sent', r.sent_at from referral.referral as r
      where r.sent_at is not null and (v_org is null or r.from_organization_id = v_org)
        and r.sent_at >= v_start and r.sent_at < v_end
    union all
    select 'referrals_received', r.sent_at from referral.referral as r
      where r.sent_at is not null and (v_org is null or r.to_organization_id = v_org)
        and r.sent_at >= v_start and r.sent_at < v_end
    union all
    select 'lab_results_released', s.released_at from clinical.service_request as s
      where s.released_at is not null and (v_org is null or s.lab_organization_id = v_org)
        and s.released_at >= v_start and s.released_at < v_end
    union all
    select 'dispenses', d.created_at from clinical.medication_dispense as d
      where (v_org is null or d.organization_id = v_org) and d.created_at >= v_start and d.created_at < v_end
    union all
    select 'chw_visits', v.created_at from community.visit as v
      join community.catchment as c on c.id = v.catchment_id
      where (v_org is null or c.organization_id = v_org) and v.created_at >= v_start and v.created_at < v_end
    union all
    select 'chw_visits_danger', v.created_at from community.visit as v
      join community.catchment as c on c.id = v.catchment_id
      where cardinality(v.danger_signs) > 0 and (v_org is null or c.organization_id = v_org)
        and v.created_at >= v_start and v.created_at < v_end
  ), counts as (
    select e.k, date_trunc('month', e.at at time zone 'Africa/Douala')::date as m, count(*) as n
    from events as e group by 1, 2
  ), grid as (
    select keys.k, keys.ord, months.m, coalesce(counts.n, 0) as n
    from keys cross join months
    left join counts on counts.k = keys.k and counts.m = months.m
  ), lines as (
    select g.k, g.ord, array_agg(g.n order by g.m) as counts from grid as g group by g.k, g.ord
  )
  select jsonb_agg(jsonb_build_object('key', l.k) || private.suppressed_line(l.counts) order by l.ord)
  into v_lines from lines as l;

  perform private.log_event('read', 'provider', 'organization', v_org, p_reason => 'activity_report',
    p_actor_role => case when v_platform then 'platform_admin' else 'facility_admin' end,
    p_purpose_of_use => 'operations');

  return jsonb_build_object(
    'organization', (select jsonb_build_object('id', o.id, 'name', o.name) from provider.organization as o
      where o.id = v_org),
    'from', to_char(v_from, 'YYYY-MM'), 'to', to_char(v_to, 'YYYY-MM'), 'threshold', 5,
    'months', (select jsonb_agg(to_char(m, 'YYYY-MM') order by m)
      from generate_series(v_from, v_to, interval '1 month') as m),
    'generated_at', private.iso_time(now()), 'lines', v_lines,
    'facilities', case when v_platform then coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name)
      order by o.name, o.id) from provider.organization as o), '[]'::jsonb) else null end);
end;
$$;
revoke execute on function api.activity_report(uuid, date, date) from public, anon;
grant execute on function api.activity_report(uuid, date, date) to authenticated;
