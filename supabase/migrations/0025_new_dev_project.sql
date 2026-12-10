-- 0025_new_dev_project: the dev project moved to a new Supabase project (okniddsbpzjflpdgtyax) on 2026-12-10.
-- Only that project may become a test environment through api.bootstrap_test_environment (0024). The old dev project
-- (rdozfdblandlqixixczr) is no longer listed, and staging and production never are.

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
  return split_part(v_host, '.', 1) = any (array['okniddsbpzjflpdgtyax']);
end;
$$;
revoke execute on function private.called_through_test_project() from public, anon, authenticated;
