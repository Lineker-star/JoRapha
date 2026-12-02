-- 0020_credential_review_fixes: findings of the second RLS, security and clinical-safety reviews of Step 2.3
-- (2026-11-30). Redefines functions of 0019; the private *_core functions are unchanged.
--
-- 1. Uploads are closed by default. They open only where the gate row says so (local seed, synthetic files); a hosted
--    project needs a reviewed migration once a malware scanner is chosen. Every upload uses a server-reserved name,
--    so tickets requested in advance or sealed in parallel cannot exceed the limit.
-- 2. Ended access stays ended: ending any role, or ending/suspending a clinician membership, cancels open
--    invitations; ending the membership also ends the roles there, and so does any new access after the old
--    access lapsed by date. Invitations expire after 30 days and can be
--    withdrawn; accepting rechecks the inviter. A suspended clinician membership cannot be ended, reactivated or
--    replaced, by anyone, until clinical governance defines reinstatement. A facility can withdraw its confirmation
--    until activation.
-- 3. A renewal keeps the same council and registration number.
-- 4. A registration number used elsewhere blocks approval when:
--    - someone holds it as a verified registration or licence, whatever the council is called;
--    - its holder is suspended or expired (checked live), whatever the council is called;
--    - the other claim, at the same council, is open or was ever verified.
--    Any other match, such as a refused claim, needs the reviewer's written explanation (a different registration, or
--    an invalid claim), so a refused impostor cannot block the real holder.
--    Councils are free text, so a different spelling must not get around a verified holder. This also stops genuine
--    holders of the same number at two councils: those cases wait for clinical governance and a list of council
--    codes (safe default, 2026-12-01).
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

-- Redefined (0019): only a name reserved for this user can be recorded as sealed.
create or replace function api.record_sealed_evidence(
  p_user_account_id uuid, p_path text, p_sha256 text, p_size_bytes integer, p_mime_type text, p_scan_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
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

-- The same for organizations, services and affiliations: no account ids.
revoke select on provider.organization, provider.healthcare_service, provider.affiliation from authenticated;
grant select (id, kind, name, part_of_id, licence_number, verification_status, verified_at, status, phone, email,
  created_at, updated_at, row_version) on provider.organization to authenticated;
grant select (id, organization_id, location_id, category, specialty_code, channels, price_xaf, price_source,
  price_updated_at, status, created_at, updated_at, row_version) on provider.healthcare_service to authenticated;

create or replace trigger c_status_transition before update on provider.practitioner_role
  for each row execute function private.guard_status_transition('status',
    'active>suspended', 'active>ended', 'suspended>ended');

-- ── 2. Invitations, confirmations and access ───────────────────────────────────────────────────────
alter table provider.affiliation add column if not exists expires_at timestamptz not null
  default now() + interval '30 days';
-- Why the system closed a request, translated by the app. "reason" holds only text typed by people.
alter table provider.affiliation add column if not exists reason_code text check (reason_code in (
  'invitation_expired', 'access_ended', 'role_ended', 'application_rejected'));
select private.add_row_triggers('provider.affiliation',
  array['status', 'reason', 'reason_code', 'decided_by', 'decided_at']);
grant select (id, practitioner_id, organization_id, initiated_by, role_code, status, reason, reason_code,
  expires_at, decided_at, created_at, updated_at, row_version) on provider.affiliation to authenticated;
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
  'affiliation_requested', 'affiliation_decided', 'affiliation_withdrawn', 'role_ended', 'practitioner_suspended', 'staff_activated'));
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
  p_practitioner_id uuid, p_organization_id uuid, p_code text, p_only_expired boolean default false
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
       set status = 'cancelled', reason_code = p_code, decided_by = auth.uid(), decided_at = now()
     where a.practitioner_id = p_practitioner_id and a.organization_id = p_organization_id
       and a.initiated_by = 'facility' and a.status = 'pending'
       and (not p_only_expired or a.expires_at <= now())
    returning a.id
  loop
    perform private.log_event('end', 'provider', 'affiliation', v_id, p_reason => p_code);
  end loop;
