-- 0034 — Community health: governed visit forms, activity types, CHW visits and supervisor review (playbook
-- Step 4.3, PRD-ID-009, OFF-010).
--
--   1. content.form_definition: versioned visit forms. The definition decides which fields exist (a CHW cannot
--      diagnose or prescribe: there is no free diagnosis or medicine field). A form is usable only once clinical
--      governance approved it (approval reference recorded); a change is a new version. Danger signs are part of the
--      definition ("danger" rule per field) and are computed by the SERVER from the answers, never trusted from a
--      phone. Starter forms below are DRAFT, FOR CLINICAL GOVERNANCE.
--   2. community.activity_type (approved, each with its form) and community.chw_activity: what a supervisor allows
--      each CHW to do in a catchment.
--   3. community.visit: append-only; only the supervisor's review can change (approved / follow_up + note).
--      Written from the CHW app through api.sync_batch (entity "visit", action "insert").
--   4. Supervisor functions (chw_supervisor of the catchment's organization, two-step sign-in): overview with sync
--      health per CHW, assign activities, review queue (danger signs first), review a visit. Every read is audited.
--   5. api.chw_reference: what the CHW app keeps (encrypted) for offline work — approved forms, the CHW's activities,
--      the facility phone with its last update (escalation screen, docs/clinical/escalation.md) and the review state
--      of recent own visits. Fetched online and audited; the PowerSync publication of the Step 1.4 spike is NOT
--      widened (its role has BYPASSRLS and REPLICATION: health data stays out of it, migration 0017).

-- ── 1. Form definitions ─────────────────────────────────────────────────────────────────────────
/*
 * A definition must be well formed so that its danger rules can fire: unique snake_case keys, known types, labels in
 * FR and EN, choices for a choice field, min <= max, and danger rules that fit the type (equals true/false for a
 * boolean, equals one of the choices for a choice, lte/gte for a number). Returns null when valid.
 */
create or replace function private.form_definition_problem(p_fields jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_field jsonb;
  v_type text;
  v_danger jsonb;
begin
  if jsonb_typeof(p_fields) is distinct from 'array' or jsonb_array_length(p_fields) = 0 then
    return 'no fields';
  end if;
  if (select count(distinct f ->> 'key') from jsonb_array_elements(p_fields) as f) <> jsonb_array_length(p_fields) then
    return 'duplicate keys';
  end if;
  for v_field in select * from jsonb_array_elements(p_fields)
  loop
    v_type := v_field ->> 'type';
    v_danger := v_field -> 'danger';
    if coalesce(v_field ->> 'key', '') !~ '^[a-z][a-z0-9_]{1,40}$' then return 'bad key'; end if;
    if v_type is null or v_type not in ('number', 'boolean', 'choice', 'text') then return 'bad type'; end if;
    if coalesce(char_length(v_field ->> 'label_fr'), 0) < 2 or coalesce(char_length(v_field ->> 'label_en'), 0) < 2 then
      return 'labels required';
    end if;
    if v_type = 'choice' and (jsonb_typeof(v_field -> 'choices') is distinct from 'array'
       or jsonb_array_length(v_field -> 'choices') = 0) then
      return 'choices required';
    end if;
    if v_type = 'number' and v_field ? 'min' and v_field ? 'max'
       and (v_field ->> 'min')::numeric > (v_field ->> 'max')::numeric then
      return 'min above max';
    end if;
    if v_danger is not null then
      if jsonb_typeof(v_danger) <> 'object' or (select count(*) from jsonb_object_keys(v_danger)) <> 1 then
        return 'one danger rule per field';
      end if;
      if v_type = 'boolean' and jsonb_typeof(v_danger -> 'equals') is distinct from 'boolean' then
        return 'danger rule does not fit a boolean';
      elsif v_type = 'choice' and not exists (select 1 from jsonb_array_elements(v_field -> 'choices') as c
            where c -> 'value' = v_danger -> 'equals') then
        return 'danger value is not a choice';
      elsif v_type = 'number' and not (jsonb_typeof(v_danger -> 'lte') = 'number' or jsonb_typeof(v_danger -> 'gte') = 'number') then
        return 'danger rule does not fit a number';
      elsif v_type = 'text' then
        return 'text fields cannot be danger signs';
      end if;
    end if;
  end loop;
  return null;
end;
$$;
revoke execute on function private.form_definition_problem(jsonb) from public, anon, authenticated;

create table if not exists content.form_definition (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[a-z][a-z0-9_]{2,40}$'),
  version integer not null check (version > 0),
  title_fr text not null check (char_length(title_fr) between 2 and 150),
  title_en text not null check (char_length(title_en) between 2 and 150),
  -- [{ key, type: number|boolean|choice|text, label_fr, label_en, required?, min?, max?, unit?,
  --    choices?: [{ value, label_fr, label_en }], danger?: { equals?, lte?, gte? } }]
  fields jsonb not null check (jsonb_typeof(fields) = 'array' and jsonb_array_length(fields) between 1 and 60
    and private.form_definition_problem(fields) is null),
  education_fr text check (char_length(education_fr) <= 4000),
  education_en text check (char_length(education_en) <= 4000),
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  approval_reference text check (char_length(approval_reference) <= 300),
  approved_by uuid references identity.user_account (id),
  approved_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint form_definition_version unique (code, version),
  constraint form_definition_approval check (
    status = 'draft' or (approval_reference is not null and approved_by is not null and approved_on is not null))
);
comment on table content.form_definition is
  'Versioned CHW visit forms. Usable only when approved by clinical governance; fields never change (new version).';
select private.add_row_triggers('content.form_definition', array['status', 'approval_reference', 'approved_by',
  'approved_on']);
alter table content.form_definition enable row level security;
alter table content.form_definition force row level security;
revoke all on content.form_definition from public, anon, authenticated;
grant select on content.form_definition to authenticated, service_role;
drop policy if exists form_definition_select on content.form_definition;
-- Reference content without personal data: approved forms for everyone signed in; drafts for platform admins.
create policy form_definition_select on content.form_definition for select to authenticated
  using (status = 'approved' or (identity.has_role('platform_admin') and identity.aal2()));

/*
 * Checks answers against a definition: only defined keys, required ones present, types and ranges respected, choices
 * from the list, text at most 500 characters. Returns null when valid, else ANSWERS_INVALID.
 */
create or replace function private.form_answers_problem(p_fields jsonb, p_answers jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_field jsonb;
  v_value jsonb;
  v_keys text[];
begin
  if jsonb_typeof(p_answers) is distinct from 'object' then
    return 'ANSWERS_INVALID';
  end if;
  select array_agg(f ->> 'key') into v_keys from jsonb_array_elements(p_fields) as f;
  if exists (select 1 from jsonb_object_keys(p_answers) as k where not k = any (v_keys)) then
    return 'ANSWERS_INVALID';
  end if;
  for v_field in select * from jsonb_array_elements(p_fields)
  loop
    v_value := p_answers -> (v_field ->> 'key');
    if v_value is null or jsonb_typeof(v_value) = 'null' then
      if coalesce((v_field ->> 'required')::boolean, false) then
        return 'ANSWERS_INVALID';
      end if;
      continue;
    end if;
    case v_field ->> 'type'
      when 'boolean' then
        if jsonb_typeof(v_value) <> 'boolean' then return 'ANSWERS_INVALID'; end if;
      when 'number' then
        if jsonb_typeof(v_value) <> 'number'
           or (v_field ? 'min' and (v_value #>> '{}')::numeric < (v_field ->> 'min')::numeric)
           or (v_field ? 'max' and (v_value #>> '{}')::numeric > (v_field ->> 'max')::numeric) then
          return 'ANSWERS_INVALID';
        end if;
      when 'choice' then
        if jsonb_typeof(v_value) <> 'string' or not exists (
          select 1 from jsonb_array_elements(v_field -> 'choices') as c where c ->> 'value' = v_value #>> '{}') then
          return 'ANSWERS_INVALID';
        end if;
      when 'text' then
        if jsonb_typeof(v_value) <> 'string' or char_length(v_value #>> '{}') > 500 then
          return 'ANSWERS_INVALID';
        end if;
      else
        return 'ANSWERS_INVALID';
    end case;
  end loop;
  return null;
end;
$$;
revoke execute on function private.form_answers_problem(jsonb, jsonb) from public, anon, authenticated;

-- The danger signs present in valid answers, from the definition's rules (computed on the server).
create or replace function private.form_danger_signs(p_fields jsonb, p_answers jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(f ->> 'key' order by f ->> 'key'), '{}')
  from jsonb_array_elements(p_fields) as f
  where f ? 'danger' and p_answers ? (f ->> 'key') and jsonb_typeof(p_answers -> (f ->> 'key')) <> 'null'
    and (
      (f -> 'danger' ? 'equals' and p_answers -> (f ->> 'key') = f -> 'danger' -> 'equals')
      or (f -> 'danger' ? 'lte' and jsonb_typeof(p_answers -> (f ->> 'key')) = 'number'
          and (p_answers ->> (f ->> 'key'))::numeric <= (f -> 'danger' ->> 'lte')::numeric)
      or (f -> 'danger' ? 'gte' and jsonb_typeof(p_answers -> (f ->> 'key')) = 'number'
          and (p_answers ->> (f ->> 'key'))::numeric >= (f -> 'danger' ->> 'gte')::numeric));
$$;
revoke execute on function private.form_danger_signs(jsonb, jsonb) from public, anon, authenticated;

-- ── 2. Activity types and what each CHW may do ──────────────────────────────────────────────────
create table if not exists community.activity_type (
  id uuid not null unique default gen_random_uuid(), -- the shared row triggers key rows by id
  code text primary key check (code ~ '^[a-z][a-z0-9_]{2,40}$'),
  label_fr text not null check (char_length(label_fr) between 2 and 150),
  label_en text not null check (char_length(label_en) between 2 and 150),
  form_code text not null,
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  approval_reference text check (char_length(approval_reference) <= 300),
  approved_by uuid references identity.user_account (id),
  approved_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint activity_type_approval check (
    status = 'draft' or (approval_reference is not null and approved_by is not null and approved_on is not null))
);
comment on table community.activity_type is
  'Approved CHW activities, each with its form. Reference data without personal data: readable once approved.';
select private.add_row_triggers('community.activity_type', array['status', 'approval_reference', 'approved_by',
  'approved_on', 'label_fr', 'label_en']);
alter table community.activity_type enable row level security;
alter table community.activity_type force row level security;
revoke all on community.activity_type from public, anon, authenticated;
grant select on community.activity_type to authenticated, service_role;
drop policy if exists activity_type_select on community.activity_type;
create policy activity_type_select on community.activity_type for select to authenticated
  using (status = 'approved' or (identity.has_role('platform_admin') and identity.aal2()));

-- The organization of an assignment, kept on the row so offline downloads can reach the facility phone.
alter table community.chw_assignment add column if not exists organization_id uuid
  references provider.organization (id);
-- Existing rows get it once; afterwards it never changes (the immutability guard stays as it was).
alter table community.chw_assignment disable trigger a_stamp_row;
alter table community.chw_assignment disable trigger b_guard_immutable;
update community.chw_assignment as a set organization_id = c.organization_id
from community.catchment as c where c.id = a.catchment_id and a.organization_id is null;
alter table community.chw_assignment enable trigger a_stamp_row;
alter table community.chw_assignment enable trigger b_guard_immutable;
create or replace function private.chw_assignment_organization()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select c.organization_id into new.organization_id from community.catchment as c where c.id = new.catchment_id;
  return new;
end;
$$;
revoke execute on function private.chw_assignment_organization() from public, anon, authenticated;
drop trigger if exists a0_assignment_organization on community.chw_assignment;
create trigger a0_assignment_organization before insert on community.chw_assignment
  for each row execute function private.chw_assignment_organization();

create table if not exists community.chw_activity (
  id uuid primary key default gen_random_uuid(),
  chw_assignment_id uuid not null references community.chw_assignment (id),
  chw_user_id uuid not null references identity.user_account (id),
  catchment_id uuid not null references community.catchment (id),
  activity_code text not null references community.activity_type (code),
  status text not null default 'active' check (status in ('active', 'ended')),
  assigned_by uuid not null references identity.user_account (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
create unique index if not exists chw_activity_one_active
  on community.chw_activity (chw_assignment_id, activity_code) where status = 'active';
select private.add_row_triggers('community.chw_activity', array['status']);
alter table community.chw_activity enable row level security;
alter table community.chw_activity force row level security;
revoke all on community.chw_activity from public, anon, authenticated;
grant select on community.chw_activity to authenticated, service_role;

-- The caller supervises CHWs of this catchment: chw_supervisor of its organization, with two-step sign-in.
create or replace function private.supervises_catchment(p_catchment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Organization-wide supervision (any chw_supervisor of the catchment's active, verified organization).
  select identity.aal2() and private.caller_active() and exists (
    select 1 from community.catchment as c
    join provider.organization as o on o.id = c.organization_id
    where c.id = p_catchment_id and c.status = 'active' and o.status = 'active' and o.verification_status = 'verified'
      and identity.has_role('chw_supervisor', c.organization_id));
$$;
revoke execute on function private.supervises_catchment(uuid) from public, anon;
grant execute on function private.supervises_catchment(uuid) to authenticated;

drop policy if exists chw_activity_select on community.chw_activity;
create policy chw_activity_select on community.chw_activity for select to authenticated
  using ((chw_user_id = auth.uid() and private.covers_catchment(catchment_id))
    or private.supervises_catchment(catchment_id));

-- ── 3. Visits ───────────────────────────────────────────────────────────────────────────────────
create table if not exists community.visit (
  id uuid primary key, -- client-generated (OFF-004)
  household_id uuid not null references community.household (id),
  catchment_id uuid not null references community.catchment (id),
  chw_user_id uuid not null references identity.user_account (id),
  activity_code text not null references community.activity_type (code),
  form_id uuid not null references content.form_definition (id),
  answers jsonb not null,
  danger_signs text[] not null default '{}', -- computed by the server from the form's rules
  referral_requested boolean not null default false,
  referral_facility_id uuid references provider.organization (id),
  visited_at timestamptz, -- device clock, for information only
  origin_device_id uuid references identity.device_registration (id),
  review_status text not null default 'submitted' check (review_status in ('submitted', 'approved', 'follow_up')),
  reviewed_by uuid references identity.user_account (id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint visit_review_recorded check (
    review_status = 'submitted' or (reviewed_by is not null and reviewed_at is not null)),
  constraint visit_not_self_reviewed check (reviewed_by is distinct from chw_user_id)
);
comment on table community.visit is
  'CHW household visits (append-only; only the supervisor review changes). Written through api.sync_batch.';
create index if not exists visit_catchment_idx on community.visit (catchment_id, review_status, created_at);
create index if not exists visit_chw_idx on community.visit (chw_user_id, created_at);
select private.add_row_triggers('community.visit', array['review_status', 'reviewed_by', 'reviewed_at',
  'review_note']);
alter table community.visit enable row level security;
alter table community.visit force row level security;
revoke all on community.visit from public, anon, authenticated;
grant select on community.visit to authenticated, service_role;
drop policy if exists visit_select on community.visit;
-- A CHW reads their own visits only while still assigned to the catchment; supervisors of the organization.
create policy visit_select on community.visit for select to authenticated
  using ((chw_user_id = auth.uid() and private.covers_catchment(catchment_id))
    or private.supervises_catchment(catchment_id));

-- Every review decision, kept (append-only): a later decision never erases an earlier one (RULE-04).
create table if not exists community.visit_review (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references community.visit (id),
  decision text not null check (decision in ('approved', 'follow_up')),
  note text check (char_length(note) <= 1000),
  reviewed_by uuid not null references identity.user_account (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
create index if not exists visit_review_visit_idx on community.visit_review (visit_id, created_at);
select private.add_row_triggers('community.visit_review', '{}');
alter table community.visit_review enable row level security;
alter table community.visit_review force row level security;
revoke all on community.visit_review from public, anon, authenticated;
grant select on community.visit_review to authenticated, service_role;
drop policy if exists visit_review_select on community.visit_review;
create policy visit_review_select on community.visit_review for select to authenticated
  using (exists (select 1 from community.visit as v where v.id = visit_id));

-- ── 4. Sync: visits join the production protocol ────────────────────────────────────────────────
create or replace function private.sync_reason(p_message text, p_default text)
returns text
language sql
immutable
set search_path = ''
as $$
  -- Only codes the apps can explain (sync.remedy.<CODE> in FR and EN); anything else becomes the default code.
  -- Keep in step with packages/i18n/locales/*.json "sync.remedy" (a test checks it).
  select case when p_message = any (array['NOT_IN_CATCHMENT', 'INVALID_PAYLOAD', 'UNSUPPORTED_SCHEMA_VERSION', 'UNSUPPORTED_ENTITY', 'UNSUPPORTED_OP', 'IDEMPOTENCY_MISMATCH', 'WRONG_DEVICE', 'NOT_ALLOWED', 'PHONE_INVALID', 'LANGUAGE_INVALID', 'ID_EXISTS', 'STALE_VERSION', 'CATCHMENT_CHANGE', 'IDENTITY_REVIEW', 'CORRECTION_PENDING', 'NOT_ACCEPTED', 'SLOT_TAKEN', 'SLOT_UNAVAILABLE', 'TOO_LATE', 'TOO_MANY_REQUESTS', 'PRICE_CHANGED', 'PATIENT_BUSY', 'IDEMPOTENCY_KEY_REUSED', 'REASON_REQUIRED', 'BIRTH_DATE_INVALID', 'NOTHING_TO_CHANGE', 'SEX_INVALID', 'MIXED_PROFILE_CHANGE', 'ACTIVITY_NOT_ASSIGNED', 'FORM_NOT_APPROVED', 'ANSWERS_INVALID']) then p_message else p_default end;
$$;
revoke execute on function private.sync_reason(text, text) from public, anon, authenticated;

/*
 * One visit from the CHW app (called by api.sync_batch inside the operation's savepoint). Returns the state and
 * reason; raises only for malformed values (class 22), which the caller turns into INVALID_PAYLOAD.
 */
create or replace function private.sync_apply_visit(p_device_id uuid, p_payload jsonb, p_client_time timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_household community.household;
  v_form content.form_definition;
  v_activity community.activity_type;
  v_id uuid := (p_payload ->> 'id')::uuid;
  v_problem text;
  v_referral uuid := (p_payload ->> 'referral_facility_id')::uuid;
  v_version integer;
begin
  if p_payload - array['id', 'household_id', 'activity_code', 'form_id', 'answers', 'referral_requested',
       'referral_facility_id', 'visited_at'] <> '{}'::jsonb then
    raise exception 'unknown field' using errcode = '22023';
  end if;
  select * into v_household from community.household as h where h.id = (p_payload ->> 'household_id')::uuid;
  if v_household.id is null or not private.covers_catchment(v_household.catchment_id) then
    return jsonb_build_object('state', 'rejected', 'reason', 'NOT_IN_CATCHMENT');
  end if;
  select t.* into v_activity from community.activity_type as t
  join community.chw_activity as ca on ca.activity_code = t.code
  join community.chw_assignment as a on a.id = ca.chw_assignment_id
  -- An activity ended or retired after the phone downloaded it still accepts visits made before the sync: a visit
  -- with danger signs recorded offline must never be lost (clinical-safety review). It must have been assigned to
  -- this CHW in this catchment, under an assignment that is still active.
  where t.code = p_payload ->> 'activity_code' and t.status in ('approved', 'retired')
    and ca.chw_user_id = auth.uid() and ca.catchment_id = v_household.catchment_id
    and a.status = 'active' and a.user_account_id = auth.uid()
  order by ca.status = 'active' desc
  limit 1;
  if v_activity.code is null then
    return jsonb_build_object('state', 'rejected', 'reason', 'ACTIVITY_NOT_ASSIGNED');
  end if;
  select * into v_form from content.form_definition as f
  where f.id = (p_payload ->> 'form_id')::uuid and f.status in ('approved', 'retired') and f.code = v_activity.form_code;
  if v_form.id is null then
    return jsonb_build_object('state', 'rejected', 'reason', 'FORM_NOT_APPROVED');
  end if;
  v_problem := private.form_answers_problem(v_form.fields, p_payload -> 'answers');
  if v_problem is not null then
    return jsonb_build_object('state', 'rejected', 'reason', v_problem);
  end if;
  if v_referral is not null and not exists (select 1 from provider.organization as o
      where o.id = v_referral and o.status = 'active' and o.verification_status = 'verified') then
    return jsonb_build_object('state', 'rejected', 'reason', 'INVALID_PAYLOAD');
  end if;
  if exists (select 1 from community.visit as v where v.id = v_id) then
    return jsonb_build_object('state', 'rejected', 'reason', 'ID_EXISTS');
  end if;
  insert into community.visit (id, household_id, catchment_id, chw_user_id, activity_code, form_id, answers,
    danger_signs, referral_requested, referral_facility_id, visited_at, origin_device_id, client_created_at)
  values (v_id, v_household.id, v_household.catchment_id, auth.uid(), v_activity.code, v_form.id,
    p_payload -> 'answers', private.form_danger_signs(v_form.fields, p_payload -> 'answers'),
    coalesce((p_payload ->> 'referral_requested')::boolean, false), v_referral,
    (p_payload ->> 'visited_at')::timestamptz, p_device_id, p_client_time)
  returning row_version into v_version;
  return jsonb_build_object('state', 'applied', 'row_version', v_version);
end;
$$;
revoke execute on function private.sync_apply_visit(uuid, jsonb, timestamptz) from public, anon, authenticated;

-- ── Sync batch with visits (from 0033, unchanged except the visit entity) ───────────────────────
create or replace function api.sync_batch(p_device_id uuid, p_ops jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op jsonb;
  v_payload jsonb;
  v_results jsonb := '[]'::jsonb;
  v_trust text;
  v_op_id uuid;
  v_key text;
  v_entity text;
  v_action text;
  v_entity_id uuid;
  v_schema integer;
  v_base integer;
  v_seq bigint;
  v_client_time timestamptz;
  v_hash text;
  v_existing sync.operation%rowtype;
  v_state text;
  v_reason text;
  v_version integer;
  v_server_version integer;
  v_fields text[];
  v_table text;
  v_op_kind text;
  v_patient uuid;
  v_review uuid;
  v_answer jsonb;
  v_household community.household%rowtype;
  v_catchment uuid;
  v_lat float8;
  v_lng float8;
  v_has_position boolean;
  v_identity text[];
  v_contact text[];
  v_audit_patient uuid;  -- set only once the caller's authority over an existing patient is established
  v_store_id uuid;
  v_store_key text;
  v_parsed boolean;
  v_device_app text;
  v_previous jsonb;
  v_stale text[];
  v_constraint text;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select d.trust_status, d.app into v_trust, v_device_app
  from identity.device_registration as d
  where d.id = p_device_id and d.user_account_id = auth.uid();
  if not found then
    raise exception 'DEVICE_UNKNOWN' using errcode = '42501';
  elsif v_trust <> 'active' then
    raise exception 'DEVICE_REVOKED' using errcode = '42501';
  end if;
  if jsonb_typeof(p_ops) is distinct from 'array' or jsonb_array_length(p_ops) = 0
     or jsonb_array_length(p_ops) > 100 or octet_length(p_ops::text) > 4194304 then
    -- The Edge Function enforces 1 MB on the wire; this looser bound only stops direct calls that bypass it.
    raise exception 'BATCH_TOO_LARGE' using errcode = '22023';
  end if;

  -- One batch per device at a time (same lock as the spike endpoint): a retry waits, then replays.
  perform pg_advisory_xact_lock(hashtextextended('sync_household_batch:' || p_device_id::text, 0));

  for v_op in select * from jsonb_array_elements(p_ops)
  loop
    v_state := null; v_reason := null; v_version := null; v_server_version := null; v_fields := null;
    v_review := null; v_patient := null; v_answer := null; v_household := null; v_audit_patient := null;
    v_parsed := false; v_seq := null; v_previous := null; v_stale := null; v_constraint := null;
    v_op_id := null; v_entity_id := null; v_key := null; v_schema := null; v_base := null; v_client_time := null;
    v_entity := v_op ->> 'entity';
    v_action := v_op ->> 'action';
    v_payload := case when jsonb_typeof(v_op -> 'payload') = 'object' then v_op -> 'payload' else '{}'::jsonb end;
    -- The fingerprint covers what is changed, not the envelope (a re-registered device id is still the same change).
    v_hash := encode(sha256(convert_to(jsonb_build_object('entity', v_op -> 'entity', 'action', v_op -> 'action',
      'payload', v_op -> 'payload', 'base_row_version', v_op -> 'base_row_version')::text, 'UTF8')), 'hex');
    v_table := case v_entity when 'household' then 'community.household' when 'patient_profile' then 'patient.patient'
      when 'appointment_request' then 'scheduling.appointment' when 'visit' then 'community.visit' else 'unknown' end;
    v_op_kind := case v_action when 'insert' then 'insert' when 'field_update' then 'field_update' else 'request' end;

    -- Parse: a malformed operation is rejected on its own.
    begin
      v_op_id := (v_op ->> 'op_id')::uuid;
      v_key := v_op ->> 'idempotency_key';
      v_schema := (v_op ->> 'schema_version')::integer;
      v_seq := coalesce((v_op ->> 'local_seq')::bigint, 0);
      v_client_time := (v_op ->> 'client_created_at')::timestamptz;
      v_base := (v_op ->> 'base_row_version')::integer;
      v_entity_id := coalesce((v_payload ->> 'id')::uuid, (v_payload ->> 'patient_id')::uuid);
      if v_op_id is null or v_key is null or char_length(v_key) not between 8 and 200 or v_entity_id is null then
        raise exception 'missing identifiers' using errcode = '22023';
      end if;
      -- Values the operation log would refuse must be refused here, never abort the batch.
      if v_schema is null or v_schema <= 0 or v_seq < 0 or (v_base is not null and v_base <= 0) then
        raise exception 'out of range' using errcode = '22023';
      end if;
      v_parsed := true;
    exception when data_exception then
      v_state := 'rejected'; v_reason := 'INVALID_PAYLOAD';
    end;

    if v_state is null then
      -- The same operation id sent by two devices at once waits for the first.
      perform pg_advisory_xact_lock(hashtextextended('sync_op:' || v_op_id::text, 0));
      -- Idempotency, scoped to this caller: same key or id with the same payload → the stored answer.
      select * into v_existing from sync.operation as o
      where o.user_account_id = auth.uid()
        and ((o.device_id = p_device_id and o.idempotency_key = v_key) or o.id = v_op_id)
      limit 1;
      if found then
        -- Same op id and payload fingerprint → the stored answer. An operation first stored by the v1 endpoint
        -- (Step 1.4: its fingerprint covered the whole envelope, its result has no server_version) and resent
        -- under v2 by the same device with the same key is the same operation, not a mismatch.
        if v_existing.id = v_op_id and (v_existing.payload_sha256 = v_hash
           or (not (v_existing.result ? 'server_version') and v_existing.device_id = p_device_id
               and v_existing.idempotency_key = v_key and v_existing.entity_table = v_table)) then
          v_results := v_results || jsonb_build_object(
            'op_id', v_existing.id, 'status', 'duplicate',
            'first_status', case v_existing.state when 'applied' then 'accepted' else v_existing.state end,
            'reason_code', v_existing.reason_code,
            'remedy', case when v_existing.reason_code is not null then 'sync.remedy.' || v_existing.reason_code end,
            'entity_id', v_existing.entity_id, 'row_version', v_existing.result -> 'row_version',
            'server_version', v_existing.result -> 'server_version', 'review_id', v_existing.result -> 'review_id',
            'received_at', v_existing.received_at);
        else
          -- A different change under a used key: refused, and the first answer is given so the phone does not
          -- mistake an applied record for a lost one.
          v_results := v_results || jsonb_build_object('op_id', v_op_id, 'status', 'rejected',
            'reason_code', 'IDEMPOTENCY_MISMATCH', 'remedy', 'sync.remedy.IDEMPOTENCY_MISMATCH',
            'first_status', case v_existing.state when 'applied' then 'accepted' else v_existing.state end);
        end if;
        continue;
      end if;
      if exists (select 1 from sync.operation as o where o.id = v_op_id) then
        v_results := v_results || jsonb_build_object('op_id', v_op_id, 'status', 'rejected',
          'reason_code', 'IDEMPOTENCY_MISMATCH', 'remedy', 'sync.remedy.IDEMPOTENCY_MISMATCH');
        continue;
      end if;
    end if;

    if v_state is null then
      -- Apply in its own savepoint: any refusal undoes only this operation.
      begin
        if v_schema is distinct from 1 then
          v_state := 'rejected'; v_reason := 'UNSUPPORTED_SCHEMA_VERSION';

        -- Households come from the CHW app; profiles and booking requests from the patient app.
        elsif (v_entity in ('household', 'visit') and v_device_app <> 'chw')
           or (v_entity in ('patient_profile', 'appointment_request') and v_device_app <> 'patient') then
          v_state := 'rejected'; v_reason := 'NOT_ALLOWED';

        -- ── household ────────────────────────────────────────────────────────────────────────
        elsif v_entity = 'household' and v_action in ('insert', 'field_update') then
          if v_payload - array['id', 'catchment_id', 'name_or_head', 'village', 'lat', 'lng', 'member_count']
             <> '{}'::jsonb then
            raise exception 'unknown field' using errcode = '22023';
          end if;
          v_catchment := (v_payload ->> 'catchment_id')::uuid;
          v_has_position := jsonb_typeof(v_payload -> 'lat') = 'number' and jsonb_typeof(v_payload -> 'lng') = 'number';
          if v_has_position then
            v_lat := (v_payload ->> 'lat')::float8;
            v_lng := (v_payload ->> 'lng')::float8;
            if v_lat not between -90 and 90 or v_lng not between -180 and 180 then
              raise exception 'position out of range' using errcode = '22003';
            end if;
          end if;
          if v_action = 'insert' then
            if v_catchment is null or not private.covers_catchment(v_catchment) then
              v_state := 'rejected'; v_reason := 'NOT_IN_CATCHMENT';
            elsif exists (select 1 from community.household as h where h.id = v_entity_id) then
              v_state := 'rejected'; v_reason := 'ID_EXISTS';
            else
              insert into community.household (id, catchment_id, name_or_head, village, position, member_count,
                origin_device_id, client_created_at)
              values (v_entity_id, v_catchment, v_payload ->> 'name_or_head', v_payload ->> 'village',
                case when v_has_position
                  then extensions.st_setsrid(extensions.st_makepoint(v_lng, v_lat), 4326)::extensions.geography end,
                (v_payload ->> 'member_count')::integer, p_device_id, v_client_time)
              returning row_version into v_version;
              v_state := 'applied';
            end if;
          else
            select * into v_household from community.household as h where h.id = v_entity_id for update;
            if not found or not private.covers_catchment(v_household.catchment_id) then
              v_state := 'rejected'; v_reason := 'NOT_IN_CATCHMENT'; -- same answer: no probing of other catchments
            elsif v_payload ? 'catchment_id' and v_catchment is distinct from v_household.catchment_id then
              v_state := 'conflict'; v_reason := 'CATCHMENT_CHANGE'; v_fields := array['catchment_id'];
              v_server_version := v_household.row_version;
            elsif v_base is distinct from v_household.row_version then
              v_state := 'conflict'; v_reason := 'STALE_VERSION'; v_server_version := v_household.row_version;
              select array_agg(k) into v_fields from jsonb_object_keys(v_payload - 'id') as k;
            else
              update community.household set
                name_or_head = case when v_payload ? 'name_or_head' then v_payload ->> 'name_or_head' else name_or_head end,
                village = case when v_payload ? 'village' then v_payload ->> 'village' else village end,
                member_count = case when v_payload ? 'member_count' then (v_payload ->> 'member_count')::integer
                  else member_count end,
                position = case when v_has_position
                  then extensions.st_setsrid(extensions.st_makepoint(v_lng, v_lat), 4326)::extensions.geography
                  else position end
              where id = v_entity_id
              returning row_version into v_version;
              v_state := 'applied';
            end if;
          end if;

        -- ── patient_profile: field-level merge; identity-critical fields go to review ─────────
        elsif v_entity = 'patient_profile' and v_action = 'field_update' then
          v_patient := v_entity_id;
          if v_payload - array['patient_id', 'phone', 'preferred_language', 'village_or_quarter', 'district',
               'region', 'family_name', 'given_names', 'birth_date', 'birth_date_precision', 'sex', 'reason',
               'previous'] <> '{}'::jsonb then
            raise exception 'unknown field' using errcode = '22023';
          end if;
          if not private.may_manage_profile(v_patient) then
            v_state := 'rejected'; v_reason := 'NOT_ALLOWED';
          else
            v_audit_patient := v_patient;
            select array_agg(k) into v_contact from jsonb_object_keys(v_payload) as k
              where k in ('phone', 'preferred_language', 'village_or_quarter', 'district', 'region');
            select array_agg(k) into v_identity from jsonb_object_keys(v_payload) as k
              where k in ('family_name', 'given_names', 'birth_date', 'birth_date_precision', 'sex');
            v_previous := case when jsonb_typeof(v_payload -> 'previous') = 'object' then v_payload -> 'previous' end;
            if v_contact is null and v_identity is null then
              raise exception 'nothing to change' using errcode = '22023';
            end if;
            if v_contact is not null and v_identity is not null then
              -- One answer per operation: the app sends identity changes on their own (packages/sync).
              v_state := 'rejected'; v_reason := 'MIXED_PROFILE_CHANGE';
            elsif v_payload ? 'phone' and v_payload ->> 'phone' is not null
               and v_payload ->> 'phone' !~ '^\+237[26][0-9]{8}$' then
              v_state := 'rejected'; v_reason := 'PHONE_INVALID';
            elsif v_payload ? 'preferred_language' and v_payload ->> 'preferred_language' is not null
               and v_payload ->> 'preferred_language' not in ('fr', 'en') then
              v_state := 'rejected'; v_reason := 'LANGUAGE_INVALID';
            else
              if v_contact is not null then
                -- Field-level merge: each sent field carries the value the phone last saw ("previous"). A field the
                -- server changed since then is a conflict (the phone keeps its value until reviewed); else applied.
                if v_previous is null or exists (select 1 from unnest(v_contact) as k where not v_previous ? k) then
                  raise exception 'previous values required' using errcode = '22023';
                end if;
                select array_agg(k) into v_stale
                from unnest(v_contact) as k, patient.patient as pa join identity.person as pe on pe.id = pa.person_id
                where pa.id = v_patient
                  and (to_jsonb(pe) ->> k) is distinct from (v_previous ->> k);
              end if;
              if v_stale is not null then
                select pe.row_version into v_server_version
                from patient.patient as pa join identity.person as pe on pe.id = pa.person_id where pa.id = v_patient;
                v_state := 'conflict'; v_reason := 'STALE_VERSION'; v_fields := v_stale;
              elsif v_contact is not null then
                update identity.person as pe set
                  phone = case when v_payload ? 'phone' then v_payload ->> 'phone' else pe.phone end,
                  preferred_language = case when v_payload ? 'preferred_language'
                    then v_payload ->> 'preferred_language' else pe.preferred_language end,
                  village_or_quarter = case when v_payload ? 'village_or_quarter'
                    then left(nullif(trim(v_payload ->> 'village_or_quarter'), ''), 150) else pe.village_or_quarter end,
                  district = case when v_payload ? 'district'
                    then left(nullif(trim(v_payload ->> 'district'), ''), 100) else pe.district end,
                  region = case when v_payload ? 'region'
                    then left(nullif(trim(v_payload ->> 'region'), ''), 100) else pe.region end
                from patient.patient as pa
                where pa.id = v_patient and pe.id = pa.person_id
                returning pe.row_version into v_version;
                v_state := 'applied';
              else
                -- Never overwritten from a device: a correction request for records reviewers (Step 2.2).
                v_review := gen_random_uuid();
                perform api.request_identity_correction(v_review, v_patient, v_payload ->> 'family_name',
                  v_payload ->> 'given_names', (v_payload ->> 'birth_date')::date,
                  v_payload ->> 'birth_date_precision', v_payload ->> 'sex',
                  coalesce(nullif(trim(v_payload ->> 'reason'), ''), 'Changed offline on a device'));
                select pe.row_version into v_server_version
                from patient.patient as pa join identity.person as pe on pe.id = pa.person_id where pa.id = v_patient;
                v_state := 'conflict'; v_reason := 'IDENTITY_REVIEW'; v_fields := v_identity;
              end if;
            end if;
          end if;

        -- ── appointment_request: an offline booking is a request ──────────────────────────────
        elsif v_entity = 'appointment_request' and v_action = 'request' then
          if v_payload - array['id', 'idempotency_key', 'slot_id', 'patient_id', 'accepted_price_xaf']
             <> '{}'::jsonb then
            raise exception 'unknown field' using errcode = '22023';
          end if;
          v_entity_id := (v_payload ->> 'id')::uuid;
          v_patient := (v_payload ->> 'patient_id')::uuid;
          v_answer := api.request_appointment(v_entity_id, (v_payload ->> 'idempotency_key')::uuid,
            (v_payload ->> 'slot_id')::uuid, v_patient, (v_payload ->> 'accepted_price_xaf')::integer,
            p_device_id, v_client_time);
          if v_answer ? 'code' then
            v_state := 'rejected'; v_reason := private.sync_reason(v_answer ->> 'code', 'NOT_ACCEPTED');
          else
            v_state := 'applied';
            v_audit_patient := v_patient; -- booking accepted it: the caller acts for this existing patient
          end if;

        -- ── visit (Step 4.3): CHW app, assigned activity, approved form, answers checked ─────────
        elsif v_entity = 'visit' and v_action = 'insert' then
          v_answer := private.sync_apply_visit(p_device_id, v_payload, v_client_time);
          v_state := v_answer ->> 'state';
          v_reason := v_answer ->> 'reason';
          v_version := (v_answer ->> 'row_version')::integer;

        elsif v_entity in ('household', 'patient_profile', 'appointment_request', 'visit') then
          v_state := 'rejected'; v_reason := 'UNSUPPORTED_OP';
        else
          v_state := 'rejected'; v_reason := 'UNSUPPORTED_ENTITY';
        end if;
      exception
        when insufficient_privilege then
          v_state := 'rejected'; v_reason := 'NOT_ALLOWED';
        when data_exception then
          v_state := 'rejected'; v_reason := private.sync_reason(sqlerrm, 'INVALID_PAYLOAD');
        when integrity_constraint_violation then
          get stacked diagnostics v_constraint = constraint_name;
          v_state := 'rejected';
          v_reason := case
            when v_constraint = 'identity_correction_one_pending' then 'CORRECTION_PENDING'
            when v_constraint in ('household_pkey', 'appointment_pkey', 'visit_pkey') then 'ID_EXISTS'
            else private.sync_reason(sqlerrm, 'INVALID_PAYLOAD') end;
      end;
    end if;

    -- A malformed operation is stored under server-made ids, so resending it can never clash; the device still
    -- gets its own op_id back in the answer.
    v_store_id := case when v_parsed then v_op_id else gen_random_uuid() end;
    v_store_key := case when v_parsed then v_key else 'invalid-' || gen_random_uuid() end;
    begin
      insert into sync.operation (id, device_id, user_account_id, idempotency_key, local_sequence, schema_version,
        entity_table, entity_id, base_row_version, op, payload_sha256, state, reason_code, result, applied_at,
        client_created_at)
      values (v_store_id, p_device_id, auth.uid(), v_store_key, coalesce(v_seq, 0), coalesce(v_schema, 1), v_table,
        coalesce(v_entity_id, '00000000-0000-0000-0000-000000000000'::uuid), v_base, v_op_kind, v_hash, v_state,
        v_reason, jsonb_build_object('row_version', v_version, 'server_version', v_server_version,
          'review_id', v_review),
        case when v_state = 'applied' then now() end, v_client_time);
    exception when unique_violation then
      -- A change that was applied must be logged: abort the batch so the device retries and gets "duplicate".
      if v_state <> 'rejected' then
        raise;
      end if;
      v_results := v_results || jsonb_build_object('op_id', v_op_id, 'status', 'rejected',
        'reason_code', 'IDEMPOTENCY_MISMATCH', 'remedy', 'sync.remedy.IDEMPOTENCY_MISMATCH');
      continue;
    end;

    if v_state = 'conflict' then
      insert into sync.conflict (operation_id, entity_table, entity_id, fields, server_row_version, review_table,
        review_id)
      values (v_store_id, v_table, v_entity_id, coalesce(v_fields, '{}'), v_server_version,
        case when v_review is not null then 'patient.identity_correction' end, v_review);
    end if;

    perform private.log_event(
      case v_op_kind when 'insert' then 'create' when 'field_update' then 'amend' else 'create' end,
      split_part(v_table, '.', 1), coalesce(nullif(split_part(v_table, '.', 2), ''), 'unknown'),
      v_entity_id, v_audit_patient, p_reason => 'sync:' || v_state || coalesce(':' || v_reason, ''),
      p_outcome => case when v_state = 'rejected' then 'denied' else 'success' end,
      p_device_id => p_device_id);

    v_results := v_results || jsonb_build_object(
      'op_id', v_op_id, 'entity_id', v_entity_id,
      'status', case v_state when 'applied' then 'accepted' else v_state end,
      'reason_code', v_reason, 'remedy', case when v_reason is not null then 'sync.remedy.' || v_reason end,
      'row_version', v_version, 'server_version', v_server_version, 'review_id', v_review, 'received_at', now());
  end loop;

  update identity.device_registration set last_sync_at = now() where id = p_device_id;
  return jsonb_build_object('results', v_results, 'received_at', now());
end;
$$;
revoke execute on function api.sync_batch(uuid, jsonb) from public, anon;
grant execute on function api.sync_batch(uuid, jsonb) to authenticated;

-- ── 5. Supervisor functions ─────────────────────────────────────────────────────────────────────
/*
 * The CHWs the caller supervises, per assignment: catchment, activities, last sync of their phones, visits waiting for
 * review (with danger signs) and operations refused in the last 7 days. Audited.
 */
create or replace function api.supervisor_overview()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'assignment_id', a.id, 'chw_user_id', a.user_account_id,
      'chw_name', (select concat_ws(' ', upper(pe.family_name), pe.given_names) from identity.person as pe
                   where pe.user_account_id = a.user_account_id limit 1),
      'catchment_id', c.id, 'catchment', c.name,
      'activities', coalesce((select jsonb_agg(ca.activity_code order by ca.activity_code)
                     from community.chw_activity as ca where ca.chw_assignment_id = a.id and ca.status = 'active'),
                     '[]'::jsonb),
      'last_sync_at', (select max(d.last_sync_at) from identity.device_registration as d
                       where d.user_account_id = a.user_account_id and d.trust_status = 'active'),
      'to_review', (select count(*) from community.visit as v
                    where v.chw_user_id = a.user_account_id and v.catchment_id = c.id and v.review_status = 'submitted'),
      'danger_to_review', (select count(*) from community.visit as v
                    where v.chw_user_id = a.user_account_id and v.catchment_id = c.id
                      and v.review_status = 'submitted' and cardinality(v.danger_signs) > 0),
      'refused_7d', (select count(*) from sync.operation as o
                     where o.user_account_id = a.user_account_id and o.state = 'rejected'
                       and o.received_at > now() - interval '7 days'))
      order by c.name, a.valid_from), '[]'::jsonb)
  into v_rows
  from community.chw_assignment as a
  join community.catchment as c on c.id = a.catchment_id
  where a.status = 'active' and private.supervises_catchment(c.id);
  perform private.log_event('read', 'community', 'chw_assignment', null, p_reason => 'supervisor_overview',
    p_actor_role => 'chw_supervisor');
  return jsonb_build_object('as_of', now(), 'chws', v_rows,
    'activity_types', coalesce((select jsonb_agg(jsonb_build_object('code', t.code, 'label_fr', t.label_fr,
      'label_en', t.label_en) order by t.code) from community.activity_type as t where t.status = 'approved'),
      '[]'::jsonb));
end;
$$;
revoke execute on function api.supervisor_overview() from public, anon;
grant execute on function api.supervisor_overview() to authenticated;

-- Allow or stop an approved activity for one CHW assignment the caller supervises. Audited.
create or replace function api.set_chw_activity(p_assignment_id uuid, p_activity_code text, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a community.chw_assignment;
begin
  select * into v_a from community.chw_assignment as a where a.id = p_assignment_id and a.status = 'active';
  if v_a.id is null or not private.supervises_catchment(v_a.catchment_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_a.user_account_id = auth.uid() then
    raise exception 'NOT_ALLOWED' using errcode = '42501'; -- nobody assigns work to themselves
  end if;
  if p_active then
    if not exists (select 1 from community.activity_type as t where t.code = p_activity_code and t.status = 'approved') then
      raise exception 'ACTIVITY_NOT_APPROVED' using errcode = '22023';
    end if;
    insert into community.chw_activity (chw_assignment_id, chw_user_id, catchment_id, activity_code, assigned_by)
    values (v_a.id, v_a.user_account_id, v_a.catchment_id, p_activity_code, auth.uid())
    on conflict (chw_assignment_id, activity_code) where status = 'active' do nothing;
  else
    update community.chw_activity set status = 'ended'
    where chw_assignment_id = v_a.id and activity_code = p_activity_code and status = 'active';
  end if;
  perform private.log_event(case when p_active then 'grant' else 'revoke' end, 'community', 'chw_activity', v_a.id,
    p_reason => p_activity_code, p_actor_role => 'chw_supervisor');
end;
$$;
revoke execute on function api.set_chw_activity(uuid, text, boolean) from public, anon;
grant execute on function api.set_chw_activity(uuid, text, boolean) to authenticated;

/*
 * Visits waiting for review (or all recent ones) in the catchments the caller supervises: danger signs first, then
 * referral requests, then oldest. With the form so answers can be shown with their labels. Each visit read is audited.
 */
create or replace function api.supervisor_visits(p_status text default 'submitted', p_limit integer default 100)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  with picked as (
    select v.* from community.visit as v
    where private.supervises_catchment(v.catchment_id)
      and (p_status = 'all' or v.review_status = p_status)
    order by cardinality(v.danger_signs) > 0 desc, v.referral_requested desc, v.created_at
    limit least(greatest(coalesce(p_limit, 100), 1), 200)
  ), logged as (
    select p.*, private.log_event('read', 'community', 'visit', p.id, p_reason => 'supervisor_review',
      p_actor_role => 'chw_supervisor') as audit_id
    from picked as p
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', l.id, 'household_id', l.household_id, 'household', h.name_or_head, 'village', h.village,
      'catchment', c.name, 'chw_user_id', l.chw_user_id,
      'chw_name', (select concat_ws(' ', upper(pe.family_name), pe.given_names) from identity.person as pe
                   where pe.user_account_id = l.chw_user_id limit 1),
      'activity_code', l.activity_code, 'form', jsonb_build_object('code', f.code, 'version', f.version,
        'title_fr', f.title_fr, 'title_en', f.title_en, 'fields', f.fields),
      'answers', l.answers, 'danger_signs', l.danger_signs, 'referral_requested', l.referral_requested,
      'referral_facility', (select o.name from provider.organization as o where o.id = l.referral_facility_id),
      'visited_at', l.visited_at, 'received_at', l.created_at, 'review_status', l.review_status,
      'review_note', l.review_note, 'reviewed_at', l.reviewed_at)
      order by cardinality(l.danger_signs) > 0 desc, l.referral_requested desc, l.created_at), '[]'::jsonb)
  into v_rows
  from logged as l
  join community.household as h on h.id = l.household_id
  join community.catchment as c on c.id = l.catchment_id
  join content.form_definition as f on f.id = l.form_id;
  return jsonb_build_object('as_of', now(), 'visits', v_rows);
end;
$$;
revoke execute on function api.supervisor_visits(text, integer) from public, anon;
grant execute on function api.supervisor_visits(text, integer) to authenticated;

-- Review one visit: approved, or follow_up with a note. Never by the CHW who made it. Audited.
create or replace function api.review_visit(p_visit_id uuid, p_decision text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_visit community.visit;
begin
  select * into v_visit from community.visit as v where v.id = p_visit_id for update;
  if v_visit.id is null or not private.supervises_catchment(v_visit.catchment_id)
     or v_visit.chw_user_id = auth.uid() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'follow_up') then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  -- An approval is final; a follow-up can later be approved. Every decision is kept in visit_review.
  if v_visit.review_status = 'approved' then
    raise exception 'ALREADY_DECIDED' using errcode = '22023';
  end if;
  -- A follow-up, and any decision on a visit with danger signs, says what was done or decided.
  if (p_decision = 'follow_up' or cardinality(v_visit.danger_signs) > 0)
     and char_length(coalesce(trim(p_note), '')) < 3 then
    raise exception 'NOTE_REQUIRED' using errcode = '22023';
  end if;
  insert into community.visit_review (visit_id, decision, note, reviewed_by)
  values (p_visit_id, p_decision, nullif(trim(p_note), ''), auth.uid());
  update community.visit set review_status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(),
    review_note = nullif(trim(p_note), '')
  where id = p_visit_id;
  perform private.log_event('amend', 'community', 'visit', p_visit_id, p_reason => 'review:' || p_decision,
    p_actor_role => 'chw_supervisor');
end;
$$;
revoke execute on function api.review_visit(uuid, text, text) from public, anon;
grant execute on function api.review_visit(uuid, text, text) to authenticated;

-- ── 6. Approval of forms and activity types (platform admin recording a governance decision) ────
create or replace function api.approve_visit_content(p_kind text, p_key text, p_reference text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2()
     or not identity.has_role('platform_admin') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if char_length(coalesce(trim(p_reference), '')) < 5 then
    raise exception 'REFERENCE_REQUIRED' using errcode = '22023';
  end if;
  if p_kind = 'form' then
    update content.form_definition set status = 'approved', approval_reference = trim(p_reference),
      approved_by = auth.uid(), approved_on = current_date
    where id = p_key::uuid and status = 'draft';
  elsif p_kind = 'activity' then
    if not exists (select 1 from community.activity_type as t join content.form_definition as f
                   on f.code = t.form_code and f.status = 'approved' where t.code = p_key) then
      raise exception 'FORM_NOT_APPROVED' using errcode = '22023';
    end if;
    update community.activity_type set status = 'approved', approval_reference = trim(p_reference),
      approved_by = auth.uid(), approved_on = current_date
    where code = p_key and status = 'draft';
  else
    raise exception 'INVALID' using errcode = '22023';
  end if;
  if not found then
    raise exception 'NOT_FOUND' using errcode = '22023';
  end if;
  perform private.log_event('grant', case when p_kind = 'form' then 'content' else 'community' end,
    case when p_kind = 'form' then 'form_definition' else 'activity_type' end, null,
    p_reason => 'approved: ' || p_key, p_actor_role => 'platform_admin');
end;
$$;
revoke execute on function api.approve_visit_content(text, text, text) from public, anon;
grant execute on function api.approve_visit_content(text, text, text) to authenticated;

-- ── 7. Starter content: DRAFT, FOR CLINICAL GOVERNANCE (not usable until approved) ───────────────
insert into content.form_definition (code, version, title_fr, title_en, fields, education_fr, education_en)
values ('household_screening', 1, 'Visite à domicile – dépistage', 'Household visit – screening',
  '[
    {"key":"child_under5_present","type":"boolean","label_fr":"Enfant de moins de 5 ans présent","label_en":"Child under 5 present"},
    {"key":"unable_to_drink","type":"boolean","label_fr":"Ne peut pas boire ni téter","label_en":"Unable to drink or breastfeed","danger":{"equals":true}},
    {"key":"vomits_everything","type":"boolean","label_fr":"Vomit tout","label_en":"Vomits everything","danger":{"equals":true}},
    {"key":"convulsions","type":"boolean","label_fr":"Convulsions","label_en":"Convulsions","danger":{"equals":true}},
    {"key":"very_sleepy","type":"boolean","label_fr":"Très endormi ou inconscient","label_en":"Very sleepy or unconscious","danger":{"equals":true}},
    {"key":"fever","type":"boolean","label_fr":"Fièvre","label_en":"Fever"},
    {"key":"cough_days","type":"number","min":0,"max":60,"unit":"jours/days","label_fr":"Toux depuis (jours)","label_en":"Cough for (days)"},
    {"key":"muac_mm","type":"number","min":60,"max":250,"unit":"mm","label_fr":"Périmètre brachial (mm)","label_en":"MUAC (mm)","danger":{"lte":115}},
    {"key":"pregnant_woman_present","type":"boolean","label_fr":"Femme enceinte présente","label_en":"Pregnant woman present"},
    {"key":"pregnancy_bleeding","type":"boolean","label_fr":"Saignement pendant la grossesse","label_en":"Bleeding in pregnancy","danger":{"equals":true}},
    {"key":"bednet_used","type":"choice","label_fr":"Moustiquaire utilisée","label_en":"Bed net used","choices":[{"value":"yes","label_fr":"Oui","label_en":"Yes"},{"value":"no","label_fr":"Non","label_en":"No"},{"value":"some","label_fr":"Pour certains","label_en":"For some"}]},
    {"key":"note","type":"text","label_fr":"Remarque (sans diagnostic)","label_en":"Note (no diagnosis)"}
  ]'::jsonb,
  'Dormez sous moustiquaire. Lavez-vous les mains. Allaitement exclusif jusqu''à 6 mois. (À valider par la gouvernance clinique.)',
  'Sleep under a bed net. Wash hands. Exclusive breastfeeding to 6 months. (To be approved by clinical governance.)')
on conflict (code, version) do nothing;
insert into community.activity_type (code, label_fr, label_en, form_code)
values ('household_visit', 'Visite à domicile', 'Household visit', 'household_screening')
on conflict (code) do nothing;

-- ── 8. Reference data for the CHW app (fetched online, kept encrypted on the phone) ───────────────
/*
 * For a CHW with an active assignment: the approved forms, their active activities per catchment, the phone of each
 * organization with its last update (RULE-08: the app shows how old it is; a missing number shows the fallback
 * instruction) and the review state of their visits of the last 30 days. Audited.
 */
create or replace function api.chw_reference()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not exists (
      select 1 from community.chw_assignment as a
      where a.user_account_id = auth.uid() and a.status = 'active' and private.covers_catchment(a.catchment_id)) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  perform private.log_event('read', 'community', 'chw_activity', null, p_reason => 'chw_reference',
    p_actor_role => 'chw');
  return jsonb_build_object(
    'as_of', now(),
    'forms', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'code', f.code, 'version', f.version,
        'title_fr', f.title_fr, 'title_en', f.title_en, 'fields', f.fields, 'education_fr', f.education_fr,
        'education_en', f.education_en) order by f.code, f.version)
      from content.form_definition as f where f.status = 'approved'), '[]'::jsonb),
    'activities', coalesce((select jsonb_agg(jsonb_build_object('catchment_id', ca.catchment_id,
        'code', t.code, 'label_fr', t.label_fr, 'label_en', t.label_en, 'form_code', t.form_code)
        order by ca.catchment_id, t.code)
      from community.chw_activity as ca
      join community.chw_assignment as a on a.id = ca.chw_assignment_id
      join community.activity_type as t on t.code = ca.activity_code
      where ca.chw_user_id = auth.uid() and ca.status = 'active' and t.status = 'approved'
        and a.status = 'active' and a.user_account_id = auth.uid()), '[]'::jsonb),
    'organizations', coalesce((select jsonb_agg(distinct jsonb_build_object('id', o.id, 'name', o.name,
        'phone', o.phone, 'updated_at', o.updated_at))
      from community.chw_assignment as a join provider.organization as o on o.id = a.organization_id
      where a.user_account_id = auth.uid() and a.status = 'active'), '[]'::jsonb),
    'my_visits', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'review_status', v.review_status,
        'review_note', v.review_note, 'reviewed_at', v.reviewed_at) order by v.created_at desc)
      from community.visit as v
      where v.chw_user_id = auth.uid() and v.created_at > now() - interval '30 days'
        and private.covers_catchment(v.catchment_id)), '[]'::jsonb));
end;
$$;
revoke execute on function api.chw_reference() from public, anon;
grant execute on function api.chw_reference() to authenticated;
