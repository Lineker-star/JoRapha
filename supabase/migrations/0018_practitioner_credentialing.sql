-- 0018_practitioner_credentialing: Step 2.3 — provider onboarding and credential verification (PRD-ID-002,
-- BRS 7.1, RULE-01). Clinicians apply, platform reviewers verify, and only verified, active professionals with an
-- unexpired registration/licence can deliver clinical services.
--
-- 1. practitioner.status becomes ONE lifecycle, enforced in SQL:
--      applied -> under_review -> verified -> active -> suspended | expired
--      side branches: under_review -> more_info_requested -> under_review; both of these -> rejected (an
--      applicant who never replies must not keep a registration number blocked).
--      Renewal and reinstatement are closed (fail safe) until designed: erd.md wants a NEW credential row on
--      re-verification, and a facility's decision to end a role must never be undone by a renewal.
--    practitioner.verification_status is kept for old rows/tests but no longer drives anything (deprecated).
-- 2. provider.verification_review: append-only log of reviews (official source checked, decision, reviewer,
--    date, expiry).
-- 3. Private Storage bucket credential-documents: applicants upload into their own folder (MFA); only platform
--    reviewers (MFA) read; the web shows documents through 5-minute signed URLs.
-- 4. private.can_practise(practitioner_id): status active AND a verified registration/licence that is not
--    expired. Used by api.start_encounter on a minimal, append-only clinical.encounter (extended in Step 3.3).
--    Starting an encounter also needs MFA, a clinician membership in a listed facility and a current care
--    relationship (same bar as private.has_care_relationship); a retry with the same id is idempotent (OFF-004).
-- 5. notification.outbox: ids + template code only, never health data. Delivered later by Step 5.3.
-- 6. Daily pg_cron job: credentials expiring within 30 days -> notices to the clinician and the admins; expired
--    ones -> credential expired, practitioner expired, practitioner roles suspended.
-- 7. Facility admins manage their staff list (add / end roles of ACTIVE practitioners) but cannot verify.
-- Tested by supabase/tests/0008_practitioner_credentialing.test.sql.

-- ── 1. Practitioner lifecycle ──────────────────────────────────────────────────────────────────────
alter table provider.practitioner drop constraint if exists practitioner_active_verified;
alter table provider.practitioner drop constraint if exists practitioner_status_check;

update provider.practitioner
   set status = case
     when status in ('active', 'suspended', 'expired') then status
     when verification_status = 'under_review' then 'under_review'
     when verification_status = 'verified' then 'verified'
     when verification_status = 'rejected' then 'rejected'
     else 'applied'
   end
 where status not in ('active', 'suspended', 'expired') or status is null;

alter table provider.practitioner alter column status set default 'applied';
alter table provider.practitioner add constraint practitioner_status_check check (status in (
  'applied', 'under_review', 'more_info_requested', 'verified', 'active', 'suspended', 'expired', 'rejected'));
comment on column provider.practitioner.verification_status is
  'DEPRECATED since 0018: the lifecycle is in status. Kept for compatibility; not used by policies or functions.';

alter table provider.practitioner add column if not exists specialty_code text
  check (char_length(specialty_code) <= 50);
alter table provider.practitioner add column if not exists requested_organization_id uuid
  references provider.organization (id);
alter table provider.practitioner add column if not exists status_reason text
  check (char_length(status_reason) <= 500);
alter table provider.practitioner add column if not exists status_changed_by uuid
  references identity.user_account (id);
alter table provider.practitioner add column if not exists status_changed_at timestamptz;

-- The directory exposes practitioner rows to every signed-in user, so only directory-safe columns are readable.
-- Review notes, account links and the requested facility go through checked api functions only.
revoke select on provider.practitioner from authenticated;
grant select (id, display_name, specialty_code, verification_status, status, created_at, updated_at, row_version)
  on provider.practitioner to authenticated;

-- Which stored file a credential was submitted with (set by the server; see private.evidence_version).
alter table provider.credential add column if not exists evidence_version text
  check (char_length(evidence_version) <= 500);
-- Why a facility ended a staff role (free text: kept here, not in the audit trail).
alter table provider.practitioner_role add column if not exists end_reason text
  check (char_length(end_reason) <= 500);

create or replace trigger c_status_transition before update on provider.practitioner
  for each row execute function private.guard_status_transition('status',
    'applied>under_review',
    'under_review>more_info_requested', 'more_info_requested>under_review',
    'under_review>verified', 'under_review>rejected', 'more_info_requested>rejected',
    'verified>active', 'verified>expired', 'verified>suspended',
    'active>suspended', 'active>expired');

-- Credential verification: decided only by reviewers (functions below).
create or replace trigger c_status_transition before update on provider.credential
  for each row execute function private.guard_status_transition('verification_status',
    'submitted>under_review', 'under_review>verified', 'under_review>rejected', 'under_review>submitted',
    'verified>expired', 'submitted>expired');

-- ── 2. Review log (append-only) ────────────────────────────────────────────────────────────────────
create table if not exists provider.verification_review (
  id uuid primary key default gen_random_uuid(),
  practitioner_id uuid not null references provider.practitioner (id),
  credential_id uuid references provider.credential (id),
  decision text not null check (decision in ('start_review', 'approve', 'reject', 'request_info', 'activate',
    'suspend')),
  official_source_checked text check (char_length(official_source_checked) between 3 and 300),
  credential_expires_on date,
  notes text check (char_length(notes) <= 1000),
  reviewer_id uuid not null references identity.user_account (id),
  decided_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  -- An approval records which official source was checked and until when the credential is valid.
  constraint verification_review_approve_recorded check (
    decision <> 'approve' or (official_source_checked is not null and credential_expires_on is not null)),
  constraint verification_review_reason_recorded check (
    decision not in ('reject', 'request_info', 'suspend') or notes is not null)
);
comment on table provider.verification_review is
  'Append-only log of credential reviews and practitioner status decisions (Step 2.3, BRS 7.1).';
