-- 0024_test_environment: a hosted TEST project (jorapha-dev) can be used from Vercel and the Android test build.
--
-- Hosted projects start with registration closed and no administrator (0023, seed.sql runs locally only). This adds:
--   1. private.environment: what this database is ('unset' until someone decides, 'test', or 'production').
--   2. api.bootstrap_test_environment(email): run ONCE by the owner with the secret (service_role) key. Marks the
--      database as a test environment and makes that account the first platform administrator. Refused once the
--      database is marked 'production', and it never adds a second administrator.
--   3. api.lock_production_environment(): service_role only, for the production project (playbook Step 13.2).
--      Afterwards nothing in this migration works there.
--   4. Test-only tools for a platform administrator with MFA, refused unless the database is a test environment:
--      open or close registration with clearly SYNTHETIC rules, grant a role to an account found by e-mail, and read
--      the status. SYNTHETIC DATA ONLY: test environments never hold real patients (CLAUDE.md).

-- ── 1. What this database is ────────────────────────────────────────────────────────────────────

create table if not exists private.environment (
  singleton boolean primary key default true check (singleton),
  kind text not null default 'unset' check (kind in ('unset', 'test', 'production')),
  changed_at timestamptz not null default now()
);
insert into private.environment (singleton) values (true) on conflict (singleton) do nothing;
alter table private.environment enable row level security;
alter table private.environment force row level security;
revoke all on private.environment from public, anon, authenticated;

create or replace function private.environment_kind()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select e.kind from private.environment as e where e.singleton;
$$;
revoke execute on function private.environment_kind() from public, anon, authenticated;

-- ── 2. One-time setup of a test project (secret key only) ───────────────────────────────────────

-- The hosted projects allowed to become test environments: jorapha-dev only. A call reaches the database through
-- the project's own address (<ref>.supabase.co), so the production project, which has another address, refuses the
-- setup even before it is locked. The local stack is marked by seed.sql and never needs this.
create or replace function private.called_through_test_project()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  v_host text := lower(coalesce(v_headers ->> 'x-forwarded-host', v_headers ->> 'host', ''));
begin
  return split_part(v_host, '.', 1) = any (array['rdozfdblandlqixixczr']);
end;
$$;
revoke execute on function private.called_through_test_project() from public, anon, authenticated;


create or replace function api.bootstrap_test_environment(p_admin_email text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_user uuid;
  v_admin uuid;
begin
  select e.kind into v_kind from private.environment as e where e.singleton for update;
  if v_kind = 'production' then
    raise exception 'PRODUCTION_ENVIRONMENT' using errcode = '42501';
  end if;
  if v_kind <> 'test' and not private.called_through_test_project() then
    raise exception 'NOT_A_TEST_PROJECT' using errcode = '42501';
  end if;
  select u.id into v_user from auth.users as u
  where lower(u.email) = lower(trim(p_admin_email)) and u.email_confirmed_at is not null;
  if v_user is null or not exists (select 1 from identity.user_account as a where a.id = v_user and a.status = 'active') then
    raise exception 'ACCOUNT_NOT_FOUND' using errcode = '22023'; -- sign up on the web app first
  end if;
  select m.user_account_id into v_admin from identity.membership as m
  where m.role = 'platform_admin' and m.status = 'active' and (m.valid_to is null or m.valid_to > now())
  limit 1;
  if v_admin is not null and v_admin <> v_user then
    raise exception 'ADMIN_EXISTS' using errcode = '42501'; -- the first administrator grants the others
  end if;
  update private.environment set kind = 'test', changed_at = now() where singleton;
  if v_admin is null then
    insert into identity.membership (user_account_id, role) values (v_user, 'platform_admin');
    perform private.log_event('grant', 'identity', 'membership', v_user,
      p_reason => 'test environment: first platform administrator', p_actor_role => 'service_role');
  end if;
  return jsonb_build_object('environment', 'test', 'platform_admin', v_user);
end;
$$;
revoke execute on function api.bootstrap_test_environment(text) from public, anon, authenticated;
grant execute on function api.bootstrap_test_environment(text) to service_role;

-- ── 3. Production lock (secret key only) ────────────────────────────────────────────────────────

create or replace function api.lock_production_environment()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if private.environment_kind() = 'test' then
    raise exception 'TEST_ENVIRONMENT' using errcode = '42501'; -- a test project never becomes production
  end if;
  update private.environment set kind = 'production', changed_at = now() where singleton;
  return 'production';
end;
$$;
revoke execute on function api.lock_production_environment() from public, anon, authenticated;
grant execute on function api.lock_production_environment() to service_role;

-- ── 4. Test-only tools for a platform administrator (MFA) ───────────────────────────────────────

create or replace function private.require_test_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2()
     or not identity.has_role('platform_admin') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if private.environment_kind() is distinct from 'test' then
    raise exception 'NOT_A_TEST_ENVIRONMENT' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function private.require_test_admin() from public, anon, authenticated;

create or replace function api.test_environment_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_policy patient.registration_policy := private.registration_policy();
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2()
     or not identity.has_role('platform_admin') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'environment', private.environment_kind(),
    'registration_enabled', v_policy.registration_enabled,
    'assisted_enrolment_enabled', v_policy.assisted_enrolment_enabled,
    'synthetic', v_policy.synthetic,
    'privacy_notice_version', v_policy.privacy_notice_version,
    'adult_age', v_policy.adult_age);
end;
$$;
revoke execute on function api.test_environment_status() from public, anon;
grant execute on function api.test_environment_status() to authenticated;

-- Opens registration with values that are visibly SYNTHETIC (shown on screen as "test settings"), or closes it.
create or replace function api.set_test_registration(p_open boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_test_admin();
  if p_open then
    update patient.registration_policy set registration_enabled = true, assisted_enrolment_enabled = true,
      adult_age = 18, privacy_notice_version = 'SYNTHETIC-NOT-APPROVED-1', synthetic = true, updated_at = now()
    where singleton;
  else
    update patient.registration_policy set registration_enabled = false, assisted_enrolment_enabled = false,
      adult_age = null, privacy_notice_version = null, synthetic = false, updated_at = now()
    where singleton;
  end if;
  perform private.log_event('amend', 'patient', 'registration_policy', null,
    p_reason => case when p_open then 'test registration opened' else 'test registration closed' end,
    p_actor_role => 'platform_admin');
end;
$$;
revoke execute on function api.set_test_registration(boolean) from public, anon;
grant execute on function api.set_test_registration(boolean) to authenticated;

-- Grants a role to an account found by its e-mail address, through api.grant_membership (0020) and all its checks
-- (no self-grant, organization rules, audit). Test environments only: e-mail lookup is a convenience for testers.
create or replace function api.test_grant_role(p_email text, p_role text, p_organization_id uuid default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  perform private.require_test_admin();
  select u.id into v_user from auth.users as u where lower(u.email) = lower(trim(p_email));
  if v_user is null then
    raise exception 'ACCOUNT_NOT_FOUND' using errcode = '22023';
  end if;
  if exists (select 1 from identity.membership as m where m.user_account_id = v_user and m.role = p_role
             and m.organization_id is not distinct from p_organization_id and m.status = 'active'
             and (m.valid_to is null or m.valid_to > now())) then
    raise exception 'ROLE_EXISTS' using errcode = '22023';
  end if;
  return api.grant_membership(v_user, p_role, p_organization_id);
end;
$$;
revoke execute on function api.test_grant_role(text, text, uuid) from public, anon;
grant execute on function api.test_grant_role(text, text, uuid) to authenticated;
