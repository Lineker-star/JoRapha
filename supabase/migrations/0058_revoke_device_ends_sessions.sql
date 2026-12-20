-- Threat model D2 (docs/security/threat-model.md): revoking a device did not end the account's sign-in, so a stolen
-- phone kept its refresh token, could register a fresh device id and sync again, or read through the API.
--
-- 1. A revocation ends every Auth session of the device's owner (all their devices; refresh tokens go with the
--    sessions). The owner signs in again on the devices they still use.
-- 2. An access token whose session has ended cannot register a device or set a revocation check (it stays valid for
--    its remaining minutes only for what the database already allowed it).
-- 3. Remote wipe without a session: at registration each app keeps a random secret on the phone and sends only its
--    SHA-256 hash (set_device_check). A phone that was signed out asks device_status with its device id and the secret;
--    "revoked" makes it erase its local data (CHW database, patient's kept requests). Without the secret the answer is
--    always "unknown", so the endpoint tells a visitor nothing.

alter table identity.device_registration
  add column if not exists check_hash text check (check_hash ~ '^[0-9a-f]{64}$');
comment on column identity.device_registration.check_hash is
  'SHA-256 (hex) of a random secret kept on the phone; lets a signed-out phone learn that it was revoked (0058).';
-- The append-only guard (0014) lists the columns that may change: check_hash joins them. It is set once, by
-- api.set_device_check only (no update grant on the table); the device's identity columns stay immutable.
select private.add_row_triggers('identity.device_registration',
  array['trust_status', 'revoked_at', 'revoked_by', 'revocation_reason', 'last_sync_at', 'app_version', 'check_hash']);

-- The token's session still exists (a token without a session id, as in service calls, counts as alive).
create or replace function private.session_alive()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Compared as uuid so the lookup uses the primary key; a claim that is not a uuid counts as no live session.
  select case
    when (auth.jwt() ->> 'session_id') is null then true
    when (auth.jwt() ->> 'session_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then false
    else exists (select 1 from auth.sessions as s where s.id = (auth.jwt() ->> 'session_id')::uuid)
  end;
$$;
revoke execute on function private.session_alive() from public, anon, authenticated;

-- Same as 0014, plus: refused when the token's session has ended.
create or replace function api.register_device(
  p_device_id uuid,
  p_app text,
  p_platform text,
  p_app_version text default null,
  p_client_created_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if auth.uid() is null or not private.caller_active() or not private.session_alive() then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_device_id is null then
    raise exception 'device id is required' using errcode = '22023';
  end if;

  select d.user_account_id into v_owner from identity.device_registration as d where d.id = p_device_id;
  if found then
    if v_owner <> auth.uid() then
      perform private.log_event('denied', 'identity', 'device_registration', p_device_id,
        p_outcome => 'denied', p_reason => 'device id collision');
      raise exception 'device id belongs to another account' using errcode = '42501';
    end if;
    return p_device_id;
  end if;
  if (select count(*) from identity.device_registration as d
       where d.user_account_id = auth.uid() and d.trust_status = 'active') >= 10 then
    raise exception 'too many active devices; revoke one first' using errcode = '22023';
  end if;

  insert into identity.device_registration (id, user_account_id, app, platform, app_version, client_created_at)
  values (p_device_id, auth.uid(), p_app, p_platform, p_app_version, p_client_created_at);

  perform private.log_event('create', 'identity', 'device_registration', p_device_id, p_device_id => p_device_id);
  return p_device_id;
end;
$$;

-- The owner's active device records the hash of its secret, once (the same hash again is accepted: a retry).
create or replace function api.set_device_check(p_device_id uuid, p_check_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_status text;
  v_hash text;
begin
  if auth.uid() is null or not private.caller_active() or not private.session_alive() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_check_hash is null or p_check_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  select d.user_account_id, d.trust_status, d.check_hash into v_owner, v_status, v_hash
    from identity.device_registration as d where d.id = p_device_id for update;
  if not found or v_owner <> auth.uid() or v_status <> 'active' then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_hash is null then
    update identity.device_registration set check_hash = p_check_hash where id = p_device_id;
  elsif v_hash <> p_check_hash then
    raise exception 'CHECK_ALREADY_SET' using errcode = '22023';
  end if;
end;
$$;
revoke execute on function api.set_device_check(uuid, text) from public, anon;
grant execute on function api.set_device_check(uuid, text) to authenticated;

-- Callable without a session (deliberately granted to anon: a revoked phone has no session left). Answers 'revoked' or
-- 'active' only to the holder of the device's secret; anything else, including a wrong secret, gives 'unknown'.
-- The secret is 256 random bits, so guessing is not a concern; nothing personal is returned.
create or replace function api.device_status(p_device_id uuid, p_check_secret text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case when d.trust_status = 'revoked' then 'revoked' else 'active' end
      from identity.device_registration as d
     where d.id = p_device_id
       and d.check_hash is not null
       and char_length(p_check_secret) between 32 and 200
       and d.check_hash = encode(extensions.digest(p_check_secret, 'sha256'), 'hex')), 'unknown');
$$;
revoke execute on function api.device_status(uuid, text) from public;
grant execute on function api.device_status(uuid, text) to anon, authenticated;

-- Same as 0014, plus: every sign-in of the owner ends (also for a device revoked earlier, so revoking it again closes
-- sessions left open before 0058). The audit reason says so.
create or replace function api.revoke_device(p_device_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_is_admin boolean := identity.aal2() and identity.has_role('platform_admin');
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_reason is null or char_length(trim(p_reason)) < 3 then
    raise exception 'a reason is required' using errcode = '22023';
  end if;

  select d.user_account_id into v_owner from identity.device_registration as d where d.id = p_device_id for update;
  if not found or (v_owner <> auth.uid() and not v_is_admin) then
    raise exception 'not allowed to revoke this device' using errcode = '42501';
  end if;

  update identity.device_registration
     set trust_status = 'revoked', revoked_at = now(), revoked_by = auth.uid(), revocation_reason = p_reason
   where id = p_device_id and trust_status = 'active';

  -- Every sign-in of the owner ends (refresh tokens are deleted with their session).
  delete from auth.sessions as s where s.user_id = v_owner;

  perform private.log_event('revoke', 'identity', 'device_registration', p_device_id,
    p_reason => left(p_reason, 400) || ' (all sign-ins of the owner ended)',
    p_actor_role => case when v_is_admin then 'platform_admin' end);
end;
$$;
revoke execute on function api.revoke_device(uuid, text) from public, anon;
grant execute on function api.revoke_device(uuid, text) to authenticated;
