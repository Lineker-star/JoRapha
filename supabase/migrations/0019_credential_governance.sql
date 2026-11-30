-- 0019_credential_governance: controls approved by the owner on 2026-11-30 after the Step 2.3 reviews.
--
-- 1. Sealed evidence. Applicants upload into the credential-documents bucket (a quarantine nobody reviews from).
--    The credential-documents Edge Function checks and scans the file, copies it to the credential-evidence bucket
--    (no client policy at all) and records its SHA-256. That hash is the evidence version, so replacing the
--    uploaded file afterwards changes nothing. Reviewers have no direct Storage access: the function authorizes as
--    the caller, records the view, and signs the sealed copy for 5 minutes.
-- 2. Approval needs the reviewer to have opened, and explicitly confirmed, every document under review.
-- 3. Affiliations need both sides: the facility confirms an applicant before activation; a practitioner accepts a
--    facility's invitation before a role (and the clinician membership it needs) exists. Ending the last role at a
--    facility also ends the clinician membership there.
-- 4. Renewal, only while the practitioner may still practise: a NEW credential row with new evidence. The old row is
--    kept as "superseded". Roles and memberships are never touched, so an ended role is never restored.
--    Reinstatement and reactivation after an expiry stay closed until clinical governance defines the rules.
-- Not decided yet (clinical lead): which roles each verified profession may hold.
--
-- The *_core functions are the 0018 functions, moved out of the Data API. Their replacements call them first and
-- check afterwards in the same transaction: a failed check undoes everything.
-- Tested by supabase/tests/0008 and 0009.

