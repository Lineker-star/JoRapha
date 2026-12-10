-- 0026_access_history: playbook Step 1.3 remainder.
--   1. api.my_access_history: a patient (or an effective caregiver) sees who used their record, when and why.
--   2. api.get_patient_summary: chart reads go through one function that writes a read event with its purpose.
--   3. Break-glass lasts 60 minutes (playbook Step 1.3; it was 2 hours) and every use waits for a review by a platform
--      administrator, who sees the reason, the clinician and the facility but not the patient's name.
-- Who reviews break-glass in the end, and which service events are hidden from patients, are decisions for clinical
-- governance and counsel (docs/governance/decisions-needed.md section 8).

-- ── 1. Who used my record ───────────────────────────────────────────────────────────────────────

-- The record of the caller, or of a person they are an effective caregiver of (view_record).
create or replace function private.history_target(p_patient_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_own uuid;
begin
  select pa.id into v_own from patient.patient as pa join identity.person as pe on pe.id = pa.person_id
  where pe.user_account_id = auth.uid() and pa.status = 'active';
  if p_patient_id is null or p_patient_id = v_own then
    return v_own;
  end if;
  if private.is_caregiver_of(p_patient_id, 'view_record') then
    return p_patient_id;
  end if;
  return null;
end;
$$;
revoke execute on function private.history_target(uuid) from public, anon, authenticated;

-- Events by the platform itself (no person behind them) are not listed: FOR LEGAL REVIEW (counsel decides which
-- service events patients must see). A person is shown by name only when the patient already knows them: a clinician
-- (display name) or one of their own caregivers. Anyone else is shown by role only.
create or replace function api.my_access_history(
  p_patient_id uuid default null, p_limit integer default 50, p_before timestamptz default null
)
returns table (occurred_at timestamptz, action text, actor_role text, actor_name text, by_me boolean,
  purpose text, entity text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_target uuid;
  v_own boolean;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  v_target := private.history_target(p_patient_id);
  if v_target is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v_own := private.is_self_patient(v_target);
  return query
    select e.occurred_at, e.action, e.actor_role,
      coalesce(
        -- A clinician by display name, only for what they did as a clinician.
        (select pr.display_name from provider.practitioner as pr join identity.person as pe on pe.id = pr.person_id
         where pe.user_account_id = e.actor_user_id and e.actor_role = 'clinician' limit 1),
        -- A caregiver by name only to the patient, and only one the patient's link was verified for: other
        -- caregivers never see each other (0014).
        (select cg.given_names || ' ' || cg.family_name from patient.related_person as rp
         join identity.person as cg on cg.id = rp.person_id
         where v_own and rp.patient_id = v_target and cg.user_account_id = e.actor_user_id
           and rp.verified_at is not null and rp.verification_status in ('verified', 'expired', 'revoked')
         limit 1)),
      e.actor_user_id = auth.uid(),
      e.purpose_of_use,
      e.entity_schema || '.' || e.entity_table
    from audit.audit_event as e
    where e.patient_id = v_target
      and e.actor_user_id is not null
      and (p_before is null or e.occurred_at < p_before)
    order by e.occurred_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;
revoke execute on function api.my_access_history(uuid, integer, timestamptz) from public, anon;
grant execute on function api.my_access_history(uuid, integer, timestamptz) to authenticated;

-- ── 2. Chart reads are logged ───────────────────────────────────────────────────────────────────

create or replace function api.get_patient_summary(p_patient_id uuid, p_purpose text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_result jsonb;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_purpose not in ('care', 'emergency', 'own_record', 'caregiver') then
    raise exception 'PURPOSE_REQUIRED' using errcode = '22023';
  end if;
  v_role := case
    when private.is_self_patient(p_patient_id) then 'patient'
    when private.is_caregiver_of(p_patient_id, 'view_record') then 'caregiver'
    when private.has_care_relationship(p_patient_id) then 'clinician'
  end;
  if v_role is null then
    -- A refused read is recorded (without a patient id, so nothing about the record is confirmed) and answered
    -- without an error: an error would roll the record back.
    perform private.log_event('read', 'patient', 'patient_summary', null, p_outcome => 'denied',
      p_purpose_of_use => p_purpose);
    return jsonb_build_object('error', 'not_allowed');
  end if;
  -- The purpose follows who reads: a clinician says 'emergency' only during an active break-glass access.
  if v_role = 'patient' then
    p_purpose := 'own_record';
  elsif v_role = 'caregiver' then
    p_purpose := 'caregiver';
  elsif p_purpose = 'emergency' and not exists (
    select 1 from clinical.care_relationship as cr
    join provider.practitioner_role as r on r.id = cr.practitioner_role_id
    join provider.practitioner as pr on pr.id = r.practitioner_id
    join identity.person as pe on pe.id = pr.person_id
    where cr.patient_id = p_patient_id and pe.user_account_id = auth.uid() and cr.basis = 'break_glass'
      and cr.status = 'active' and cr.valid_from <= now() and cr.valid_to > now()) then
    raise exception 'PURPOSE_REQUIRED' using errcode = '22023';
  elsif p_purpose not in ('care', 'emergency') then
    raise exception 'PURPOSE_REQUIRED' using errcode = '22023';
  end if;
  select jsonb_build_object(
    'patient_id', pa.id, 'jorapha_id', pa.jorapha_id,
    'family_name', pe.family_name, 'given_names', pe.given_names,
    'birth_date', pe.birth_date, 'birth_date_precision', pe.birth_date_precision, 'sex', pe.sex,
    'care_consent', exists (select 1 from patient.consent as c where c.patient_id = pa.id and c.purpose = 'platform_care'
                            and c.status = 'active' and c.recipient_organization_id is null
                            and c.recipient_practitioner_role_id is null and c.recipient_related_person_id is null
                            and c.period_start <= now() and (c.period_end is null or c.period_end > now())),
    'encounters', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'status', e.status,
                              'started_at', e.created_at) order by e.created_at desc)
                            from clinical.encounter as e where e.patient_id = pa.id), '[]'::jsonb))
  into v_result
  from patient.patient as pa join identity.person as pe on pe.id = pa.person_id
  where pa.id = p_patient_id;
  perform private.log_event('read', 'patient', 'patient_summary', p_patient_id, p_patient_id,
    p_actor_role => v_role, p_purpose_of_use => p_purpose);
  return v_result;
