-- 0018_practitioner_credentialing: Step 2.3 — provider onboarding and credential verification (PRD-ID-002,
-- BRS 7.1, RULE-01). Clinicians apply, platform reviewers verify, and only verified, active professionals with an
-- unexpired registration/licence can deliver clinical services.
--
-- 1. practitioner.status becomes ONE lifecycle, enforced in SQL:
--      applied -> under_review -> verified -> active -> suspended | expired
--      side branches: under_review -> more_info_requested -> under_review; under_review -> rejected;
--      suspended -> active (reinstated); expired -> under_review (renewed credential re-checked).
--    practitioner.verification_status is kept for old rows/tests but no longer drives anything (deprecated).
-- 2. provider.verification_review: append-only log of reviews (official source checked, decision, reviewer,
--    date, expiry).
-- 3. Private Storage bucket credential-documents: applicants upload into their own folder (MFA); only platform
--    reviewers (MFA) read; the web shows documents through 5-minute signed URLs.
-- 4. private.can_practise(practitioner_id): status active AND a verified registration/licence that is not
--    expired. Used by api.start_encounter on a minimal, append-only clinical.encounter (extended in Step 3.3).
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

create or replace trigger c_status_transition before update on provider.practitioner
  for each row execute function private.guard_status_transition('status',
    'applied>under_review',
    'under_review>more_info_requested', 'more_info_requested>under_review',
    'under_review>verified', 'under_review>rejected',
    'verified>active', 'verified>expired', 'verified>suspended',
    'active>suspended', 'active>expired',
    'suspended>active', 'expired>under_review');

-- Credential verification: decided only by reviewers (functions below).
create or replace trigger c_status_transition before update on provider.credential
  for each row execute function private.guard_status_transition('verification_status',
    'submitted>under_review', 'under_review>verified', 'under_review>rejected', 'under_review>submitted',
    'verified>expired', 'expired>under_review', 'submitted>expired');

-- ── 2. Review log (append-only) ────────────────────────────────────────────────────────────────────
create table if not exists provider.verification_review (
  id uuid primary key default gen_random_uuid(),
  practitioner_id uuid not null references provider.practitioner (id),
  credential_id uuid references provider.credential (id),
  decision text not null check (decision in ('start_review', 'approve', 'reject', 'request_info', 'activate',
    'suspend', 'reinstate')),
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
-- Platform staff with MFA verify credentials. Facility admins never do (BRS 7.1).
create or replace function private.is_credential_reviewer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.caller_active() and identity.aal2()
     and (identity.has_role('platform_admin') or identity.has_role('platform_support'));
$$;
revoke execute on function private.is_credential_reviewer() from public, anon;
grant execute on function private.is_credential_reviewer() to authenticated, service_role;

drop policy if exists verification_review_select on provider.verification_review;
create policy verification_review_select on provider.verification_review
  for select to authenticated
  using (private.is_own_practitioner(practitioner_id) or (select private.is_credential_reviewer()));

-- Public directory: active practitioners only; reviewers (MFA) see the queue.
drop policy if exists practitioner_select on provider.practitioner;
create policy practitioner_select on provider.practitioner
  for select to authenticated
  using (
    status = 'active'
    or private.is_own_practitioner(id)
    or private.admins_practitioner(id)
    or (select private.is_credential_reviewer())
  );

drop policy if exists credential_select on provider.credential;
create policy credential_select on provider.credential
  for select to authenticated
  using (
    private.is_own_practitioner(practitioner_id)
    or private.admins_practitioner(practitioner_id)
    or (select private.is_credential_reviewer())
  );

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
      and (c.expires_on is null or c.expires_on >= current_date)
  );
$$;
comment on function private.can_practise(uuid) is
  'RULE-01: active practitioner with a verified, unexpired registration or licence. Every clinical write checks it.';
revoke execute on function private.can_practise(uuid) from public, anon;
grant execute on function private.can_practise(uuid) to authenticated, service_role;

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
  using (private.can_read_clinical(patient_id) or private.owns_practitioner_role(practitioner_role_id));

