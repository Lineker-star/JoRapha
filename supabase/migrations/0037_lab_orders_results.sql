-- 0037 — Laboratory: order → specimen → result → validated release → clinician review → patient notified
-- (playbook Step 5.1, PRD-ID-007, FHIR ServiceRequest / Specimen / Observation / DiagnosticReport).
--
--   lab.service_catalogue   tests each laboratory offers (price with source and date, RULE-08; "sensitive" tests are
--                           shown to the patient only after the clinician's review — DRAFT list for governance)
--   lab.validator           who may RELEASE results for a laboratory (granted by its facility admin; four eyes: never
--                           the person who entered the result)
--   clinical.service_request a test ordered from an encounter, by its clinician (same rules as prescribing)
--   lab.specimen            one per request, with a random printable label code; collected → received → processing →
--                           resulted → released, or rejected with a reason
--   lab.result_observation  structured results entered by lab staff (append-only; while not released a correction is a
--                           new row that replaces the previous one, which stays as history)
--   lab.result_document     an optional PDF (private bucket, behind the malware-scanner gate)
--
-- Visibility: lab staff of the laboratory see their requests; the ordering clinician (and clinicians with a care
-- relationship) see results only once RELEASED; the patient (and caregivers with view_results) only once released and,
-- for a sensitive test, once reviewed by the clinician. Every read through the api is audited. Release and review
-- create notices (ids and a template only) and audit events. A laboratory without its own system uses this portal
-- (manual fallback): the same screens on a cheap laptop browser.

-- ── Catalogue and validators ────────────────────────────────────────────────────────────────────
create table if not exists lab.service_catalogue (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references provider.organization (id),
  code text not null check (code ~ '^[A-Z0-9][A-Z0-9_-]{1,30}$'),
  name_fr text not null check (char_length(name_fr) between 2 and 150),
  name_en text not null check (char_length(name_en) between 2 and 150),
  specimen_type text not null check (specimen_type in ('blood', 'urine', 'stool', 'sputum', 'swab', 'other')),
  sensitive boolean not null default false,
  price_xaf integer check (price_xaf >= 0),
  price_updated_at timestamptz,
  status text not null default 'active' check (status in ('active', 'retired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint service_catalogue_code unique (organization_id, code),
  constraint service_catalogue_price_dated check (price_xaf is null or price_updated_at is not null)
);
select private.add_row_triggers('lab.service_catalogue', array['name_fr', 'name_en', 'sensitive', 'price_xaf',
  'price_updated_at', 'status']);
alter table lab.service_catalogue enable row level security;
alter table lab.service_catalogue force row level security;
revoke all on lab.service_catalogue from public, anon, authenticated;
grant select on lab.service_catalogue to service_role;

create table if not exists lab.validator (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references provider.organization (id),
  user_account_id uuid not null references identity.user_account (id),
  status text not null default 'active' check (status in ('active', 'ended')),
  granted_by uuid not null references identity.user_account (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint validator_not_self_granted check (granted_by <> user_account_id)
);
create unique index if not exists validator_one_active on lab.validator (organization_id, user_account_id)
  where status = 'active';
select private.add_row_triggers('lab.validator', array['status']);
alter table lab.validator enable row level security;
alter table lab.validator force row level security;
revoke all on lab.validator from public, anon, authenticated;
grant select on lab.validator to service_role;

-- Lab staff of an active, verified laboratory, with two-step sign-in.
create or replace function private.is_lab_staff(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and private.caller_active() and identity.aal2()
    and identity.has_role('lab_staff', p_organization_id)
    and exists (select 1 from provider.organization as o where o.id = p_organization_id and o.kind = 'laboratory'
                and o.status = 'active' and o.verification_status = 'verified');
$$;
revoke execute on function private.is_lab_staff(uuid) from public, anon;
grant execute on function private.is_lab_staff(uuid) to authenticated;

create or replace function private.is_lab_validator(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_lab_staff(p_organization_id) and exists (
    select 1 from lab.validator as v
    where v.organization_id = p_organization_id and v.user_account_id = auth.uid() and v.status = 'active');
$$;
revoke execute on function private.is_lab_validator(uuid) from public, anon;
grant execute on function private.is_lab_validator(uuid) to authenticated;

-- ── Requests, specimens, results ────────────────────────────────────────────────────────────────
create table if not exists clinical.service_request (
  id uuid primary key, -- client-generated (OFF-004)
  encounter_id uuid not null references clinical.encounter (id),
  patient_id uuid not null references patient.patient (id),
  practitioner_role_id uuid not null references provider.practitioner_role (id),
  lab_organization_id uuid not null references provider.organization (id),
  catalogue_id uuid not null references lab.service_catalogue (id),
  priority text not null default 'routine' check (priority in ('routine', 'urgent')),
  -- Copied from the catalogue when ordered and never changed: a later catalogue edit cannot expose an unreviewed result.
  sensitive boolean not null default false,
  clinical_note text check (char_length(clinical_note) <= 500),
  status text not null default 'requested' check (status in ('requested', 'collected', 'received', 'processing',
    'resulted', 'released', 'reviewed', 'rejected', 'cancelled')),
  rejection_reason text check (char_length(rejection_reason) <= 300),
  released_by uuid references identity.user_account (id),
  released_at timestamptz,
  reviewed_by uuid references identity.user_account (id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint service_request_rejected_reason check (status <> 'rejected' or rejection_reason is not null),
  constraint service_request_released check (
    status not in ('released', 'reviewed') or (released_by is not null and released_at is not null)),
  constraint service_request_reviewed check (status <> 'reviewed' or (reviewed_by is not null and reviewed_at is not null))
);
comment on table clinical.service_request is
  'Lab tests ordered from an encounter (FHIR ServiceRequest). Changed only through the api lab functions.';
create index if not exists service_request_lab_idx on clinical.service_request (lab_organization_id, status, created_at);
create index if not exists service_request_patient_idx on clinical.service_request (patient_id, created_at);
select private.add_row_triggers('clinical.service_request', array['status', 'rejection_reason', 'released_by',
  'released_at', 'reviewed_by', 'reviewed_at', 'review_note']);
alter table clinical.service_request enable row level security;
alter table clinical.service_request force row level security;
revoke all on clinical.service_request from public, anon, authenticated;
grant select on clinical.service_request to service_role;

create table if not exists lab.specimen (
  id uuid primary key default gen_random_uuid(),
  service_request_id uuid not null unique references clinical.service_request (id),
  -- Random, printed as a barcode/QR; carries no patient data.
  label_code text not null unique check (label_code ~ '^[A-HJ-NP-Z2-9]{10}$'),
  collected_at timestamptz,
  collected_by uuid references identity.user_account (id),
  received_at timestamptz,
  received_by uuid references identity.user_account (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
select private.add_row_triggers('lab.specimen', array['collected_at', 'collected_by', 'received_at', 'received_by']);
alter table lab.specimen enable row level security;
alter table lab.specimen force row level security;
revoke all on lab.specimen from public, anon, authenticated;
grant select on lab.specimen to service_role;

create table if not exists lab.result_observation (
  id uuid primary key default gen_random_uuid(),
  service_request_id uuid not null references clinical.service_request (id),
  code text not null check (char_length(code) between 1 and 60),
  label text not null check (char_length(label) between 1 and 150),
  value text not null check (char_length(value) between 1 and 200),
  unit text check (char_length(unit) <= 30),
  reference_range text check (char_length(reference_range) <= 60),
  flag text check (flag in ('normal', 'low', 'high', 'critical', 'abnormal')),
  entered_by uuid not null references identity.user_account (id),
  replaces_id uuid references lab.result_observation (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
create index if not exists result_observation_request_idx on lab.result_observation (service_request_id, created_at);
select private.add_row_triggers('lab.result_observation', '{}');
alter table lab.result_observation enable row level security;
alter table lab.result_observation force row level security;
revoke all on lab.result_observation from public, anon, authenticated;
grant select on lab.result_observation to service_role;

create table if not exists lab.result_document (
  id uuid primary key default gen_random_uuid(),
  service_request_id uuid not null references clinical.service_request (id),
  path text not null unique,
  uploaded_by uuid not null references identity.user_account (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
select private.add_row_triggers('lab.result_document', '{}');
alter table lab.result_document enable row level security;
alter table lab.result_document force row level security;
revoke all on lab.result_document from public, anon, authenticated;
grant select on lab.result_document to service_role;

-- Notices (ids and a template only).
alter table notification.outbox drop constraint if exists outbox_template_code_check;
alter table notification.outbox add constraint outbox_template_code_check check (template_code in (
  'credential_expiring', 'credential_expired', 'verification_decision', 'practitioner_activated',
  'affiliation_requested', 'affiliation_decided', 'affiliation_withdrawn', 'role_ended', 'practitioner_suspended',
  'staff_activated', 'document_quarantined', 'directory_held', 'directory_dropped', 'directory_removal',
  'directory_restored', 'caregiver_requested', 'caregiver_decided', 'identity_correction_decided',
  'availability_requested', 'availability_decided', 'appointment_requested', 'appointment_confirmed',
  'appointment_declined', 'appointment_cancelled', 'appointment_reminder_24h', 'appointment_reminder_1h',
  'referral_received', 'referral_status', 'referral_unanswered', 'prescription_cancelled', 'consultation_message',
  'lab_request_received', 'lab_result_released', 'lab_result_available', 'lab_specimen_rejected'));
alter table notification.outbox drop constraint if exists outbox_entity_table_check;
alter table notification.outbox add constraint outbox_entity_table_check check (entity_table in (
  'provider.credential', 'provider.practitioner', 'provider.verification_review', 'provider.affiliation',
  'provider.practitioner_role', 'provider.directory_state', 'provider.directory_removal',
  'patient.related_person', 'patient.identity_correction', 'patient.access_request',
  'scheduling.availability_rule', 'scheduling.appointment', 'referral.referral', 'clinical.medication_request',
  'clinical.service_request'));

-- Everyone with the given role at an organization (for notices to a laboratory).
create or replace function private.notify_org_role(p_organization_id uuid, p_role text, p_template text,
  p_entity_table text, p_entity_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.notify(m.user_account_id, p_template, p_entity_table, p_entity_id, private.douala_date(now()))
  from identity.membership as m
  where m.organization_id = p_organization_id and m.role = p_role and m.status = 'active'
    and m.valid_from <= now() and (m.valid_to is null or m.valid_to > now());
$$;
revoke execute on function private.notify_org_role(uuid, text, text, text, uuid) from public, anon, authenticated;

-- The clinician who ordered (the owner of the ordering role).
create or replace function private.ordering_clinician(p_practitioner_role_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select pe.user_account_id from provider.practitioner_role as r
  join provider.practitioner as pr on pr.id = r.practitioner_id
  join identity.person as pe on pe.id = pr.person_id
  where r.id = p_practitioner_role_id;
$$;
revoke execute on function private.ordering_clinician(uuid) from public, anon, authenticated;

-- 10 characters without look-alikes (no I, O, 0, 1).
create or replace function private.new_label_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 32), 1), '' order by i)
  from (select extensions.gen_random_bytes(10) as b) as r, generate_series(0, 9) as i;
$$;
revoke execute on function private.new_label_code() from public, anon, authenticated;

-- ── Catalogue management (facility admin of the laboratory) ─────────────────────────────────────
/*
 * Adds or updates a test of a laboratory. A price change records its date (RULE-08). Only a facility admin of an
 * active, verified laboratory, with two-step sign-in.
 */
create or replace function api.upsert_lab_test(p_organization_id uuid, p_code text, p_name_fr text, p_name_en text,
  p_specimen_type text, p_sensitive boolean, p_price_xaf integer, p_active boolean default true)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_old lab.service_catalogue;
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2()
     or not identity.has_role('facility_admin', p_organization_id)
     or not exists (select 1 from provider.organization as o where o.id = p_organization_id and o.kind = 'laboratory'
                    and o.status = 'active' and o.verification_status = 'verified') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_old from lab.service_catalogue as c
  where c.organization_id = p_organization_id and c.code = upper(trim(p_code));
  if v_old.id is null then
    insert into lab.service_catalogue (organization_id, code, name_fr, name_en, specimen_type, sensitive, price_xaf,
      price_updated_at, status)
    values (p_organization_id, upper(trim(p_code)), trim(p_name_fr), trim(p_name_en), p_specimen_type,
      coalesce(p_sensitive, false), p_price_xaf, case when p_price_xaf is not null then now() end,
      case when coalesce(p_active, true) then 'active' else 'retired' end)
    returning id into v_id;
  else
    update lab.service_catalogue set name_fr = trim(p_name_fr), name_en = trim(p_name_en),
      sensitive = coalesce(p_sensitive, false), price_xaf = p_price_xaf,
      price_updated_at = case when p_price_xaf is distinct from v_old.price_xaf then now() else v_old.price_updated_at end,
      status = case when coalesce(p_active, true) then 'active' else 'retired' end
    where id = v_old.id
    returning id into v_id;
  end if;
  perform private.log_event('amend', 'lab', 'service_catalogue', v_id, p_actor_role => 'facility_admin');
  return v_id;
end;
$$;
revoke execute on function api.upsert_lab_test(uuid, text, text, text, text, boolean, integer, boolean) from public, anon;
grant execute on function api.upsert_lab_test(uuid, text, text, text, text, boolean, integer, boolean) to authenticated;

-- Grant or end the right to release results (facility admin of the laboratory; never to oneself).
create or replace function api.set_lab_validator(p_organization_id uuid, p_user_account_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2()
     or not identity.has_role('facility_admin', p_organization_id) or p_user_account_id = auth.uid()
     or not exists (select 1 from identity.membership as m where m.user_account_id = p_user_account_id
                    and m.organization_id = p_organization_id and m.role = 'lab_staff' and m.status = 'active') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_active then
    insert into lab.validator (organization_id, user_account_id, granted_by)
    values (p_organization_id, p_user_account_id, auth.uid())
    on conflict (organization_id, user_account_id) where status = 'active' do nothing;
  else
    update lab.validator set status = 'ended'
    where organization_id = p_organization_id and user_account_id = p_user_account_id and status = 'active';
  end if;
  perform private.log_event(case when p_active then 'grant' else 'revoke' end, 'lab', 'validator', null,
    p_reason => p_user_account_id::text, p_actor_role => 'facility_admin');
end;
$$;
revoke execute on function api.set_lab_validator(uuid, uuid, boolean) from public, anon;
grant execute on function api.set_lab_validator(uuid, uuid, boolean) to authenticated;

-- Tests a clinician can order: active tests of active, verified laboratories, with price and its date. Reference data
-- without personal data (any signed-in user may read it).
create or replace function api.lab_test_options()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when auth.uid() is null or not private.caller_active() then '[]'::jsonb else coalesce(jsonb_agg(
    jsonb_build_object('id', c.id, 'lab_id', o.id, 'lab', o.name, 'code', c.code, 'name_fr', c.name_fr,
      'name_en', c.name_en, 'specimen_type', c.specimen_type, 'price_xaf', c.price_xaf,
      'price_updated_at', c.price_updated_at) order by o.name, c.name_fr), '[]'::jsonb) end
  from lab.service_catalogue as c join provider.organization as o on o.id = c.organization_id
  where c.status = 'active' and o.kind = 'laboratory' and o.status = 'active' and o.verification_status = 'verified';
$$;
revoke execute on function api.lab_test_options() from public, anon;
grant execute on function api.lab_test_options() to authenticated;

-- ── Ordering (clinician, from an open encounter) ────────────────────────────────────────────────
create or replace function api.order_lab_test(p_id uuid, p_encounter_id uuid, p_catalogue_id uuid,
  p_priority text default 'routine', p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e clinical.encounter;
  v_c lab.service_catalogue;
  v_existing clinical.service_request;
  v_label text;
begin
  if p_id is null then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  -- A resend (OFF-004) is answered before the encounter window is checked: an order queued offline and sent after the
  -- late-note window is still recognised as the same order.
  select * into v_existing from clinical.service_request as s where s.id = p_id;
  if v_existing.id is not null then
    if identity.aal2() and private.owns_practitioner_role(v_existing.practitioner_role_id)
       and v_existing.encounter_id = p_encounter_id and v_existing.catalogue_id = p_catalogue_id then
      return jsonb_build_object('id', v_existing.id, 'replayed', true);
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  v_e := private.documenting_encounter(p_encounter_id);
  select c.* into v_c from lab.service_catalogue as c join provider.organization as o on o.id = c.organization_id
  where c.id = p_catalogue_id and c.status = 'active' and o.status = 'active' and o.verification_status = 'verified';
  if v_c.id is null then
    raise exception 'TEST_UNAVAILABLE' using errcode = '22023';
  end if;
  if coalesce(p_priority, 'routine') not in ('routine', 'urgent') then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  -- The laboratory receives identity and the note: it must be covered by the patient's consent (org-scoped consents).
  if not private.has_active_consent(v_e.patient_id, 'platform_care', v_c.organization_id, null) then
    raise exception 'CONSENT_REQUIRED' using errcode = '42501';
  end if;
  insert into clinical.service_request (id, encounter_id, patient_id, practitioner_role_id, lab_organization_id,
    catalogue_id, priority, sensitive, clinical_note)
  values (p_id, v_e.id, v_e.patient_id, v_e.practitioner_role_id, v_c.organization_id, v_c.id,
    coalesce(p_priority, 'routine'), v_c.sensitive, left(nullif(trim(p_note), ''), 500));
  loop
    v_label := private.new_label_code();
    exit when not exists (select 1 from lab.specimen as s where s.label_code = v_label);
  end loop;
  insert into lab.specimen (service_request_id, label_code) values (p_id, v_label);
  perform private.log_event('create', 'clinical', 'service_request', p_id, v_e.patient_id, p_actor_role => 'clinician',
    p_purpose_of_use => 'care');
  perform private.notify_org_role(v_c.organization_id, 'lab_staff', 'lab_request_received', 'clinical.service_request', p_id);
  return jsonb_build_object('id', p_id, 'label_code', v_label);
end;
$$;
revoke execute on function api.order_lab_test(uuid, uuid, uuid, text, text) from public, anon;
grant execute on function api.order_lab_test(uuid, uuid, uuid, text, text) to authenticated;

-- ── Laboratory work (lab staff) ─────────────────────────────────────────────────────────────────
/*
 * Moves a request along: collected (the ordering clinician or lab staff) → received → processing (lab staff), or
 * rejected with a reason (lab staff; the clinician is told). Each step only from the previous state.
 */
create or replace function api.lab_step(p_request_id uuid, p_step text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r clinical.service_request;
  v_lab boolean;
begin
  select * into v_r from clinical.service_request as s where s.id = p_request_id for update;
  if v_r.id is null then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  v_lab := private.is_lab_staff(v_r.lab_organization_id);
  if p_step = 'collected' then
    if not (v_lab or (identity.aal2() and private.owns_practitioner_role(v_r.practitioner_role_id))) then
      raise exception 'NOT_ALLOWED' using errcode = '42501';
    end if;
    if v_r.status <> 'requested' then raise exception 'NOT_NOW' using errcode = '22023'; end if;
    update lab.specimen set collected_at = now(), collected_by = auth.uid() where service_request_id = v_r.id;
  elsif not v_lab then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  elsif p_step = 'received' then
    if v_r.status not in ('requested', 'collected') then raise exception 'NOT_NOW' using errcode = '22023'; end if;
    update lab.specimen set received_at = now(), received_by = auth.uid(),
      collected_at = coalesce(collected_at, now()), collected_by = coalesce(collected_by, auth.uid())
    where service_request_id = v_r.id;
  elsif p_step = 'processing' then
    if v_r.status <> 'received' then raise exception 'NOT_NOW' using errcode = '22023'; end if;
  elsif p_step = 'rejected' then
    if v_r.status not in ('requested', 'collected', 'received', 'processing') then
      raise exception 'NOT_NOW' using errcode = '22023';
    end if;
    if char_length(coalesce(trim(p_reason), '')) < 3 then
      raise exception 'REASON_REQUIRED' using errcode = '22023';
    end if;
  else
    raise exception 'INVALID' using errcode = '22023';
  end if;
  update clinical.service_request set status = p_step,
    rejection_reason = case when p_step = 'rejected' then left(trim(p_reason), 300) end
  where id = v_r.id;
  perform private.log_event('amend', 'clinical', 'service_request', v_r.id, v_r.patient_id,
    p_reason => 'lab:' || p_step, p_actor_role => case when v_lab then 'lab_staff' else 'clinician' end);
  if p_step = 'rejected' then
    perform private.notify(private.ordering_clinician(v_r.practitioner_role_id), 'lab_specimen_rejected',
      'clinical.service_request', v_r.id, private.douala_date(now()));
  end if;
end;
$$;
revoke execute on function api.lab_step(uuid, text, text) from public, anon;
grant execute on function api.lab_step(uuid, text, text) to authenticated;

/*
 * Enters (or corrects, while not released) the structured results of a request: [{ code, label, value, unit?,
 * reference_range?, flag? }]. A correction adds rows that replace the previous ones of the same code; nothing is
 * deleted. The request becomes "resulted".
 */
create or replace function api.enter_lab_results(p_request_id uuid, p_results jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r clinical.service_request;
  v_item jsonb;
  v_prev uuid;
begin
  select * into v_r from clinical.service_request as s where s.id = p_request_id for update;
  if v_r.id is null or not private.is_lab_staff(v_r.lab_organization_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_r.status not in ('received', 'processing', 'resulted') then
    raise exception 'NOT_NOW' using errcode = '22023';
  end if;
  if jsonb_typeof(p_results) is distinct from 'array' or jsonb_array_length(p_results) not between 1 and 50 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  begin
    for v_item in select * from jsonb_array_elements(p_results)
    loop
      select o.id into v_prev from lab.result_observation as o
      where o.service_request_id = v_r.id and o.code = trim(v_item ->> 'code')
        and not exists (select 1 from lab.result_observation as n where n.replaces_id = o.id)
      order by o.created_at desc limit 1;
      insert into lab.result_observation (service_request_id, code, label, value, unit, reference_range, flag,
        entered_by, replaces_id)
      values (v_r.id, trim(v_item ->> 'code'), trim(v_item ->> 'label'), trim(v_item ->> 'value'),
        nullif(trim(v_item ->> 'unit'), ''), nullif(trim(v_item ->> 'reference_range'), ''),
        nullif(v_item ->> 'flag', ''), auth.uid(), v_prev);
    end loop;
  exception when check_violation or not_null_violation then
    raise exception 'INVALID' using errcode = '22023';
  end;
  update clinical.service_request set status = 'resulted' where id = v_r.id and status <> 'resulted';
  perform private.log_event('create', 'lab', 'result_observation', v_r.id, v_r.patient_id, p_actor_role => 'lab_staff');
end;
$$;
revoke execute on function api.enter_lab_results(uuid, jsonb) from public, anon;
grant execute on function api.enter_lab_results(uuid, jsonb) to authenticated;

/*
 * Release by a validator of the laboratory, never the person who entered a current result (four eyes). Notifies the
 * ordering clinician; a non-sensitive result is then available to the patient side too. Audited.
 */
create or replace function api.release_lab_result(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r clinical.service_request;
  v_sensitive boolean;
begin
  select * into v_r from clinical.service_request as s where s.id = p_request_id for update;
  if v_r.id is null or not private.is_lab_validator(v_r.lab_organization_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_r.status <> 'resulted' then
    raise exception 'NOT_NOW' using errcode = '22023';
  end if;
  if exists (select 1 from lab.result_observation as o where o.service_request_id = v_r.id
             and o.entered_by = auth.uid()
             and not exists (select 1 from lab.result_observation as n where n.replaces_id = o.id))
     or exists (select 1 from lab.result_document as d where d.service_request_id = v_r.id
                and d.uploaded_by = auth.uid()) then
    raise exception 'FOUR_EYES' using errcode = '22023';
  end if;
  update clinical.service_request set status = 'released', released_by = auth.uid(), released_at = now()
  where id = v_r.id;
  v_sensitive := v_r.sensitive;
  perform private.log_event('grant', 'clinical', 'service_request', v_r.id, v_r.patient_id,
    p_reason => 'lab:released', p_actor_role => 'lab_staff');
  perform private.notify(private.ordering_clinician(v_r.practitioner_role_id), 'lab_result_released',
    'clinical.service_request', v_r.id, private.douala_date(now()));
  if not v_sensitive then
    perform private.notify_patient_side(v_r.patient_id, 'lab_result_available', 'clinical.service_request', v_r.id);
  end if;
end;
$$;
revoke execute on function api.release_lab_result(uuid) from public, anon;
grant execute on function api.release_lab_result(uuid) to authenticated;

-- The clinician reviews a released result (a note optional); a sensitive result becomes visible to the patient side.
create or replace function api.review_lab_result(p_request_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r clinical.service_request;
  v_sensitive boolean;
begin
  select * into v_r from clinical.service_request as s where s.id = p_request_id for update;
  -- Only the ordering clinician (own active role that may practise, care relationship), never a break-glass access:
  -- the review is what opens a sensitive result to the patient.
  if v_r.id is null or auth.uid() is null or not identity.aal2() or not private.caller_active()
     or not private.owns_practitioner_role(v_r.practitioner_role_id) or not private.role_bookable(v_r.practitioner_role_id)
     or not private.has_care_relationship(v_r.patient_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_r.status <> 'released' then
    raise exception 'NOT_NOW' using errcode = '22023';
  end if;
  update clinical.service_request set status = 'reviewed', reviewed_by = auth.uid(), reviewed_at = now(),
    review_note = left(nullif(trim(p_note), ''), 1000)
  where id = v_r.id;
  v_sensitive := v_r.sensitive;
  perform private.log_event('amend', 'clinical', 'service_request', v_r.id, v_r.patient_id,
    p_reason => 'lab:reviewed', p_actor_role => 'clinician', p_purpose_of_use => 'care');
  if v_sensitive then
    perform private.notify_patient_side(v_r.patient_id, 'lab_result_available', 'clinical.service_request', v_r.id);
  end if;
end;
$$;
revoke execute on function api.review_lab_result(uuid, text) from public, anon;
grant execute on function api.review_lab_result(uuid, text) to authenticated;

-- ── Reading ─────────────────────────────────────────────────────────────────────────────────────
-- One request as JSON, with its current results (never the replaced ones) and documents.
create or replace function private.lab_request_json(p_r clinical.service_request, p_with_results boolean,
  p_audience text default 'staff')
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_r.id, 'status', p_r.status, 'priority', p_r.priority,
    -- The note is from the clinician to the laboratory: never shown to the patient side.
    'clinical_note', case when p_audience = 'patient' then null else p_r.clinical_note end,
    'created_at', p_r.created_at, 'rejection_reason', p_r.rejection_reason, 'released_at', p_r.released_at,
    'reviewed_at', p_r.reviewed_at, 'review_note', p_r.review_note, 'encounter_id', p_r.encounter_id,
    -- A sensitive test is not named to the patient side before the clinician's review (DRAFT, governance).
    'test', case when p_audience = 'patient' and p_r.sensitive and p_r.status <> 'reviewed'
      then jsonb_build_object('code', '', 'name_fr', 'Examen (résultat à voir avec votre soignant)',
        'name_en', 'Test (result to see with your clinician)', 'specimen_type', 'other', 'sensitive', true)
      else (select jsonb_build_object('code', c.code, 'name_fr', c.name_fr, 'name_en', c.name_en,
        'specimen_type', c.specimen_type, 'sensitive', p_r.sensitive) from lab.service_catalogue as c
        where c.id = p_r.catalogue_id) end,
    'lab', (select o.name from provider.organization as o where o.id = p_r.lab_organization_id),
    'label_code', (select s.label_code from lab.specimen as s where s.service_request_id = p_r.id),
    'results', case when p_with_results then coalesce((select jsonb_agg(jsonb_build_object('code', o.code,
        'label', o.label, 'value', o.value, 'unit', o.unit, 'reference_range', o.reference_range, 'flag', o.flag,
        'corrected', o.replaces_id is not null, 'entered_at', o.created_at) order by o.code)
      from lab.result_observation as o where o.service_request_id = p_r.id
        and not exists (select 1 from lab.result_observation as n where n.replaces_id = o.id)), '[]'::jsonb) end,
    'documents', case when p_with_results then coalesce((select jsonb_agg(d.path order by d.created_at)
      from lab.result_document as d where d.service_request_id = p_r.id), '[]'::jsonb) end);
$$;
revoke execute on function private.lab_request_json(clinical.service_request, boolean, text) from public, anon, authenticated;

/*
 * The laboratory's worklist (lab staff): open requests first (urgent, then oldest), with label, patient identity for
 * matching the specimen (name, birth date, JoRapha ID) and results. Audited per request shown.
 */
create or replace function api.lab_worklist(p_organization_id uuid, p_status text default 'open')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if not private.is_lab_staff(p_organization_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  with picked as (
    select r.* from clinical.service_request as r
    where r.lab_organization_id = p_organization_id
      and (p_status = 'all' or (p_status = 'open' and r.status in ('requested', 'collected', 'received', 'processing', 'resulted'))
           or r.status = p_status)
      and r.created_at > now() - interval '90 days'
    order by (r.priority = 'urgent') desc, r.created_at
    limit 200
  ), logged as (
    select p.*, private.log_event('read', 'clinical', 'service_request', p.id, p.patient_id, p_reason => 'lab_worklist',
      p_actor_role => 'lab_staff') as audit_id
    from picked as p
  )
  select coalesce(jsonb_agg(private.lab_request_json((select x from clinical.service_request as x where x.id = r.id), true) || jsonb_build_object(
      'patient', jsonb_build_object('family_name', pe.family_name, 'given_names', pe.given_names,
        'birth_date', pe.birth_date, 'birth_date_precision', pe.birth_date_precision, 'sex', pe.sex,
        'jorapha_id', pa.jorapha_id),
      'can_release', private.is_lab_validator(p_organization_id))
      order by (r.priority = 'urgent') desc, r.created_at), '[]'::jsonb)
  into v_rows
  from (select id, encounter_id, patient_id, practitioner_role_id, lab_organization_id, catalogue_id, priority,
          clinical_note, status, rejection_reason, released_by, released_at, reviewed_by, reviewed_at, review_note,
          created_at, updated_at, created_by, client_created_at, row_version from logged) as r
  join patient.patient as pa on pa.id = r.patient_id
  join identity.person as pe on pe.id = pa.person_id;
  return jsonb_build_object('as_of', now(), 'requests', v_rows);
end;
$$;
revoke execute on function api.lab_worklist(uuid, text) from public, anon;
grant execute on function api.lab_worklist(uuid, text) to authenticated;

/*
 * A patient's lab requests for a clinician with a care relationship: results only once released. Audited.
 */
create or replace function api.clinician_lab_results(p_patient_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2()
     or not private.has_care_relationship(p_patient_id) then
    perform private.log_event('read', 'clinical', 'service_request', null, p_outcome => 'denied');
    return jsonb_build_object('error', 'not_allowed');
  end if;
  perform private.log_event('read', 'clinical', 'service_request', null, p_patient_id, p_actor_role => 'clinician',
    p_purpose_of_use => 'care');
  return jsonb_build_object('requests', coalesce((select jsonb_agg(
      private.lab_request_json(r, r.status in ('released', 'reviewed')) order by r.created_at desc)
    from clinical.service_request as r where r.patient_id = p_patient_id), '[]'::jsonb));
end;
$$;
revoke execute on function api.clinician_lab_results(uuid) from public, anon;
grant execute on function api.clinician_lab_results(uuid) to authenticated;

/*
 * The patient's own results (or a dependant's, for a caregiver with view_results): only released ones, and a
 * sensitive test only after the clinician's review. Pending requests are listed without results. Audited.
 */
create or replace function api.my_lab_results(p_patient_id uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_patient uuid := coalesce(p_patient_id, (select pa.id from patient.patient as pa
    join identity.person as pe on pe.id = pa.person_id where pe.user_account_id = auth.uid() limit 1));
begin
  if auth.uid() is null or not private.caller_active() or v_patient is null
     or not (private.is_self_patient(v_patient) or private.is_caregiver_of(v_patient, 'view_results')) then
    perform private.log_event('read', 'clinical', 'service_request', null, p_outcome => 'denied');
    return jsonb_build_object('error', 'not_allowed');
  end if;
  perform private.log_event('read', 'clinical', 'service_request', null, v_patient,
    p_actor_role => case when private.is_self_patient(v_patient) then 'patient' else 'caregiver' end);
  return jsonb_build_object('requests', coalesce((select jsonb_agg(
      private.lab_request_json(r, r.status = 'reviewed' or (r.status = 'released' and not r.sensitive), 'patient')
      || jsonb_build_object('waiting_review', r.status = 'released' and r.sensitive)
      order by r.created_at desc)
    from clinical.service_request as r where r.patient_id = v_patient and r.status <> 'cancelled'), '[]'::jsonb));
end;
$$;
revoke execute on function api.my_lab_results(uuid) from public, anon;
grant execute on function api.my_lab_results(uuid) to authenticated;

-- Label lookup for printing and for scanning at reception (lab staff of the laboratory, or the ordering clinician).
create or replace function api.lab_label(p_request_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_r clinical.service_request;
begin
  select * into v_r from clinical.service_request as s where s.id = p_request_id;
  if v_r.id is null or not (private.is_lab_staff(v_r.lab_organization_id)
      or (identity.aal2() and private.owns_practitioner_role(v_r.practitioner_role_id))) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  perform private.log_event('export', 'clinical', 'service_request', v_r.id, v_r.patient_id, p_reason => 'lab_label');
  return private.lab_request_json(v_r, false) || jsonb_build_object('patient', (
    select jsonb_build_object('family_name', pe.family_name, 'given_names', pe.given_names, 'birth_date', pe.birth_date,
      'birth_date_precision', pe.birth_date_precision, 'jorapha_id', pa.jorapha_id)
    from patient.patient as pa join identity.person as pe on pe.id = pa.person_id where pa.id = v_r.patient_id));
end;
$$;
revoke execute on function api.lab_label(uuid) from public, anon;
grant execute on function api.lab_label(uuid) to authenticated;

-- Laboratories where the caller is lab staff or facility admin (for the portal's choice of laboratory).
create or replace function api.my_laboratories()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(distinct jsonb_build_object('id', o.id, 'name', o.name,
      'is_staff', private.is_lab_staff(o.id), 'is_validator', private.is_lab_validator(o.id),
      'is_admin', identity.has_role('facility_admin', o.id) and identity.aal2())), '[]'::jsonb)
  from identity.membership as m join provider.organization as o on o.id = m.organization_id
  where m.user_account_id = auth.uid() and m.status = 'active' and m.role in ('lab_staff', 'facility_admin')
    and o.kind = 'laboratory';
$$;
revoke execute on function api.my_laboratories() from public, anon;
grant execute on function api.my_laboratories() to authenticated;

-- ── Optional PDF of a result (private bucket, behind the malware-scanner gate) ─────────────────────
-- <request_id>/<uuid>.pdf → the request, or null for any other name.
create or replace function private.lab_document_request(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
    then split_part(p_name, '/', 1)::uuid end;
$$;
revoke execute on function private.lab_document_request(text) from public, anon;
grant execute on function private.lab_document_request(text) to authenticated;

-- Who may read a result document: lab staff of the laboratory; a clinician with a care relationship once released;
-- the patient side once visible (released, and reviewed for a sensitive test).
create or replace function private.can_read_lab_result(p_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from clinical.service_request as r
    where r.id = p_request_id and (
      private.is_lab_staff(r.lab_organization_id)
      or (r.status in ('released', 'reviewed') and identity.aal2() and private.has_care_relationship(r.patient_id))
      or ((r.status = 'reviewed' or (r.status = 'released' and not r.sensitive))
          and (private.is_self_patient(r.patient_id) or private.is_caregiver_of(r.patient_id, 'view_results')))));
$$;
revoke execute on function private.can_read_lab_result(uuid) from public, anon;
grant execute on function private.can_read_lab_result(uuid) to authenticated;

create or replace function private.may_upload_lab_document(p_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select g.uploads_enabled from provider.evidence_upload_gate as g limit 1), false)
    and exists (select 1 from clinical.service_request as r where r.id = p_request_id
                and r.status in ('received', 'processing', 'resulted') and private.is_lab_staff(r.lab_organization_id));
$$;
revoke execute on function private.may_upload_lab_document(uuid) from public, anon;
grant execute on function private.may_upload_lab_document(uuid) to authenticated;

-- Records an uploaded PDF on its request (lab staff, before release).
create or replace function api.attach_lab_document(p_request_id uuid, p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r clinical.service_request;
begin
  select * into v_r from clinical.service_request as s where s.id = p_request_id;
  if v_r.id is null or not private.may_upload_lab_document(v_r.id)
     or private.lab_document_request(p_path) is distinct from v_r.id then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if not exists (select 1 from storage.objects as o where o.bucket_id = 'lab-results' and o.name = p_path) then
    raise exception 'FILE_MISSING' using errcode = '22023';
  end if;
  insert into lab.result_document (service_request_id, path, uploaded_by) values (v_r.id, p_path, auth.uid())
  on conflict (path) do nothing;
  perform private.log_event('create', 'lab', 'result_document', v_r.id, v_r.patient_id, p_actor_role => 'lab_staff');
end;
$$;
revoke execute on function api.attach_lab_document(uuid, text) from public, anon;
grant execute on function api.attach_lab_document(uuid, text) to authenticated;

do $do$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'storage schema not present: lab-results bucket not created';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('lab-results', 'lab-results', false, 10485760, array['application/pdf'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
  execute 'drop policy if exists lab_results_insert on storage.objects';
  execute $p$
    create policy lab_results_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'lab-results' and private.lab_document_request(name) is not null
      and private.may_upload_lab_document(private.lab_document_request(name)))$p$;
  execute 'drop policy if exists lab_results_select on storage.objects';
  execute $p$
    create policy lab_results_select on storage.objects for select to authenticated
    using (bucket_id = 'lab-results' and private.lab_document_request(name) is not null
      and private.can_read_lab_result(private.lab_document_request(name)))$p$;
end;
$do$;

-- ── Portal reads for the laboratory's own settings ──────────────────────────────────────────────
-- All tests of a laboratory (active and retired), for its staff and facility admin.
create or replace function api.lab_catalogue(p_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.is_lab_staff(p_organization_id)
          or (identity.aal2() and private.caller_active() and identity.has_role('facility_admin', p_organization_id))) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'name_fr', c.name_fr,
      'name_en', c.name_en, 'specimen_type', c.specimen_type, 'sensitive', c.sensitive, 'price_xaf', c.price_xaf,
      'price_updated_at', c.price_updated_at, 'status', c.status) order by c.status, c.code)
    from lab.service_catalogue as c where c.organization_id = p_organization_id), '[]'::jsonb);
end;
$$;
revoke execute on function api.lab_catalogue(uuid) from public, anon;
grant execute on function api.lab_catalogue(uuid) to authenticated;

-- The laboratory's staff with their validator right, for its facility admin. Audited.
create or replace function api.lab_team(p_organization_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not (identity.aal2() and private.caller_active() and identity.has_role('facility_admin', p_organization_id)) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  perform private.log_event('read', 'lab', 'validator', null, p_reason => 'lab_team', p_actor_role => 'facility_admin');
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_account_id,
      'name', (select concat_ws(' ', upper(pe.family_name), pe.given_names) from identity.person as pe
               where pe.user_account_id = m.user_account_id limit 1),
      'validator', exists (select 1 from lab.validator as v where v.organization_id = p_organization_id
                           and v.user_account_id = m.user_account_id and v.status = 'active'))
      order by m.created_at)
    from identity.membership as m
    where m.organization_id = p_organization_id and m.role = 'lab_staff' and m.status = 'active'), '[]'::jsonb);
end;
$$;
revoke execute on function api.lab_team(uuid) from public, anon;
grant execute on function api.lab_team(uuid) to authenticated;