end;
$$;
revoke execute on function api.get_patient_summary(uuid, text) from public, anon;
grant execute on function api.get_patient_summary(uuid, text) to authenticated;

-- ── 3. Break-glass: 60 minutes, then a review ───────────────────────────────────────────────────

create table if not exists clinical.break_glass_review (
  care_relationship_id uuid primary key references clinical.care_relationship (id),
  outcome text not null check (outcome in ('appropriate', 'needs_follow_up')),
  note text not null check (char_length(note) between 3 and 500),
  reviewed_by uuid not null references identity.user_account (id),
  reviewed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
select private.add_row_triggers('clinical.break_glass_review', '{}'::text[]);
alter table clinical.break_glass_review enable row level security;
alter table clinical.break_glass_review force row level security;
revoke all on clinical.break_glass_review from public, anon, authenticated;
-- No client policy: read and written only through the functions below.

-- As in 0018, with a 60-minute window (playbook Step 1.3).
create or replace function api.break_glass(p_patient_id uuid, p_practitioner_role_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_practitioner uuid;
  v_id uuid;
begin
  if auth.uid() is null or not identity.aal2() then
    raise exception 'break-glass requires an MFA session' using errcode = '42501';
  end if;
  if p_reason is null or char_length(trim(p_reason)) < 20 then
    raise exception 'break-glass requires a reason of at least 20 characters' using errcode = '22023';
  end if;
  select r.organization_id, pr.id into v_org, v_practitioner
  from provider.practitioner_role as r
  join provider.practitioner as pr on pr.id = r.practitioner_id
  join provider.organization as o on o.id = r.organization_id
  join identity.person as pe on pe.id = pr.person_id
  where r.id = p_practitioner_role_id
    and pe.user_account_id = auth.uid()
    and r.status = 'active' and r.valid_from <= now() and (r.valid_to is null or r.valid_to > now())
    and o.status = 'active' and o.verification_status = 'verified'
    and pr.status = 'active';
  if not found or not identity.has_role('clinician', v_org) or not private.can_practise(v_practitioner) then
    raise exception 'an active clinician role in a verified organization is required' using errcode = '42501';
  end if;
  if not exists (select 1 from patient.patient as pa where pa.id = p_patient_id and pa.status = 'active') then
    raise exception 'patient not found' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from clinical.care_relationship as cr
    where cr.patient_id = p_patient_id and cr.practitioner_role_id = p_practitioner_role_id
      and cr.basis = 'break_glass' and cr.status = 'active' and cr.valid_to > now()
  ) then
    raise exception 'a break-glass access to this patient is already active' using errcode = '22023';
  end if;
  if (
    select count(*) from clinical.care_relationship as cr
    join provider.practitioner_role as r on r.id = cr.practitioner_role_id
    where r.practitioner_id = v_practitioner and cr.basis = 'break_glass' and cr.created_at > now() - interval '24 hours'
  ) >= 5 then
    raise exception 'break-glass limit reached (5 per 24 hours); contact clinical governance' using errcode = '22023';
  end if;

  insert into clinical.care_relationship (patient_id, practitioner_role_id, basis, valid_to, reason)
  values (p_patient_id, p_practitioner_role_id, 'break_glass', now() + interval '60 minutes', p_reason)
  returning id into v_id;

  perform private.log_event('break_glass', 'clinical', 'care_relationship', v_id, p_patient_id,
    p_reason => p_reason, p_actor_role => 'clinician');
  return v_id;
end;
$$;

create or replace function private.is_break_glass_reviewer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.caller_active() and identity.aal2() and identity.has_role('platform_admin');
$$;
revoke execute on function private.is_break_glass_reviewer() from public, anon, authenticated;

-- Waiting and reviewed break-glass uses. The patient appears only by JoRapha ID: reviewers judge the reason, not the
-- record. A reviewer never reviews their own use.
create or replace function api.break_glass_queue(p_include_reviewed boolean default false)
returns table (care_relationship_id uuid, started_at timestamptz, ends_at timestamptz, reason text,
  clinician text, facility text, patient_jorapha_id text, outcome text, note text, reviewed_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not private.is_break_glass_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform private.log_event('read', 'clinical', 'break_glass_queue', null, p_actor_role => 'platform_admin');
  return query
    select cr.id, cr.created_at, cr.valid_to, cr.reason, pr.display_name, o.name, pa.jorapha_id,
      b.outcome, b.note, b.reviewed_at
    from clinical.care_relationship as cr
    join provider.practitioner_role as r on r.id = cr.practitioner_role_id
    join provider.practitioner as pr on pr.id = r.practitioner_id
    join provider.organization as o on o.id = r.organization_id
    join patient.patient as pa on pa.id = cr.patient_id
    left join clinical.break_glass_review as b on b.care_relationship_id = cr.id
    where cr.basis = 'break_glass' and (p_include_reviewed or b.care_relationship_id is null)
    order by cr.created_at desc
    limit 200;
end;
$$;
revoke execute on function api.break_glass_queue(boolean) from public, anon;
grant execute on function api.break_glass_queue(boolean) to authenticated;

create or replace function api.review_break_glass(p_care_relationship_id uuid, p_outcome text, p_note text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_patient uuid;
  v_user uuid;
begin
  if not private.is_break_glass_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select cr.patient_id, pe.user_account_id into v_patient, v_user
  from clinical.care_relationship as cr
  join provider.practitioner_role as r on r.id = cr.practitioner_role_id
  join provider.practitioner as pr on pr.id = r.practitioner_id
  join identity.person as pe on pe.id = pr.person_id
  where cr.id = p_care_relationship_id and cr.basis = 'break_glass';
  if v_patient is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_user = auth.uid() then
    raise exception 'REVIEWER_INVOLVED' using errcode = '42501';
  end if;
  if p_outcome not in ('appropriate', 'needs_follow_up') then
    raise exception 'OUTCOME_REQUIRED' using errcode = '22023';
  end if;
  if char_length(coalesce(trim(p_note), '')) not between 3 and 500 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  if exists (select 1 from clinical.break_glass_review as b where b.care_relationship_id = p_care_relationship_id) then
    raise exception 'ALREADY_DECIDED' using errcode = '22023';
  end if;
  insert into clinical.break_glass_review (care_relationship_id, outcome, note, reviewed_by)
  values (p_care_relationship_id, p_outcome, trim(p_note), auth.uid());
  perform private.log_event('amend', 'clinical', 'break_glass_review', p_care_relationship_id, v_patient,
    p_reason => 'break-glass reviewed: ' || p_outcome, p_actor_role => 'platform_admin');
end;
$$;
revoke execute on function api.review_break_glass(uuid, text, text) from public, anon;
grant execute on function api.review_break_glass(uuid, text, text) to authenticated;
