-- Load test fixtures (tests/load/README.md): load.accounts synthetic CHW accounts (at most 25: the local Auth stack
-- allows 30 sign-ins per 5 minutes per address), each with a catchment and an assignment, and load.phones registered
-- phones spread over them (phone v belongs to account ((v - 1) % accounts) + 1). LOCAL STACK ONLY (the shared local password is public in seed.sql). Ids are md5-derived so the
-- k6 script computes the same ones. Re-runnable.
\set ON_ERROR_STOP on

insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status)
values (md5('load-org')::uuid, 'community_programme', 'Load test programme (synthetic)', 'verified',
        '00000000-0000-4000-8000-000000000051', now(), 'active')
on conflict (id) do nothing;

do $$
declare
  n int := current_setting('load.accounts')::int;
  phones int := current_setting('load.phones')::int;
  i int;
  uid uuid;
begin
  for i in 1..n loop
    uid := md5('load-user-' || i)::uuid;
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated',
      'load.chw.' || i || '@jorapha.test',
      extensions.crypt('JoRapha-Local-Only-2026!', extensions.gen_salt('bf', 4)), now(),
      jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
      jsonb_build_object('full_name', 'Load CHW ' || i, 'synthetic', true),
      now(), now(), '', '', '', ''
    ) on conflict (id) do nothing;
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (uid, uid, uid::text,
            jsonb_build_object('sub', uid::text, 'email', 'load.chw.' || i || '@jorapha.test', 'email_verified', true),
            'email', now(), now(), now())
    on conflict do nothing;
    insert into identity.membership (user_account_id, role, organization_id, granted_by)
    select uid, 'chw', md5('load-org')::uuid, '00000000-0000-4000-8000-000000000051'
    where not exists (select 1 from identity.membership where user_account_id = uid and role = 'chw');
    insert into community.catchment (id, organization_id, name)
    values (md5('load-catchment-' || i)::uuid, md5('load-org')::uuid, 'Load catchment ' || i)
    on conflict (id) do nothing;
    insert into community.chw_assignment (user_account_id, catchment_id, valid_from)
    select uid, md5('load-catchment-' || i)::uuid, now()
    where not exists (select 1 from community.chw_assignment where user_account_id = uid);
  end loop;
  for i in 1..phones loop
    insert into identity.device_registration (id, user_account_id, app, platform)
    values (md5('load-device-' || i)::uuid, md5('load-user-' || (((i - 1) % n) + 1))::uuid, 'chw', 'android')
    on conflict (id) do nothing;
  end loop;
end
$$;