end;
$$;
revoke execute on function private.user_has_role(uuid, text, uuid),
  private.clinician_access_suspended(uuid, uuid), private.cancel_invitations(uuid, uuid, text, boolean)
  from public, anon, authenticated;

-- Ends every role someone still has at a facility. Callers hold the practitioner lock.
create or replace function private.end_roles_at(p_practitioner_id uuid, p_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role uuid;
  v_user uuid := private.practitioner_user(p_practitioner_id);
begin
  for v_role in
    update provider.practitioner_role as r
       set status = 'ended', end_reason = 'clinician access ended',
           valid_to = least(coalesce(r.valid_to, 'infinity'::timestamptz), greatest(now(), r.valid_from))
     where r.practitioner_id = p_practitioner_id and r.organization_id = p_organization_id
       and r.status in ('active', 'suspended')
    returning r.id
  loop
    perform private.log_event('end', 'provider', 'practitioner_role', v_role, p_reason => 'access_ended');
    if v_user is not null then
      perform private.notify(v_user, 'role_ended', 'provider.practitioner_role', v_role, current_date);
    end if;
  end loop;
end;
$$;
revoke execute on function private.end_roles_at(uuid, uuid) from public, anon, authenticated;

-- A suspended clinician membership is final, for every writer including service code. New access starts active. The advisory lock makes an
-- insert and a suspension of the same person at the same facility wait for each other. Lock order everywhere,
-- service code included: practitioner -> this advisory lock -> membership rows.
create or replace function private.guard_clinician_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.status is not distinct from new.status then
      return new;
    end if;
    if old.status = 'suspended' then
      raise exception 'ACCESS_SUSPENDED' using errcode = '42501';
    end if;
  elsif new.status <> 'active' then
    raise exception 'new clinician access must start active' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    'clinician_access:' || new.user_account_id::text || ':' || new.organization_id::text, 0));
  if tg_op = 'INSERT' and private.clinician_access_suspended(new.user_account_id, new.organization_id) then
    raise exception 'ACCESS_SUSPENDED' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function private.guard_clinician_access() from public, anon, authenticated;
create or replace trigger d_guard_clinician_access before insert or update on identity.membership
  for each row when (new.role = 'clinician') execute function private.guard_clinician_access();

-- Every status change that ends or suspends a clinician membership (access that lapses by date is handled when
-- new access is given: respond_affiliation and grant_membership):
-- - open invitations are cancelled (any later access needs a new one);
-- - a suspension also suspends the person's other active clinician memberships at that facility;
-- - when none is left, the roles there end too: a later role must not bring an old one back.
-- api functions lock the practitioner before any of these rows. Service code that writes memberships must as well.
create or replace function private.on_clinician_access_end()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_practitioner uuid;
begin
  if new.status = 'suspended' then
    update identity.membership as m set status = 'suspended'
    where m.user_account_id = new.user_account_id and m.organization_id = new.organization_id
      and m.role = 'clinician' and m.status = 'active' and m.id <> new.id;
  end if;
  select pr.id into v_practitioner
  from provider.practitioner as pr join identity.person as pe on pe.id = pr.person_id
  where pe.user_account_id = new.user_account_id;
  if v_practitioner is null then
    return null;
  end if;
  perform private.cancel_invitations(v_practitioner, new.organization_id, 'access_ended');
  if new.status = 'ended' and not exists (
    select 1 from identity.membership as m
    where m.user_account_id = new.user_account_id and m.organization_id = new.organization_id
      and m.role = 'clinician' and m.status in ('active', 'suspended')
      and (m.valid_to is null or m.valid_to > now())
  ) then
    perform private.end_roles_at(v_practitioner, new.organization_id);
  end if;
  return null;
end;
$$;
revoke execute on function private.on_clinician_access_end() from public, anon, authenticated;
create or replace trigger e_clinician_access_end after update of status on identity.membership
  for each row
  when (new.role = 'clinician' and new.status in ('ended', 'suspended') and old.status is distinct from new.status)
  execute function private.on_clinician_access_end();