-- ── 1. Sealed evidence ─────────────────────────────────────────────────────────────────────────────
create table if not exists provider.evidence_file (
  id uuid primary key default gen_random_uuid(),
  user_account_id uuid not null references identity.user_account (id),
  path text not null unique
    check (path ~ '^[0-9a-f-]{36}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$'),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  -- skipped_local: only the local stack can produce it (synthetic files); see the Edge Function.
  scan_status text not null check (scan_status in ('clean', 'skipped_local')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint evidence_file_own_folder check (split_part(path, '/', 1) = user_account_id::text)
);
comment on table provider.evidence_file is
  'Append-only record of checked documents copied to the locked credential-evidence bucket (0019).';
create index if not exists evidence_file_user_idx on provider.evidence_file (user_account_id);
select private.add_row_triggers('provider.evidence_file', '{}');
alter table provider.evidence_file enable row level security;
alter table provider.evidence_file force row level security;
revoke all on provider.evidence_file from public, anon, authenticated;
grant select on provider.evidence_file to authenticated;
drop policy if exists evidence_file_select on provider.evidence_file;
create policy evidence_file_select on provider.evidence_file
  for select to authenticated
  using (
    (user_account_id = (select auth.uid()) and (select private.caller_active()) and (select identity.aal2()))
    or (select private.is_credential_reviewer())
  );

-- Every document a credential was ever submitted with, in order (RULE-04 provenance).
create table if not exists provider.evidence_submission (
  id uuid primary key default gen_random_uuid(),
  credential_id uuid not null references provider.credential (id),
  path text not null,
  evidence_version text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table provider.evidence_submission is
  'Append-only history of the documents submitted for each credential (0019).';
create index if not exists evidence_submission_credential_idx on provider.evidence_submission (credential_id);
select private.add_row_triggers('provider.evidence_submission', '{}');
alter table provider.evidence_submission enable row level security;
alter table provider.evidence_submission force row level security;
revoke all on provider.evidence_submission from public, anon, authenticated;
grant select on provider.evidence_submission to authenticated;
drop policy if exists evidence_submission_select on provider.evidence_submission;
create policy evidence_submission_select on provider.evidence_submission
  for select to authenticated
  using (
    (select private.is_credential_reviewer())
    or exists (
      select 1 from provider.credential as c
      where c.id = credential_id and private.is_own_practitioner(c.practitioner_id))
  );

create or replace function private.log_evidence_submission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.evidence_object_path is not null and new.evidence_version is not null then
    insert into provider.evidence_submission (credential_id, path, evidence_version)
    values (new.id, new.evidence_object_path, new.evidence_version);
  end if;
  return null;
end;
$$;
revoke execute on function private.log_evidence_submission() from public, anon, authenticated;
drop trigger if exists e_log_evidence on provider.credential;
create trigger e_log_evidence after insert or update of evidence_object_path on provider.credential
  for each row execute function private.log_evidence_submission();

-- A stored file belongs to one credential (renewals also refuse the same bytes under another name).
create unique index if not exists credential_evidence_path_key on provider.credential (evidence_object_path)
  where evidence_object_path is not null;

-- Who opened which version. Written only by the Edge Function, after it produced a link.
create table if not exists provider.evidence_view (
  id uuid primary key default gen_random_uuid(),
  credential_id uuid not null references provider.credential (id),
  evidence_version text not null,
  reviewer_id uuid not null references identity.user_account (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table provider.evidence_view is
  'Append-only: a reviewer received a link to this version of a document (0019). It proves access, not reading.';
create index if not exists evidence_view_credential_idx
  on provider.evidence_view (credential_id, reviewer_id);
select private.add_row_triggers('provider.evidence_view', '{}');
alter table provider.evidence_view enable row level security;
alter table provider.evidence_view force row level security;
revoke all on provider.evidence_view from public, anon, authenticated;
grant select on provider.evidence_view to authenticated;
drop policy if exists evidence_view_select on provider.evidence_view;
create policy evidence_view_select on provider.evidence_view
  for select to authenticated
  using ((select private.is_credential_reviewer()));

-- The version of a document is the hash of its sealed copy; an unsealed upload has none (DOCUMENT_MISSING).
create or replace function private.evidence_version(p_path text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (select f.sha256 from provider.evidence_file as f where f.path = p_path);
end;
$$;

-- Uploads (MFA, active account): before applying, when information was requested, or to renew while still
-- allowed to practise. At most 30 files, sealed or waiting.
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
      where pe.user_account_id = auth.uid()
        and pr.status <> 'more_info_requested' and not private.can_practise(pr.id))
    and (
      (select count(*) from provider.evidence_file as f where f.user_account_id = auth.uid())
      + (select count(*) from storage.objects as o
         where o.bucket_id = 'credential-documents' and o.name like auth.uid()::text || '/%')
    ) < 30;
end;
$$;

-- Called by the Edge Function AS THE CALLER before it touches the file.
create or replace function api.authorize_evidence_seal(p_path text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.caller_active() or not identity.aal2() or not private.own_evidence_path(p_path)
     or (select count(*) from provider.evidence_file as f
         where f.user_account_id = auth.uid() and f.path <> p_path) >= 30 then
    raise exception 'not allowed' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function api.authorize_evidence_seal(text) from public, anon;
grant execute on function api.authorize_evidence_seal(text) to authenticated;

-- service_role only (Edge Function): the arguments come from the verified JWT and the sealed bytes.
create or replace function api.record_sealed_evidence(
  p_user_account_id uuid, p_path text, p_sha256 text, p_size_bytes integer, p_mime_type text, p_scan_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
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

-- service_role only. The path must still be the credential's: a document replaced meanwhile was not the one opened.
create or replace function api.record_document_view(p_reviewer_id uuid, p_credential_id uuid, p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into provider.evidence_view (credential_id, evidence_version, reviewer_id, created_by)
  select c.id, c.evidence_version, p_reviewer_id, p_reviewer_id
  from provider.credential as c
  where c.id = p_credential_id and c.evidence_object_path = p_path and c.evidence_version is not null;
  if not found then
    raise exception 'DOCUMENT_CHANGED' using errcode = '22023';
  end if;
end;
$$;
revoke execute on function api.record_document_view(uuid, uuid, text) from public, anon, authenticated;
grant execute on function api.record_document_view(uuid, uuid, text) to service_role;

do $do$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'storage schema not present: credential-evidence bucket not created';
    return;
  end if;
  -- Locked: no policy mentions this bucket, so only service_role (the Edge Function) can use it.
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('credential-evidence', 'credential-evidence', false, 10485760,
          array['application/pdf', 'image/jpeg', 'image/png'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

  -- Quarantine: the applicant reads their own uploads; reviewers have no direct access any more.
  execute 'drop policy if exists credential_documents_select on storage.objects';
  execute $p$
    create policy credential_documents_select on storage.objects for select to authenticated
    using (
      bucket_id = 'credential-documents'
      and (select identity.aal2())
      and (select private.caller_active())
      and (storage.foldername(name))[1] = (select auth.uid())::text
    )$p$;
end;
$do$;

-- ── 2. Opened and confirmed documents ──────────────────────────────────────────────────────────────
create or replace function private.check_documents(p_credential_ids uuid[], p_confirmed uuid[])
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(cardinality(p_credential_ids), 0) = 0
     or (select array_agg(distinct x order by x) from unnest(p_credential_ids) as x)
        is distinct from (select array_agg(distinct x order by x) from unnest(p_confirmed) as x) then
    raise exception 'DOCUMENTS_NOT_CONFIRMED' using errcode = '22023';
  end if;
  if exists (
    select 1 from provider.credential as c
    where c.id = any (p_credential_ids)
      and not exists (
        select 1 from provider.evidence_view as v
        where v.credential_id = c.id and v.reviewer_id = auth.uid() and v.evidence_version = c.evidence_version)
  ) then
    raise exception 'DOCUMENT_NOT_OPENED' using errcode = '22023';
  end if;
end;
$$;
revoke execute on function private.check_documents(uuid[], uuid[]) from public, anon, authenticated;

alter function api.decide_credential_review(uuid, text, text, text, date, text) set schema private;
alter function private.decide_credential_review(uuid, text, text, text, date, text)
  rename to decide_credential_review_core;
revoke execute on function private.decide_credential_review_core(uuid, text, text, text, date, text)
  from public, anon, authenticated;

create or replace function api.decide_credential_review(
  p_practitioner_id uuid,
  p_decision text,
  p_file_version text,
  p_official_source text default null,
  p_expires_on date default null,
  p_notes text default null,
  p_confirmed uuid[] default '{}'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform 1 from provider.practitioner where id = p_practitioner_id for update;
  select array_agg(c.id) into v_ids from provider.credential as c
  where c.practitioner_id = p_practitioner_id and c.verification_status = 'under_review';
  perform private.decide_credential_review_core(p_practitioner_id, p_decision, p_file_version, p_official_source,
    p_expires_on, p_notes);
  if p_decision = 'approve' then
    perform private.check_documents(v_ids, p_confirmed);
  end if;
end;
$$;
revoke execute on function api.decide_credential_review(uuid, text, text, text, date, text, uuid[])
  from public, anon;
grant execute on function api.decide_credential_review(uuid, text, text, text, date, text, uuid[]) to authenticated;

-- ── 3. Affiliations: both sides agree ──────────────────────────────────────────────────────────────
create table if not exists provider.affiliation (
  id uuid primary key default gen_random_uuid(),
  practitioner_id uuid not null references provider.practitioner (id),
  organization_id uuid not null references provider.organization (id),
  -- practitioner: an application waiting for the facility; facility: an invitation waiting for the practitioner.
  initiated_by text not null check (initiated_by in ('practitioner', 'facility')),
  role_code text check (role_code in ('doctor', 'nurse', 'midwife', 'consultant')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  reason text check (char_length(reason) <= 500),
  decided_by uuid references identity.user_account (id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint affiliation_role check ((initiated_by = 'facility') = (role_code is not null)),
  constraint affiliation_decision_recorded check (
    (status = 'pending') = (decided_by is null and decided_at is null))
);
comment on table provider.affiliation is
  'A practitioner works at a facility only when both agree: confirmations and invitations (0019, BRS 7.1).';
create unique index if not exists affiliation_one_pending on provider.affiliation
  (practitioner_id, organization_id, initiated_by, coalesce(role_code, '')) where status = 'pending';
create index if not exists affiliation_org_idx on provider.affiliation (organization_id) where status = 'pending';
select private.add_row_triggers('provider.affiliation', array['status', 'reason', 'decided_by', 'decided_at']);
create or replace trigger c_status_transition before update on provider.affiliation
  for each row execute function private.guard_status_transition('status', 'pending>accepted', 'pending>declined');
alter table provider.affiliation enable row level security;
alter table provider.affiliation force row level security;
revoke all on provider.affiliation from public, anon, authenticated;
grant select on provider.affiliation to authenticated;
drop policy if exists affiliation_select on provider.affiliation;
create policy affiliation_select on provider.affiliation
  for select to authenticated
  using (
    private.is_own_practitioner(practitioner_id)
    or ((select identity.aal2()) and identity.has_role('facility_admin', organization_id))
    or (select private.is_credential_reviewer())
  );

alter table notification.outbox drop constraint if exists outbox_template_code_check;
alter table notification.outbox add constraint outbox_template_code_check check (template_code in (
  'credential_expiring', 'credential_expired', 'verification_decision', 'practitioner_activated',
  'affiliation_requested', 'affiliation_decided'));
alter table notification.outbox drop constraint if exists outbox_entity_table_check;
alter table notification.outbox add constraint outbox_entity_table_check check (entity_table in (
  'provider.credential', 'provider.practitioner', 'provider.verification_review', 'provider.affiliation'));

create or replace function private.practitioner_user(p_practitioner_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select pe.user_account_id
  from provider.practitioner as pr join identity.person as pe on pe.id = pr.person_id
  where pr.id = p_practitioner_id;
$$;
revoke execute on function private.practitioner_user(uuid) from public, anon, authenticated;

-- Application: same checks as before, plus a confirmation request to the facility.
alter function api.submit_practitioner_application(text, text, text, text, text, uuid, jsonb) set schema private;
alter function private.submit_practitioner_application(text, text, text, text, text, uuid, jsonb)
  rename to submit_practitioner_application_core;
revoke execute on function
  private.submit_practitioner_application_core(text, text, text, text, text, uuid, jsonb)
  from public, anon, authenticated;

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
  v_practitioner_id uuid;
  v_affiliation_id uuid;
begin
  -- Every check (account, MFA, facility, documents) is in the core function.
  v_practitioner_id := private.submit_practitioner_application_core(p_family_name, p_given_names, p_display_name,
    p_phone, p_specialty_code, p_organization_id, p_credentials);
  insert into provider.affiliation (practitioner_id, organization_id, initiated_by)
  values (v_practitioner_id, p_organization_id, 'practitioner')
  returning id into v_affiliation_id;
  perform private.notify(m.user_account_id, 'affiliation_requested', 'provider.affiliation', v_affiliation_id,
    current_date)
  from (
    select distinct x.user_account_id from identity.membership as x
    where x.role = 'facility_admin' and x.organization_id = p_organization_id and x.status = 'active'
      and x.valid_from <= now() and (x.valid_to is null or x.valid_to > now())
  ) as m;
  return v_practitioner_id;
end;
$$;
revoke execute on function api.submit_practitioner_application(text, text, text, text, text, uuid, jsonb)
  from public, anon;
grant execute on function api.submit_practitioner_application(text, text, text, text, text, uuid, jsonb)
  to authenticated;

-- Activation: only after the requested facility confirmed ("accepted" is final, so this cannot change meanwhile).
alter function api.activate_practitioner(uuid, text, text) set schema private;
alter function private.activate_practitioner(uuid, text, text) rename to activate_practitioner_core;
revoke execute on function private.activate_practitioner_core(uuid, text, text) from public, anon, authenticated;

create or replace function api.activate_practitioner(p_practitioner_id uuid, p_file_version text, p_role_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform private.activate_practitioner_core(p_practitioner_id, p_file_version, p_role_code);
  if not exists (
    select 1 from provider.practitioner as pr
    join provider.affiliation as a on a.practitioner_id = pr.id and a.organization_id = pr.requested_organization_id
    where pr.id = p_practitioner_id and a.initiated_by = 'practitioner' and a.status = 'accepted'
  ) then
    raise exception 'FACILITY_NOT_CONFIRMED' using errcode = '22023';
  end if;
end;
$$;
revoke execute on function api.activate_practitioner(uuid, text, text) from public, anon;
grant execute on function api.activate_practitioner(uuid, text, text) to authenticated;

-- A facility can no longer add someone on its own: it invites, the practitioner accepts.
drop function if exists api.add_staff_role(uuid, uuid, text, uuid);

create or replace function api.invite_staff(p_practitioner_id uuid, p_organization_id uuid, p_role_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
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
  perform private.notify(private.practitioner_user(p_practitioner_id), 'affiliation_requested',
    'provider.affiliation', v_id, current_date)
  where private.practitioner_user(p_practitioner_id) is not null;
  perform private.log_event('create', 'provider', 'affiliation', v_id, p_actor_role => 'facility_admin');
  return v_id;
end;
$$;
revoke execute on function api.invite_staff(uuid, uuid, text) from public, anon;
grant execute on function api.invite_staff(uuid, uuid, text) to authenticated;

-- The OTHER side answers. Accepting an invitation creates the role and the clinician membership it needs.
create or replace function api.respond_affiliation(p_affiliation_id uuid, p_accept boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a provider.affiliation%rowtype;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_user uuid;
  v_role_id uuid;
begin
  select * into v_a from provider.affiliation where id = p_affiliation_id;
  if v_a.id is null or not (private.caller_active() and identity.aal2()) or not (
    case v_a.initiated_by
      when 'practitioner' then identity.has_role('facility_admin', v_a.organization_id)
        and not private.is_own_practitioner(v_a.practitioner_id)
      else private.is_own_practitioner(v_a.practitioner_id)
    end
  ) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_accept is null or (not p_accept and v_reason is null) then
    raise exception 'declining needs a reason' using errcode = '22023';
  end if;
  -- Practitioner first, then the request: the same lock order as every other function.
  perform 1 from provider.practitioner where id = v_a.practitioner_id for update;
  select * into v_a from provider.affiliation where id = p_affiliation_id for update;
  if v_a.status <> 'pending' then
    raise exception 'this request was already answered' using errcode = '22023';
  end if;
  if p_accept and not private.org_listed(v_a.organization_id) then
    raise exception 'facility is no longer active and verified' using errcode = '22023';
  end if;

  v_user := private.practitioner_user(v_a.practitioner_id);
  if p_accept and v_a.initiated_by = 'facility' then
    if not private.can_practise(v_a.practitioner_id) then
      raise exception 'PRACTITIONER_NOT_ACTIVE' using errcode = '42501';
    end if;
    if exists (select 1 from provider.practitioner_role as x
               where x.practitioner_id = v_a.practitioner_id and x.organization_id = v_a.organization_id
                 and x.role_code = v_a.role_code and x.status in ('active', 'suspended')) then
      raise exception 'ROLE_EXISTS' using errcode = '22023';
    end if;
    insert into provider.practitioner_role (practitioner_id, organization_id, role_code, approved_by)
    values (v_a.practitioner_id, v_a.organization_id, v_a.role_code, v_a.created_by)
    returning id into v_role_id;
    if not exists (
      select 1 from identity.membership as m
      where m.user_account_id = v_user and m.role = 'clinician' and m.organization_id = v_a.organization_id
        and m.status = 'active' and m.valid_from <= now() and (m.valid_to is null or m.valid_to > now())) then
      insert into identity.membership (user_account_id, role, organization_id, granted_by)
      values (v_user, 'clinician', v_a.organization_id, v_a.created_by);
    end if;
    perform private.log_event('grant', 'provider', 'practitioner_role', v_role_id);
  end if;

  update provider.affiliation
     set status = case when p_accept then 'accepted' else 'declined' end,
         reason = left(v_reason, 500), decided_by = auth.uid(), decided_at = now()
   where id = p_affiliation_id;
  if v_a.initiated_by = 'facility' then
    v_user := v_a.created_by;
  end if;
  if v_user is not null then
    perform private.notify(v_user, 'affiliation_decided', 'provider.affiliation', p_affiliation_id, current_date);
  end if;
  perform private.log_event('amend', 'provider', 'affiliation', p_affiliation_id,
    p_reason => case when p_accept then 'accepted' else 'declined' end);
end;
$$;
revoke execute on function api.respond_affiliation(uuid, boolean, text) from public, anon;
grant execute on function api.respond_affiliation(uuid, boolean, text) to authenticated;

-- Applicants waiting for MY facility's answer. The facility needs the legal name to know who it confirms (the
-- display name is chosen by the applicant); the wizard says so. Every row shown is audited.
create or replace function api.facility_confirmation_requests()
returns table (id uuid, organization_id uuid, family_name text, given_names text, specialty_code text,
  requested_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (private.caller_active() and identity.aal2() and identity.has_role('facility_admin')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform private.log_event('read', 'provider', 'affiliation', a.id, p_actor_role => 'facility_admin')
  from provider.affiliation as a
  where a.status = 'pending' and a.initiated_by = 'practitioner'
    and identity.has_role('facility_admin', a.organization_id);
  return query
    select a.id, a.organization_id, pe.family_name, pe.given_names, pr.specialty_code, a.created_at
    from provider.affiliation as a
    join provider.practitioner as pr on pr.id = a.practitioner_id
    join identity.person as pe on pe.id = pr.person_id
    where a.status = 'pending' and a.initiated_by = 'practitioner'
      and identity.has_role('facility_admin', a.organization_id)
    order by a.created_at;
end;
$$;
revoke execute on function api.facility_confirmation_requests() from public, anon;
grant execute on function api.facility_confirmation_requests() to authenticated;

-- Invitations waiting for MY answer.
create or replace function api.my_invitations()
returns table (id uuid, organization_name text, role_code text, invited_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, o.name, a.role_code, a.created_at
  from provider.affiliation as a join provider.organization as o on o.id = a.organization_id
  where a.status = 'pending' and a.initiated_by = 'facility'
    and private.is_own_practitioner(a.practitioner_id) and identity.aal2()
  order by a.created_at;
$$;
revoke execute on function api.my_invitations() from public, anon;
grant execute on function api.my_invitations() to authenticated;

-- Ending the last role at a facility ends the clinician membership there too.
alter function api.end_staff_role(uuid, text) set schema private;
alter function private.end_staff_role(uuid, text) rename to end_staff_role_core;
revoke execute on function private.end_staff_role_core(uuid, text) from public, anon, authenticated;

create or replace function api.end_staff_role(p_practitioner_role_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role provider.practitioner_role%rowtype;
  v_membership uuid;
begin
  select * into v_role from provider.practitioner_role where id = p_practitioner_role_id;
  -- Authorization is checked by the core function; until it succeeds nothing else happens.
  perform 1 from provider.practitioner where id = v_role.practitioner_id for update;
  perform private.end_staff_role_core(p_practitioner_role_id, p_reason);
  if exists (select 1 from provider.practitioner_role as x
             where x.practitioner_id = v_role.practitioner_id and x.organization_id = v_role.organization_id
               and x.status in ('active', 'suspended')) then
    return;
  end if;
  for v_membership in
    update identity.membership as m
       set status = 'ended', valid_to = least(coalesce(m.valid_to, now()), now()),
           end_reason = 'last staff role at this facility ended'
     where m.user_account_id = private.practitioner_user(v_role.practitioner_id)
       and m.organization_id = v_role.organization_id and m.role = 'clinician'
       and m.status in ('active', 'suspended') and m.valid_from <= now()
    returning m.id
  loop
    perform private.log_event('end', 'identity', 'membership', v_membership, p_actor_role => 'facility_admin');
  end loop;
end;
$$;
revoke execute on function api.end_staff_role(uuid, text) from public, anon;
grant execute on function api.end_staff_role(uuid, text) to authenticated;

-- ── 4. Renewal while still allowed to practise ─────────────────────────────────────────────────────
alter table provider.credential add column if not exists supersedes_id uuid references provider.credential (id);
create unique index if not exists credential_one_open_renewal on provider.credential (supersedes_id)
  where supersedes_id is not null and verification_status in ('under_review', 'verified');
alter table provider.credential drop constraint if exists credential_verification_status_check;
alter table provider.credential add constraint credential_verification_status_check check (verification_status in (
  'submitted', 'under_review', 'verified', 'rejected', 'expired', 'superseded'));
create or replace trigger c_status_transition before update on provider.credential
  for each row execute function private.guard_status_transition('verification_status',
    'submitted>under_review', 'under_review>verified', 'under_review>rejected', 'under_review>submitted',
    'verified>expired', 'verified>superseded', 'submitted>expired');

-- Only credentials that count can block: not a superseded, refused or still unreviewed one.
create or replace function private.practitioner_licence_expired(p_practitioner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from provider.credential as c
    where c.practitioner_id = p_practitioner_id
      and c.kind in ('registration', 'licence')
      and (c.verification_status = 'expired'
           or (c.verification_status = 'verified' and c.expires_on < current_date))
  );
$$;

create or replace function api.submit_credential_renewal(
  p_issuer text, p_number text, p_evidence_path text, p_issued_on date default null, p_expires_on date default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_practitioner_id uuid;
  v_old provider.credential%rowtype;
  v_file provider.evidence_file%rowtype;
  v_id uuid;
begin
  if not (private.caller_active() and identity.aal2()) then
    raise exception 'MFA_REQUIRED' using errcode = '42501';
  end if;
  if not private.own_evidence_path(p_evidence_path) then
    raise exception 'evidence must be uploaded to your own folder' using errcode = '42501';
  end if;
  select pr.id into v_practitioner_id
  from provider.practitioner as pr join identity.person as pe on pe.id = pr.person_id
  where pe.user_account_id = auth.uid()
  for update of pr;
  if v_practitioner_id is null or not private.can_practise(v_practitioner_id) then
    raise exception 'PRACTITIONER_NOT_ACTIVE' using errcode = '42501';
  end if;
  select * into v_old from provider.credential as c
  where c.practitioner_id = v_practitioner_id and c.kind = 'registration' and c.verification_status = 'verified';
  select * into v_file from provider.evidence_file as f where f.path = p_evidence_path;
  if v_old.id is null or v_file.id is null then
    raise exception 'DOCUMENT_MISSING' using errcode = '22023';
  end if;
  -- New evidence: sealed after the last verification, and a different file from any used before.
  if v_old.verified_at is null or v_file.created_at < v_old.verified_at or exists (
    select 1 from provider.evidence_submission as s join provider.credential as c on c.id = s.credential_id
    where c.practitioner_id = v_practitioner_id and s.evidence_version = v_file.sha256) then
    raise exception 'NEW_DOCUMENT_REQUIRED' using errcode = '22023';
  end if;
  if exists (select 1 from provider.credential as c
             where c.supersedes_id = v_old.id and c.verification_status = 'under_review') then
    raise exception 'RENEWAL_EXISTS' using errcode = '22023';
  end if;
  insert into provider.credential (practitioner_id, kind, issuer, number, issued_on, expires_on,
    evidence_object_path, evidence_version, verification_status, supersedes_id)
  values (v_practitioner_id, 'registration', trim(p_issuer), nullif(trim(coalesce(p_number, '')), ''), p_issued_on,
    p_expires_on, p_evidence_path, v_file.sha256, 'under_review', v_old.id)
  returning id into v_id;
  if not exists (select 1 from provider.credential as c where c.id = v_id and c.number is not null) then
    raise exception 'the registration number is required' using errcode = '22023';
  end if;
  perform private.log_event('create', 'provider', 'credential', v_id, p_reason => 'renewal submitted');
  return v_id;
exception
  when check_violation or not_null_violation then
    raise exception 'INVALID_APPLICATION' using errcode = '22023';
end;
$$;
revoke execute on function api.submit_credential_renewal(text, text, text, date, date) from public, anon;
grant execute on function api.submit_credential_renewal(text, text, text, date, date) to authenticated;

create or replace function api.decide_credential_renewal(
  p_credential_id uuid,
  p_decision text,
  p_file_version text,
  p_official_source text default null,
  p_expires_on date default null,
  p_notes text default null,
  p_confirmed uuid[] default '{}'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new provider.credential%rowtype;
  v_old provider.credential%rowtype;
  v_source text := nullif(trim(coalesce(p_official_source, '')), '');
  v_review_id uuid;
  v_user uuid;
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_new from provider.credential where id = p_credential_id;
  if v_new.id is null or v_new.supersedes_id is null then
    raise exception 'renewal not found' using errcode = '22023';
  end if;
  if private.is_own_practitioner(v_new.practitioner_id) then
    raise exception 'reviewers cannot review themselves' using errcode = '42501';
  end if;
  perform 1 from provider.practitioner where id = v_new.practitioner_id for update;
  perform 1 from provider.credential where practitioner_id = v_new.practitioner_id for update;
  select * into v_new from provider.credential where id = p_credential_id;
  select * into v_old from provider.credential where id = v_new.supersedes_id;
  if v_new.verification_status <> 'under_review' then
    raise exception 'renewal is not under review' using errcode = '22023';
  end if;
  if p_file_version is distinct from private.application_version(v_new.practitioner_id) then
    raise exception 'STALE_FILE' using errcode = '22023';
  end if;

  if p_decision = 'approve' then
    -- After an expiry or suspension this is a reinstatement, which is closed.
    if v_old.verification_status <> 'verified' or not private.can_practise(v_new.practitioner_id) then
      raise exception 'PRACTITIONER_NOT_ACTIVE' using errcode = '42501';
    end if;
    if v_source is null or char_length(v_source) < 3 or p_expires_on is null
       or p_expires_on <= v_old.expires_on or p_expires_on > current_date + 3653 then
      raise exception 'approval needs the official source checked and a later expiry date within 10 years'
        using errcode = '22023';
    end if;
    if v_new.evidence_version is distinct from private.evidence_version(v_new.evidence_object_path) then
      raise exception 'DOCUMENT_CHANGED' using errcode = '22023';
    end if;
    perform private.check_documents(array[v_new.id], p_confirmed);
    update provider.credential set verification_status = 'superseded' where id = v_old.id;
    update provider.credential
       set verification_status = 'verified', verification_source = left(v_source, 300), verified_by = auth.uid(),
           verified_at = now(), expires_on = p_expires_on, next_review_on = p_expires_on - 30
     where id = v_new.id;
    update provider.practitioner set next_reverification_due = p_expires_on where id = v_new.practitioner_id;
  elsif p_decision = 'reject' then
    if nullif(trim(coalesce(p_notes, '')), '') is null then
      raise exception 'a reason is required' using errcode = '22023';
    end if;
    update provider.credential set verification_status = 'rejected' where id = v_new.id;
  else
    raise exception 'unknown decision' using errcode = '22023';
  end if;

  insert into provider.verification_review (practitioner_id, credential_id, decision, official_source_checked,
    credential_expires_on, notes, reviewer_id)
  values (v_new.practitioner_id, v_new.id, p_decision, left(v_source, 300), p_expires_on, left(p_notes, 1000),
    auth.uid())
  returning id into v_review_id;
  v_user := private.practitioner_user(v_new.practitioner_id);
  if v_user is not null then
    perform private.notify(v_user, 'verification_decision', 'provider.verification_review', v_review_id,
      current_date);
  end if;
  perform private.log_event('amend', 'provider', 'credential', v_new.id, p_reason => 'renewal ' || p_decision,
    p_actor_role => 'credential_reviewer');
end;
$$;
revoke execute on function api.decide_credential_renewal(uuid, text, text, text, date, text, uuid[])
  from public, anon;
grant execute on function api.decide_credential_renewal(uuid, text, text, text, date, text, uuid[]) to authenticated;
