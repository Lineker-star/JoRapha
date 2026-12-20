-- 0056_app_version_policy: the lowest version of each phone app that may still be used (playbook 13.2).
--
-- Phones run older app versions for days while offline. When a version can no longer work with the server, a platform
-- admin raises the minimum; an app below it shows "Please update" and keeps everything not yet sent on the phone,
-- encrypted, until the new version sends it. Nothing is deleted because of the version.
--
-- PUBLIC REFERENCE DATA: api.app_version_policy is granted to anon, because an app must be able to say "update" before
-- anyone signs in (the sign-in itself may have changed). It returns version numbers only, nothing about anybody.

create table if not exists sync.app_version_policy (
  app text primary key check (app in ('patient', 'chw')),
  id uuid not null unique default gen_random_uuid(),
  minimum_version text not null default '0.0.0'
    check (minimum_version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'),
  reason text check (char_length(reason) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
insert into sync.app_version_policy (app, minimum_version, reason) values
  ('patient', '0.0.0', 'No minimum yet'),
  ('chw', '0.0.0', 'No minimum yet')
on conflict (app) do nothing;
select private.add_row_triggers('sync.app_version_policy', array['minimum_version', 'reason']);
alter table sync.app_version_policy enable row level security;
alter table sync.app_version_policy force row level security;
revoke all on sync.app_version_policy from public, anon, authenticated;

-- The minimum for one app, with when it last changed. Null for an unknown app.
create or replace function api.app_version_policy(p_app text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('app', p.app, 'minimum_version', p.minimum_version, 'updated_at', p.updated_at)
  from sync.app_version_policy as p
  where p.app = p_app;
$$;
revoke execute on function api.app_version_policy(text) from public;
grant execute on function api.app_version_policy(text) to anon, authenticated;

-- Both minimums, for the admin page.
create or replace function api.app_version_policies()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.has_role('platform_admin') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('app', p.app, 'minimum_version', p.minimum_version, 'reason', p.reason,
      'updated_at', p.updated_at) order by p.app)
    from sync.app_version_policy as p), '[]'::jsonb);
end;
$$;
revoke execute on function api.app_version_policies() from public, anon;
grant execute on function api.app_version_policies() to authenticated;

-- A platform admin (second factor) sets the minimum, with a reason. Audited. Lowering it is allowed (a mistake can be
-- undone); the apps check again each time they come to the screen.
create or replace function api.set_app_minimum_version(p_app text, p_minimum_version text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() or not identity.has_role('platform_admin') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_minimum_version is null or p_minimum_version !~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'
    or char_length(coalesce(trim(p_reason), '')) < 5 or char_length(trim(p_reason)) > 300 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  update sync.app_version_policy set minimum_version = p_minimum_version, reason = trim(p_reason) where app = p_app;
  if not found then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  perform private.log_event('grant', 'sync', 'app_version_policy', null,
    p_reason => p_app || ' ' || p_minimum_version || ': ' || trim(p_reason), p_actor_role => 'platform_admin');
end;
$$;
revoke execute on function api.set_app_minimum_version(text, text, text) from public, anon;
grant execute on function api.set_app_minimum_version(text, text, text) to authenticated;
