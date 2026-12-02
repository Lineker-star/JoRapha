-- 0021_profession_roles_and_upload_resets: owner decisions of 2026-12-01.
--
-- 1. Which roles a verified profession may hold is a clinical rule. The approved list starts EMPTY, so nobody can be
--    activated or given a new role until the clinical lead approves entries. Entries are added only by a reviewed
--    migration that names the approval: no API role can write them, not even service_role. A trigger checks every
--    new role and every change that gives more access, whatever writes it. It uses the latest profession recorded by
--    api.verify_profession: a reviewer who opened and confirmed the verified documents, with an official source. No
--    API role can write that record directly. Before activation a new record replaces a wrong one, and both are kept.
--    Corrections after activation wait for governance. Service code can still insert a practitioner who is already
--    active, but nobody gets a role, and so nobody can give care, without this record. Existing roles are not ended by a later change to the list: what should
--    happen then is a question for governance (docs/governance/decisions-needed.md).
-- 2. A reviewer can reset someone's limit of 60 uploads, with a reason. Every reset is kept and audited.
-- 3. A sealed document that a later scan finds infected can no longer be opened or used for any decision. The file
--    is kept, and reviewers are told which credential uses it. A sealed document is scanned again only when its owner
--    retries sealing it: this is not continuous monitoring.
-- Tested by supabase/tests/0011.

-- ── 1. Approved professions and roles ──────────────────────────────────────────────────────────────
create table if not exists provider.profession (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z][a-z0-9_]{1,49}$'),
  label_fr text not null check (char_length(label_fr) between 2 and 100),
  label_en text not null check (char_length(label_en) between 2 and 100),
  approval_reference text not null check (char_length(approval_reference) between 3 and 200),
  approved_on date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table provider.profession is
  'Professions approved by the clinical lead (0021). Empty until then; changed only by a reviewed migration.';

