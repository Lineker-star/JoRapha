-- 0046: audit review (PRD-ID-014 "audit review"; RULE-10).
--
-- Decisions (recommended options; the owner asked on 2026-12-12 to build the remaining PRD features):
--   1. Platform admins with two-step sign-in read the audit trail through one function. The table stays append-only and
--      its read policy (0011) does not change.
--   2. A review covers at most 31 days and returns 50 events at a time, newest first, with a summary of the events that
--      match the same filters (refusals, emergency accesses, errors, counts by action). Without an end date the period
--      ends now, this instant included.
--   3. Patients are shown by JoRapha ID only, never by name. Staff who acted are shown by the name of their profile;
--      patients, caregivers and anyone else who acted are shown by role only.
--   4. Reasons typed by people (emergency access, consent withdrawal, admin changes) may hold health details: they are
--      not returned here, only the fact that one was typed. Only the fixed reasons written by the database itself
--      (private.audit_reason_codes, the literal reasons of migrations 0001-0046) are returned, and never the reason of
--      an emergency access, which stays in the emergency-access review (0026).
--   5. Every review is itself audited. A review filtered on one patient is logged against that patient, so the patient
--      sees in their access history that a platform administrator looked at the list of who used their record. A
--      review without a patient filter is not logged against the patients it lists (decisions-needed §13).
--   6. Filtering on a JoRapha ID finds the events linked to that record only. The record's status is returned so a
--      reviewer sees when it was merged into another record or entered in error.

create index if not exists audit_event_time_idx on audit.audit_event (occurred_at desc);

-- The fixed reasons the database writes in the trail. Any other reason may have been typed by a person.
create or replace function private.audit_reason_codes()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
      'a new version was approved', 'accepted', 'access_ended', 'activated', 'ai explanation', 'allergy_override',
      'applicant identity viewed', 'approve', 'assisted enrolment', 'audit_review', 'cancel', 'cancelled',
      'caregiver rejected', 'caregiver verified', 'check in', 'chw_reference', 'clinical approval',
      'closed_by_facility', 'complete', 'confirm', 'consultation_queue', 'contact details', 'correction',
      'correction applied', 'correction rejected', 'create', 'credential document opened',
      'credential expired (daily sweep)', 'decline', 'declined', 'dependant registered', 'device id collision',
      'empty_directory_confirmed', 'ended by a records reviewer', 'ended by the patient',
      'entered in error', 'entered_in_error', 'expired', 'follow_up_unassigned', 'follow_up_worklist', 'hidden',
      'lab:released', 'lab:reviewed', 'lab_label', 'lab_team', 'lab_worklist', 'legal authority refused',
      'legal authority verified', 'merge approved', 'merge proposed', 'merge rejected', 'more info sent', 'no show',
      'not a duplicate', 'not accepted in time (alert)', 'passed to admins', 'pharmacy_queue', 'print',
      'profession_verified', 'receipt', 'refund requested', 'reject', 'renewal submitted',
      'replaced by a new version', 'rescheduled', 'sealed_document_infected', 'sent', 'signed', 'sms off', 'sms on',
      'start', 'subject hidden', 'supervisor_overview', 'supervisor_review', 'suspended', 'taken',
      'teleconsultation_join', 'test environment: first platform administrator', 'test registration closed',
      'test registration opened', 'upload_limit_reset', 'withdraw', 'withdrawn'];
$$;
revoke execute on function private.audit_reason_codes() from public, anon, authenticated;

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
  -- The end is excluded; without an end date the period includes this instant.
  v_to timestamptz := coalesce(p_to, now() + interval '1 millisecond');
  v_from timestamptz := coalesce(p_from, coalesce(p_to, now()) - interval '7 days');
  v_patient uuid;
  v_patient_status text;
  v_page jsonb;
  v_more boolean;
  v_summary jsonb;
