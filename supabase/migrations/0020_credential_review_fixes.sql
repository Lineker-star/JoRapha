-- 0020_credential_review_fixes: findings of the second RLS, security and clinical-safety reviews of Step 2.3
-- (2026-11-30). Redefines functions of 0019; the private *_core functions are unchanged.
--
-- 1. Uploads are closed by default. They open only where the gate row says so (local seed, synthetic files); a hosted
--    project needs a reviewed migration once a malware scanner is chosen. Every upload uses a server-reserved name,
--    so tickets requested in advance or sealed in parallel cannot exceed the limit.
-- 2. Ended access stays ended: ending any role, or ending/suspending a clinician membership, cancels open
--    invitations. Invitations expire after 30 days and can be withdrawn; accepting rechecks the inviter. A suspended
--    membership is never worked around. A facility can withdraw its confirmation until activation.
-- 3. A renewal keeps the same council and registration number.
-- 4. A registration already used by someone else blocks approval.
-- 5. Own rows of evidence history and affiliations need MFA. Ended roles cannot be reopened.
-- 6. Truthful screens: current workplaces, staff with live eligibility, sent invitations, unread notices.
-- Tested by supabase/tests/0008, 0009 and 0010.

-- ── 1. Upload gate and reserved names ──────────────────────────────────────────────────────────────
create table if not exists provider.evidence_upload_gate (
  id uuid primary key default gen_random_uuid(),
  singleton boolean not null default true unique check (singleton),
  uploads_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table provider.evidence_upload_gate is
  'No row or false = credential uploads closed (the default). Changed only by the local seed or a reviewed migration.';
select private.add_row_triggers('provider.evidence_upload_gate', array['uploads_enabled']);
alter table provider.evidence_upload_gate enable row level security;
alter table provider.evidence_upload_gate force row level security;
-- No policy and no grant, not even to service_role: an Edge Function secret cannot open uploads.
revoke all on provider.evidence_upload_gate from public, anon, authenticated, service_role;

create table if not exists provider.evidence_upload (
  id uuid primary key default gen_random_uuid(),
  user_account_id uuid not null references identity.user_account (id),
  path text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint evidence_upload_own_folder check (split_part(path, '/', 1) = user_account_id::text)
);
comment on table provider.evidence_upload is
  'Server-chosen object names reserved for uploads; bounds what one account can store (0020).';
create index if not exists evidence_upload_user_idx on provider.evidence_upload (user_account_id);
select private.add_row_triggers('provider.evidence_upload', '{}');
alter table provider.evidence_upload enable row level security;
alter table provider.evidence_upload force row level security;
revoke all on provider.evidence_upload from public, anon, authenticated, service_role;

create or replace function private.evidence_uploads_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select g.uploads_enabled from provider.evidence_upload_gate as g), false);
$$;
revoke execute on function private.evidence_uploads_enabled() from public, anon, authenticated;

create or replace function private.evidence_reserved(p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from provider.evidence_upload as u where u.path = p_path and u.user_account_id = auth.uid());
$$;
revoke execute on function private.evidence_reserved(text) from public, anon;
grant execute on function private.evidence_reserved(text) to authenticated;

create or replace function private.may_upload_evidence()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return private.evidence_uploads_enabled() and private.caller_active() and identity.aal2()
    and not exists (
      select 1 from provider.practitioner as pr join identity.person as pe on pe.id = pr.person_id
      where pe.user_account_id = auth.uid()
        and pr.status <> 'more_info_requested' and not private.can_practise(pr.id));
end;
$$;

-- Reserves one object name. The per-user lock makes the limit hold for parallel requests.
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
  if (select count(*) from provider.evidence_upload as u where u.user_account_id = auth.uid()) >= 60 then
    raise exception 'UPLOAD_LIMIT' using errcode = '22023';
  end if;
  v_path := auth.uid()::text || '/' || gen_random_uuid()::text || '.' || p_extension;
  insert into provider.evidence_upload (user_account_id, path) values (auth.uid(), v_path);
  return v_path;
end;
$$;
revoke execute on function api.reserve_evidence_upload(text) from public, anon;
grant execute on function api.reserve_evidence_upload(text) to authenticated;