create table if not exists provider.profession_role (
  id uuid primary key default gen_random_uuid(),
  profession_code text not null references provider.profession (code),
  role_code text not null check (role_code in ('doctor', 'nurse', 'midwife', 'consultant')),
  approval_reference text not null check (char_length(approval_reference) between 3 and 200),
  approved_on date not null,
  status text not null default 'approved' check (status in ('approved', 'withdrawn')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint profession_role_once unique (profession_code, role_code)
);
comment on table provider.profession_role is
  'Roles each approved profession may hold (0021). No approved row = the role cannot be given.';

select private.add_row_triggers('provider.profession', array['label_fr', 'label_en']);
select private.add_row_triggers('provider.profession_role', array['status', 'approval_reference', 'approved_on']);
alter table provider.profession enable row level security;
alter table provider.profession force row level security;
alter table provider.profession_role enable row level security;
alter table provider.profession_role force row level security;
revoke all on provider.profession, provider.profession_role from public, anon, authenticated, service_role;
grant select (id, code, label_fr, label_en, approval_reference, approved_on) on provider.profession to authenticated;
grant select (id, profession_code, role_code, approval_reference, approved_on, status) on provider.profession_role
  to authenticated;
-- Reference data for the people who give roles. No personal data.
drop policy if exists profession_select on provider.profession;
create policy profession_select on provider.profession
  for select to authenticated
  using ((select private.is_credential_reviewer())
    or ((select private.caller_active()) and (select identity.aal2())
        and (select identity.has_role('facility_admin'))));
drop policy if exists profession_role_select on provider.profession_role;
create policy profession_role_select on provider.profession_role
  for select to authenticated
  using ((select private.is_credential_reviewer())
    or ((select private.caller_active()) and (select identity.aal2())
        and (select identity.has_role('facility_admin'))));

-- Which profession was verified, by whom, from which documents and official source. The latest row counts.
create table if not exists provider.profession_verification (
  id uuid primary key default gen_random_uuid(),
  position bigint generated always as identity,
  practitioner_id uuid not null references provider.practitioner (id),
  profession_code text not null references provider.profession (code),
  official_source text not null check (char_length(official_source) between 3 and 300),
  credential_ids uuid[] not null,
  reviewer_id uuid not null references identity.user_account (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table provider.profession_verification is
  'Append-only: the profession a reviewer verified (0021). Written only by api.verify_profession.';
create index if not exists profession_verification_idx
  on provider.profession_verification (practitioner_id, position desc);
select private.add_row_triggers('provider.profession_verification', '{}');
alter table provider.profession_verification enable row level security;
alter table provider.profession_verification force row level security;
revoke all on provider.profession_verification from public, anon, authenticated, service_role;
grant select on provider.profession_verification to authenticated;
drop policy if exists profession_verification_select on provider.profession_verification;
create policy profession_verification_select on provider.profession_verification
  for select to authenticated
  using ((select private.is_credential_reviewer()));

create or replace function private.verified_profession(p_practitioner_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select v.profession_code from provider.profession_verification as v
  where v.practitioner_id = p_practitioner_id
  order by v.position desc limit 1;
$$;
revoke execute on function private.verified_profession(uuid) from public, anon, authenticated;

-- Redefined (0018): recording another profession also makes open pages out of date.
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
    from provider.credential as c where c.practitioner_id = pr.id), '')
    || '|' || coalesce((
    select max(v.position)::text from provider.profession_verification as v
    where v.practitioner_id = pr.id), ''))
  from provider.practitioner as pr where pr.id = p_practitioner_id;
$$;
revoke execute on function private.application_version(uuid) from public, anon, authenticated;

alter table provider.verification_review add column if not exists profession_code text
  references provider.profession (code);

create or replace function private.role_approved(p_practitioner_id uuid, p_role_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from provider.profession_role as a
    where a.profession_code = private.verified_profession(p_practitioner_id)
      and a.role_code = p_role_code and a.status = 'approved'
  );
$$;
revoke execute on function private.role_approved(uuid, text) from public, anon, authenticated;

create or replace function private.guard_role_approved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    -- Ending, suspending or shortening a role never needs an approval. Moving or extending one does. Ending a role
    -- whose end date has passed writes a later date, which gives nothing: an ended role can never be reopened.
    if new.role_code = old.role_code and new.practitioner_id = old.practitioner_id
       and new.organization_id = old.organization_id and new.location_id is not distinct from old.location_id
       and (new.status = 'ended' or (
         new.valid_from >= old.valid_from
         and coalesce(new.valid_to, 'infinity'::timestamptz) <= coalesce(old.valid_to, 'infinity'::timestamptz))) then
      return new;
    end if;
  end if;
  if not private.role_approved(new.practitioner_id, new.role_code) then
    raise exception 'ROLE_NOT_APPROVED' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function private.guard_role_approved() from public, anon, authenticated;
create or replace trigger d_role_approved before insert or update on provider.practitioner_role
  for each row execute function private.guard_role_approved();

-- Verified credentials, professions and roles belong to one person: the record can never be given to another.
-- A wrong link needs its own governed correction.
create or replace function private.guard_practitioner_person()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'PRACTITIONER_PERSON_FIXED' using errcode = '42501';
end;
$$;
revoke execute on function private.guard_practitioner_person() from public, anon, authenticated;
create or replace trigger d_person_fixed before update on provider.practitioner
  for each row when (new.person_id is distinct from old.person_id)
  execute function private.guard_practitioner_person();

create or replace function private.guard_active_profession()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from provider.profession_role as a
    where a.profession_code = private.verified_profession(new.id) and a.status = 'approved'
  ) then
    raise exception 'ROLE_NOT_APPROVED' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function private.guard_active_profession() from public, anon, authenticated;
create or replace trigger d_active_profession before update on provider.practitioner
  for each row when (new.status = 'active' and old.status is distinct from 'active')
  execute function private.guard_active_profession();