begin
  if not private.is_credential_reviewer() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_from >= v_to or v_to - v_from > interval '31 days 1 millisecond'
     or (p_action is not null and p_action not in ('create', 'read', 'amend', 'end', 'export', 'login', 'grant',
       'revoke', 'break_glass', 'denied'))
     or (p_outcome is not null and p_outcome not in ('success', 'denied', 'error'))
     or char_length(p_actor_role) > 50 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  if p_patient_jorapha_id is not null then
    select p.id, p.status into v_patient, v_patient_status
    from patient.patient as p where p.jorapha_id = upper(trim(p_patient_jorapha_id));
    if v_patient is null then
      raise exception 'UNKNOWN_PATIENT' using errcode = '22023';
    end if;
  end if;

  with matching as (
    select e.* from audit.audit_event as e
    where e.occurred_at >= v_from and e.occurred_at < v_to
      and (p_action is null or e.action = p_action)
      and (p_outcome is null or e.outcome = p_outcome)
      and (p_actor_role is null or e.actor_role = p_actor_role)
      and (v_patient is null or e.patient_id = v_patient or e.on_behalf_of_patient_id = v_patient)
  ), found as (
    select m.*, row_number() over (order by date_trunc('milliseconds', m.occurred_at) desc, m.id desc) as rn
    from matching as m
    -- The next page starts after the last event shown, also among events of the same instant. Times are sent to the
    -- page in milliseconds (private.iso_time), so they are compared at that precision.
    where p_before is null or (date_trunc('milliseconds', m.occurred_at), m.id) < (p_before,
      coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
    order by date_trunc('milliseconds', m.occurred_at) desc, m.id desc
    limit 51
  )
  select
    (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'occurred_at', private.iso_time(f.occurred_at),
        'has_actor', f.actor_user_id is not null,
        'actor_name', case when f.actor_role in ('clinician', 'chw', 'chw_supervisor', 'facility_admin', 'lab_staff',
            'pharmacy_staff', 'records_reviewer', 'platform_support', 'platform_staff',
            'platform_admin')
          then private.person_name(f.actor_user_id) end,
        'actor_role', f.actor_role, 'action', f.action,
        'entity', f.entity_schema || '.' || f.entity_table, 'entity_id', f.entity_id,
        'patient', (select p.jorapha_id from patient.patient as p
          where p.id = coalesce(f.patient_id, f.on_behalf_of_patient_id)),
        'purpose', f.purpose_of_use, 'outcome', f.outcome,
        'reason', case when f.action <> 'break_glass' and f.reason = any (private.audit_reason_codes())
          then f.reason end,
        'reason_typed', f.reason is not null
          and (f.action = 'break_glass' or f.reason <> all (private.audit_reason_codes())))
        order by f.rn) filter (where f.rn <= 50), '[]'::jsonb) from found as f),
    (select count(*) > 50 from found),
    (select jsonb_build_object('total', count(*),
        'denied', count(*) filter (where m.outcome = 'denied' or m.action = 'denied'),
        'errors', count(*) filter (where m.outcome = 'error'),
        'break_glass', count(*) filter (where m.action = 'break_glass'),
        'by_action', coalesce((select jsonb_object_agg(a.action, a.n) from (
          select x.action, count(*) as n from matching as x group by x.action) as a), '{}'::jsonb))
      from matching as m)
  into v_page, v_more, v_summary;

  perform private.log_event('read', 'audit', 'audit_event', null, p_patient_id => v_patient,
    p_reason => 'audit_review', p_actor_role => 'platform_admin', p_purpose_of_use => 'audit_review');

  return jsonb_build_object('from', private.iso_time(v_from), 'to', private.iso_time(v_to), 'events', v_page,
    'more', v_more, 'patient_status', v_patient_status,
    'summary', v_summary || jsonb_build_object(
      -- Roles seen in the period, whatever the filters, to choose from.
      'roles', coalesce((select jsonb_agg(r.actor_role order by r.actor_role) from (
        select distinct x.actor_role from audit.audit_event as x
        where x.occurred_at >= v_from and x.occurred_at < v_to and x.actor_role is not null) as r), '[]'::jsonb)));
end;
$$;
revoke execute on function api.audit_review(timestamptz, timestamptz, text, text, text, text, timestamptz, uuid)
  from public, anon;
grant execute on function api.audit_review(timestamptz, timestamptz, text, text, text, text, timestamptz, uuid)
  to authenticated;
