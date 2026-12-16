-- 0052: the server forgets a phone's push token.
--
-- 0039 could register a token but never end it: after "Turn off notifications" or a sign-out only the phone cancelled
-- it, and without a connection not even that. The app now calls this before the session ends (security review of #94,
-- 2026-12-16). Required before the push channel is ever switched on.
--   - Only the caller's own tokens. For somebody else's device, or an unknown one, nothing happens and nothing is said.
--   - Also for a suspended account: stopping notices is always allowed.
--   - Safe to repeat: a retry after a lost answer changes nothing.
create or replace function api.revoke_push_token(p_device_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  update notification.push_token set status = 'revoked'
  where device_id = p_device_id and user_account_id = auth.uid() and status = 'active';
end;
$$;
revoke execute on function api.revoke_push_token(uuid) from public, anon;
grant execute on function api.revoke_push_token(uuid) to authenticated;
