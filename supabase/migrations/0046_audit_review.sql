-- 0046: audit review (PRD-ID-014 "audit review"; RULE-10).
--
-- Decisions (recommended options; the owner asked on 2026-12-12 to build the remaining PRD features):
--   1. Platform admins with two-step sign-in read the audit trail through one function. The table stays append-only and
--      its read policy (0011) does not change.
--   2. A review covers at most 31 days and returns 50 events at a time, newest first, with a summary of the period
--      (refusals, emergency accesses, errors, counts by action).
--   3. Patients are shown by JoRapha ID only, never by name. People who acted are shown by the name of their profile.
--   4. Every review is itself audited. A review filtered on one patient is logged against that patient, so the patient
--      sees in their access history that a platform administrator looked at the trail about them.

create index if not exists audit_event_time_idx on audit.audit_event (occurred_at desc);

create or replace function api.audit_review(p_from timestamptz default null, p_to timestamptz default null,
  p_action text default null, p_outcome text default null, p_actor_role text default null,
  p_patient_jorapha_id text default null, p_before timestamptz default null, p_before_id uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_to timestamptz := coalesce(p_to, now());
  v_from timestamptz := coalesce(p_from, coalesce(p_to, now()) - interval '7 days');
  v_patient uuid;
  v_page jsonb;
  v_more boolean;
begin
  if not private.is_credential_reviewer() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_from >= v_to or v_to - v_from > interval '31 days'
     or (p_action is not null and p_action not in ('create', 'read', 'amend', 'end', 'export', 'login', 'grant',
       'revoke', 'break_glass', 'denied'))
     or (p_outcome is not null and p_outcome not in ('success', 'denied', 'error'))
     or char_length(p_actor_role) > 50 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  if p_patient_jorapha_id is not null then
    select p.id into v_patient from patient.patient as p where p.jorapha_id = upper(trim(p_patient_jorapha_id));
    if v_patient is null then
      raise exception 'UNKNOWN_PATIENT' using errcode = '22023';
    end if;
  end if;

  with found as (
    select e.* from audit.audit_event as e
    where e.occurred_at >= v_from and e.occurred_at < v_to
      -- The next page starts after the last event shown, also among events of the same instant.
      and (p_before is null or (e.occurred_at, e.id) < (p_before,
        coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
      and (p_action is null or e.action = p_action)
      and (p_outcome is null or e.outcome = p_outcome)
      and (p_actor_role is null or e.actor_role = p_actor_role)
      and (v_patient is null or e.patient_id = v_patient or e.on_behalf_of_patient_id = v_patient)
    order by e.occurred_at desc, e.id desc
    limit 51
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'occurred_at', private.iso_time(f.occurred_at),
      'actor_name', private.person_name(f.actor_user_id), 'actor_role', f.actor_role, 'action', f.action,
      'entity', f.entity_schema || '.' || f.entity_table, 'entity_id', f.entity_id,
      'patient', (select p.jorapha_id from patient.patient as p where p.id = coalesce(f.patient_id, f.on_behalf_of_patient_id)),
      'purpose', f.purpose_of_use, 'outcome', f.outcome, 'reason', f.reason)
      order by f.occurred_at desc, f.id desc) filter (where f.rn <= 50), '[]'::jsonb),
    count(*) > 50
  into v_page, v_more
  from (select found.*, row_number() over (order by found.occurred_at desc, found.id desc) as rn from found) as f;

  perform private.log_event('read', 'audit', 'audit_event', null, p_patient_id => v_patient,
    p_reason => 'audit_review', p_actor_role => 'platform_admin', p_purpose_of_use => 'audit_review');

  return jsonb_build_object('from', private.iso_time(v_from), 'to', private.iso_time(v_to), 'events', v_page,
    'more', v_more,
    'summary', (
      select jsonb_build_object('total', count(*),
        'denied', count(*) filter (where e.outcome = 'denied' or e.action = 'denied'),
        'errors', count(*) filter (where e.outcome = 'error'),
        'break_glass', count(*) filter (where e.action = 'break_glass'),
        'by_action', coalesce((select jsonb_object_agg(a.action, a.n) from (
          select x.action, count(*) as n from audit.audit_event as x
          where x.occurred_at >= v_from and x.occurred_at < v_to group by x.action) as a), '{}'::jsonb),
        'roles', coalesce((select jsonb_agg(r.actor_role order by r.actor_role) from (
          select distinct x.actor_role from audit.audit_event as x
          where x.occurred_at >= v_from and x.occurred_at < v_to and x.actor_role is not null) as r), '[]'::jsonb))
      from audit.audit_event as e where e.occurred_at >= v_from and e.occurred_at < v_to));
end;
$$;
revoke execute on function api.audit_review(timestamptz, timestamptz, text, text, text, text, timestamptz, uuid)
  from public, anon;
grant execute on function api.audit_review(timestamptz, timestamptz, text, text, text, text, timestamptz, uuid)
  to authenticated;