create or replace function api.start_encounter(
  p_patient_id uuid,
  p_practitioner_role_id uuid,
  p_encounter_id uuid default null,
  p_client_created_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role provider.practitioner_role%rowtype;
  v_id uuid := coalesce(p_encounter_id, gen_random_uuid());
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not private.owns_practitioner_role(p_practitioner_role_id) then
    raise exception 'not your practitioner role' using errcode = '42501';
  end if;
  select * into v_role from provider.practitioner_role as r where r.id = p_practitioner_role_id;
  if v_role.status <> 'active' or v_role.valid_from > now()
     or (v_role.valid_to is not null and v_role.valid_to <= now()) then
    raise exception 'PRACTITIONER_ROLE_INACTIVE' using errcode = '42501';
  end if;
  -- RULE-01: unverified, suspended or expired practitioners cannot deliver clinical services.
  if not private.can_practise(v_role.practitioner_id) then
    raise exception 'PRACTITIONER_NOT_ACTIVE' using errcode = '42501';
  end if;
  if not exists (select 1 from patient.patient as p where p.id = p_patient_id and p.status = 'active') then
    raise exception 'patient not found' using errcode = 'P0002';
  end if;

  insert into clinical.encounter (id, patient_id, practitioner_role_id, organization_id, client_created_at)
  values (v_id, p_patient_id, p_practitioner_role_id, v_role.organization_id, p_client_created_at);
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
  entity_table text not null check (entity_table in ('provider.credential', 'provider.practitioner')),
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

-- Platform admins and support staff (current, active memberships) receive credential notices too.
create or replace function private.credential_admin_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select distinct m.user_account_id from identity.membership as m
  where m.role in ('platform_admin', 'platform_support') and m.status = 'active'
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
  where id = p_notification_id and recipient_user_id = auth.uid();
$$;
revoke execute on function api.mark_notification_read(uuid) from public, anon;
grant execute on function api.mark_notification_read(uuid) to authenticated;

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

  -- Applicants (MFA) upload only into their own folder: <auth.uid()>/<file>. No update, no delete (evidence).
  execute 'drop policy if exists credential_documents_insert on storage.objects';
  execute $p$
    create policy credential_documents_insert on storage.objects for insert to authenticated
    with check (
      bucket_id = 'credential-documents'
      and (storage.foldername(name))[1] = (select auth.uid())::text
      and (select identity.aal2())
    )$p$;
  -- Read: the applicant their own files; platform reviewers (MFA) all. Facility admins never.
  execute 'drop policy if exists credential_documents_select on storage.objects';
  execute $p$
    create policy credential_documents_select on storage.objects for select to authenticated
    using (
      bucket_id = 'credential-documents'
      and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_credential_reviewer()))
    )$p$;
end;
$do$;

