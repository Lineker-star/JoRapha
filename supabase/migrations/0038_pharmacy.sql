-- 0038 — Pharmacy: prescription routing, pharmacist validation, dispensing, stock with freshness (playbook Step 5.2,
-- PRD-ID-008, RULE-08, Concept Note 5.1).
--
--   pharmacy.prescription_routing  the patient (or a caregiver who may manage the profile) sends a valid prescription to
--                                  ONE participating pharmacy (active, verified, kind pharmacy); the pharmacist
--                                  validates it, queries it (with a question) or declines it; the patient may withdraw it
--                                  and choose another pharmacy before anything is dispensed
--   clinical.medication_dispense   FHIR MedicationDispense, append-only; partial dispensing; the total can never exceed
--                                  the prescribed quantity (row lock on the prescription); the prescription becomes
--                                  "completed" when fully dispensed
--   pharmacy.stock_snapshot        append-only observations: item, band (available/low/out), price XAF, source, observed
--                                  time (device) and received time (server). Patients see the band WITH its age and
--                                  source; older than pharmacy.settings.freshness_hours (default 24) → "call to confirm".
--                                  Updates carry a client id, so a queued offline update is sent again safely.
--   medication reminders           in the app only (notification.outbox, ids and a template): push stays off until
--                                  ADR-004 is approved, SMS is prepared behind an adapter but off (Step 3.1 decision 9)
--
-- Only staff of the pharmacy a prescription was sent to see it: another pharmacy never does, and only while the
-- patient's consent covers that pharmacy (checked when sending and on every read, like referrals and labs).

create table if not exists pharmacy.settings (
  singleton boolean primary key default true check (singleton),
  freshness_hours integer not null default 24 check (freshness_hours between 1 and 168),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
insert into pharmacy.settings (singleton) values (true) on conflict do nothing;
alter table pharmacy.settings add column if not exists id uuid not null unique default gen_random_uuid();
select private.add_row_triggers('pharmacy.settings', array['freshness_hours']);
alter table pharmacy.settings enable row level security;
alter table pharmacy.settings force row level security;
revoke all on pharmacy.settings from public, anon, authenticated;

create or replace function private.freshness_hours()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.freshness_hours from pharmacy.settings as s limit 1), 24);
$$;
revoke execute on function private.freshness_hours() from public, anon, authenticated;

