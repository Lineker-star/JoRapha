-- pgTAP: catalogue check for threat model A2 (IDOR in a SECURITY DEFINER RPC). Every api.* function that runs as
-- its owner must check its caller inside the body: auth.uid(), auth.jwt(), a private.* helper (caller_active,
-- has_care_relationship, is_caregiver_of, can_read_clinical…) or identity.has_role. The few that are public or
-- secret-gated by design are listed below with the reason, and who may run them is pinned. A new definer function
-- without a caller check fails here until it adds one or is added to this list with a reason in review.
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

-- Exceptions: name, then why no caller check is needed.
create temporary table definer_exception (name text primary key, reason text not null) on commit drop;
insert into definer_exception values
  ('record_document_view', 'service_role only: the credential-documents function records a reviewer''s view'),
  ('verify_prescription', 'public by design: a pharmacy checks a printed code; nothing identifies the patient'),
  ('app_version_policy', 'public reference data: the minimum app version'),
  ('device_status', 'gated by the device''s own check secret, compared by hash');

create temporary view api_definer as
select p.oid, p.proname as name, pg_get_function_identity_arguments(p.oid) as args, p.prosrc as body
from pg_proc as p
join pg_namespace as n on n.oid = p.pronamespace
where n.nspname = 'api' and p.prosecdef;

select cmp_ok((select count(*)::int from api_definer), '>', 100, 'the catalogue sees the api definer functions');

select is(
  (select coalesce(array_agg(d.name || '(' || d.args || ')' order by d.name), '{}')
     from api_definer as d
    where d.body !~* '(auth\.uid\s*\(\)|auth\.jwt\s*\(\)|private\.|identity\.has_role)'
      and d.name not in (select name from definer_exception)),
  '{}'::text[],
  'every api definer function checks its caller, or is a listed exception'
);

select is(
  (select coalesce(array_agg(e.name order by e.name), '{}')
     from definer_exception as e
    where not exists (select 1 from api_definer as d where d.name = e.name)),
  '{}'::text[],
  'every listed exception still exists (remove it from the list when the function goes)'
);

-- Each exception keeps exactly the audience its reason states.
select ok(
  not has_function_privilege('anon', 'api.record_document_view(uuid, uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'api.record_document_view(uuid, uuid, text)', 'execute'),
  'record_document_view: visitors and signed-in users cannot run it'
);
select ok(
  has_function_privilege('service_role', 'api.record_document_view(uuid, uuid, text)', 'execute'),
  'record_document_view: the service role can'
);
select ok(
  has_function_privilege('anon', 'api.verify_prescription(text)', 'execute'),
  'verify_prescription: public, as intended'
);
select ok(
  has_function_privilege('anon', 'api.app_version_policy(text)', 'execute'),
  'app_version_policy: public, as intended'
);
select ok(
  has_function_privilege('anon', 'api.device_status(uuid, text)', 'execute'),
  'device_status: callable before sign-in, as intended'
);

-- Every definer function in api pins its search_path (no injection through a caller's path).
select is(
  (select coalesce(array_agg(d.name::text order by d.name), '{}')
     from api_definer as d
     join pg_proc as p on p.oid = d.oid
    where not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) as c where c like 'search_path=%')),
  '{}'::text[],
  'every api definer function sets search_path'
);

select * from finish();
rollback;
