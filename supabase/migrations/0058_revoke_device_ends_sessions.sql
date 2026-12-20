-- Threat model D2 (docs/security/threat-model.md): revoking a device did not end the account's sign-in, so a stolen
-- phone kept its refresh token, could register a fresh device id and sync again, or read through the API.
-- Now a revocation also ends every Auth session of the device's owner (all their devices; refresh tokens go with the
-- sessions). Access tokens already issued expire within 15 minutes (config.toml jwt_expiry). On the phone:
--   - CHW app: the rejected refresh signs it out; unsent records stay in the encrypted database (never shown without
--     signing in again), and the revocation answer still purges them once a session reaches sync-ingest.
--   - Patient app: the sign-out erases the record copy, kept requests and recordings.
-- The web action that calls this signs the caller out at once and says why. Same signature as 0014.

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

  if found then
    -- Every sign-in of the owner ends (refresh tokens are deleted with their session).
    delete from auth.sessions as s where s.user_id = v_owner;
  end if;

  perform private.log_event('revoke', 'identity', 'device_registration', p_device_id,
    p_reason => p_reason, p_actor_role => case when v_is_admin then 'platform_admin' end);
end;
$$;
revoke execute on function api.revoke_device(uuid, text) from public, anon;
grant execute on function api.revoke_device(uuid, text) to authenticated;