create index if not exists verification_review_practitioner_idx on provider.verification_review (practitioner_id);
select private.add_row_triggers('provider.verification_review', '{}');
alter table provider.verification_review enable row level security;
alter table provider.verification_review force row level security;
revoke all on provider.verification_review from public, anon, authenticated;
grant select on provider.verification_review to authenticated;
grant select on provider.verification_review to service_role;

-- ── Reviewer predicate ─────────────────────────────────────────────────────────────────────────────
-- Platform admins with MFA verify credentials. Facility admins never do (BRS 7.1), and platform support has no
-- identity data (erd.md §4).
create or replace function private.is_credential_reviewer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.caller_active() and identity.aal2() and identity.has_role('platform_admin');
$$;
revoke execute on function private.is_credential_reviewer() from public, anon;
grant execute on function private.is_credential_reviewer() to authenticated, service_role;

drop policy if exists verification_review_select on provider.verification_review;
create policy verification_review_select on provider.verification_review
  for select to authenticated
  using (private.is_own_practitioner(practitioner_id) or (select private.is_credential_reviewer()));

-- ── 4. Can practise (RULE-01) ──────────────────────────────────────────────────────────────────────
create or replace function private.can_practise(p_practitioner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from provider.practitioner as pr
    where pr.id = p_practitioner_id and pr.status = 'active'
  )
  and not private.practitioner_licence_expired(p_practitioner_id)
  and exists (
    select 1 from provider.credential as c
    where c.practitioner_id = p_practitioner_id
      and c.kind in ('registration', 'licence')
      and c.verification_status = 'verified'
      and c.expires_on >= current_date -- an undated credential never counts
  );
$$;
comment on function private.can_practise(uuid) is
  'RULE-01: active practitioner with a verified, unexpired registration or licence. Every clinical write checks it.';
revoke execute on function private.can_practise(uuid) from public, anon;
grant execute on function private.can_practise(uuid) to authenticated, service_role;

-- RULE-01 on every clinical path: reading a record and break-glass need the same verified, unexpired credential
-- as starting an encounter ("no expired licence" alone let a practitioner with no credential through).
create or replace function private.has_care_relationship(p_patient_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not identity.aal2() then
    return false;
  end if;
  return exists (
    select 1
    from clinical.care_relationship as cr
    join patient.patient as pa on pa.id = cr.patient_id
    join provider.practitioner_role as r on r.id = cr.practitioner_role_id
    join provider.organization as o on o.id = r.organization_id
    join provider.practitioner as pr on pr.id = r.practitioner_id
    join identity.person as pe on pe.id = pr.person_id
    where cr.patient_id = p_patient_id
      and pa.status = 'active'
      and pe.user_account_id = auth.uid()
      and cr.status = 'active' and cr.valid_from <= now() and cr.valid_to > now()
      and r.status = 'active' and r.valid_from <= now() and (r.valid_to is null or r.valid_to > now())
      and o.status = 'active' and o.verification_status = 'verified'
      and private.can_practise(pr.id)
      and identity.has_role('clinician', r.organization_id)
  );
end;
$$;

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
  values (p_patient_id, p_practitioner_role_id, 'break_glass', now() + interval '2 hours', p_reason)
  returning id into v_id;

  perform private.log_event('break_glass', 'clinical', 'care_relationship', v_id, p_patient_id,
    p_reason => p_reason, p_actor_role => 'clinician');
  return v_id;
end;
$$;

-- Also for service code: a practitioner cannot BECOME active without a verified, unexpired registration or licence.
-- Deferred, so credentials can be written in the same transaction. Later credential changes do not fire it:
-- private.can_practise is the live control on every clinical path.
create or replace function private.require_verified_active()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from provider.practitioner as pr where pr.id = new.id and pr.status = 'active')
     and not private.can_practise(new.id) then
    raise exception 'an active practitioner needs a verified, unexpired registration or licence (RULE-01)'
      using errcode = '42501';
  end if;
  return null;
end;
$$;
revoke execute on function private.require_verified_active() from public, anon, authenticated;
drop trigger if exists d_active_is_verified on provider.practitioner;
create constraint trigger d_active_is_verified
  after insert or update of status on provider.practitioner
  deferrable initially deferred
  for each row when (new.status = 'active') execute function private.require_verified_active();

-- Public directory: practitioners who may practise now; reviewers (MFA) see the queue.
drop policy if exists practitioner_select on provider.practitioner;
create policy practitioner_select on provider.practitioner
  for select to authenticated
  using (
    (status = 'active' and private.can_practise(id))
    or private.is_own_practitioner(id)
    or private.admins_practitioner(id)
    or (select private.is_credential_reviewer())
  );

-- Not facility admins: they can add any active practitioner to their staff list, which would otherwise open
-- that person's credentials to them.
drop policy if exists credential_select on provider.credential;
create policy credential_select on provider.credential
  for select to authenticated
  using (private.is_own_practitioner(practitioner_id) or (select private.is_credential_reviewer()));