-- Redefined (0013): authorizes before locking, then locks practitioner -> membership like end_staff_role, so the
-- two cannot deadlock. Ends every active clinician membership the person has at the facility.
create or replace function api.end_membership(p_membership_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m identity.membership%rowtype;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_reason is null or char_length(trim(p_reason)) < 3 then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  -- Holder, role and organization never change, so they can be checked before locking.
  select * into v_m from identity.membership as m where m.id = p_membership_id;
  if not found then
    raise exception 'membership not found' using errcode = 'P0002';
  end if;
  if v_m.user_account_id = auth.uid() then
    raise exception 'memberships cannot be self-ended' using errcode = '42501';
  end if;
  if not private.may_manage_membership(v_m.role, v_m.organization_id) then
    raise exception 'not allowed to end this membership' using errcode = '42501';
  end if;

  if v_m.role = 'clinician' then
    perform 1 from provider.practitioner as pr join identity.person as pe on pe.id = pr.person_id
    where pe.user_account_id = v_m.user_account_id
    for update of pr;
    perform pg_advisory_xact_lock(hashtextextended(
      'clinician_access:' || v_m.user_account_id::text || ':' || v_m.organization_id::text, 0));
  end if;
  select * into v_m from identity.membership as m where m.id = p_membership_id for update;
  if v_m.status = 'ended' then
    return; -- a repeated request must not end access given since
  end if;
  if v_m.role = 'clinician' and v_m.status = 'suspended' then
    raise exception 'ACCESS_SUSPENDED' using errcode = '42501';
  end if;
  for v_id in
    update identity.membership as m
       set status = 'ended', end_reason = p_reason,
           valid_to = least(coalesce(m.valid_to, 'infinity'::timestamptz), greatest(now(), m.valid_from))
     where (m.id = p_membership_id and m.status <> 'ended')
        or (v_m.role = 'clinician' and m.role = 'clinician' and m.status = 'active'
            and m.user_account_id = v_m.user_account_id and m.organization_id = v_m.organization_id)
    returning m.id
  loop
    perform private.log_event('revoke', 'identity', 'membership', v_id, p_reason => p_reason);
  end loop;
end;
$$;

-- Redefined (0014): same checks. For clinicians it also takes the locks above, and ends roles left over from
-- access that lapsed by date, so that new access does not bring them back.
create or replace function api.grant_membership(
  p_user_account_id uuid,
  p_role text,
  p_organization_id uuid default null,
  p_valid_from timestamptz default now(),
  p_valid_to timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_practitioner uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_user_account_id = auth.uid() then
    raise exception 'memberships cannot be self-granted' using errcode = '42501';
  end if;
  if not private.may_manage_membership(p_role, p_organization_id) then
    raise exception 'not allowed to grant role % in this organization', p_role using errcode = '42501';
  end if;
  if not exists (select 1 from identity.user_account as u where u.id = p_user_account_id and u.status = 'active') then
    raise exception 'the account is not active' using errcode = '22023';
  end if;

  if p_role = 'clinician' and p_organization_id is not null then
    select pr.id into v_practitioner
    from provider.practitioner as pr join identity.person as pe on pe.id = pr.person_id
    where pe.user_account_id = p_user_account_id
    for update of pr;
    perform pg_advisory_xact_lock(hashtextextended(
      'clinician_access:' || p_user_account_id::text || ':' || p_organization_id::text, 0));
    if v_practitioner is not null
       and not private.clinician_access_suspended(p_user_account_id, p_organization_id)
       and not private.user_has_role(p_user_account_id, 'clinician', p_organization_id) then
      perform private.end_roles_at(v_practitioner, p_organization_id);
    end if;
  end if;

  -- No backdating: a membership starts now or later.
  insert into identity.membership (user_account_id, role, organization_id, valid_from, valid_to, granted_by)
  values (p_user_account_id, p_role, p_organization_id, greatest(coalesce(p_valid_from, now()), now()), p_valid_to, auth.uid())
  returning id into v_id;

  perform private.log_event('grant', 'identity', 'membership', v_id, p_reason => p_role);
  return v_id;
end;
$$;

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
    -- Roles left over from access that lapsed by date end BEFORE the new role exists: they must not come back.
    if not private.user_has_role(v_user, 'clinician', v_a.organization_id) then
      perform private.end_roles_at(v_a.practitioner_id, v_a.organization_id);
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
    perform private.notify(v_user, 'affiliation_withdrawn', 'provider.affiliation', p_affiliation_id,
      current_date);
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
  -- Locked, so the account cannot be suspended between this check and the grant.
  perform 1 from identity.user_account as u
  where u.id = private.practitioner_user(p_practitioner_id) and u.status = 'active'
  for share;
  if not found then
    raise exception 'ACCOUNT_NOT_ACTIVE' using errcode = '22023';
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
  perform private.cancel_invitations(v_role.practitioner_id, v_role.organization_id, 'role_ended');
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
       and m.status = 'active'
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
  -- NFKC: full-width and other compatible forms of a character are the same character.
  select lower(regexp_replace(normalize(coalesce(p_text, ''), nfkc), '[^[:alnum:]]', '', 'g'));
$$;
revoke execute on function private.normalize_registration(text) from public, anon, authenticated;
-- Letters and symbols that look like Latin ones would hide a match. Only ASCII letters, digits and these separators,
-- checked before anything is removed. Written out, because service_role may not execute the function above.
alter table provider.credential drop constraint if exists credential_number_plain;
alter table provider.credential add constraint credential_number_plain check (
  kind not in ('registration', 'licence') or number is null
  or normalize(number, nfkc) ~ '^[A-Za-z0-9 ./,:;#()_°''–—‐-]*$');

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
-- Why a matching number did not stop an approval: a different registration, or a claim that is not valid.
-- Reviewers only: it names other people.
create table if not exists provider.registration_match_review (
  id uuid primary key default gen_random_uuid(),
  practitioner_id uuid not null references provider.practitioner (id),
  matched_practitioner_ids uuid[] not null check (cardinality(matched_practitioner_ids) > 0),
  reason text not null check (char_length(reason) between 10 and 1000),
  reviewer_id uuid not null references identity.user_account (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table provider.registration_match_review is
  'Append-only: why a matching registration number did not stop an approval (0020).';
create index if not exists registration_match_review_idx
  on provider.registration_match_review (practitioner_id);
select private.add_row_triggers('provider.registration_match_review', '{}');
alter table provider.registration_match_review enable row level security;
alter table provider.registration_match_review force row level security;
revoke all on provider.registration_match_review from public, anon, authenticated;
grant select on provider.registration_match_review to authenticated;
drop policy if exists registration_match_review_select on provider.registration_match_review;
create policy registration_match_review_select on provider.registration_match_review
  for select to authenticated
  using ((select private.is_credential_reviewer()));

-- Everyone else with the same number. blocks: see the header (4).
create or replace function private.registration_matches(p_practitioner_id uuid)
returns table (practitioner_id uuid, display_name text, status text, blocks boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select pr.id, pr.display_name, pr.status,
    pr.status in ('suspended', 'expired') or private.practitioner_licence_expired(pr.id) or bool_or(
      o.verification_status = 'verified'
      or (private.normalize_registration(o.issuer) = private.normalize_registration(c.issuer)
          and (o.verified_at is not null or o.verification_status in ('submitted', 'under_review'))))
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
returns table (practitioner_id uuid, display_name text, status text, blocks boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query select m.practitioner_id, m.display_name, m.status, m.blocks
    from private.registration_matches(p_practitioner_id) as m;
end;
$$;
revoke execute on function api.registration_matches(uuid) from public, anon;
grant execute on function api.registration_matches(uuid) to authenticated;

-- p_matches: the matches the reviewer saw; p_match_reason: why they do not stop this approval.
drop function if exists api.decide_credential_review(uuid, text, text, text, date, text, uuid[]);
create or replace function api.decide_credential_review(
  p_practitioner_id uuid,
  p_decision text,
  p_file_version text,
  p_official_source text default null,
  p_expires_on date default null,
  p_notes text default null,
  p_confirmed uuid[] default '{}',
  p_matches uuid[] default '{}',
  p_match_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_matches uuid[];
  v_reason text := nullif(trim(coalesce(p_match_reason, '')), '');
begin
  if not private.is_credential_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform 1 from provider.practitioner where id = p_practitioner_id for update;
  select array_agg(c.id) into v_ids
  from provider.credential as c
  where c.practitioner_id = p_practitioner_id and c.verification_status = 'under_review';
  perform private.decide_credential_review_core(p_practitioner_id, p_decision, p_file_version, p_official_source,
    p_expires_on, p_notes);
  if p_decision = 'reject' then
    -- The facility no longer needs the applicant's legal name.
    update provider.affiliation
       set status = 'cancelled', reason_code = 'application_rejected', decided_by = auth.uid(), decided_at = now()
     where practitioner_id = p_practitioner_id and initiated_by = 'practitioner' and status = 'pending';
  end if;
  if p_decision = 'approve' then
    perform private.check_documents(v_ids, p_confirmed);
    -- Two people with the same number cannot be approved at the same moment. Every number that is compared is
    -- locked, always in the same order.
    perform pg_advisory_xact_lock(hashtextextended('registration:' || n.number, 0))
    from (
      select distinct private.normalize_registration(c.number) as number
      from provider.credential as c
      where c.practitioner_id = p_practitioner_id and c.kind in ('registration', 'licence')
        and private.normalize_registration(c.number) <> ''
      order by 1
    ) as n;
    if exists (select 1 from private.registration_matches(p_practitioner_id) as m where m.blocks) then
      raise exception 'DUPLICATE_REGISTRATION' using errcode = '22023';
    end if;
    select array_agg(m.practitioner_id order by m.practitioner_id) into v_matches
    from private.registration_matches(p_practitioner_id) as m;
    if v_matches is distinct from (select array_agg(distinct x order by x) from unnest(p_matches) as x) then
      raise exception 'STALE_FILE' using errcode = '22023';
    end if;
    if v_matches is not null then
      if v_reason is null or char_length(v_reason) < 10 then
        raise exception 'MATCH_REASON_REQUIRED' using errcode = '22023';
      end if;
      insert into provider.registration_match_review (practitioner_id, matched_practitioner_ids, reason, reviewer_id)
      values (p_practitioner_id, v_matches, left(v_reason, 1000), auth.uid());
    end if;
  end if;
end;
$$;
revoke execute on function
  api.decide_credential_review(uuid, text, text, text, date, text, uuid[], uuid[], text) from public, anon;
grant execute on function
  api.decide_credential_review(uuid, text, text, text, date, text, uuid[], uuid[], text) to authenticated;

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

-- Invitations my facilities sent, and confirmations they can still withdraw. A confirmation shows the legal name it
-- was given for (audited), because the display name is chosen by the applicant. What can be withdrawn comes first.
create or replace function api.facility_affiliations()
returns table (id uuid, organization_id uuid, display_name text, legal_name text, initiated_by text, role_code text,
  status text, reason text, reason_code text, expires_at timestamptz, can_withdraw boolean)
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
    select a.*, pr.display_name as shown_name, pe.family_name || ' ' || pe.given_names as full_name,
      (a.initiated_by = 'facility' and a.status = 'pending')
        or (a.initiated_by = 'practitioner' and a.status = 'accepted') as withdrawable
    from provider.affiliation as a
    join provider.practitioner as pr on pr.id = a.practitioner_id
    join identity.person as pe on pe.id = pr.person_id
    where identity.has_role('facility_admin', a.organization_id)
      and (a.initiated_by = 'facility' or (a.status = 'accepted'
           and pr.status in ('applied', 'under_review', 'more_info_requested', 'verified')))
    order by withdrawable desc, a.created_at desc, a.id
    limit 200
  loop
    id := r.id;
    organization_id := r.organization_id;
    display_name := r.shown_name;
    legal_name := null;
    initiated_by := r.initiated_by;
    role_code := r.role_code;
    status := case when r.initiated_by = 'facility' and r.status = 'pending' and r.expires_at <= now()
      then 'expired' else r.status end;
    reason := r.reason;
    reason_code := r.reason_code;
    expires_at := r.expires_at;
    can_withdraw := r.withdrawable;
    -- The row stays, so it can be withdrawn; the legal name only while the facility is listed.
    if r.initiated_by = 'practitioner' and private.org_listed(r.organization_id) then
      legal_name := r.full_name;
      perform private.log_event('read', 'provider', 'affiliation', r.id, p_actor_role => 'facility_admin');
    end if;
    return next;
  end loop;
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