-- A reserved path can be sealed once (evidence_file.path is unique), so the reservation also limits sealed copies.
create or replace function api.authorize_evidence_seal(p_path text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.caller_active() or not identity.aal2() or not private.own_evidence_path(p_path)
     or not private.evidence_reserved(p_path) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not private.evidence_uploads_enabled() then
    raise exception 'SCANNER_NOT_CONFIGURED' using errcode = '22023';
  end if;
end;
$$;

do $do$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage schema not present: upload policy not changed';
    return;
  end if;
  execute 'drop policy if exists credential_documents_insert on storage.objects';
  execute $p$
    create policy credential_documents_insert on storage.objects for insert to authenticated
    with check (
      bucket_id = 'credential-documents'
      and private.own_evidence_path(name)
      and private.evidence_reserved(name)
      and (select private.may_upload_evidence())
    )$p$;
end;
$do$;

-- ── 5. MFA for own history; ended roles stay ended ─────────────────────────────────────────────────
drop policy if exists evidence_submission_select on provider.evidence_submission;
create policy evidence_submission_select on provider.evidence_submission
  for select to authenticated
  using (
    (select private.is_credential_reviewer())
    or ((select identity.aal2()) and exists (
      select 1 from provider.credential as c
      where c.id = credential_id and private.is_own_practitioner(c.practitioner_id)))
  );

drop policy if exists affiliation_select on provider.affiliation;
create policy affiliation_select on provider.affiliation
  for select to authenticated
  using (
    ((select identity.aal2()) and (select private.caller_active()) and (
      private.is_own_practitioner(practitioner_id)
      or identity.has_role('facility_admin', organization_id)))
    or (select private.is_credential_reviewer())
  );

drop policy if exists verification_review_select on provider.verification_review;
create policy verification_review_select on provider.verification_review
  for select to authenticated
  using (
    ((select identity.aal2()) and private.is_own_practitioner(practitioner_id))
    or (select private.is_credential_reviewer())
  );

drop policy if exists credential_select on provider.credential;
create policy credential_select on provider.credential
  for select to authenticated
  using (
    ((select identity.aal2()) and private.is_own_practitioner(practitioner_id))
    or (select private.is_credential_reviewer())
  );

-- Active roles are in the directory: never the account ids (created_by is the practitioner after an accepted
-- invitation, approved_by a staff member) nor the reason a role ended.
revoke select on provider.practitioner_role from authenticated;
grant select (id, practitioner_id, organization_id, location_id, role_code, specialty_code,
  permitted_service_categories, valid_from, valid_to, status, created_at, updated_at, row_version)
  on provider.practitioner_role to authenticated;

create or replace trigger c_status_transition before update on provider.practitioner_role
  for each row execute function private.guard_status_transition('status',
    'active>suspended', 'active>ended', 'suspended>ended');

-- ── 2. Invitations, confirmations and access ───────────────────────────────────────────────────────
alter table provider.affiliation add column if not exists expires_at timestamptz not null
  default now() + interval '30 days';
comment on column provider.affiliation.expires_at is
  'Invitations from a facility can be accepted until then. Not used for requests from applicants.';
alter table provider.affiliation drop constraint if exists affiliation_status_check;
alter table provider.affiliation add constraint affiliation_status_check
  check (status in ('pending', 'accepted', 'declined', 'cancelled', 'withdrawn'));
-- A cancellation can come from a system change, which has no user.
alter table provider.affiliation drop constraint if exists affiliation_decision_recorded;
alter table provider.affiliation add constraint affiliation_decision_recorded check (
  (status = 'pending') = (decided_at is null)
  and (status not in ('accepted', 'declined', 'withdrawn') or decided_by is not null));
create or replace trigger c_status_transition before update on provider.affiliation
  for each row execute function private.guard_status_transition('status',
    'pending>accepted', 'pending>declined', 'pending>cancelled', 'accepted>withdrawn');

alter table notification.outbox drop constraint if exists outbox_template_code_check;
alter table notification.outbox add constraint outbox_template_code_check check (template_code in (
  'credential_expiring', 'credential_expired', 'verification_decision', 'practitioner_activated',
  'affiliation_requested', 'affiliation_decided', 'role_ended', 'practitioner_suspended', 'staff_activated'));
alter table notification.outbox drop constraint if exists outbox_entity_table_check;
alter table notification.outbox add constraint outbox_entity_table_check check (entity_table in (
  'provider.credential', 'provider.practitioner', 'provider.verification_review', 'provider.affiliation',
  'provider.practitioner_role'));

create or replace function private.user_has_role(p_user uuid, p_role text, p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from identity.membership as m join identity.user_account as u on u.id = m.user_account_id
    where m.user_account_id = p_user and u.status = 'active' and m.role = p_role
      and m.organization_id = p_organization_id and m.status = 'active'
      and m.valid_from <= now() and (m.valid_to is null or m.valid_to > now()));
$$;

-- A suspended clinician membership must never be worked around by creating a second one.
create or replace function private.clinician_access_suspended(p_user uuid, p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from identity.membership as m
    where m.user_account_id = p_user and m.role = 'clinician' and m.organization_id = p_organization_id
      and m.status = 'suspended');
$$;

create or replace function private.cancel_invitations(
  p_practitioner_id uuid, p_organization_id uuid, p_reason text, p_only_expired boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  for v_id in
    update provider.affiliation as a
       set status = 'cancelled', reason = p_reason, decided_by = auth.uid(), decided_at = now()
     where a.practitioner_id = p_practitioner_id and a.organization_id = p_organization_id
       and a.initiated_by = 'facility' and a.status = 'pending'
       and (not p_only_expired or a.expires_at <= now())
    returning a.id
  loop
    perform private.log_event('end', 'provider', 'affiliation', v_id, p_reason => p_reason);
  end loop;
end;
$$;
revoke execute on function private.user_has_role(uuid, text, uuid),
  private.clinician_access_suspended(uuid, uuid), private.cancel_invitations(uuid, uuid, text, boolean)
  from public, anon, authenticated;

-- Covers api.end_membership and any service write. An acceptance in progress either finishes first without
-- creating a membership (the old one was still active, and ends here) or waits and finds the invitation cancelled.
create or replace function private.cancel_invitations_on_access_end()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.cancel_invitations(pr.id, new.organization_id, 'clinician access ended or suspended')
  from provider.practitioner as pr join identity.person as pe on pe.id = pr.person_id
  where pe.user_account_id = new.user_account_id;
  return null;
end;
$$;
revoke execute on function private.cancel_invitations_on_access_end() from public, anon, authenticated;
create or replace trigger e_cancel_invitations after update of status on identity.membership
  for each row
  when (new.role = 'clinician' and new.status in ('ended', 'suspended') and old.status is distinct from new.status)
  execute function private.cancel_invitations_on_access_end();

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
  v_user := private.practitioner_user(p_practitioner_id);
  if private.clinician_access_suspended(v_user, p_organization_id) then
    raise exception 'ACCESS_SUSPENDED' using errcode = '42501';
  end if;
  perform private.cancel_invitations(p_practitioner_id, p_organization_id, 'invitation expired', true);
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
    -- The facility must still stand behind its invitation.
    if v_a.expires_at <= now()
       or not private.user_has_role(v_a.created_by, 'facility_admin', v_a.organization_id) then
      raise exception 'INVITATION_EXPIRED' using errcode = '22023';
    end if;
    if not private.can_practise(v_a.practitioner_id) then
      raise exception 'PRACTITIONER_NOT_ACTIVE' using errcode = '42501';
    end if;
    if private.clinician_access_suspended(v_user, v_a.organization_id) then
      raise exception 'ACCESS_SUSPENDED' using errcode = '42501';
    end if;
    if exists (select 1 from provider.practitioner_role as x
               where x.practitioner_id = v_a.practitioner_id and x.organization_id = v_a.organization_id
                 and x.role_code = v_a.role_code and x.status in ('active', 'suspended')) then
      raise exception 'ROLE_EXISTS' using errcode = '22023';
    end if;
    insert into provider.practitioner_role (practitioner_id, organization_id, role_code, approved_by)
    values (v_a.practitioner_id, v_a.organization_id, v_a.role_code, v_a.created_by)
    returning id into v_role_id;
    if not private.user_has_role(v_user, 'clinician', v_a.organization_id) then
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

-- A facility takes back a pending invitation, or its confirmation of an applicant who is not active yet.
create or replace function api.withdraw_affiliation(p_affiliation_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a provider.affiliation%rowtype;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_user uuid;
begin
  select * into v_a from provider.affiliation where id = p_affiliation_id;
  if v_a.id is null or not (private.caller_active() and identity.aal2()
     and identity.has_role('facility_admin', v_a.organization_id))
     or private.is_own_practitioner(v_a.practitioner_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  perform 1 from provider.practitioner where id = v_a.practitioner_id for update;
  select * into v_a from provider.affiliation where id = p_affiliation_id for update;
  if not (v_a.initiated_by = 'facility' and v_a.status = 'pending') and not (
    v_a.initiated_by = 'practitioner' and v_a.status = 'accepted' and exists (
      select 1 from provider.practitioner as pr where pr.id = v_a.practitioner_id
        and pr.status in ('applied', 'under_review', 'more_info_requested', 'verified'))
  ) then
    raise exception 'this can no longer be withdrawn' using errcode = '22023';
  end if;
  update provider.affiliation
     set status = case when v_a.initiated_by = 'facility' then 'cancelled' else 'withdrawn' end,
         reason = left(v_reason, 500), decided_by = auth.uid(), decided_at = now()
   where id = p_affiliation_id;
  v_user := private.practitioner_user(v_a.practitioner_id);
  if v_user is not null then
    perform private.notify(v_user, 'affiliation_decided', 'provider.affiliation', p_affiliation_id, current_date);
  end if;
  perform private.log_event('end', 'provider', 'affiliation', p_affiliation_id, p_reason => 'withdrawn',
    p_actor_role => 'facility_admin');
end;
$$;
revoke execute on function api.withdraw_affiliation(uuid, text) from public, anon;
grant execute on function api.withdraw_affiliation(uuid, text) to authenticated;

create or replace function api.activate_practitioner(p_practitioner_id uuid, p_file_version text, p_role_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_user uuid;
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  -- The core locks the practitioner, so a withdrawal either happened before or is refused afterwards.
  perform private.activate_practitioner_core(p_practitioner_id, p_file_version, p_role_code);
  select pr.requested_organization_id into v_org from provider.practitioner as pr where pr.id = p_practitioner_id;
  if not exists (
    select 1 from provider.affiliation as a
    where a.practitioner_id = p_practitioner_id and a.organization_id = v_org
      and a.initiated_by = 'practitioner' and a.status = 'accepted'
  ) then
    raise exception 'FACILITY_NOT_CONFIRMED' using errcode = '22023';
  end if;
  v_user := private.practitioner_user(p_practitioner_id);
  if private.clinician_access_suspended(v_user, v_org) then
    raise exception 'ACCESS_SUSPENDED' using errcode = '42501';
  end if;
  -- An "active" membership outside its dates is not usable: the clinician needs a current one.
  if v_user is not null and not private.user_has_role(v_user, 'clinician', v_org) then
    insert into identity.membership (user_account_id, role, organization_id, granted_by)
    values (v_user, 'clinician', v_org, auth.uid());
  end if;
end;
$$;

create or replace function api.end_staff_role(p_practitioner_role_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role provider.practitioner_role%rowtype;
  v_membership uuid;
  v_user uuid;
begin
  select * into v_role from provider.practitioner_role where id = p_practitioner_role_id;
  -- Checked before anything is locked; the core function checks again.
  if v_role.id is null or not (private.caller_active() and identity.aal2()
     and identity.has_role('facility_admin', v_role.organization_id)) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform 1 from provider.practitioner where id = v_role.practitioner_id for update;
  perform private.end_staff_role_core(p_practitioner_role_id, p_reason);
  -- Any later access needs a new invitation, whichever role was ended.
  perform private.cancel_invitations(v_role.practitioner_id, v_role.organization_id, 'a staff role was ended');
  v_user := private.practitioner_user(v_role.practitioner_id);
  if v_user is not null then
    perform private.notify(v_user, 'role_ended', 'provider.practitioner_role', v_role.id, current_date);
  end if;
  if exists (select 1 from provider.practitioner_role as x
             where x.practitioner_id = v_role.practitioner_id and x.organization_id = v_role.organization_id
               and x.status in ('active', 'suspended') and (x.valid_to is null or x.valid_to > now())) then
    return;
  end if;
  for v_membership in
    update identity.membership as m
       -- A membership that has not started yet ends on its first day (valid_to may not precede valid_from).
       set status = 'ended',
           valid_to = least(coalesce(m.valid_to, 'infinity'::timestamptz), greatest(now(), m.valid_from)),
           end_reason = 'last staff role at this facility ended'
     where m.user_account_id = v_user
       and m.organization_id = v_role.organization_id and m.role = 'clinician'
       and m.status in ('active', 'suspended')
    returning m.id
  loop
    perform private.log_event('end', 'identity', 'membership', v_membership, p_actor_role => 'facility_admin');
  end loop;
end;
$$;

-- ── 3. A renewal renews the same registration ──────────────────────────────────────────────────────
create or replace function private.normalize_registration(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(regexp_replace(coalesce(p_text, ''), '[^[:alnum:]]', '', 'g'));
$$;
revoke execute on function private.normalize_registration(text) from public, anon, authenticated;

create or replace function private.guard_renewal_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from provider.credential as o
    where o.id = new.supersedes_id and o.practitioner_id = new.practitioner_id and o.kind = new.kind
      and private.normalize_registration(o.issuer) = private.normalize_registration(new.issuer)
      and private.normalize_registration(o.number) = private.normalize_registration(new.number)
  ) then
    raise exception 'REGISTRATION_MISMATCH' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function private.guard_renewal_identity() from public, anon, authenticated;
create or replace trigger d_renewal_identity before insert or update on provider.credential
  for each row when (new.supersedes_id is not null) execute function private.guard_renewal_identity();

-- ── 4. Duplicate registrations ─────────────────────────────────────────────────────────────────────
-- Same number elsewhere, for the reviewer. exact: the council matches too, which blocks approval.
create or replace function private.registration_matches(p_practitioner_id uuid)
returns table (practitioner_id uuid, display_name text, status text, exact boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select pr.id, pr.display_name, pr.status,
    bool_or(private.normalize_registration(o.issuer) = private.normalize_registration(c.issuer))
  from provider.credential as c
  join provider.credential as o on o.practitioner_id <> c.practitioner_id
    and o.kind in ('registration', 'licence')
    and private.normalize_registration(o.number) = private.normalize_registration(c.number)
  join provider.practitioner as pr on pr.id = o.practitioner_id
  where c.practitioner_id = p_practitioner_id and c.kind in ('registration', 'licence')
    and private.normalize_registration(c.number) <> ''
  group by pr.id, pr.display_name, pr.status;
$$;
revoke execute on function private.registration_matches(uuid) from public, anon, authenticated;

create or replace function api.registration_matches(p_practitioner_id uuid)
returns table (practitioner_id uuid, display_name text, status text, exact boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query select m.practitioner_id, m.display_name, m.status, m.exact
    from private.registration_matches(p_practitioner_id) as m;
end;
$$;
revoke execute on function api.registration_matches(uuid) from public, anon;
grant execute on function api.registration_matches(uuid) to authenticated;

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
  v_number text;
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform 1 from provider.practitioner where id = p_practitioner_id for update;
  select array_agg(c.id),
         min(private.normalize_registration(c.number)) filter (where c.kind = 'registration')
    into v_ids, v_number
  from provider.credential as c
  where c.practitioner_id = p_practitioner_id and c.verification_status = 'under_review';
  perform private.decide_credential_review_core(p_practitioner_id, p_decision, p_file_version, p_official_source,
    p_expires_on, p_notes);
  if p_decision = 'reject' then
    -- The facility no longer needs the applicant's legal name.
    update provider.affiliation
       set status = 'cancelled', reason = 'application rejected', decided_by = auth.uid(), decided_at = now()
     where practitioner_id = p_practitioner_id and initiated_by = 'practitioner' and status = 'pending';
  end if;
  if p_decision = 'approve' then
    perform private.check_documents(v_ids, p_confirmed);
    -- Two applications with the same number cannot be approved at the same moment.
    perform pg_advisory_xact_lock(hashtextextended('registration:' || coalesce(v_number, ''), 0));
    if exists (select 1 from private.registration_matches(p_practitioner_id) as m where m.exact) then
      raise exception 'DUPLICATE_REGISTRATION' using errcode = '22023';
    end if;
  end if;
end;
$$;

-- ── 6. What is true now ────────────────────────────────────────────────────────────────────────────
-- Reviewer: live eligibility (the stored status lags behind an expiry until the daily job).
create or replace function api.review_can_practise(p_practitioner_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return private.can_practise(p_practitioner_id);
end;
$$;
revoke execute on function api.review_can_practise(uuid) from public, anon;
grant execute on function api.review_can_practise(uuid) to authenticated;

-- Where I can work now: a current role, at a listed facility, with the clinician membership it needs.
create or replace function api.my_workplaces()
returns table (organization_name text, role_code text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name, r.role_code
  from provider.practitioner_role as r
  join provider.organization as o on o.id = r.organization_id
  where private.is_own_practitioner(r.practitioner_id) and identity.aal2()
    and private.can_practise(r.practitioner_id)
    and r.status = 'active' and r.valid_from <= now() and (r.valid_to is null or r.valid_to > now())
    and private.org_listed(o.id) and private.user_has_role(auth.uid(), 'clinician', o.id)
  order by o.name, r.role_code;
$$;
revoke execute on function api.my_workplaces() from public, anon;
grant execute on function api.my_workplaces() to authenticated;

drop function if exists api.my_invitations();
create or replace function api.my_invitations()
returns table (id uuid, organization_name text, role_code text, expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, o.name, a.role_code, a.expires_at
  from provider.affiliation as a join provider.organization as o on o.id = a.organization_id
  where a.status = 'pending' and a.initiated_by = 'facility' and a.expires_at > now()
    and private.is_own_practitioner(a.practitioner_id) and identity.aal2()
  order by a.created_at;
$$;
revoke execute on function api.my_invitations() from public, anon;
grant execute on function api.my_invitations() to authenticated;

-- Applicants waiting for MY facility: only while the application is open and the facility listed. Each row is
-- logged and returned together, so none is ever shown without its audit event.
create or replace function api.facility_confirmation_requests()
returns table (id uuid, organization_id uuid, family_name text, given_names text, specialty_code text,
  requested_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  if not (private.caller_active() and identity.aal2() and identity.has_role('facility_admin')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  for r in
    select a.id as a_id, a.organization_id as a_org, pe.family_name as a_family, pe.given_names as a_given,
      pr.specialty_code as a_specialty, a.created_at as a_created
    from provider.affiliation as a
    join provider.practitioner as pr on pr.id = a.practitioner_id
    join identity.person as pe on pe.id = pr.person_id
    where a.status = 'pending' and a.initiated_by = 'practitioner'
      and pr.status in ('applied', 'under_review', 'more_info_requested', 'verified')
      and private.org_listed(a.organization_id)
      and identity.has_role('facility_admin', a.organization_id)
    order by a.created_at
  loop
    perform private.log_event('read', 'provider', 'affiliation', r.a_id, p_actor_role => 'facility_admin');
    id := r.a_id;
    organization_id := r.a_org;
    family_name := r.a_family;
    given_names := r.a_given;
    specialty_code := r.a_specialty;
    requested_at := r.a_created;
    return next;
  end loop;
end;
$$;

-- Staff of my facilities, also when suspended or expired (those are hidden from the directory): directory name,
-- specialty and whether they may practise now. No credentials.
create or replace function api.facility_staff()
returns table (id uuid, organization_id uuid, display_name text, specialty_code text, role_code text, status text,
  can_practise boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.caller_active() and identity.aal2() and identity.has_role('facility_admin')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select r.id, r.organization_id, pr.display_name, pr.specialty_code, r.role_code, r.status,
      r.status = 'active' and r.valid_from <= now() and (r.valid_to is null or r.valid_to > now())
        and private.org_listed(r.organization_id)
        and private.user_has_role(private.practitioner_user(pr.id), 'clinician', r.organization_id)
        and private.can_practise(pr.id)
    from provider.practitioner_role as r join provider.practitioner as pr on pr.id = r.practitioner_id
    where r.status in ('active', 'suspended') and identity.has_role('facility_admin', r.organization_id)
    order by pr.display_name, r.role_code;
end;
$$;
revoke execute on function api.facility_staff() from public, anon;
grant execute on function api.facility_staff() to authenticated;

-- Invitations my facilities sent, and confirmations they can still withdraw.
create or replace function api.facility_affiliations()
returns table (id uuid, organization_id uuid, display_name text, initiated_by text, role_code text, status text,
  reason text, expires_at timestamptz, can_withdraw boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.caller_active() and identity.aal2() and identity.has_role('facility_admin')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select a.id, a.organization_id, pr.display_name, a.initiated_by, a.role_code,
      case when a.initiated_by = 'facility' and a.status = 'pending' and a.expires_at <= now()
        then 'expired' else a.status end,
      a.reason, a.expires_at,
      (a.initiated_by = 'facility' and a.status = 'pending')
        or (a.initiated_by = 'practitioner' and a.status = 'accepted'
            and pr.status in ('applied', 'under_review', 'more_info_requested', 'verified'))
    from provider.affiliation as a join provider.practitioner as pr on pr.id = a.practitioner_id
    where identity.has_role('facility_admin', a.organization_id)
      and (a.initiated_by = 'facility' or (a.status = 'accepted'
           and pr.status in ('applied', 'under_review', 'more_info_requested', 'verified')))
    order by a.created_at desc
    limit 100;
end;
$$;
revoke execute on function api.facility_affiliations() from public, anon;
grant execute on function api.facility_affiliations() to authenticated;

-- Unread notices, filtered on the server so older ones are never lost behind read ones. practitioner_id lets
-- reviewers open the right file; it is null for everyone else.
create or replace function api.my_unread_notifications(p_limit integer default 20)
returns table (id uuid, template_code text, about_date date, practitioner_id uuid, unread_total bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.template_code, o.about_date,
    case when private.is_credential_reviewer() then
      case o.entity_table
        when 'provider.practitioner' then o.entity_id
        when 'provider.credential' then
          (select c.practitioner_id from provider.credential as c where c.id = o.entity_id)
      end
    end,
    count(*) over ()
  from notification.outbox as o
  where o.recipient_user_id = auth.uid() and o.read_at is null and private.caller_active()
  order by o.created_at desc, o.id
  limit least(greatest(coalesce(p_limit, 20), 1), 100);
$$;
revoke execute on function api.my_unread_notifications(integer) from public, anon;
grant execute on function api.my_unread_notifications(integer) to authenticated;

-- A suspension tells the clinician; an activation tells the facility that confirmed it.
create or replace function private.notify_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'suspended' and private.practitioner_user(new.id) is not null then
    perform private.notify(private.practitioner_user(new.id), 'practitioner_suspended', 'provider.practitioner',
      new.id, current_date);
  elsif new.status = 'active' then
    perform private.notify(m.user_account_id, 'staff_activated', 'provider.practitioner', new.id, current_date)
    from (select distinct x.user_account_id from identity.membership as x
          where x.role = 'facility_admin' and x.organization_id = new.requested_organization_id) as m
    where private.user_has_role(m.user_account_id, 'facility_admin', new.requested_organization_id);
  end if;
  return null;
end;
$$;
revoke execute on function private.notify_status_change() from public, anon, authenticated;
create or replace trigger e_notify_status after update of status on provider.practitioner
  for each row when (old.status is distinct from new.status and new.status in ('active', 'suspended'))
  execute function private.notify_status_change();