-- ── 4b. Minimal encounter (append-only; Step 3.3 adds documentation) ────────────────────────────────
create table if not exists clinical.encounter (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patient.patient (id),
  practitioner_role_id uuid not null references provider.practitioner_role (id),
  organization_id uuid not null references provider.organization (id),
  status text not null default 'in_progress'
    check (status in ('in_progress', 'finished', 'entered_in_error')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  origin_device_id uuid references identity.device_registration (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint encounter_end_after_start check (ended_at is null or ended_at >= started_at)
);
comment on table clinical.encounter is
  'Clinical contact (Step 2.3 minimal form; Step 3.3 adds documentation). Only status/ended_at change.';
create index if not exists encounter_patient_idx on clinical.encounter (patient_id);
select private.add_row_triggers('clinical.encounter', array['status', 'ended_at']);
create or replace trigger c_status_transition before update on clinical.encounter
  for each row execute function private.guard_status_transition('status',
    'in_progress>finished', 'in_progress>entered_in_error', 'finished>entered_in_error');
alter table clinical.encounter enable row level security;
alter table clinical.encounter force row level security;
revoke all on clinical.encounter from public, anon, authenticated;
grant select on clinical.encounter to authenticated;
grant select on clinical.encounter to service_role;

drop policy if exists encounter_select on clinical.encounter;
create policy encounter_select on clinical.encounter
  for select to authenticated
  using (private.can_read_clinical(patient_id));

create or replace function api.start_encounter(
  p_patient_id uuid,
  p_practitioner_role_id uuid,
  p_encounter_id uuid,
  p_client_created_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role provider.practitioner_role%rowtype;
  v_id uuid := p_encounter_id;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not identity.aal2() then
    raise exception 'MFA_REQUIRED' using errcode = '42501';
  end if;
  if not private.owns_practitioner_role(p_practitioner_role_id) then
    raise exception 'not your practitioner role' using errcode = '42501';
  end if;
  if p_encounter_id is null then
    raise exception 'a client-generated encounter id is required (OFF-004)' using errcode = '22023';
  end if;
  -- Receipt of a request that already succeeded, even if access ended since: a saved encounter must never look
  -- rejected. It returns only the id the caller sent, and creates nothing.
  if exists (
    select 1 from clinical.encounter as e
    where e.id = v_id and e.patient_id = p_patient_id and e.created_by = auth.uid()
      and e.practitioner_role_id = p_practitioner_role_id
  ) then
    return v_id;
  end if;
  -- Waits for a suspension or expiry in progress, so eligibility cannot change before the insert.
  perform 1 from provider.practitioner as pr
  join provider.practitioner_role as pl on pl.practitioner_id = pr.id
  where pl.id = p_practitioner_role_id
  for share of pr;
  select * into v_role from provider.practitioner_role as r where r.id = p_practitioner_role_id;
  if v_role.status <> 'active' or v_role.valid_from > now()
     or (v_role.valid_to is not null and v_role.valid_to <= now()) then
    raise exception 'PRACTITIONER_ROLE_INACTIVE' using errcode = '42501';
  end if;
  -- RULE-01: unverified, suspended or expired practitioners cannot deliver clinical services.
  if not private.can_practise(v_role.practitioner_id) then
    raise exception 'PRACTITIONER_NOT_ACTIVE' using errcode = '42501';
  end if;
  if not private.org_listed(v_role.organization_id)
     or not identity.has_role('clinician', v_role.organization_id) then
    raise exception 'PRACTITIONER_ROLE_INACTIVE' using errcode = '42501';
  end if;
  -- Default deny: the care relationship must belong to THIS role. An unknown patient id gets the same answer,
  -- so the function never reveals which ids exist.
  if not exists (
    select 1 from clinical.care_relationship as cr
    join patient.patient as p on p.id = cr.patient_id
    where cr.patient_id = p_patient_id and cr.practitioner_role_id = p_practitioner_role_id
      and p.status = 'active'
      and cr.status = 'active' and cr.valid_from <= now() and cr.valid_to > now()
  ) then
    raise exception 'NO_CARE_RELATIONSHIP' using errcode = '42501';
  end if;

  insert into clinical.encounter (id, patient_id, practitioner_role_id, organization_id, client_created_at)
  values (v_id, p_patient_id, p_practitioner_role_id, v_role.organization_id, p_client_created_at)
  on conflict (id) do nothing;
  if not found then
    -- Retry of the same request: same answer, no second row or audit event. Anything else is a conflict.
    if exists (
      select 1 from clinical.encounter as e
      where e.id = v_id and e.patient_id = p_patient_id and e.created_by = auth.uid()
        and e.practitioner_role_id = p_practitioner_role_id
    ) then
      return v_id;
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  perform private.log_event('create', 'clinical', 'encounter', v_id, p_patient_id => p_patient_id,
    p_actor_role => 'clinician');
  return v_id;
end;
$$;
revoke execute on function api.start_encounter(uuid, uuid, uuid, timestamptz) from public, anon;
grant execute on function api.start_encounter(uuid, uuid, uuid, timestamptz) to authenticated;

-- ── 5. Notification outbox (ids only) ──────────────────────────────────────────────────────────────
create schema if not exists notification;
revoke all on schema notification from public, anon, authenticated;
grant usage on schema notification to service_role;

create table if not exists notification.outbox (
  id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid not null references identity.user_account (id),
  template_code text not null check (template_code in (
    'credential_expiring', 'credential_expired', 'verification_decision', 'practitioner_activated')),
  entity_table text not null check (entity_table in (
    'provider.credential', 'provider.practitioner', 'provider.verification_review')),
  entity_id uuid not null,
  -- Day the notice is about (expiry date, decision date): one notice per recipient/template/entity/day.
  about_date date not null,
  read_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint outbox_once unique (recipient_user_id, template_code, entity_id, about_date)
);
comment on table notification.outbox is
  'Notices to deliver (in app now; push/SMS from Step 5.3). Ids and a template code only: never health data.';
select private.add_row_triggers('notification.outbox', array['read_at', 'delivered_at']);
alter table notification.outbox enable row level security;
alter table notification.outbox force row level security;
revoke all on notification.outbox from public, anon, authenticated;
grant select, insert, update on notification.outbox to service_role;

create or replace function private.notify(
  p_recipient uuid, p_template text, p_entity_table text, p_entity_id uuid, p_about date
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into notification.outbox (recipient_user_id, template_code, entity_table, entity_id, about_date)
  values (p_recipient, p_template, p_entity_table, p_entity_id, p_about)
  on conflict on constraint outbox_once do nothing;
$$;
revoke execute on function private.notify(uuid, text, text, uuid, date) from public, anon, authenticated;

-- Platform admins (current, active memberships) receive credential notices too.
create or replace function private.credential_admin_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select distinct m.user_account_id from identity.membership as m
  where m.role = 'platform_admin' and m.status = 'active'
    and m.valid_from <= now() and (m.valid_to is null or m.valid_to > now());
$$;
revoke execute on function private.credential_admin_ids() from public, anon, authenticated;

create or replace function api.my_notifications(p_limit integer default 50)
returns table (id uuid, template_code text, entity_table text, entity_id uuid, about_date date,
  read_at timestamptz, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.template_code, o.entity_table, o.entity_id, o.about_date, o.read_at, o.created_at
  from notification.outbox as o
  where o.recipient_user_id = auth.uid() and private.caller_active()
  order by o.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;
revoke execute on function api.my_notifications(integer) from public, anon;
grant execute on function api.my_notifications(integer) to authenticated;

create or replace function api.mark_notification_read(p_notification_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update notification.outbox set read_at = coalesce(read_at, now())
  where id = p_notification_id and recipient_user_id = auth.uid() and private.caller_active();
$$;
revoke execute on function api.mark_notification_read(uuid) from public, anon;
grant execute on function api.mark_notification_read(uuid) to authenticated;

-- ── 3a. Evidence rules ─────────────────────────────────────────────────────────────────────────────
-- Only <auth.uid()>/<uuid>.<pdf|jpg|png>. The whole value must match: encoded dots (%2e%2e), queries, fragments
-- and nested folders could redirect a request made with the reviewer's token (security review, 2026-11-30).
create or replace function private.own_evidence_path(p_path text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    split_part(p_path, '/', 1) = auth.uid()::text
    and p_path ~ '^[0-9a-f-]{36}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$',
    false);
$$;
revoke execute on function private.own_evidence_path(text) from public, anon;
grant execute on function private.own_evidence_path(text) to authenticated;

-- Identity of the stored file (null when there is none). It changes when the file is replaced, so a swap after
-- submission is detected. plpgsql: resolved when called, so the migration also runs without Storage.
create or replace function private.evidence_version(p_path text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (
    select concat_ws(':', o.id, o.version, o.metadata ->> 'eTag')
    from storage.objects as o
    where o.bucket_id = 'credential-documents' and o.name = p_path
  );
end;
$$;
revoke execute on function private.evidence_version(text) from public, anon, authenticated;

-- Uploads (MFA, active account): before applying or when more information was requested, at most 30 files.
create or replace function private.may_upload_evidence()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return private.caller_active() and identity.aal2()
    and not exists (
      select 1 from provider.practitioner as pr join identity.person as pe on pe.id = pr.person_id
      where pe.user_account_id = auth.uid() and pr.status <> 'more_info_requested')
    and (
      select count(*) from storage.objects as o
      where o.bucket_id = 'credential-documents' and o.name like auth.uid()::text || '/%') < 30;
end;
$$;
revoke execute on function private.may_upload_evidence() from public, anon;
grant execute on function private.may_upload_evidence() to authenticated;

-- What a reviewer saw: changes with the practitioner, any credential or any stored file. Decisions must quote it.
create or replace function private.application_version(p_practitioner_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select md5(pr.row_version::text || '|' || coalesce((
    select string_agg(
      concat_ws(',', c.id, c.row_version, c.evidence_object_path, c.evidence_version,
        private.evidence_version(c.evidence_object_path)), ';' order by c.id)
    from provider.credential as c where c.practitioner_id = pr.id), ''))
  from provider.practitioner as pr where pr.id = p_practitioner_id;
$$;
revoke execute on function private.application_version(uuid) from public, anon, authenticated;

-- ── 3. Documents bucket (private) ──────────────────────────────────────────────────────────────────
-- Storage is part of the hosted and local stacks; guarded so a Postgres-only start still migrates.
do $do$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'storage schema not present: credential-documents bucket not created';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('credential-documents', 'credential-documents', false, 10485760,
          array['application/pdf', 'image/jpeg', 'image/png'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

  -- Applicants (MFA) upload only into their own folder: <auth.uid()>/<uuid>.<ext>. There is no UPDATE or DELETE
  -- policy, but signed upload tickets bypass RLS: private.evidence_version detects a replaced file.
  execute 'drop policy if exists credential_documents_insert on storage.objects';
  execute $p$
    create policy credential_documents_insert on storage.objects for insert to authenticated
    with check (
      bucket_id = 'credential-documents'
      and private.own_evidence_path(name)
      and (select private.may_upload_evidence())
    )$p$;
  -- Read (MFA): the applicant their own files; platform reviewers all. Facility admins never.
  execute 'drop policy if exists credential_documents_select on storage.objects';
  execute $p$
    create policy credential_documents_select on storage.objects for select to authenticated
    using (
      bucket_id = 'credential-documents'
      and (select identity.aal2())
      and (select private.caller_active())
      and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_credential_reviewer()))
    )$p$;
end;
$do$;

-- ── Application and review API ─────────────────────────────────────────────────────────────────────
/*
 * Application (wizard, web). Caller: signed in with MFA. Creates the caller's person (if none), the practitioner
 * (status applied) and the credentials. p_credentials: [{kind, issuer, number, specialty_code, issued_on,
 * expires_on, evidence_path}] — exactly one registration (number + council) and up to 9 qualifications, each with
 * an uploaded document. Licences are closed: one review decision records one expiry date, which must never be
 * applied to a second dated credential.
 */
create or replace function api.submit_practitioner_application(
  p_family_name text,
  p_given_names text,
  p_display_name text,
  p_phone text,
  p_specialty_code text,
  p_organization_id uuid,
  p_credentials jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person_id uuid;
  v_practitioner_id uuid;
  v_cred jsonb;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not identity.aal2() then
    raise exception 'MFA_REQUIRED' using errcode = '42501';
  end if;
  if jsonb_typeof(p_credentials) <> 'array' or jsonb_array_length(p_credentials) not between 1 and 10
     or (select count(*) from jsonb_array_elements(p_credentials) as c
         where c ->> 'kind' = 'registration' and c ->> 'number' ~ '[[:alnum:]]') <> 1
     or exists (select 1 from jsonb_array_elements(p_credentials) as c
                where coalesce(c ->> 'kind', '') not in ('registration', 'qualification'))
     or (select count(*) from jsonb_array_elements(p_credentials) as c where c ->> 'kind' = 'registration') <> 1
  then
    raise exception 'exactly one registration (number and council) is required' using errcode = '22023';
  end if;
  if not exists (select 1 from provider.organization as o
                 where o.id = p_organization_id and o.status = 'active' and o.verification_status = 'verified'
                   and o.kind in ('hospital', 'health_centre', 'clinic')) then
    raise exception 'facility not found' using errcode = '22023';
  end if;

  select pe.id into v_person_id from identity.person as pe where pe.user_account_id = auth.uid();
  if v_person_id is null then
    insert into identity.person (user_account_id, family_name, given_names, phone)
    values (auth.uid(), trim(p_family_name), trim(p_given_names), nullif(trim(coalesce(p_phone, '')), ''))
    returning id into v_person_id;
  elsif not exists (
    select 1 from identity.person as pe
    where pe.id = v_person_id and lower(pe.family_name) = lower(trim(p_family_name))
      and lower(pe.given_names) = lower(trim(p_given_names))) then
    -- Never drop a different legal name silently: the reviewer would check the wrong one.
    raise exception 'IDENTITY_MISMATCH' using errcode = '22023';
  end if;
  if exists (select 1 from provider.practitioner as pr where pr.person_id = v_person_id) then
    raise exception 'APPLICATION_EXISTS' using errcode = '23505';
  end if;

  insert into provider.practitioner (person_id, display_name, specialty_code, requested_organization_id, status)
  values (v_person_id, trim(p_display_name), nullif(trim(coalesce(p_specialty_code, '')), ''), p_organization_id,
          'applied')
  returning id into v_practitioner_id;

  for v_cred in select * from jsonb_array_elements(p_credentials) loop
    if not private.own_evidence_path(v_cred ->> 'evidence_path') then
      raise exception 'evidence must be uploaded to your own folder' using errcode = '42501';
    end if;
    if private.evidence_version(v_cred ->> 'evidence_path') is null then
      raise exception 'DOCUMENT_MISSING' using errcode = '22023';
    end if;
    insert into provider.credential (practitioner_id, kind, issuer, number, specialty_code, issued_on, expires_on,
      evidence_object_path, evidence_version)
    values (v_practitioner_id, v_cred ->> 'kind', trim(v_cred ->> 'issuer'), nullif(trim(v_cred ->> 'number'), ''),
      nullif(trim(v_cred ->> 'specialty_code'), ''), (v_cred ->> 'issued_on')::date,
      (v_cred ->> 'expires_on')::date, v_cred ->> 'evidence_path',
      private.evidence_version(v_cred ->> 'evidence_path'));
  end loop;

  perform private.log_event('create', 'provider', 'practitioner', v_practitioner_id);
  return v_practitioner_id;
exception
  when invalid_text_representation or datetime_field_overflow or invalid_datetime_format
    or check_violation or not_null_violation then
    raise exception 'INVALID_APPLICATION' using errcode = '22023';
end;
$$;
revoke execute on function api.submit_practitioner_application(text, text, text, text, text, uuid, jsonb)
  from public, anon;
grant execute on function api.submit_practitioner_application(text, text, text, text, text, uuid, jsonb)
  to authenticated;

-- My own application. can_practise is checked live, so "active" is never shown after an expiry.
create or replace function api.my_application()
returns table (id uuid, status text, status_reason text, can_practise boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select pr.id, pr.status, pr.status_reason, private.can_practise(pr.id)
  from provider.practitioner as pr join identity.person as pe on pe.id = pr.person_id
  where pe.user_account_id = auth.uid() and private.caller_active() and identity.aal2();
$$;
revoke execute on function api.my_application() from public, anon;
grant execute on function api.my_application() to authenticated;

-- Applicant answers a request for more information with a new document for one of their credentials.
create or replace function api.respond_to_info_request(p_credential_id uuid, p_evidence_path text,
  p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_practitioner_id uuid;
begin
  select c.practitioner_id into v_practitioner_id from provider.credential as c where c.id = p_credential_id;
  if v_practitioner_id is null or not private.is_own_practitioner(v_practitioner_id) or not identity.aal2() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not private.own_evidence_path(p_evidence_path) then
    raise exception 'evidence must be uploaded to your own folder' using errcode = '42501';
  end if;
  if private.evidence_version(p_evidence_path) is null then
    raise exception 'DOCUMENT_MISSING' using errcode = '22023';
  end if;
  perform 1 from provider.practitioner where id = v_practitioner_id for update;
  if not exists (select 1 from provider.practitioner where id = v_practitioner_id and status = 'more_info_requested')
  then
    raise exception 'no information was requested' using errcode = '22023';
  end if;
  -- Evidence of a credential that was already verified (or refused) is never replaced.
  update provider.credential set evidence_object_path = p_evidence_path,
    evidence_version = private.evidence_version(p_evidence_path)
  where id = p_credential_id and verification_status = 'under_review';
  if not found then
    raise exception 'this credential is not under review' using errcode = '22023';
  end if;
  update provider.practitioner set status = 'under_review', status_changed_by = auth.uid(),
    status_changed_at = now(), status_reason = left(p_note, 500)
  where id = v_practitioner_id;
  perform private.log_event('amend', 'provider', 'practitioner', v_practitioner_id, p_reason => 'more info sent');
end;
$$;
revoke execute on function api.respond_to_info_request(uuid, text, text) from public, anon;
grant execute on function api.respond_to_info_request(uuid, text, text) to authenticated;

-- Identity of an applicant, for reviewers only (identity.person is not readable by them). Every read is audited.
create or replace function api.get_applicant_identity(p_practitioner_id uuid)
returns table (family_name text, given_names text, phone text, message text, facility_name text,
  facility_kind text, facility_listed boolean, file_version text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform private.log_event('read', 'provider', 'practitioner', p_practitioner_id,
    p_reason => 'applicant identity viewed', p_actor_role => 'credential_reviewer');
  return query
    select pe.family_name, pe.given_names, pe.phone, pr.status_reason, o.name, o.kind,
      private.org_listed(o.id), private.application_version(pr.id)
    from provider.practitioner as pr
    join identity.person as pe on pe.id = pr.person_id
    left join provider.organization as o on o.id = pr.requested_organization_id
    where pr.id = p_practitioner_id;
end;
$$;
revoke execute on function api.get_applicant_identity(uuid) from public, anon;
grant execute on function api.get_applicant_identity(uuid) to authenticated;

-- A reviewer opens a document: the access is audited, then the web signs the returned path for 5 minutes.
create or replace function api.open_credential_document(p_credential_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text;
  v_version text;
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select c.evidence_object_path, c.evidence_version into v_path, v_version
  from provider.credential as c where c.id = p_credential_id;
  if v_path is null then
    raise exception 'DOCUMENT_MISSING' using errcode = '22023';
  end if;
  if v_version is null or v_version is distinct from private.evidence_version(v_path) then
    raise exception 'DOCUMENT_CHANGED' using errcode = '22023';
  end if;
  perform private.log_event('read', 'provider', 'credential', p_credential_id,
    p_reason => 'credential document opened', p_actor_role => 'credential_reviewer');
  return v_path;
end;
$$;
revoke execute on function api.open_credential_document(uuid) from public, anon;
grant execute on function api.open_credential_document(uuid) to authenticated;

-- Reviewer opens an application (applied -> under_review).
create or replace function api.start_credential_review(p_practitioner_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if private.is_own_practitioner(p_practitioner_id) then
    raise exception 'reviewers cannot review themselves' using errcode = '42501';
  end if;
  update provider.practitioner set status = 'under_review', status_changed_by = auth.uid(), status_changed_at = now()
  where id = p_practitioner_id and status = 'applied';
  if not found then
    raise exception 'application is not waiting for review' using errcode = '22023';
  end if;
  update provider.credential set verification_status = 'under_review'
  where practitioner_id = p_practitioner_id and verification_status = 'submitted';
  insert into provider.verification_review (practitioner_id, decision, reviewer_id)
  values (p_practitioner_id, 'start_review', auth.uid());
end;
$$;
revoke execute on function api.start_credential_review(uuid) from public, anon;
grant execute on function api.start_credential_review(uuid) to authenticated;

/*
 * Reviewer decision on an application under review:
 *   approve      -> every credential under review verified (source, reviewer, date, expiry), practitioner verified
 *   reject       -> credentials rejected, practitioner rejected (reason required)
 *   request_info -> practitioner more_info_requested (what is needed, in p_notes)
 * p_file_version comes from api.get_applicant_identity: a decision on anything other than what the reviewer saw
 * is refused (STALE_FILE).
 */
create or replace function api.decide_credential_review(
  p_practitioner_id uuid,
  p_decision text,
  p_file_version text,
  p_official_source text default null,
  p_expires_on date default null,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_applicant uuid;
  v_review_id uuid;
  v_source text := nullif(trim(coalesce(p_official_source, '')), '');
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if private.is_own_practitioner(p_practitioner_id) then
    raise exception 'reviewers cannot review themselves' using errcode = '42501';
  end if;
  perform 1 from provider.practitioner where id = p_practitioner_id for update;
  perform 1 from provider.credential where practitioner_id = p_practitioner_id for update;
  -- While waiting for the applicant, the only possible decision is a rejection.
  if not exists (select 1 from provider.practitioner where id = p_practitioner_id
      and (status = 'under_review' or (status = 'more_info_requested' and p_decision = 'reject'))) then
    raise exception 'application is not under review' using errcode = '22023';
  end if;
  if p_file_version is distinct from private.application_version(p_practitioner_id) then
    raise exception 'STALE_FILE' using errcode = '22023';
  end if;
  if p_decision = 'approve' then
    if v_source is null or char_length(v_source) < 3 or p_expires_on is null or p_expires_on <= current_date
       or p_expires_on > current_date + 3653 then
      raise exception 'approval needs the official source checked and an expiry date within 10 years'
        using errcode = '22023';
    end if;
    -- One expiry date, so exactly one dated credential (see submit_practitioner_application).
    if (select count(*) from provider.credential where practitioner_id = p_practitioner_id
          and kind in ('registration', 'licence') and verification_status = 'under_review') <> 1 then
      raise exception 'exactly one registration must be under review' using errcode = '22023';
    end if;
    if exists (select 1 from provider.credential as c where c.practitioner_id = p_practitioner_id
          and c.verification_status = 'under_review' and c.evidence_version is null) then
      raise exception 'DOCUMENT_MISSING' using errcode = '22023';
    end if;
    if exists (select 1 from provider.credential as c where c.practitioner_id = p_practitioner_id
          and c.verification_status = 'under_review'
          and c.evidence_version is distinct from private.evidence_version(c.evidence_object_path)) then
      raise exception 'DOCUMENT_CHANGED' using errcode = '22023';
    end if;
  end if;
  if p_decision in ('reject', 'request_info') and nullif(trim(coalesce(p_notes, '')), '') is null then
    raise exception 'a reason is required' using errcode = '22023';
  end if;

  if p_decision = 'approve' then
    update provider.credential
       set verification_status = 'verified', verification_source = left(v_source, 300),
           verified_by = auth.uid(), verified_at = now(),
           expires_on = case when kind in ('registration', 'licence') then p_expires_on else expires_on end,
           next_review_on = p_expires_on - 30
     where practitioner_id = p_practitioner_id and verification_status = 'under_review';
    update provider.practitioner set status = 'verified', status_reason = null, status_changed_by = auth.uid(), status_changed_at = now(),
      next_reverification_due = p_expires_on
    where id = p_practitioner_id;
  elsif p_decision = 'reject' then
    update provider.credential set verification_status = 'rejected'
     where practitioner_id = p_practitioner_id and verification_status = 'under_review';
    update provider.practitioner set status = 'rejected', status_reason = left(p_notes, 500),
      status_changed_by = auth.uid(), status_changed_at = now()
    where id = p_practitioner_id;
  elsif p_decision = 'request_info' then
    update provider.practitioner set status = 'more_info_requested', status_reason = left(p_notes, 500),
      status_changed_by = auth.uid(), status_changed_at = now()
    where id = p_practitioner_id;
  else
    raise exception 'unknown decision' using errcode = '22023';
  end if;

  insert into provider.verification_review (practitioner_id, decision, official_source_checked,
    credential_expires_on, notes, reviewer_id)
  values (p_practitioner_id, p_decision, left(v_source, 300), p_expires_on, left(p_notes, 1000), auth.uid())
  returning id into v_review_id;

  select pe.user_account_id into v_applicant
  from provider.practitioner as pr join identity.person as pe on pe.id = pr.person_id
  where pr.id = p_practitioner_id;
  if v_applicant is not null then
    -- Keyed on the decision: a second decision on the same day gets its own notice.
    perform private.notify(v_applicant, 'verification_decision', 'provider.verification_review', v_review_id,
      current_date);
  end if;
  perform private.log_event('amend', 'provider', 'practitioner', p_practitioner_id, p_reason => p_decision,
    p_actor_role => 'credential_reviewer');
end;
$$;
revoke execute on function api.decide_credential_review(uuid, text, text, text, date, text) from public, anon;
grant execute on function api.decide_credential_review(uuid, text, text, text, date, text) to authenticated;

-- Reviewer activates a verified practitioner: first role at the requested facility + clinician membership.
create or replace function api.activate_practitioner(p_practitioner_id uuid, p_file_version text,
  p_role_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pr provider.practitioner%rowtype;
  v_user uuid;
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if private.is_own_practitioner(p_practitioner_id) then
    raise exception 'reviewers cannot activate themselves' using errcode = '42501';
  end if;
  select * into v_pr from provider.practitioner where id = p_practitioner_id for update;
  if v_pr.id is null or v_pr.status <> 'verified' then
    raise exception 'practitioner is not verified' using errcode = '22023';
  end if;
  if p_file_version is distinct from private.application_version(p_practitioner_id) then
    raise exception 'STALE_FILE' using errcode = '22023';
  end if;
  if p_role_code is null or p_role_code not in ('doctor', 'nurse', 'midwife', 'consultant') then
    raise exception 'unknown role' using errcode = '22023';
  end if;
  if v_pr.requested_organization_id is not null and not private.org_listed(v_pr.requested_organization_id) then
    raise exception 'facility is no longer active and verified' using errcode = '22023';
  end if;
  update provider.practitioner set status = 'active', status_reason = null, status_changed_by = auth.uid(), status_changed_at = now()
  where id = p_practitioner_id;
  if not private.can_practise(p_practitioner_id) then
    raise exception 'no verified, unexpired registration or licence' using errcode = '22023';
  end if;

  select pe.user_account_id into v_user from identity.person as pe where pe.id = v_pr.person_id;
  if v_pr.requested_organization_id is not null then
    insert into provider.practitioner_role (practitioner_id, organization_id, role_code, specialty_code, approved_by)
    values (p_practitioner_id, v_pr.requested_organization_id, p_role_code,
            v_pr.specialty_code, auth.uid());
    if v_user is not null and not exists (
      select 1 from identity.membership as m
      where m.user_account_id = v_user and m.role = 'clinician'
        and m.organization_id = v_pr.requested_organization_id and m.status = 'active') then
      insert into identity.membership (user_account_id, role, organization_id, granted_by)
      values (v_user, 'clinician', v_pr.requested_organization_id, auth.uid());
    end if;
  end if;
  insert into provider.verification_review (practitioner_id, decision, reviewer_id)
  values (p_practitioner_id, 'activate', auth.uid());
  if v_user is not null then
    perform private.notify(v_user, 'practitioner_activated', 'provider.practitioner', p_practitioner_id,
      current_date);
  end if;
  perform private.log_event('grant', 'provider', 'practitioner', p_practitioner_id, p_reason => 'activated',
    p_actor_role => 'credential_reviewer');
end;
$$;
revoke execute on function api.activate_practitioner(uuid, text, text) from public, anon;
grant execute on function api.activate_practitioner(uuid, text, text) to authenticated;

-- Reviewer suspends an active (or verified) practitioner; their roles are suspended with them.
create or replace function api.suspend_practitioner(p_practitioner_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  update provider.practitioner set status = 'suspended', status_reason = left(p_reason, 500),
    status_changed_by = auth.uid(), status_changed_at = now()
  where id = p_practitioner_id and status in ('active', 'verified');
  if not found then
    raise exception 'practitioner is not active' using errcode = '22023';
  end if;
  update provider.practitioner_role set status = 'suspended'
  where practitioner_id = p_practitioner_id and status = 'active';
  insert into provider.verification_review (practitioner_id, decision, notes, reviewer_id)
  values (p_practitioner_id, 'suspend', left(p_reason, 1000), auth.uid());
  perform private.log_event('revoke', 'provider', 'practitioner', p_practitioner_id, p_reason => 'suspended',
    p_actor_role => 'credential_reviewer');
end;
$$;
revoke execute on function api.suspend_practitioner(uuid, text) from public, anon;
grant execute on function api.suspend_practitioner(uuid, text) to authenticated;

-- ── 7. Facility staff list (facility admins, MFA): roles of ACTIVE practitioners only; no verification ──
create or replace function api.add_staff_role(
  p_practitioner_id uuid, p_organization_id uuid, p_role_code text, p_location_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not (private.caller_active() and identity.aal2() and identity.has_role('facility_admin', p_organization_id))
  then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not private.org_listed(p_organization_id) or private.is_own_practitioner(p_practitioner_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_role_code is null or p_role_code not in ('doctor', 'nurse', 'midwife', 'consultant') then
    raise exception 'unknown role' using errcode = '22023';
  end if;
  -- Locks the practitioner: no race with a suspension, the expiry sweep or a second add.
  perform 1 from provider.practitioner where id = p_practitioner_id for update;
  if not private.can_practise(p_practitioner_id) then
    raise exception 'PRACTITIONER_NOT_ACTIVE' using errcode = '42501';
  end if;
  if exists (select 1 from provider.practitioner_role as x where x.practitioner_id = p_practitioner_id
      and x.organization_id = p_organization_id and x.role_code = p_role_code
      and x.status in ('active', 'suspended')) then
    raise exception 'ROLE_EXISTS' using errcode = '22023';
  end if;
  if p_location_id is not null and not exists (
    select 1 from provider.location as l where l.id = p_location_id and l.organization_id = p_organization_id) then
    raise exception 'location not in this facility' using errcode = '22023';
  end if;
  insert into provider.practitioner_role (practitioner_id, organization_id, location_id, role_code, approved_by)
  values (p_practitioner_id, p_organization_id, p_location_id, p_role_code, auth.uid())
  returning id into v_id;
  perform private.log_event('create', 'provider', 'practitioner_role', v_id, p_actor_role => 'facility_admin');
  return v_id;
end;
$$;
revoke execute on function api.add_staff_role(uuid, uuid, text, uuid) from public, anon;
grant execute on function api.add_staff_role(uuid, uuid, text, uuid) to authenticated;

create or replace function api.end_staff_role(p_practitioner_role_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select r.organization_id into v_org from provider.practitioner_role as r where r.id = p_practitioner_role_id;
  if v_org is null
     or not (private.caller_active() and identity.aal2() and identity.has_role('facility_admin', v_org)) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  update provider.practitioner_role set status = 'ended', valid_to = now(), end_reason = left(trim(p_reason), 500)
  where id = p_practitioner_role_id and status in ('active', 'suspended');
  if not found then
    raise exception 'this role has already ended' using errcode = '22023';
  end if;
  perform private.log_event('end', 'provider', 'practitioner_role', p_practitioner_role_id,
    p_actor_role => 'facility_admin');
end;
$$;
revoke execute on function api.end_staff_role(uuid, text) from public, anon;
grant execute on function api.end_staff_role(uuid, text) to authenticated;

-- ── 6. Daily credential expiry sweep ───────────────────────────────────────────────────────────────
create or replace function private.credential_expiry_sweep(p_today date default current_date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expiring integer := 0;
  v_expired integer := 0;
  v_suspended integer := 0;
  r record;
begin
  -- Expiring within 30 days: one notice per credential and recipient (the clinician and every admin).
  for r in
    select c.id as credential_id, c.expires_on, pe.user_account_id as clinician
    from provider.credential as c
    join provider.practitioner as pr on pr.id = c.practitioner_id
    join identity.person as pe on pe.id = pr.person_id
    where c.verification_status = 'verified' and c.expires_on between p_today and p_today + 30
      and pr.status in ('verified', 'active')
  loop
    v_expiring := v_expiring + 1;
    if r.clinician is not null then
      perform private.notify(r.clinician, 'credential_expiring', 'provider.credential', r.credential_id,
        r.expires_on);
    end if;
    perform private.notify(a, 'credential_expiring', 'provider.credential', r.credential_id, r.expires_on)
    from private.credential_admin_ids() as a;
  end loop;

  -- Expired: credential expired; practitioners without a valid registration/licence expire and lose their roles.
  -- Practitioners are locked first, in id order: the same order as review decisions, so the two cannot deadlock.
  perform 1 from provider.practitioner as pr
  where pr.id in (
    select c.practitioner_id from provider.credential as c
    where c.verification_status = 'verified' and c.expires_on < p_today)
  order by pr.id
  for update;
  update provider.credential set verification_status = 'expired'
  where verification_status = 'verified' and expires_on is not null and expires_on < p_today;
  get diagnostics v_expired = row_count;

  for r in
    select pr.id as practitioner_id, pe.user_account_id as clinician
    from provider.practitioner as pr
    join identity.person as pe on pe.id = pr.person_id
    where pr.status in ('active', 'verified') and private.practitioner_licence_expired(pr.id)
  loop
    update provider.practitioner set status = 'expired', status_reason = null, status_changed_by = null,
      status_changed_at = now()
    where id = r.practitioner_id and status in ('active', 'verified');
    continue when not found; -- suspended meanwhile
    update provider.practitioner_role set status = 'suspended'
    where practitioner_id = r.practitioner_id and status = 'active';
    v_suspended := v_suspended + 1;
    if r.clinician is not null then
      perform private.notify(r.clinician, 'credential_expired', 'provider.practitioner', r.practitioner_id,
        p_today);
    end if;
    perform private.notify(a, 'credential_expired', 'provider.practitioner', r.practitioner_id, p_today)
    from private.credential_admin_ids() as a;
    perform private.log_event('revoke', 'provider', 'practitioner', r.practitioner_id,
      p_reason => 'credential expired (daily sweep)', p_actor_role => 'system');
  end loop;

  return jsonb_build_object('expiring', v_expiring, 'credentials_expired', v_expired,
    'practitioners_expired', v_suspended);
end;
$$;
revoke execute on function private.credential_expiry_sweep(date) from public, anon, authenticated;

select cron.schedule('credential-expiry-sweep', '15 3 * * *', $$select private.credential_expiry_sweep()$$);