-- ── Application and review API ─────────────────────────────────────────────────────────────────────
-- Evidence paths must sit in the caller's own folder of the documents bucket.
create or replace function private.own_evidence_path(p_path text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_path is null or (
    char_length(p_path) <= 500
    and p_path like (auth.uid()::text || '/%')
    and p_path !~ '\.\.'
  );
$$;
revoke execute on function private.own_evidence_path(text) from public, anon;
grant execute on function private.own_evidence_path(text) to authenticated;

/*
 * Application (wizard, web). Caller: signed in with MFA. Creates the caller's person (if none), the practitioner
 * (status applied) and the credentials. p_credentials: [{kind, issuer, number, specialty_code, issued_on,
 * expires_on, evidence_path}] — kind registration is required (registration number + council).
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
     or not exists (select 1 from jsonb_array_elements(p_credentials) as c where c ->> 'kind' = 'registration') then
    raise exception 'a registration credential (number and council) is required' using errcode = '22023';
  end if;
  if not exists (select 1 from provider.organization as o
                 where o.id = p_organization_id and o.status = 'active' and o.verification_status = 'verified') then
    raise exception 'facility not found' using errcode = '22023';
  end if;

  select pe.id into v_person_id from identity.person as pe where pe.user_account_id = auth.uid();
  if v_person_id is null then
    insert into identity.person (user_account_id, family_name, given_names, phone)
    values (auth.uid(), trim(p_family_name), trim(p_given_names), nullif(trim(coalesce(p_phone, '')), ''))
    returning id into v_person_id;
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
    insert into provider.credential (practitioner_id, kind, issuer, number, specialty_code, issued_on, expires_on,
      evidence_object_path)
    values (v_practitioner_id, v_cred ->> 'kind', trim(v_cred ->> 'issuer'), nullif(trim(v_cred ->> 'number'), ''),
      nullif(trim(v_cred ->> 'specialty_code'), ''), (v_cred ->> 'issued_on')::date,
      (v_cred ->> 'expires_on')::date, v_cred ->> 'evidence_path');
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
  if p_evidence_path is null or not private.own_evidence_path(p_evidence_path) then
    raise exception 'evidence must be uploaded to your own folder' using errcode = '42501';
  end if;
  if not exists (select 1 from provider.practitioner where id = v_practitioner_id and status = 'more_info_requested')
  then
    raise exception 'no information was requested' using errcode = '22023';
  end if;
  update provider.credential set evidence_object_path = p_evidence_path where id = p_credential_id;
  update provider.practitioner set status = 'under_review', status_changed_by = auth.uid(),
    status_changed_at = now(), status_reason = left(p_note, 500)
  where id = v_practitioner_id;
  perform private.log_event('amend', 'provider', 'practitioner', v_practitioner_id, p_reason => 'more info sent');
end;
$$;
revoke execute on function api.respond_to_info_request(uuid, text, text) from public, anon;
grant execute on function api.respond_to_info_request(uuid, text, text) to authenticated;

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
  where id = p_practitioner_id and status in ('applied', 'expired');
  if not found then
    raise exception 'application is not waiting for review' using errcode = '22023';
  end if;
  update provider.credential set verification_status = 'under_review'
  where practitioner_id = p_practitioner_id and verification_status in ('submitted', 'expired');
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
 */
create or replace function api.decide_credential_review(
  p_practitioner_id uuid,
  p_decision text,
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
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if private.is_own_practitioner(p_practitioner_id) then
    raise exception 'reviewers cannot review themselves' using errcode = '42501';
  end if;
  if not exists (select 1 from provider.practitioner where id = p_practitioner_id and status = 'under_review') then
    raise exception 'application is not under review' using errcode = '22023';
  end if;
  if p_decision = 'approve' and (p_official_source is null or p_expires_on is null or p_expires_on <= current_date)
  then
    raise exception 'approval needs the official source checked and a future expiry date' using errcode = '22023';
  end if;
  if p_decision in ('reject', 'request_info') and nullif(trim(coalesce(p_notes, '')), '') is null then
    raise exception 'a reason is required' using errcode = '22023';
  end if;

  if p_decision = 'approve' then
    update provider.credential
       set verification_status = 'verified', verification_source = left(p_official_source, 300),
           verified_by = auth.uid(), verified_at = now(),
           expires_on = case when kind in ('registration', 'licence') then p_expires_on else expires_on end,
           next_review_on = p_expires_on - 30
     where practitioner_id = p_practitioner_id and verification_status = 'under_review';
    update provider.practitioner set status = 'verified', status_changed_by = auth.uid(), status_changed_at = now(),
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
  values (p_practitioner_id, p_decision, left(p_official_source, 300), p_expires_on, left(p_notes, 1000),
    auth.uid());

  select pe.user_account_id into v_applicant
  from provider.practitioner as pr join identity.person as pe on pe.id = pr.person_id
  where pr.id = p_practitioner_id;
  if v_applicant is not null then
    perform private.notify(v_applicant, 'verification_decision', 'provider.practitioner', p_practitioner_id,
      current_date);
  end if;
  perform private.log_event('amend', 'provider', 'practitioner', p_practitioner_id, p_reason => p_decision,
    p_actor_role => 'credential_reviewer');
end;
$$;
revoke execute on function api.decide_credential_review(uuid, text, text, date, text) from public, anon;
grant execute on function api.decide_credential_review(uuid, text, text, date, text) to authenticated;

-- Reviewer activates a verified practitioner: first role at the requested facility + clinician membership.
create or replace function api.activate_practitioner(p_practitioner_id uuid, p_role_code text default 'doctor')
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
  select * into v_pr from provider.practitioner where id = p_practitioner_id for update;
  if v_pr.id is null or v_pr.status <> 'verified' then
    raise exception 'practitioner is not verified' using errcode = '22023';
  end if;
  update provider.practitioner set status = 'active', status_changed_by = auth.uid(), status_changed_at = now()
  where id = p_practitioner_id;
  if not private.can_practise(p_practitioner_id) then
    raise exception 'no verified, unexpired registration or licence' using errcode = '22023';
  end if;

  select pe.user_account_id into v_user from identity.person as pe where pe.id = v_pr.person_id;
  if v_pr.requested_organization_id is not null then
    insert into provider.practitioner_role (practitioner_id, organization_id, role_code, specialty_code, approved_by)
    values (p_practitioner_id, v_pr.requested_organization_id, coalesce(nullif(trim(p_role_code), ''), 'doctor'),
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
revoke execute on function api.activate_practitioner(uuid, text) from public, anon;
grant execute on function api.activate_practitioner(uuid, text) to authenticated;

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
  perform private.log_event('revoke', 'provider', 'practitioner', p_practitioner_id, p_reason => p_reason,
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
  if not private.can_practise(p_practitioner_id) then
    raise exception 'PRACTITIONER_NOT_ACTIVE' using errcode = '42501';
  end if;
  if p_location_id is not null and not exists (
    select 1 from provider.location as l where l.id = p_location_id and l.organization_id = p_organization_id) then
    raise exception 'location not in this facility' using errcode = '22023';
  end if;
  insert into provider.practitioner_role (practitioner_id, organization_id, location_id, role_code, approved_by)
  values (p_practitioner_id, p_organization_id, p_location_id, trim(p_role_code), auth.uid())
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
  update provider.practitioner_role set status = 'ended', valid_to = now()
  where id = p_practitioner_role_id and status in ('active', 'suspended');
  perform private.log_event('end', 'provider', 'practitioner_role', p_practitioner_role_id,
    p_reason => p_reason, p_actor_role => 'facility_admin');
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
  update provider.credential set verification_status = 'expired'
  where verification_status = 'verified' and expires_on is not null and expires_on < p_today;
  get diagnostics v_expired = row_count;

  for r in
    select pr.id as practitioner_id, pe.user_account_id as clinician
    from provider.practitioner as pr
    join identity.person as pe on pe.id = pr.person_id
    where pr.status in ('active', 'verified') and private.practitioner_licence_expired(pr.id)
  loop
    update provider.practitioner set status = 'expired', status_reason = 'registration or licence expired',
      status_changed_at = now()
    where id = r.practitioner_id;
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
