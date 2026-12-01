-- 0021_profession_roles_and_upload_resets: owner decisions of 2026-12-01.
--
-- 1. Which roles a verified profession may hold is a clinical rule. The approved list starts EMPTY, so nobody can be
--    activated or given a new role until the clinical lead approves entries. Entries are added only by a reviewed
--    migration that names the approval: no API role can write them, not even service_role. A trigger checks every
--    new or changed role, whatever writes it. Existing roles are not ended by a later change to the list: what should
--    happen then is a question for governance (docs/governance/decisions-needed.md).
-- 2. A reviewer can reset someone's limit of 60 uploads, with a reason. Every reset is kept and audited.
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

-- The profession the reviewer verified, recorded at activation. Not readable through the directory.
alter table provider.practitioner add column if not exists verified_profession_code text
  references provider.profession (code);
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
    select 1 from provider.practitioner as pr
    join provider.profession_role as a on a.profession_code = pr.verified_profession_code
    where pr.id = p_practitioner_id and a.role_code = p_role_code and a.status = 'approved'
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
    if new.role_code = old.role_code and new.practitioner_id = old.practitioner_id then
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

-- Activation records the verified profession; the trigger then checks the role. Same checks as 0020 otherwise.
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
  if not exists (select 1 from provider.profession as p where p.code = p_profession_code) then
    raise exception 'ROLE_NOT_APPROVED' using errcode = '42501';
  end if;
  update provider.practitioner set verified_profession_code = p_profession_code where id = p_practitioner_id;
  -- The reviewer's version was checked above, under the lock; recording the profession made a new one.
  perform private.activate_practitioner_confirmed_core(p_practitioner_id,
    private.application_version(p_practitioner_id), p_role_code);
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
  select pr.verified_profession_code into new.profession_code
  from provider.practitioner as pr where pr.id = new.practitioner_id;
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