-- ── Documents found infected after they were sealed ─────────────────────────────────────────────────
create table if not exists provider.evidence_quarantine (
  id uuid primary key default gen_random_uuid(),
  path text not null unique,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table provider.evidence_quarantine is
  'Append-only: sealed documents that a later scan found infected (0021). The files are kept.';
select private.add_row_triggers('provider.evidence_quarantine', '{}');
alter table provider.evidence_quarantine enable row level security;
alter table provider.evidence_quarantine force row level security;
-- No policy and no grant: used only by the functions below.
revoke all on provider.evidence_quarantine from public, anon, authenticated, service_role;

alter table notification.outbox drop constraint if exists outbox_template_code_check;
alter table notification.outbox add constraint outbox_template_code_check check (template_code in (
  'credential_expiring', 'credential_expired', 'verification_decision', 'practitioner_activated',
  'affiliation_requested', 'affiliation_decided', 'affiliation_withdrawn', 'role_ended', 'practitioner_suspended',
  'staff_activated', 'document_quarantined'));

create or replace function private.document_quarantined(p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from provider.evidence_quarantine as q where q.path = p_path);
$$;
revoke execute on function private.document_quarantined(text) from public, anon, authenticated;

-- service_role only (Edge Function). Reviewers are told which credential uses the document, by id only.
create or replace function api.quarantine_evidence(p_path text, p_sha256 text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into provider.evidence_quarantine (path, sha256) values (p_path, p_sha256)
  on conflict (path) do nothing
  returning id into v_id;
  if v_id is null then
    return;
  end if;
  perform private.log_event('denied', 'provider', 'evidence_quarantine', v_id,
    p_reason => 'sealed_document_infected', p_outcome => 'denied');
  perform private.notify(a.id, 'document_quarantined', 'provider.credential', c.id, current_date)
  from provider.credential as c cross join private.credential_admin_ids() as a (id)
  where c.evidence_object_path = p_path;
end;
$$;
revoke execute on function api.quarantine_evidence(text, text) from public, anon, authenticated;
grant execute on function api.quarantine_evidence(text, text) to service_role;

-- Redefined (0020): a later clean scan does not release a quarantined document. Releasing one needs a governance rule.
-- Keeps 0020's check: only a name reserved for this user can be recorded as sealed.
create or replace function api.record_sealed_evidence(
  p_user_account_id uuid, p_path text, p_sha256 text, p_size_bytes integer, p_mime_type text, p_scan_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.document_quarantined(p_path) then
    raise exception 'DOCUMENT_QUARANTINED' using errcode = '22023';
  end if;
  if not exists (select 1 from provider.evidence_upload as u
                 where u.path = p_path and u.user_account_id = p_user_account_id) then
    raise exception 'DOCUMENT_MISSING' using errcode = '22023';
  end if;
  insert into provider.evidence_file (user_account_id, path, sha256, size_bytes, mime_type, scan_status, created_by)
  values (p_user_account_id, p_path, p_sha256, p_size_bytes, p_mime_type, p_scan_status, p_user_account_id)
  on conflict (path) do nothing;
  if not exists (select 1 from provider.evidence_file as f
                 where f.path = p_path and f.sha256 = p_sha256 and f.user_account_id = p_user_account_id) then
    raise exception 'DOCUMENT_CHANGED' using errcode = '22023';
  end if;
end;
$$;
revoke execute on function api.record_sealed_evidence(uuid, text, text, integer, text, text)
  from public, anon, authenticated;
grant execute on function api.record_sealed_evidence(uuid, text, text, integer, text, text) to service_role;

-- The view is recorded before a link is handed over: no record, no link.
create or replace function private.guard_quarantined_view()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from provider.credential as c
             where c.id = new.credential_id and private.document_quarantined(c.evidence_object_path)) then
    raise exception 'DOCUMENT_QUARANTINED' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function private.guard_quarantined_view() from public, anon, authenticated;
create or replace trigger d_quarantined_view before insert on provider.evidence_view
  for each row execute function private.guard_quarantined_view();

create or replace function private.guard_quarantined_credential()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.document_quarantined(new.evidence_object_path) then
    raise exception 'DOCUMENT_QUARANTINED' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function private.guard_quarantined_credential() from public, anon, authenticated;
create or replace trigger d_quarantined_new before insert on provider.credential
  for each row execute function private.guard_quarantined_credential();
create or replace trigger d_quarantined_change before update on provider.credential
  for each row when (
    new.evidence_object_path is distinct from old.evidence_object_path
    or (new.verification_status = 'verified' and old.verification_status is distinct from 'verified'))
  execute function private.guard_quarantined_credential();

-- ── Verifying the profession, then activating ───────────────────────────────────────────────────────
create or replace function private.check_not_quarantined(p_practitioner_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from provider.credential as c
             where c.practitioner_id = p_practitioner_id and c.verification_status = 'verified'
               and private.document_quarantined(c.evidence_object_path)) then
    raise exception 'DOCUMENT_QUARANTINED' using errcode = '22023';
  end if;
end;
$$;
revoke execute on function private.check_not_quarantined(uuid) from public, anon, authenticated;

-- Same evidence rules as an approval: this reviewer opened and confirmed every verified document, and names the
-- official source. Only between verification and activation.
create or replace function api.verify_profession(
  p_practitioner_id uuid, p_file_version text, p_profession_code text, p_official_source text, p_confirmed uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_ids uuid[];
  v_source text := nullif(trim(coalesce(p_official_source, '')), '');
begin
  if not private.is_credential_reviewer() or private.is_own_practitioner(p_practitioner_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select pr.status into v_status from provider.practitioner as pr where pr.id = p_practitioner_id for update;
  if v_status is distinct from 'verified' then
    raise exception 'practitioner is not verified' using errcode = '22023';
  end if;
  if p_file_version is distinct from private.application_version(p_practitioner_id) then
    raise exception 'STALE_FILE' using errcode = '22023';
  end if;
  if not exists (select 1 from provider.profession_role as a
                 where a.profession_code = p_profession_code and a.status = 'approved') then
    raise exception 'ROLE_NOT_APPROVED' using errcode = '42501';
  end if;
  if v_source is null or char_length(v_source) not between 3 and 300 then
    raise exception 'an official source is required' using errcode = '22023';
  end if;
  select array_agg(c.id) into v_ids from provider.credential as c
  where c.practitioner_id = p_practitioner_id and c.verification_status = 'verified';
  perform private.check_not_quarantined(p_practitioner_id);
  perform private.check_documents(v_ids, p_confirmed);
  -- Opened again for this step: a view from the approval does not count.
  if exists (
    select 1 from provider.credential as c
    where c.id = any (v_ids) and not exists (
      select 1 from provider.evidence_view as v
      where v.credential_id = c.id and v.reviewer_id = auth.uid() and v.evidence_version = c.evidence_version
        and v.created_at >= c.verified_at)
  ) then
    raise exception 'DOCUMENT_NOT_OPENED' using errcode = '22023';
  end if;
  insert into provider.profession_verification
    (practitioner_id, profession_code, official_source, credential_ids, reviewer_id)
  values (p_practitioner_id, p_profession_code, v_source, v_ids, auth.uid());
  perform private.log_event('amend', 'provider', 'practitioner', p_practitioner_id,
    p_reason => 'profession_verified', p_actor_role => 'credential_reviewer');
end;
$$;
revoke execute on function api.verify_profession(uuid, text, text, text, uuid[]) from public, anon;
grant execute on function api.verify_profession(uuid, text, text, text, uuid[]) to authenticated;

-- The reviewer confirms the recorded profession again: a different one is refused, and the trigger checks the role.
-- Same checks as 0020 otherwise.
alter function api.activate_practitioner(uuid, text, text) set schema private;
alter function private.activate_practitioner(uuid, text, text) rename to activate_practitioner_confirmed_core;
revoke execute on function private.activate_practitioner_confirmed_core(uuid, text, text)
  from public, anon, authenticated;

create or replace function api.activate_practitioner(
  p_practitioner_id uuid, p_file_version text, p_role_code text, p_profession_code text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if not private.is_credential_reviewer() or private.is_own_practitioner(p_practitioner_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  -- Account before practitioner: the same lock order as the core function.
  perform 1 from identity.user_account as u where u.id = private.practitioner_user(p_practitioner_id) for share;
  select pr.status into v_status from provider.practitioner as pr where pr.id = p_practitioner_id for update;
  if v_status is distinct from 'verified' then
    raise exception 'practitioner is not verified' using errcode = '22023';
  end if;
  if p_file_version is distinct from private.application_version(p_practitioner_id) then
    raise exception 'STALE_FILE' using errcode = '22023';
  end if;
  if p_profession_code is null
     or p_profession_code is distinct from private.verified_profession(p_practitioner_id) then
    raise exception 'ROLE_NOT_APPROVED' using errcode = '42501';
  end if;
  perform private.check_not_quarantined(p_practitioner_id);
  perform private.activate_practitioner_confirmed_core(p_practitioner_id, p_file_version, p_role_code);
end;
$$;
revoke execute on function api.activate_practitioner(uuid, text, text, text) from public, anon;
grant execute on function api.activate_practitioner(uuid, text, text, text) to authenticated;

-- The append-only activation entry carries the profession it was given for.
create or replace function private.stamp_activation_profession()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.profession_code := private.verified_profession(new.practitioner_id);
  return new;
end;
$$;
revoke execute on function private.stamp_activation_profession() from public, anon, authenticated;
create or replace trigger d_activation_profession before insert on provider.verification_review
  for each row when (new.decision = 'activate') execute function private.stamp_activation_profession();

-- Redefined (0020): an invitation for a role that is not approved is refused at once. Accepting is checked again by
-- the trigger, because the list may have changed.
create or replace function api.invite_staff(p_practitioner_id uuid, p_organization_id uuid, p_role_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_user uuid;
begin
  if not (private.caller_active() and identity.aal2()
          and identity.has_role('facility_admin', p_organization_id)
          and private.org_listed(p_organization_id))
     or private.is_own_practitioner(p_practitioner_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_role_code is null or p_role_code not in ('doctor', 'nurse', 'midwife', 'consultant') then
    raise exception 'unknown role' using errcode = '22023';
  end if;
  perform 1 from provider.practitioner where id = p_practitioner_id for update;
  if not private.can_practise(p_practitioner_id) then
    raise exception 'PRACTITIONER_NOT_ACTIVE' using errcode = '42501';
  end if;
  if not private.role_approved(p_practitioner_id, p_role_code) then
    raise exception 'ROLE_NOT_APPROVED' using errcode = '42501';
  end if;
  v_user := private.practitioner_user(p_practitioner_id);
  if private.clinician_access_suspended(v_user, p_organization_id) then
    raise exception 'ACCESS_SUSPENDED' using errcode = '42501';
  end if;
  perform private.cancel_invitations(p_practitioner_id, p_organization_id, 'invitation_expired', true);
  if exists (select 1 from provider.practitioner_role as x
             where x.practitioner_id = p_practitioner_id and x.organization_id = p_organization_id
               and x.role_code = p_role_code and x.status in ('active', 'suspended'))
     or exists (select 1 from provider.affiliation as a
                where a.practitioner_id = p_practitioner_id and a.organization_id = p_organization_id
                  and a.role_code = p_role_code and a.status = 'pending') then
    raise exception 'ROLE_EXISTS' using errcode = '22023';
  end if;
  insert into provider.affiliation (practitioner_id, organization_id, initiated_by, role_code)
  values (p_practitioner_id, p_organization_id, 'facility', p_role_code)
  returning id into v_id;
  if v_user is not null then
    perform private.notify(v_user, 'affiliation_requested', 'provider.affiliation', v_id, current_date);
  end if;
  perform private.log_event('create', 'provider', 'affiliation', v_id, p_actor_role => 'facility_admin');
  return v_id;
end;
$$;

-- ── 2. Upload limit resets ─────────────────────────────────────────────────────────────────────────
create table if not exists provider.evidence_upload_reset (
  id uuid primary key default gen_random_uuid(),
  user_account_id uuid not null references identity.user_account (id),
  reason text not null check (char_length(reason) between 3 and 500),
  reset_by uuid not null references identity.user_account (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table provider.evidence_upload_reset is
  'Append-only: a reviewer restarted someone''s count of 60 upload names (0021). Files are not deleted.';
create index if not exists evidence_upload_reset_user_idx
  on provider.evidence_upload_reset (user_account_id, created_at desc);
select private.add_row_triggers('provider.evidence_upload_reset', '{}');
alter table provider.evidence_upload_reset enable row level security;
alter table provider.evidence_upload_reset force row level security;
revoke all on provider.evidence_upload_reset from public, anon, authenticated, service_role;
grant select on provider.evidence_upload_reset to authenticated;
drop policy if exists evidence_upload_reset_select on provider.evidence_upload_reset;
create policy evidence_upload_reset_select on provider.evidence_upload_reset
  for select to authenticated
  using ((select private.is_credential_reviewer()));

-- Redefined (0020): counts names reserved since the last reset.
create or replace function api.reserve_evidence_upload(p_extension text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text;
begin
  if not private.caller_active() or not identity.aal2() then
    raise exception 'MFA_REQUIRED' using errcode = '42501';
  end if;
  if not private.evidence_uploads_enabled() then
    raise exception 'SCANNER_NOT_CONFIGURED' using errcode = '22023';
  end if;
  if not private.may_upload_evidence() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_extension is null or p_extension not in ('pdf', 'jpg', 'png') then
    raise exception 'INVALID_DOCUMENT' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('evidence_upload:' || auth.uid()::text, 0));
  if (select count(*) from provider.evidence_upload as u
      where u.user_account_id = auth.uid() and u.created_at > coalesce(
        (select max(r.created_at) from provider.evidence_upload_reset as r where r.user_account_id = auth.uid()),
        '-infinity'::timestamptz)) >= 60 then
    raise exception 'UPLOAD_LIMIT' using errcode = '22023';
  end if;
  v_path := auth.uid()::text || '/' || gen_random_uuid()::text || '.' || p_extension;
  insert into provider.evidence_upload (user_account_id, path) values (auth.uid(), v_path);
  return v_path;
end;
$$;

create or replace function api.reset_evidence_uploads(p_practitioner_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if not private.is_credential_reviewer() or private.is_own_practitioner(p_practitioner_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_reason is null or char_length(v_reason) < 3 then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  v_user := private.practitioner_user(p_practitioner_id);
  if v_user is null then
    raise exception 'this person has no account' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('evidence_upload:' || v_user::text, 0));
  insert into provider.evidence_upload_reset (user_account_id, reason, reset_by)
  values (v_user, left(v_reason, 500), auth.uid());
  perform private.log_event('amend', 'provider', 'practitioner', p_practitioner_id,
    p_reason => 'upload_limit_reset', p_actor_role => 'credential_reviewer');
end;
$$;
revoke execute on function api.reset_evidence_uploads(uuid, text) from public, anon;
grant execute on function api.reset_evidence_uploads(uuid, text) to authenticated;