-- Staff of an active, verified pharmacy, with two-step sign-in.
create or replace function private.is_pharmacy_staff(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and private.caller_active() and identity.aal2()
    and identity.has_role('pharmacy_staff', p_organization_id)
    and exists (select 1 from provider.organization as o where o.id = p_organization_id and o.kind = 'pharmacy'
                and o.status = 'active' and o.verification_status = 'verified');
$$;
revoke execute on function private.is_pharmacy_staff(uuid) from public, anon;
grant execute on function private.is_pharmacy_staff(uuid) to authenticated;

-- A prescription that can still be dispensed: active and issued at most 90 days ago (same rule as its validity).
create or replace function private.prescription_dispensable(p_m clinical.medication_request)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_m.status = 'active' and p_m.created_at > now() - interval '90 days';
$$;
revoke execute on function private.prescription_dispensable(clinical.medication_request) from public, anon, authenticated;

-- ── Routing ─────────────────────────────────────────────────────────────────────────────────────
create table if not exists pharmacy.prescription_routing (
  id uuid primary key, -- client-generated (OFF-004)
  medication_request_id uuid not null references clinical.medication_request (id),
  patient_id uuid not null references patient.patient (id),
  pharmacy_organization_id uuid not null references provider.organization (id),
  status text not null default 'sent' check (status in ('sent', 'validated', 'queried', 'declined', 'withdrawn',
    'dispensing', 'completed')),
  note text check (char_length(note) <= 500),
  chosen_by uuid not null references identity.user_account (id),
  decided_by uuid references identity.user_account (id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint routing_decision_noted check (status not in ('queried', 'declined') or note is not null)
);
-- One live routing per prescription.
create unique index if not exists routing_one_live on pharmacy.prescription_routing (medication_request_id)
  where status in ('sent', 'validated', 'queried', 'dispensing');
create index if not exists routing_pharmacy_idx on pharmacy.prescription_routing (pharmacy_organization_id, status, created_at);
select private.add_row_triggers('pharmacy.prescription_routing', array['status', 'note', 'decided_by', 'decided_at']);
alter table pharmacy.prescription_routing enable row level security;
alter table pharmacy.prescription_routing force row level security;
revoke all on pharmacy.prescription_routing from public, anon, authenticated;

create table if not exists clinical.medication_dispense (
  id uuid primary key, -- client-generated (OFF-004)
  medication_request_id uuid not null references clinical.medication_request (id),
  routing_id uuid not null references pharmacy.prescription_routing (id),
  patient_id uuid not null references patient.patient (id),
  organization_id uuid not null references provider.organization (id),
  quantity numeric not null check (quantity > 0),
  note text check (char_length(note) <= 500),
  dispensed_by uuid not null references identity.user_account (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table clinical.medication_dispense is 'Dispensing (FHIR MedicationDispense). Append-only; written by api.dispense.';
create index if not exists dispense_request_idx on clinical.medication_dispense (medication_request_id);
select private.add_row_triggers('clinical.medication_dispense', '{}');
alter table clinical.medication_dispense enable row level security;
alter table clinical.medication_dispense force row level security;
revoke all on clinical.medication_dispense from public, anon, authenticated;

alter table notification.outbox drop constraint if exists outbox_template_code_check;
alter table notification.outbox add constraint outbox_template_code_check check (template_code in (
  'credential_expiring', 'credential_expired', 'verification_decision', 'practitioner_activated',
  'affiliation_requested', 'affiliation_decided', 'affiliation_withdrawn', 'role_ended', 'practitioner_suspended',
  'staff_activated', 'document_quarantined', 'directory_held', 'directory_dropped', 'directory_removal',
  'directory_restored', 'caregiver_requested', 'caregiver_decided', 'identity_correction_decided',
  'availability_requested', 'availability_decided', 'appointment_requested', 'appointment_confirmed',
  'appointment_declined', 'appointment_cancelled', 'appointment_reminder_24h', 'appointment_reminder_1h',
  'referral_received', 'referral_status', 'referral_unanswered', 'prescription_cancelled', 'consultation_message',
  'lab_request_received', 'lab_result_released', 'lab_result_available', 'lab_specimen_rejected',
  'prescription_received', 'prescription_decided', 'medication_dispensed', 'medication_reminder'));
alter table notification.outbox drop constraint if exists outbox_entity_table_check;
alter table notification.outbox add constraint outbox_entity_table_check check (entity_table in (
  'provider.credential', 'provider.practitioner', 'provider.verification_review', 'provider.affiliation',
  'provider.practitioner_role', 'provider.directory_state', 'provider.directory_removal',
  'patient.related_person', 'patient.identity_correction', 'patient.access_request',
  'scheduling.availability_rule', 'scheduling.appointment', 'referral.referral', 'clinical.medication_request',
  'clinical.service_request', 'pharmacy.prescription_routing'));

-- Participating pharmacies the patient can choose (reference data without personal data).
create or replace function api.participating_pharmacies()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when auth.uid() is null then '[]'::jsonb else coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id, 'name', o.name, 'phone', o.phone) order by o.name), '[]'::jsonb) end
  from provider.organization as o
  where o.kind = 'pharmacy' and o.status = 'active' and o.verification_status = 'verified';
$$;
revoke execute on function api.participating_pharmacies() from public, anon;
grant execute on function api.participating_pharmacies() to authenticated;

/*
 * The patient (or a caregiver allowed to manage the profile) sends a valid prescription to one participating pharmacy.
 * A live routing elsewhere must be withdrawn first (nothing dispensed yet). The id comes from the device (OFF-004).
 */
create or replace function api.send_prescription(p_id uuid, p_prescription_id uuid, p_pharmacy_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m clinical.medication_request;
  v_existing pharmacy.prescription_routing;
begin
  select * into v_m from clinical.medication_request as m where m.id = p_prescription_id;
  if auth.uid() is null or not private.caller_active() or v_m.id is null or not private.may_manage_profile(v_m.patient_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  -- Locked only once the caller is known to act for this patient.
  select * into v_m from clinical.medication_request as m where m.id = p_prescription_id for update;
  select * into v_existing from pharmacy.prescription_routing as r where r.id = p_id;
  if v_existing.id is not null then
    if v_existing.medication_request_id = v_m.id and v_existing.pharmacy_organization_id = p_pharmacy_id then
      return jsonb_build_object('id', v_existing.id, 'replayed', true);
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if not private.prescription_dispensable(v_m) then
    raise exception 'PRESCRIPTION_NOT_VALID' using errcode = '22023';
  end if;
  if not exists (select 1 from provider.organization as o where o.id = p_pharmacy_id and o.kind = 'pharmacy'
                 and o.status = 'active' and o.verification_status = 'verified') then
    raise exception 'PHARMACY_UNAVAILABLE' using errcode = '22023';
  end if;
  -- The pharmacy receives identity and the prescription: the patient's consent must cover it.
  if not private.has_active_consent(v_m.patient_id, 'platform_care', p_pharmacy_id, null) then
    raise exception 'CONSENT_REQUIRED' using errcode = '42501';
  end if;
  if exists (select 1 from pharmacy.prescription_routing as r where r.medication_request_id = v_m.id
             and r.status in ('sent', 'validated', 'queried', 'dispensing')) then
    raise exception 'ALREADY_SENT' using errcode = '22023';
  end if;
  if (select coalesce(sum(d.quantity), 0) from clinical.medication_dispense as d where d.medication_request_id = v_m.id)
     >= v_m.quantity then
    raise exception 'ALREADY_DISPENSED' using errcode = '22023';
  end if;
  insert into pharmacy.prescription_routing (id, medication_request_id, patient_id, pharmacy_organization_id, chosen_by)
  values (p_id, v_m.id, v_m.patient_id, p_pharmacy_id, auth.uid());
  perform private.log_event('create', 'pharmacy', 'prescription_routing', p_id, v_m.patient_id,
    p_actor_role => case when private.is_self_patient(v_m.patient_id) then 'patient' else 'caregiver' end);
  perform private.notify_org_role(p_pharmacy_id, 'pharmacy_staff', 'prescription_received',
    'pharmacy.prescription_routing', p_id);
  return jsonb_build_object('id', p_id);
end;
$$;
revoke execute on function api.send_prescription(uuid, uuid, uuid) from public, anon;
grant execute on function api.send_prescription(uuid, uuid, uuid) to authenticated;

-- The patient side withdraws a routing before anything was dispensed (to choose another pharmacy).
create or replace function api.withdraw_prescription(p_routing_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r pharmacy.prescription_routing;
begin
  select * into v_r from pharmacy.prescription_routing as r where r.id = p_routing_id for update;
  if v_r.id is null or auth.uid() is null or not private.may_manage_profile(v_r.patient_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_r.status not in ('sent', 'validated', 'queried', 'declined') then
    raise exception 'NOT_NOW' using errcode = '22023';
  end if;
  update pharmacy.prescription_routing set status = 'withdrawn' where id = v_r.id;
  perform private.log_event('end', 'pharmacy', 'prescription_routing', v_r.id, v_r.patient_id,
    p_actor_role => case when private.is_self_patient(v_r.patient_id) then 'patient' else 'caregiver' end);
end;
$$;
revoke execute on function api.withdraw_prescription(uuid) from public, anon;
grant execute on function api.withdraw_prescription(uuid) to authenticated;

-- The pharmacist validates, queries (question for the prescriber/patient) or declines (with a note).
create or replace function api.pharmacy_decide(p_routing_id uuid, p_decision text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r pharmacy.prescription_routing;
begin
  select * into v_r from pharmacy.prescription_routing as r where r.id = p_routing_id for update;
  if v_r.id is null or not private.is_pharmacy_staff(v_r.pharmacy_organization_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if not private.has_active_consent(v_r.patient_id, 'platform_care', v_r.pharmacy_organization_id, null) then
    raise exception 'CONSENT_REQUIRED' using errcode = '42501';
  end if;
  if p_decision not in ('validated', 'queried', 'declined') then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  if v_r.status not in ('sent', 'queried', 'validated') or (p_decision = 'validated' and v_r.status = 'validated') then
    raise exception 'NOT_NOW' using errcode = '22023';
  end if;
  if p_decision in ('queried', 'declined') and char_length(coalesce(trim(p_note), '')) < 3 then
    raise exception 'NOTE_REQUIRED' using errcode = '22023';
  end if;
  update pharmacy.prescription_routing set status = p_decision, note = left(nullif(trim(p_note), ''), 500),
    decided_by = auth.uid(), decided_at = now()
  where id = v_r.id;
  perform private.log_event('amend', 'pharmacy', 'prescription_routing', v_r.id, v_r.patient_id,
    p_reason => 'pharmacy:' || p_decision, p_actor_role => 'pharmacy_staff');
  perform private.notify_patient_side(v_r.patient_id, 'prescription_decided', 'pharmacy.prescription_routing', v_r.id);
end;
$$;
revoke execute on function api.pharmacy_decide(uuid, text, text) from public, anon;
grant execute on function api.pharmacy_decide(uuid, text, text) to authenticated;

/*
 * Dispenses a quantity of a validated prescription at this pharmacy. Partial dispensing is allowed; the total never
 * exceeds the prescribed quantity (the prescription row is locked). Fully dispensed → routing and prescription
 * completed. The id comes from the device: a resent dispense is the same one (OFF-004).
 */
create or replace function api.dispense(p_id uuid, p_routing_id uuid, p_quantity numeric, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r pharmacy.prescription_routing;
  v_m clinical.medication_request;
  v_existing clinical.medication_dispense;
  v_done numeric;
begin
  select * into v_r from pharmacy.prescription_routing as r where r.id = p_routing_id;
  if v_r.id is null or not private.is_pharmacy_staff(v_r.pharmacy_organization_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_existing from clinical.medication_dispense as d where d.id = p_id;
  if v_existing.id is not null then
    if v_existing.routing_id = v_r.id and v_existing.quantity = p_quantity then
      return jsonb_build_object('id', v_existing.id, 'replayed', true);
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  -- Lock order: routing, then prescription (withdraw/decide lock only the routing; send locks only the prescription).
  select * into v_r from pharmacy.prescription_routing as r where r.id = p_routing_id for update;
  select * into v_m from clinical.medication_request as m where m.id = v_r.medication_request_id for update;
  if not private.has_active_consent(v_r.patient_id, 'platform_care', v_r.pharmacy_organization_id, null) then
    raise exception 'CONSENT_REQUIRED' using errcode = '42501';
  end if;
  if v_r.status not in ('validated', 'dispensing') then
    raise exception 'NOT_VALIDATED' using errcode = '22023';
  end if;
  if not private.prescription_dispensable(v_m) then
    raise exception 'PRESCRIPTION_NOT_VALID' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  select coalesce(sum(d.quantity), 0) into v_done from clinical.medication_dispense as d
  where d.medication_request_id = v_m.id
    and not exists (select 1 from clinical.medication_dispense_correction as c where c.dispense_id = d.id);
  if v_done + p_quantity > v_m.quantity then
    raise exception 'EXCEEDS_PRESCRIPTION' using errcode = '22023';
  end if;
  insert into clinical.medication_dispense (id, medication_request_id, routing_id, patient_id, organization_id, quantity,
    note, dispensed_by)
  values (p_id, v_m.id, v_r.id, v_m.patient_id, v_r.pharmacy_organization_id, p_quantity,
    left(nullif(trim(p_note), ''), 500), auth.uid());
  if v_done + p_quantity = v_m.quantity then
    update pharmacy.prescription_routing set status = 'completed' where id = v_r.id;
    update clinical.medication_request set status = 'completed', status_reason = 'Fully dispensed',
      status_changed_at = now() where id = v_m.id;
  else
    update pharmacy.prescription_routing set status = 'dispensing' where id = v_r.id and status <> 'dispensing';
  end if;
  perform private.log_event('create', 'clinical', 'medication_dispense', p_id, v_m.patient_id,
    p_actor_role => 'pharmacy_staff');
  perform private.notify_patient_side(v_m.patient_id, 'medication_dispensed', 'pharmacy.prescription_routing', v_r.id);
  return jsonb_build_object('id', p_id, 'dispensed', v_done + p_quantity, 'prescribed', v_m.quantity);
end;
$$;
revoke execute on function api.dispense(uuid, uuid, numeric, text) from public, anon;
grant execute on function api.dispense(uuid, uuid, numeric, text) to authenticated;

-- A dispense recorded by mistake (wrong quantity, wrong patient) is marked in error with author and reason (RULE-04):
-- the original stays, and it no longer counts toward the prescribed total.
create table if not exists clinical.medication_dispense_correction (
  id uuid primary key default gen_random_uuid(),
  dispense_id uuid not null unique references clinical.medication_dispense (id),
  reason text not null check (char_length(reason) between 5 and 500),
  corrected_by uuid not null references identity.user_account (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
select private.add_row_triggers('clinical.medication_dispense_correction', '{}');
alter table clinical.medication_dispense_correction enable row level security;
alter table clinical.medication_dispense_correction force row level security;
revoke all on clinical.medication_dispense_correction from public, anon, authenticated;

create or replace function api.mark_dispense_in_error(p_dispense_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d clinical.medication_dispense;
begin
  select * into v_d from clinical.medication_dispense as d where d.id = p_dispense_id;
  if v_d.id is null or not private.is_pharmacy_staff(v_d.organization_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if char_length(coalesce(trim(p_reason), '')) < 5 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  -- Same lock order as api.dispense.
  perform 1 from pharmacy.prescription_routing as r where r.id = v_d.routing_id for update;
  perform 1 from clinical.medication_request as m where m.id = v_d.medication_request_id for update;
  insert into clinical.medication_dispense_correction (dispense_id, reason, corrected_by)
  values (v_d.id, trim(p_reason), auth.uid())
  on conflict (dispense_id) do nothing;
  -- Something is left again: the prescription and routing are back to being dispensed.
  update clinical.medication_request set status = 'active', status_reason = 'Dispense corrected: ' || left(trim(p_reason), 450),
    status_changed_at = now() where id = v_d.medication_request_id and status = 'completed';
  update pharmacy.prescription_routing set status = 'dispensing' where id = v_d.routing_id and status = 'completed';
  perform private.log_event('amend', 'clinical', 'medication_dispense', v_d.id, v_d.patient_id,
    p_reason => 'entered in error', p_actor_role => 'pharmacy_staff');
end;
$$;
revoke execute on function api.mark_dispense_in_error(uuid, text) from public, anon;
grant execute on function api.mark_dispense_in_error(uuid, text) to authenticated;

-- The pharmacy's queue: prescriptions sent to THIS pharmacy only, with what the pharmacist needs. Audited per row.
create or replace function api.pharmacy_queue(p_organization_id uuid, p_status text default 'open')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if not private.is_pharmacy_staff(p_organization_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  with picked as (
    select r.* from pharmacy.prescription_routing as r
    where r.pharmacy_organization_id = p_organization_id
      and private.has_active_consent(r.patient_id, 'platform_care', p_organization_id, null)
      and (r.status in ('sent', 'validated', 'queried', 'dispensing')
           or (p_status = 'all' and r.status = 'completed'))
      and r.created_at > now() - interval '120 days'
    order by r.created_at desc
    limit 200
  ), logged as (
    select p.*, private.log_event('read', 'pharmacy', 'prescription_routing', p.id, p.patient_id,
      p_reason => 'pharmacy_queue', p_actor_role => 'pharmacy_staff') as audit_id
    from picked as p
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'routing_id', l.id, 'status', l.status, 'note', l.note, 'sent_at', l.created_at,
      'prescription', jsonb_build_object('id', m.id, 'verification_code', m.verification_code,
        'code', m.code, 'medicine', (select jsonb_build_object('display_fr', c.display_fr, 'display_en', c.display_en)
          from content.code_system as c where c.system = m.code_system and c.code = m.code),
        'dose', m.dose, 'route', m.route, 'frequency', m.frequency, 'duration_days', m.duration_days,
        'quantity', m.quantity, 'quantity_unit', m.quantity_unit, 'instructions', m.instructions,
        'issued_on', m.created_at, 'valid', private.prescription_dispensable(m),
        'prescriber', private.role_display(m.authorized_by_role_id)),
      'dispensed', coalesce((select sum(d.quantity) from clinical.medication_dispense as d
                             where d.medication_request_id = m.id and not exists (
                               select 1 from clinical.medication_dispense_correction as c where c.dispense_id = d.id)), 0),
      'patient', jsonb_build_object('family_name', pe.family_name, 'given_names', pe.given_names,
        'birth_date', pe.birth_date, 'birth_date_precision', pe.birth_date_precision, 'sex', pe.sex,
        'jorapha_id', pa.jorapha_id))
      order by l.created_at desc), '[]'::jsonb)
  into v_rows
  from logged as l
  join clinical.medication_request as m on m.id = l.medication_request_id
  join patient.patient as pa on pa.id = l.patient_id
  join identity.person as pe on pe.id = pa.person_id;
  return jsonb_build_object('as_of', now(), 'items', v_rows);
end;
$$;
revoke execute on function api.pharmacy_queue(uuid, text) from public, anon;
grant execute on function api.pharmacy_queue(uuid, text) to authenticated;

-- The patient side's view of where their prescriptions were sent and what happened. Audited.
create or replace function api.my_prescription_routing(p_patient_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active()
     or not (private.is_self_patient(p_patient_id) or private.is_caregiver_of(p_patient_id, 'view_record')) then
    perform private.log_event('read', 'pharmacy', 'prescription_routing', null, p_outcome => 'denied');
    return jsonb_build_object('error', 'not_allowed');
  end if;
  perform private.log_event('read', 'pharmacy', 'prescription_routing', null, p_patient_id,
    p_actor_role => case when private.is_self_patient(p_patient_id) then 'patient' else 'caregiver' end);
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object(
      'routing_id', r.id, 'prescription_id', r.medication_request_id, 'status', r.status, 'note', r.note,
      'pharmacy', o.name, 'pharmacy_phone', o.phone, 'sent_at', r.created_at, 'decided_at', r.decided_at,
      'dispensed', coalesce((select sum(d.quantity) from clinical.medication_dispense as d
                             where d.routing_id = r.id), 0)) order by r.created_at desc)
    from pharmacy.prescription_routing as r join provider.organization as o on o.id = r.pharmacy_organization_id
    where r.patient_id = p_patient_id), '[]'::jsonb));
end;
$$;
revoke execute on function api.my_prescription_routing(uuid) from public, anon;
grant execute on function api.my_prescription_routing(uuid) to authenticated;

-- ── Stock with freshness (RULE-08) ──────────────────────────────────────────────────────────────
create table if not exists pharmacy.stock_snapshot (
  id uuid primary key, -- client-generated: a queued offline update is sent again safely
  organization_id uuid not null references provider.organization (id),
  code_system text not null default 'jorapha-eml' check (code_system = 'jorapha-eml'),
  item_code text not null,
  band text not null check (band in ('available', 'low', 'out')),
  price_xaf integer check (price_xaf >= 0),
  source text not null check (source in ('pharmacy', 'partner_feed')),
  observed_at timestamptz not null, -- when the pharmacist looked (device clock, kept as given)
  recorded_by uuid references identity.user_account (id),
  created_at timestamptz not null default now(), -- when the server received it
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  foreign key (code_system, item_code) references content.code_system (system, code)
);
create index if not exists stock_latest_idx on pharmacy.stock_snapshot (organization_id, item_code, observed_at desc);
select private.add_row_triggers('pharmacy.stock_snapshot', '{}');
alter table pharmacy.stock_snapshot enable row level security;
alter table pharmacy.stock_snapshot force row level security;
revoke all on pharmacy.stock_snapshot from public, anon, authenticated;

/*
 * Records what the pharmacist sees on the shelf. observed_at is when they looked (an offline update keeps that time;
 * it cannot be in the future); the age shown to patients counts from it, so a late upload is shown as old.
 */
create or replace function api.update_stock(p_id uuid, p_organization_id uuid, p_item_code text, p_band text,
  p_price_xaf integer default null, p_observed_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing pharmacy.stock_snapshot;
  v_observed timestamptz := least(coalesce(p_observed_at, now()), now());
begin
  if not private.is_pharmacy_staff(p_organization_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_existing from pharmacy.stock_snapshot as s where s.id = p_id;
  if v_existing.id is not null then
    if v_existing.organization_id = p_organization_id and v_existing.item_code = p_item_code
       and v_existing.band = p_band then
      return jsonb_build_object('id', v_existing.id, 'replayed', true);
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if p_band is null or p_band not in ('available', 'low', 'out') or v_observed < now() - interval '30 days' then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  begin
    insert into pharmacy.stock_snapshot (id, organization_id, item_code, band, price_xaf, source, observed_at, recorded_by)
    values (p_id, p_organization_id, p_item_code, p_band, p_price_xaf, 'pharmacy', v_observed, auth.uid());
  exception when foreign_key_violation or check_violation then
    raise exception 'INVALID' using errcode = '22023';
  end;
  perform private.log_event('create', 'pharmacy', 'stock_snapshot', p_id, p_actor_role => 'pharmacy_staff');
  return jsonb_build_object('id', p_id, 'observed_at', v_observed);
end;
$$;
revoke execute on function api.update_stock(uuid, uuid, text, text, integer, timestamptz) from public, anon;
grant execute on function api.update_stock(uuid, uuid, text, text, integer, timestamptz) to authenticated;

/*
 * Latest stock per item for one pharmacy or one medicine across pharmacies, never a bare "in stock": each row has its
 * band, price, source, observed time, age in hours and "stale" when older than the freshness threshold. Public stock
 * is reference data without personal data (any signed-in user).
 */
create or replace function api.pharmacy_stock(p_organization_id uuid default null, p_item_code text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when auth.uid() is null then jsonb_build_object('items', '[]'::jsonb) else jsonb_build_object(
    'freshness_hours', private.freshness_hours(),
    'items', coalesce(jsonb_agg(jsonb_build_object(
      'pharmacy_id', o.id, 'pharmacy', o.name, 'phone', o.phone, 'item_code', s.item_code,
      'medicine', (select jsonb_build_object('display_fr', c.display_fr, 'display_en', c.display_en)
        from content.code_system as c where c.system = s.code_system and c.code = s.item_code),
      'band', s.band, 'price_xaf', s.price_xaf, 'source', s.source, 'observed_at', s.observed_at,
      'age_hours', floor(extract(epoch from now() - s.observed_at) / 3600),
      'stale', s.observed_at < now() - make_interval(hours => private.freshness_hours()))
      order by o.name, s.item_code), '[]'::jsonb)) end
  from (select distinct on (x.organization_id, x.item_code) x.*
        from pharmacy.stock_snapshot as x
        where (p_organization_id is null or x.organization_id = p_organization_id)
          and (p_item_code is null or x.item_code = p_item_code)
        order by x.organization_id, x.item_code, x.observed_at desc, x.created_at desc) as s
  join provider.organization as o on o.id = s.organization_id
  where o.kind = 'pharmacy' and o.status = 'active' and o.verification_status = 'verified';
$$;
revoke execute on function api.pharmacy_stock(uuid, text) from public, anon;
grant execute on function api.pharmacy_stock(uuid, text) to authenticated;

-- Pharmacies where the caller is staff (for the portal's choice of pharmacy).
create or replace function api.my_pharmacies()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(distinct jsonb_build_object('id', o.id, 'name', o.name,
      'is_staff', private.is_pharmacy_staff(o.id))), '[]'::jsonb)
  from identity.membership as m join provider.organization as o on o.id = m.organization_id
  where m.user_account_id = auth.uid() and m.status = 'active' and m.role = 'pharmacy_staff' and o.kind = 'pharmacy';
$$;
revoke execute on function api.my_pharmacies() from public, anon;
grant execute on function api.my_pharmacies() to authenticated;

-- ── Medication reminders (in the app only) ──────────────────────────────────────────────────────
/*
 * Once a day, a reminder notice for each patient with a medicine dispensed within its duration (ids and a template:
 * never the medicine name). Push stays off (ADR-004) and SMS is prepared behind the notification adapter but off;
 * the app shows these in its notices.
 */
create or replace function private.medication_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_due record;
  v_count integer := 0;
begin
  for v_due in
    select distinct on (m.id) m.id, m.patient_id, d.routing_id
    from clinical.medication_request as m
    join clinical.medication_dispense as d on d.medication_request_id = m.id
    where m.status in ('active', 'completed')
      and private.douala_date(d.created_at) + m.duration_days > private.douala_date(now())
    order by m.id, d.created_at
  loop
    perform private.notify_patient_side(v_due.patient_id, 'medication_reminder', 'pharmacy.prescription_routing',
      v_due.routing_id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke execute on function private.medication_reminders() from public, anon, authenticated;
select cron.schedule('medication-reminders', '0 6 * * *', $$select private.medication_reminders()$$);
