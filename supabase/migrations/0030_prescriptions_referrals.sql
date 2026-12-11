-- 0030 — Prescriptions and referrals with tracked outcomes (playbook Step 3.4, PRD-ID-006, BR-005, BR-007).
--
--   1. clinical.medication_request: prescriptions from the essential-medicines list by the clinician of an open,
--      identity-checked encounter (an active verified clinician: the same rules as any chart entry, 0029). The
--      medicine is checked against the patient's recorded allergies (content.allergen_medicine): a match needs an
--      explicit override reason. Each prescription has a random verification code for the QR code; the public check
--      (api.verify_prescription) shows validity, prescriber, date, medicine and quantity, never the patient or a
--      diagnosis.
--   2. referral.referral: draft -> sent -> accepted | declined -> appointment_booked -> attended ->
--      outcome_recorded -> closed, plus expired (unanswered or unused) and cancelled (withdrawn by the referrer).
--      Each step is allowed to one side only (referring clinician / receiving facility), recorded in
--      referral.referral_event, audited and notified (ids only). Sending needs the patient's care consent.
--   3. pg_cron every 15 minutes: referrals not accepted in time (emergency 1 h, urgent 4 h, routine 48 h) alert the
--      referring clinician and the receiving facility once; referrals past their expiry are expired. Both are
--      audited. api.open_referrals_report gives facility admins their open referrals.
--
-- DRAFT content for clinical governance: the allergen -> medicine list, the same-ingredient match for allergies
-- recorded against a medicine, the 90-day prescription validity, the alert delays and the 30-day referral expiry
-- (docs/build-status.md).

-- ── 0. Allergen -> medicine list (governed content) ─────────────────────────────────────────────
create table if not exists content.allergen_medicine (
  allergen_system text not null default 'jorapha-allergen' check (allergen_system = 'jorapha-allergen'),
  allergen_code text not null,
  medicine_system text not null default 'jorapha-eml' check (medicine_system = 'jorapha-eml'),
  medicine_code text not null,
  governance_ref text not null,
  primary key (allergen_code, medicine_code),
  foreign key (allergen_system, allergen_code) references content.code_system (system, code),
  foreign key (medicine_system, medicine_code) references content.code_system (system, code)
);
comment on table content.allergen_medicine is
  'Medicines that match a recorded allergy (prescribing warning). Reference data, readable by signed-in users.';
alter table content.allergen_medicine enable row level security;
alter table content.allergen_medicine force row level security;
revoke all on content.allergen_medicine from public, anon, authenticated;
grant select on content.allergen_medicine to authenticated, service_role;
drop policy if exists allergen_medicine_select on content.allergen_medicine;
-- Reference data (no personal data): every signed-in user may read it.
create policy allergen_medicine_select on content.allergen_medicine for select to authenticated using (true);

insert into content.allergen_medicine (allergen_code, medicine_code, governance_ref) values
  ('penicillins', 'amoxicillin-500-cap', 'DRAFT starter list (0030) - needs clinical governance approval'),
  ('penicillins', 'amoxicillin-250-susp', 'DRAFT starter list (0030) - needs clinical governance approval'),
  ('penicillins', 'ceftriaxone-1g-inj', 'DRAFT starter list (0030) - cross-reactivity, needs clinical governance approval'),
  ('cephalosporins', 'ceftriaxone-1g-inj', 'DRAFT starter list (0030) - needs clinical governance approval'),
  ('sulfonamides', 'cotrimoxazole-480-tab', 'DRAFT starter list (0030) - needs clinical governance approval'),
  ('nsaids', 'ibuprofen-400-tab', 'DRAFT starter list (0030) - needs clinical governance approval'),
  ('aspirin', 'ibuprofen-400-tab', 'DRAFT starter list (0030) - cross-reactivity, needs clinical governance approval'),
  ('artemisinins', 'artemether-lumefantrine-20-120-tab', 'DRAFT starter list (0030) - needs clinical governance approval'),
  ('artemisinins', 'artesunate-60-inj', 'DRAFT starter list (0030) - needs clinical governance approval')
on conflict do nothing;

-- ── 1. Prescriptions ────────────────────────────────────────────────────────────────────────────
create table if not exists clinical.medication_request (
  id uuid primary key,
  patient_id uuid not null references patient.patient (id),
  encounter_id uuid not null references clinical.encounter (id),
  code_system text not null default 'jorapha-eml' check (code_system = 'jorapha-eml'),
  code text not null,
  dose text not null check (char_length(dose) between 1 and 100),
  route text not null check (route in ('oral', 'iv', 'im', 'sc', 'inhaled', 'topical', 'rectal', 'vaginal', 'other')),
  frequency text not null check (char_length(frequency) between 1 and 100),
  duration_days integer not null check (duration_days between 1 and 365),
  quantity numeric not null check (quantity > 0 and quantity <= 10000),
  quantity_unit text not null check (char_length(quantity_unit) between 1 and 30),
  instructions text check (char_length(instructions) <= 500),
  allergy_override_reason text check (char_length(allergy_override_reason) between 5 and 500),
  authorized_by_role_id uuid not null references provider.practitioner_role (id),
  verification_code text not null unique check (verification_code ~ '^[A-Z2-9]{12}$'),
  status text not null default 'active' check (status in ('active', 'cancelled', 'completed', 'entered_in_error')),
  status_reason text check (char_length(status_reason) between 5 and 500),
  status_changed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  foreign key (code_system, code) references content.code_system (system, code)
);
comment on table clinical.medication_request is
  'Prescriptions (FHIR MedicationRequest). Append-only except the status (cancelled with a reason, RULE-04).';
create index if not exists medication_request_patient_idx on clinical.medication_request (patient_id, created_at desc);
select private.add_row_triggers('clinical.medication_request', array['status', 'status_reason', 'status_changed_at']);
alter table clinical.medication_request enable row level security;
alter table clinical.medication_request force row level security;
revoke all on clinical.medication_request from public, anon, authenticated;
grant select on clinical.medication_request to authenticated, service_role;
drop policy if exists medication_request_select on clinical.medication_request;
create policy medication_request_select on clinical.medication_request for select to authenticated
  using (private.can_read_clinical(patient_id));

-- 12 characters from an alphabet without look-alikes (no 0/O, 1/I/L): about 2^59 codes, not guessable.
create or replace function private.new_verification_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
  v_bytes bytea := extensions.gen_random_bytes(12);
  v_code text := '';
begin
  for i in 0..11 loop
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 30) + 1, 1);
  end loop;
  return v_code;
end;
$$;
revoke execute on function private.new_verification_code() from public, anon, authenticated;

-- Active allergies of the patient (current versions only) that match a medicine.
create or replace function private.allergy_conflicts(p_patient_id uuid, p_medicine_code text)
returns table (allergen_code text, display_fr text, display_en text, criticality text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct a.code, c.display_fr, c.display_en, a.criticality
  from clinical.allergy_intolerance as a
  join content.code_system as c on c.system = a.code_system and c.code = a.code
  where a.patient_id = p_patient_id and a.clinical_status = 'active'
    and not exists (select 1 from clinical.amendment as m
                    where m.entity_table = 'allergy_intolerance' and m.target_id = a.id)
    and (
      -- an allergen class mapped to this medicine (content.allergen_medicine)
      (a.code_system = 'jorapha-allergen'
       and exists (select 1 from content.allergen_medicine as am
                   where am.allergen_code = a.code and am.medicine_code = p_medicine_code))
      -- an allergy recorded against a medicine: the same medicine, or one sharing its first ingredient word
      -- (amoxicillin-500-cap and amoxicillin-250-susp). DRAFT rule for clinical governance.
      or (a.code_system = 'jorapha-eml'
          and (a.code = p_medicine_code or split_part(a.code, '-', 1) = split_part(p_medicine_code, '-', 1)
               -- and through the allergen classes of that medicine (amoxicillin -> penicillins -> ceftriaxone)
               or exists (select 1 from content.allergen_medicine as m1
                          join content.allergen_medicine as m2 on m2.allergen_code = m1.allergen_code
                          where m1.medicine_code = a.code and m2.medicine_code = p_medicine_code))));
$$;
revoke execute on function private.allergy_conflicts(uuid, text) from public, anon, authenticated;

-- Warning before prescribing: the allergies a medicine matches, for the clinician of the encounter.
create or replace function api.prescription_allergy_check(p_encounter_id uuid, p_code text)
returns table (allergen_code text, display_fr text, display_en text, criticality text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e clinical.encounter := private.documenting_encounter(p_encounter_id);
begin
  return query select * from private.allergy_conflicts(v_e.patient_id, p_code);
end;
$$;
revoke execute on function api.prescription_allergy_check(uuid, text) from public, anon;
grant execute on function api.prescription_allergy_check(uuid, text) to authenticated;

/*
 * Prescribes one medicine. Same conditions as any chart entry (own open encounter, identity checked, MFA, a clinician
 * who may practise at a verified facility). A medicine matching a recorded allergy is refused with ALLERGY_CONFLICT
 * unless an override reason (5+ characters) is given. The id comes from the device: sending it again returns the same
 * prescription (OFF-004).
 */
create or replace function api.prescribe(p_id uuid, p_encounter_id uuid, p_data jsonb,
  p_allergy_override_reason text default null, p_acknowledged_allergens text[] default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e clinical.encounter;
  v_existing clinical.medication_request;
  v_code text := nullif(trim(p_data ->> 'code'), '');
  v_override text := nullif(trim(p_allergy_override_reason), '');
  v_has_conflict boolean;
  v_verification text;
begin
  if p_id is null or p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  v_e := private.documenting_encounter(p_encounter_id);
  select * into v_existing from clinical.medication_request as m where m.id = p_id;
  if v_existing.id is not null then
    if v_existing.patient_id = v_e.patient_id and v_existing.created_by = auth.uid() then
      return jsonb_build_object('id', v_existing.id, 'verification_code', v_existing.verification_code);
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if v_code is null or not exists (select 1 from content.code_system as c
                                   where c.system = 'jorapha-eml' and c.code = v_code and c.status = 'active') then
    raise exception 'CODE_INVALID' using errcode = '22023';
  end if;
  v_has_conflict := exists (select 1 from private.allergy_conflicts(v_e.patient_id, v_code));
  -- An override counts only with a reason AND the list of allergies the clinician was shown: every current
  -- conflict must be in it, so a reason typed in advance never silently overrides an allergy nobody saw.
  if v_has_conflict and (char_length(coalesce(v_override, '')) < 5
      or exists (select 1 from private.allergy_conflicts(v_e.patient_id, v_code) as c
                 where not c.allergen_code = any (coalesce(p_acknowledged_allergens, '{}'::text[])))) then
    raise exception 'ALLERGY_CONFLICT' using errcode = '22023';
  end if;
  loop
    v_verification := private.new_verification_code();
    exit when not exists (select 1 from clinical.medication_request as m where m.verification_code = v_verification);
  end loop;
  begin
    insert into clinical.medication_request (id, patient_id, encounter_id, code, dose, route, frequency,
      duration_days, quantity, quantity_unit, instructions, allergy_override_reason, authorized_by_role_id,
      verification_code)
    values (p_id, v_e.patient_id, v_e.id, v_code, trim(p_data ->> 'dose'), p_data ->> 'route',
      trim(p_data ->> 'frequency'), (p_data ->> 'duration_days')::integer, (p_data ->> 'quantity')::numeric,
      trim(p_data ->> 'quantity_unit'), nullif(trim(p_data ->> 'instructions'), ''),
      case when v_has_conflict then v_override end, v_e.practitioner_role_id, v_verification);
  exception
    when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
      raise exception 'INVALID' using errcode = '22023';
  end;
  perform private.log_event('create', 'clinical', 'medication_request', p_id, v_e.patient_id,
    p_reason => case when v_has_conflict then 'allergy_override' end, p_actor_role => 'clinician',
    p_purpose_of_use => 'care');
  return jsonb_build_object('id', p_id, 'verification_code', v_verification);
end;
$$;
revoke execute on function api.prescribe(uuid, uuid, jsonb, text, text[]) from public, anon;
grant execute on function api.prescribe(uuid, uuid, jsonb, text, text[]) to authenticated;

-- The prescriber cancels an active prescription, with a reason (kept; RULE-04). Sent again: a receipt.
create or replace function api.cancel_prescription(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m clinical.medication_request;
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_m from clinical.medication_request as m where m.id = p_id for update;
  -- The prescriber, or another clinician who treats the patient with an active role at the same facility (so a
  -- dangerous prescription can be stopped when the prescriber has left). The canceller is in the audit trail.
  if v_m.id is null or not (
       (v_m.created_by = auth.uid() and private.owns_practitioner_role(v_m.authorized_by_role_id))
       or (private.has_care_relationship(v_m.patient_id)
           and exists (select 1 from provider.practitioner_role as r
                       join provider.practitioner_role as mine on mine.organization_id = r.organization_id
                       where r.id = v_m.authorized_by_role_id and private.owns_practitioner_role(mine.id)
                         and private.role_bookable(mine.id)))) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_m.status = 'cancelled' then
    return;
  end if;
  if v_m.status <> 'active' then
    raise exception 'NOT_NOW' using errcode = '22023';
  end if;
  if char_length(coalesce(trim(p_reason), '')) < 5 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  update clinical.medication_request
  set status = 'cancelled', status_reason = trim(p_reason), status_changed_at = now()
  where id = p_id;
  perform private.log_event('amend', 'clinical', 'medication_request', p_id, v_m.patient_id, p_reason => 'cancelled',
    p_actor_role => 'clinician', p_purpose_of_use => 'care');
  -- The patient and caregivers may hold a printed copy: tell them (ids and a template only).
  perform private.notify_patient_side(v_m.patient_id, 'prescription_cancelled', 'clinical.medication_request', p_id);
end;
$$;
revoke execute on function api.cancel_prescription(uuid, text) from public, anon;
grant execute on function api.cancel_prescription(uuid, text) to authenticated;

/*
 * Public check behind the QR code (anyone, signed in or not, for example a pharmacist): whether the prescription is
 * valid, its status, the prescriber's name, the date, and the medicine and quantity (to catch a code copied onto a
 * forged paper). Never the patient or a diagnosis. Valid: active and less than 90 days old (DRAFT rule, clinical
 * governance to confirm).
 */
create or replace function api.verify_prescription(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select jsonb_build_object(
        'found', true,
        'valid', m.status = 'active' and m.created_at > now() - interval '90 days',
        'status', case when m.status = 'active' and m.created_at <= now() - interval '90 days' then 'expired'
                       else m.status end,
        'prescriber', pr.display_name,
        'issued_on', (m.created_at at time zone 'Africa/Douala')::date,
        -- The medicine and quantity, so a code copied onto a forged paper for another medicine is caught. They are
        -- already printed on the paper; nothing identifies the patient.
        'medicine', jsonb_build_object('display_fr', c.display_fr, 'display_en', c.display_en),
        'quantity', m.quantity, 'quantity_unit', m.quantity_unit)
     from clinical.medication_request as m
     join content.code_system as c on c.system = m.code_system and c.code = m.code
     join provider.practitioner_role as r on r.id = m.authorized_by_role_id
     join provider.practitioner as pr on pr.id = r.practitioner_id
     where p_code ~ '^[A-Z2-9]{12}$' and m.verification_code = p_code),
    jsonb_build_object('found', false));
$$;
revoke execute on function api.verify_prescription(text) from public;
-- Public on purpose (pharmacists without an account): the answer holds no personal or clinical data.
grant execute on function api.verify_prescription(text) to anon, authenticated;

-- The patient's prescriptions (patient, caregiver with view_record, treating clinician). Audited like the chart.
create or replace function api.patient_prescriptions(p_patient_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  v_role := case
    when private.is_self_patient(p_patient_id) then 'patient'
    when private.is_caregiver_of(p_patient_id, 'view_record') then 'caregiver'
    when private.has_care_relationship(p_patient_id) then 'clinician'
  end;
  if v_role is null then
    perform private.log_event('read', 'clinical', 'medication_request', null, p_outcome => 'denied');
    return jsonb_build_object('error', 'not_allowed');
  end if;
  perform private.log_event('read', 'clinical', 'medication_request', null, p_patient_id, p_actor_role => v_role,
    p_purpose_of_use => case v_role when 'patient' then 'own_record' when 'caregiver' then 'caregiver' else 'care' end);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id, 'encounter_id', m.encounter_id, 'code', private.code_json(m.code_system, m.code),
      'dose', m.dose, 'route', m.route, 'frequency', m.frequency, 'duration_days', m.duration_days,
      'quantity', m.quantity, 'quantity_unit', m.quantity_unit, 'instructions', m.instructions,
      'allergy_override', m.allergy_override_reason is not null,
      'status', case when m.status = 'active' and m.created_at <= now() - interval '90 days' then 'expired'
                     else m.status end,
      'valid', m.status = 'active' and m.created_at > now() - interval '90 days',
      'valid_until', ((m.created_at + interval '90 days') at time zone 'Africa/Douala')::date,
      'status_reason', m.status_reason,
      'verification_code', m.verification_code, 'prescriber', private.role_display(m.authorized_by_role_id),
      'mine', m.created_by = auth.uid(), 'created_at', m.created_at) order by m.created_at desc)
    from clinical.medication_request as m where m.patient_id = p_patient_id), '[]'::jsonb);
end;
$$;
revoke execute on function api.patient_prescriptions(uuid) from public, anon;
grant execute on function api.patient_prescriptions(uuid) to authenticated;

-- One prescription for printing (patient header + medicine), for whoever may read the patient's record. Audited.
create or replace function api.prescription_for_print(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_m clinical.medication_request;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_m from clinical.medication_request as m where m.id = p_id;
  if v_m.id is null or not private.can_read_clinical(v_m.patient_id) then
    perform private.log_event('read', 'clinical', 'medication_request', null, p_outcome => 'denied');
    return jsonb_build_object('error', 'not_allowed');
  end if;
  perform private.log_event('export', 'clinical', 'medication_request', p_id, v_m.patient_id,
    p_reason => 'print',
    p_actor_role => case when private.is_self_patient(v_m.patient_id) then 'patient'
                         when private.is_caregiver_of(v_m.patient_id, 'view_record') then 'caregiver'
                         else 'clinician' end,
    p_purpose_of_use => 'care');
  return (
    select jsonb_build_object(
      'id', v_m.id, 'code', private.code_json(v_m.code_system, v_m.code), 'dose', v_m.dose, 'route', v_m.route,
      'frequency', v_m.frequency, 'duration_days', v_m.duration_days, 'quantity', v_m.quantity,
      'quantity_unit', v_m.quantity_unit, 'instructions', v_m.instructions,
      'status', case when v_m.status = 'active' and v_m.created_at <= now() - interval '90 days' then 'expired'
                     else v_m.status end,
      'valid', v_m.status = 'active' and v_m.created_at > now() - interval '90 days',
      'valid_until', ((v_m.created_at + interval '90 days') at time zone 'Africa/Douala')::date,
      'verification_code', v_m.verification_code, 'created_at', v_m.created_at,
      'prescriber', pr.display_name, 'organization', o.name,
      'patient', jsonb_build_object('family_name', pe.family_name, 'given_names', pe.given_names,
        'birth_date', pe.birth_date, 'birth_date_precision', pe.birth_date_precision, 'sex', pe.sex,
        'jorapha_id', pa.jorapha_id))
    from provider.practitioner_role as r
    join provider.practitioner as pr on pr.id = r.practitioner_id
    join provider.organization as o on o.id = r.organization_id
    cross join patient.patient as pa
    join identity.person as pe on pe.id = pa.person_id
    where r.id = v_m.authorized_by_role_id and pa.id = v_m.patient_id);
end;
$$;
revoke execute on function api.prescription_for_print(uuid) from public, anon;
grant execute on function api.prescription_for_print(uuid) to authenticated;

-- ── 2. Referrals ────────────────────────────────────────────────────────────────────────────────
-- The referral schema must stay out of config.toml [api].schemas: all reads go through the api functions, which hide
-- the clinical summary and outcome from facility admins and audit every read. The table policies alone do not.
grant usage on schema referral to authenticated, service_role;

create table if not exists referral.referral (
  id uuid primary key,
  patient_id uuid not null references patient.patient (id),
  from_encounter_id uuid not null references clinical.encounter (id),
  from_role_id uuid not null references provider.practitioner_role (id),
  from_organization_id uuid not null references provider.organization (id),
  to_organization_id uuid not null references provider.organization (id),
  urgency text not null check (urgency in ('routine', 'urgent', 'emergency')),
  reason text not null check (char_length(reason) between 5 and 500),
  clinical_summary text not null check (char_length(clinical_summary) between 5 and 2000),
  patient_instructions text check (char_length(patient_instructions) <= 500),
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'declined',
    'appointment_booked', 'attended', 'outcome_recorded', 'closed', 'expired', 'cancelled')),
  status_changed_at timestamptz not null default now(),
  sent_at timestamptz,
  expires_at timestamptz,
  alerted_at timestamptz,
  appointment_id uuid references scheduling.appointment (id),
  decline_reason text check (char_length(decline_reason) between 5 and 500),
  outcome text check (char_length(outcome) between 5 and 2000),
  outcome_role_id uuid references provider.practitioner_role (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table referral.referral is
  'Referrals with their tracked outcome (PRD-ID-006). State changes only through api.referral_step.';
create index if not exists referral_patient_idx on referral.referral (patient_id, created_at desc);
create index if not exists referral_to_idx on referral.referral (to_organization_id, status);
create index if not exists referral_from_idx on referral.referral (created_by, status);
select private.add_row_triggers('referral.referral', array['status', 'status_changed_at', 'sent_at', 'expires_at',
  'alerted_at', 'appointment_id', 'decline_reason', 'outcome', 'outcome_role_id']);

create table if not exists referral.referral_event (
  id uuid primary key default gen_random_uuid(),
  referral_id uuid not null references referral.referral (id),
  seq bigint generated always as identity,
  from_status text,
  to_status text not null,
  note text check (char_length(note) <= 2000),
  actor_side text not null check (actor_side in ('referrer', 'receiver', 'system')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table referral.referral_event is 'Every status change of a referral (append-only history).';
create index if not exists referral_event_referral_idx on referral.referral_event (referral_id, seq);
select private.add_row_triggers('referral.referral_event', '{}');

-- Receiving side: an active clinician or facility admin of the receiving facility, with two-step sign-in.
create or replace function private.receives_referrals_for(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select identity.aal2() and private.caller_active()
    and (identity.has_role('clinician', p_organization_id) or identity.has_role('facility_admin', p_organization_id));
$$;
revoke execute on function private.receives_referrals_for(uuid) from public, anon;
grant execute on function private.receives_referrals_for(uuid) to authenticated;

-- The receiving side for one patient: also needs the patient's care consent covering that facility, so a withdrawn
-- consent ends the facility's view of the summary and its steps.
create or replace function private.receives_referral(p_organization_id uuid, p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.receives_referrals_for(p_organization_id)
    and private.has_active_consent(p_patient_id, 'platform_care', p_organization_id, null);
$$;
revoke execute on function private.receives_referral(uuid, uuid) from public, anon;
grant execute on function private.receives_referral(uuid, uuid) to authenticated;

alter table referral.referral enable row level security;
alter table referral.referral force row level security;
revoke all on referral.referral from public, anon, authenticated;
grant select on referral.referral to authenticated, service_role;
drop policy if exists referral_select on referral.referral;
-- The referring clinician; once sent (a withdrawn draft never was): the receiving facility while the patient's
-- consent covers it, the patient and caregivers with view_record.
create policy referral_select on referral.referral for select to authenticated
  using ((created_by = auth.uid() and identity.aal2() and private.caller_active())
         or (sent_at is not null and (private.receives_referral(to_organization_id, patient_id)
                                      or private.is_self_patient(patient_id)
                                      or private.is_caregiver_of(patient_id, 'view_record'))));

alter table referral.referral_event enable row level security;
alter table referral.referral_event force row level security;
revoke all on referral.referral_event from public, anon, authenticated;
grant select on referral.referral_event to authenticated, service_role;
drop policy if exists referral_event_select on referral.referral_event;
create policy referral_event_select on referral.referral_event for select to authenticated
  using (exists (select 1 from referral.referral as r where r.id = referral_id));

-- Notices (ids and a template only, never health data).
alter table notification.outbox drop constraint if exists outbox_template_code_check;
alter table notification.outbox add constraint outbox_template_code_check check (template_code in (
  'credential_expiring', 'credential_expired', 'verification_decision', 'practitioner_activated',
  'affiliation_requested', 'affiliation_decided', 'affiliation_withdrawn', 'role_ended', 'practitioner_suspended',
  'staff_activated', 'document_quarantined', 'directory_held', 'directory_dropped', 'directory_removal',
  'directory_restored', 'caregiver_requested', 'caregiver_decided', 'identity_correction_decided',
  'availability_requested', 'availability_decided', 'appointment_requested', 'appointment_confirmed',
  'appointment_declined', 'appointment_cancelled', 'appointment_reminder_24h', 'appointment_reminder_1h',
  'referral_received', 'referral_status', 'referral_unanswered', 'prescription_cancelled'));
alter table notification.outbox drop constraint if exists outbox_entity_table_check;
alter table notification.outbox add constraint outbox_entity_table_check check (entity_table in (
  'provider.credential', 'provider.practitioner', 'provider.verification_review', 'provider.affiliation',
  'provider.practitioner_role', 'provider.directory_state', 'provider.directory_removal',
  'patient.related_person', 'patient.identity_correction', 'patient.access_request',
  'scheduling.availability_rule', 'scheduling.appointment', 'referral.referral', 'clinical.medication_request'));

-- The patient and the caregivers who receive notifications (verified, in force, with receive_notifications).
create or replace function private.notify_patient_side(p_patient_id uuid, p_template text, p_entity_table text,
  p_entity_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.notify(u.user_id, p_template, p_entity_table, p_entity_id, private.douala_date(now()))
  from (
    select pe.user_account_id as user_id
    from patient.patient as pa join identity.person as pe on pe.id = pa.person_id
    where pa.id = p_patient_id and pa.status = 'active' and pe.user_account_id is not null
    union
    select pe.user_account_id
    from patient.related_person as rp join identity.person as pe on pe.id = rp.person_id
    where rp.patient_id = p_patient_id and pe.user_account_id is not null
      and rp.verification_status = 'verified' and rp.valid_from <= now()
      and (rp.valid_to is null or rp.valid_to > now())
      and 'receive_notifications' = any (rp.authority_scope)
      and private.caregiver_link_effective(rp.id)
  ) as u;
$$;
revoke execute on function private.notify_patient_side(uuid, text, text, uuid) from public, anon, authenticated;

-- The patient and caregivers who receive notifications, for a referral. The outbox keeps one notice per
-- recipient/template/entity/day, so the referral's status changes on one day give one notice.
create or replace function private.notify_referral_parties(p_referral referral.referral, p_template text,
  p_patient boolean, p_referrer boolean, p_receiver boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_patient then
    perform private.notify_patient_side(p_referral.patient_id, p_template, 'referral.referral', p_referral.id);
  end if;
  if p_referrer and p_referral.created_by is not null then
    perform private.notify(p_referral.created_by, p_template, 'referral.referral', p_referral.id,
      private.douala_date(now()));
  end if;
  if p_receiver then
    perform private.notify_facility_admins(p_referral.to_organization_id, p_template, 'referral.referral',
      p_referral.id);
  end if;
end;
$$;
revoke execute on function private.notify_referral_parties(referral.referral, text, boolean, boolean, boolean)
  from public, anon, authenticated;

/*
 * A referral from the clinician's open, identity-checked encounter to another verified facility. It is sent at once
 * (p_send) or kept as a draft. Sending shares the minimum-necessary summary with the receiving facility, so it needs
 * the patient's active care consent covering that facility (CONSENT_REQUIRED otherwise). The id comes from the
 * device: sending it again returns the same referral (OFF-004).
 */
create or replace function api.create_referral(p_id uuid, p_encounter_id uuid, p_to_organization_id uuid,
  p_urgency text, p_reason text, p_clinical_summary text, p_patient_instructions text default null,
  p_send boolean default true)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e clinical.encounter;
  v_r referral.referral;
  v_from_org uuid;
begin
  if p_id is null then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  v_e := private.documenting_encounter(p_encounter_id);
  select * into v_r from referral.referral as r where r.id = p_id;
  if v_r.id is not null then
    if v_r.patient_id = v_e.patient_id and v_r.created_by = auth.uid() then
      return v_r.status; -- receipt
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  select r.organization_id into v_from_org from provider.practitioner_role as r where r.id = v_e.practitioner_role_id;
  if not exists (select 1 from provider.organization as o where o.id = p_to_organization_id
                 and o.status = 'active' and o.verification_status = 'verified' and o.kind <> 'platform') then
    raise exception 'DESTINATION_INVALID' using errcode = '22023';
  end if;
  if p_send and not private.has_active_consent(v_e.patient_id, 'platform_care', p_to_organization_id, null) then
    raise exception 'CONSENT_REQUIRED' using errcode = '22023';
  end if;
  begin
    insert into referral.referral (id, patient_id, from_encounter_id, from_role_id, from_organization_id,
      to_organization_id, urgency, reason, clinical_summary, patient_instructions, status, sent_at, expires_at)
    values (p_id, v_e.patient_id, v_e.id, v_e.practitioner_role_id, v_from_org, p_to_organization_id, p_urgency,
      trim(p_reason), trim(p_clinical_summary), nullif(trim(p_patient_instructions), ''),
      case when p_send then 'sent' else 'draft' end,
      case when p_send then now() end, case when p_send then now() + interval '30 days' end)
    returning * into v_r;
  exception
    when check_violation or not_null_violation then
      raise exception 'INVALID' using errcode = '22023';
  end;
  insert into referral.referral_event (referral_id, from_status, to_status, actor_side)
  values (p_id, null, v_r.status, 'referrer');
  perform private.log_event('create', 'referral', 'referral', p_id, v_e.patient_id, p_actor_role => 'clinician',
    p_purpose_of_use => 'care');
  if p_send then
    perform private.log_event('export', 'referral', 'referral', p_id, v_e.patient_id, p_reason => 'sent',
      p_actor_role => 'clinician', p_purpose_of_use => 'referral');
    perform private.notify_referral_parties(v_r, 'referral_received', false, false, true);
    perform private.notify_referral_parties(v_r, 'referral_status', true, false, false);
  end if;
  return v_r.status;
end;
$$;
revoke execute on function api.create_referral(uuid, uuid, uuid, text, text, text, text, boolean) from public, anon;
grant execute on function api.create_referral(uuid, uuid, uuid, text, text, text, text, boolean) to authenticated;

/*
 * Moves a referral one step. Each step belongs to one side:
 *   referrer (the clinician who wrote it, MFA): send (draft), cancel (draft or sent, reason), close (outcome_recorded
 *     or declined).
 *   receiver (clinician or facility admin of the receiving facility, MFA): accept, decline (reason), book (accepted;
 *     optionally the appointment), attend (appointment_booked), outcome (attended; clinicians only, the outcome).
 * A step already done answers with the current status (receipt, OFF-004); any other state gives NOT_NOW.
 */
create or replace function api.referral_step(p_id uuid, p_step text, p_note text default null,
  p_appointment_id uuid default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r referral.referral;
  v_side text;
  v_from text[];
  v_to text;
  v_note text := nullif(trim(p_note), '');
  v_outcome_role uuid;
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_r from referral.referral as r where r.id = p_id for update;
  if v_r.id is null then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  case p_step
    when 'send' then v_side := 'referrer'; v_from := array['draft']; v_to := 'sent';
    when 'cancel' then v_side := 'referrer'; v_from := array['draft', 'sent']; v_to := 'cancelled';
    when 'close' then v_side := 'referrer'; v_from := array['outcome_recorded', 'declined']; v_to := 'closed';
    when 'accept' then v_side := 'receiver'; v_from := array['sent']; v_to := 'accepted';
    when 'decline' then v_side := 'receiver'; v_from := array['sent']; v_to := 'declined';
    when 'book' then v_side := 'receiver'; v_from := array['accepted']; v_to := 'appointment_booked';
    when 'attend' then v_side := 'receiver'; v_from := array['appointment_booked']; v_to := 'attended';
    when 'outcome' then v_side := 'receiver'; v_from := array['attended']; v_to := 'outcome_recorded';
    else raise exception 'INVALID' using errcode = '22023';
  end case;
  if v_side = 'referrer' and (v_r.created_by is distinct from auth.uid()
                              or not private.owns_practitioner_role(v_r.from_role_id)) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  -- Sending shares the summary: the referrer must still practise and still treat the patient.
  if p_step = 'send' and (not private.role_bookable(v_r.from_role_id)
                          or not private.has_care_relationship(v_r.patient_id)) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_side = 'receiver' and (v_r.sent_at is null
                              or not private.receives_referral(v_r.to_organization_id, v_r.patient_id)) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  -- Clinical decisions on the receiving side need a clinician with an active, verified role there: the outcome, and
  -- declining an urgent or emergency referral (an admin cannot see the clinical summary).
  if p_step = 'outcome' or (p_step = 'decline' and v_r.urgency <> 'routine') then
    select r.id into v_outcome_role
    from provider.practitioner_role as r
    join provider.practitioner as pr on pr.id = r.practitioner_id
    join identity.person as pe on pe.id = pr.person_id
    where pe.user_account_id = auth.uid() and r.organization_id = v_r.to_organization_id
      and private.role_bookable(r.id)
    order by r.valid_from desc
    limit 1;
    if v_outcome_role is null then
      raise exception 'NOT_ALLOWED' using errcode = '42501';
    end if;
  end if;
  if v_r.status = v_to then
    return v_r.status; -- receipt
  end if;
  if not v_r.status = any (v_from) then
    raise exception 'NOT_NOW' using errcode = '22023';
  end if;
  if p_step in ('cancel', 'decline', 'outcome') and char_length(coalesce(v_note, '')) < 5 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  if p_step = 'send' and not private.has_active_consent(v_r.patient_id, 'platform_care', v_r.to_organization_id, null)
  then
    raise exception 'CONSENT_REQUIRED' using errcode = '22023';
  end if;
  if p_step = 'book' and p_appointment_id is not null and not exists (
      select 1 from scheduling.appointment as a where a.id = p_appointment_id and a.patient_id = v_r.patient_id
        and a.organization_id = v_r.to_organization_id) then
    raise exception 'APPOINTMENT_INVALID' using errcode = '22023';
  end if;

  update referral.referral set
    status = v_to,
    status_changed_at = now(),
    sent_at = case when v_to = 'sent' then now() else sent_at end,
    expires_at = case when v_to = 'sent' then now() + interval '30 days' else expires_at end,
    appointment_id = case when p_step = 'book' then p_appointment_id else appointment_id end,
    decline_reason = case when p_step = 'decline' then v_note else decline_reason end,
    outcome = case when p_step = 'outcome' then v_note else outcome end,
    outcome_role_id = case when p_step = 'outcome' then v_outcome_role else outcome_role_id end
  where id = p_id
  returning * into v_r;
  insert into referral.referral_event (referral_id, from_status, to_status, note, actor_side)
  values (p_id, (select e.to_status from referral.referral_event as e where e.referral_id = p_id
                 order by e.seq desc limit 1), v_to, v_note, v_side);
  perform private.log_event(case when p_step = 'send' then 'export' else 'amend' end, 'referral', 'referral', p_id,
    v_r.patient_id, p_reason => p_step, p_actor_role => v_side, p_purpose_of_use => 'referral');
  -- Who hears about it: the patient side always; the other side of the referral.
  perform private.notify_referral_parties(v_r, case when p_step = 'send' then 'referral_received'
    else 'referral_status' end, false, v_side = 'receiver', v_side = 'referrer' and p_step in ('send', 'cancel'));
  perform private.notify_referral_parties(v_r, 'referral_status', true, false, false);
  return v_to;
end;
$$;
revoke execute on function api.referral_step(uuid, text, text, uuid) from public, anon;
grant execute on function api.referral_step(uuid, text, text, uuid) to authenticated;

-- Facilities a clinician may refer to: verified, active, not the platform itself (name and kind only).
create or replace function api.referral_destinations(p_query text default null)
returns table (organization_id uuid, name text, kind text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.name, o.kind
  from provider.organization as o
  where identity.has_role('clinician') and identity.aal2() and private.caller_active()
    and o.status = 'active' and o.verification_status = 'verified'
    and o.kind <> 'platform'
    and (p_query is null or length(trim(p_query)) = 0
         or o.name ilike '%' || replace(replace(trim(p_query), '%', ''), '_', '') || '%')
  order by o.name
  limit 200;
$$;
revoke execute on function api.referral_destinations(text) from public, anon;
grant execute on function api.referral_destinations(text) to authenticated;

/*
 * Referrals for the signed-in staff member: outgoing (written by me) or incoming (to a facility where I am a
 * clinician or facility admin). Incoming rows carry the minimum needed to identify the patient. Each list read is
 * audited.
 */
create or replace function api.my_referrals(p_direction text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2()
     or p_direction not in ('outgoing', 'incoming') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  with mine as (
    select r.*, (p_direction = 'outgoing' or identity.has_role('clinician', r.to_organization_id)) as clinical
    from referral.referral as r
    where (p_direction = 'outgoing' and r.created_by = auth.uid())
       or (p_direction = 'incoming' and r.sent_at is not null
           and private.receives_referral(r.to_organization_id, r.patient_id))
  ), logged as (
    -- One audit row per referral shown, with its patient, so the patient's access history lists it.
    select m.*, private.log_event('read', 'referral', 'referral', m.id, m.patient_id, p_reason => p_direction,
      p_actor_role => case when p_direction = 'outgoing' then 'referrer'
                           when m.clinical then 'receiving_clinician' else 'receiving_admin' end,
      p_purpose_of_use => 'referral') as audit_id
    from mine as m
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'status', r.status, 'urgency', r.urgency, 'reason', r.reason,
      -- Facility admins organise the referral: they see the reason, not the clinical summary or the outcome.
      'clinical_summary', case when r.clinical then r.clinical_summary end,
      'patient_instructions', r.patient_instructions,
      'from_organization', fo.name, 'to_organization', tor.name, 'referrer', private.role_display(r.from_role_id),
      'sent_at', r.sent_at, 'expires_at', r.expires_at, 'status_changed_at', r.status_changed_at,
      'decline_reason', r.decline_reason, 'outcome', case when r.clinical then r.outcome end,
      'created_at', r.created_at, 'shows_clinical', r.clinical,
      'overdue', r.status = 'sent' and r.alerted_at is not null, 'alerted_at', r.alerted_at,
      'can_record_outcome', p_direction = 'incoming' and r.clinical,
      'patient', jsonb_build_object('family_name', pe.family_name, 'given_names', pe.given_names,
        'birth_date', pe.birth_date, 'birth_date_precision', pe.birth_date_precision, 'sex', pe.sex,
        'jorapha_id', pa.jorapha_id))
      order by (r.status in ('draft', 'sent', 'accepted', 'appointment_booked', 'attended', 'outcome_recorded',
                             'declined')) desc,
               (r.urgency = 'emergency') desc, (r.urgency = 'urgent') desc, r.status_changed_at desc), '[]'::jsonb)
  into v_rows
  from logged as r
  join provider.organization as fo on fo.id = r.from_organization_id
  join provider.organization as tor on tor.id = r.to_organization_id
  join patient.patient as pa on pa.id = r.patient_id
  join identity.person as pe on pe.id = pa.person_id;
  return v_rows;
end;
$$;
revoke execute on function api.my_referrals(text) from public, anon;
grant execute on function api.my_referrals(text) to authenticated;

-- The patient's referrals and their history (patient, caregiver with view_record, treating clinician). Audited.
create or replace function api.patient_referrals(p_patient_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  v_role := case
    when private.is_self_patient(p_patient_id) then 'patient'
    when private.is_caregiver_of(p_patient_id, 'view_record') then 'caregiver'
    when private.has_care_relationship(p_patient_id) then 'clinician'
  end;
  if v_role is null then
    perform private.log_event('read', 'referral', 'referral', null, p_outcome => 'denied');
    return jsonb_build_object('error', 'not_allowed');
  end if;
  perform private.log_event('read', 'referral', 'referral', null, p_patient_id, p_actor_role => v_role,
    p_purpose_of_use => case v_role when 'patient' then 'own_record' when 'caregiver' then 'caregiver' else 'care' end);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'status', r.status, 'urgency', r.urgency, 'reason', r.reason,
      'patient_instructions', r.patient_instructions, 'from_organization', fo.name, 'to_organization', tor.name,
      'referrer', private.role_display(r.from_role_id), 'sent_at', r.sent_at, 'status_changed_at', r.status_changed_at,
      'events', coalesce((select jsonb_agg(jsonb_build_object('to_status', e.to_status, 'at', e.created_at)
                                           order by e.seq)
                          from referral.referral_event as e where e.referral_id = r.id), '[]'::jsonb))
      order by r.created_at desc)
    from referral.referral as r
    join provider.organization as fo on fo.id = r.from_organization_id
    join provider.organization as tor on tor.id = r.to_organization_id
    where r.patient_id = p_patient_id and r.sent_at is not null), '[]'::jsonb);
end;
$$;
revoke execute on function api.patient_referrals(uuid) from public, anon;
grant execute on function api.patient_referrals(uuid) to authenticated;

-- Open referrals of a facility (as sender or receiver), for its admins: counts by status and, per urgency, how many
-- were not accepted in time.
create or replace function api.open_referrals_report(p_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (identity.aal2() and private.caller_active() and identity.has_role('facility_admin', p_organization_id)) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'incoming', coalesce((select jsonb_object_agg(s.status, s.n) from (
        select r.status, count(*) as n from referral.referral as r
        where r.to_organization_id = p_organization_id
          and r.status in ('sent', 'accepted', 'appointment_booked', 'attended', 'outcome_recorded')
        group by r.status) as s), '{}'::jsonb),
    'outgoing', coalesce((select jsonb_object_agg(s.status, s.n) from (
        select r.status, count(*) as n from referral.referral as r
        where r.from_organization_id = p_organization_id
          and r.status in ('sent', 'accepted', 'appointment_booked', 'attended', 'outcome_recorded', 'declined')
        group by r.status) as s), '{}'::jsonb),
    -- Not accepted in time (the sweep's alert delays by urgency), per urgency.
    'overdue', coalesce((select jsonb_object_agg(s.urgency, s.n) from (
        select r.urgency, count(*) as n from referral.referral as r
        where r.to_organization_id = p_organization_id and r.status = 'sent' and r.alerted_at is not null
        group by r.urgency) as s), '{}'::jsonb),
    'as_of', now());
end;
$$;
revoke execute on function api.open_referrals_report(uuid) from public, anon;
grant execute on function api.open_referrals_report(uuid) to authenticated;

-- ── 3. Sweep: 48-hour alert and expiry ──────────────────────────────────────────────────────────
create or replace function private.referral_sweep()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r referral.referral;
begin
  -- Not accepted in time: emergency 1 h, urgent 4 h, routine 48 h (DRAFT delays for clinical governance).
  for v_r in
    update referral.referral set alerted_at = now()
    where status = 'sent' and alerted_at is null
      and sent_at < now() - case urgency when 'emergency' then interval '1 hour'
                                         when 'urgent' then interval '4 hours' else interval '48 hours' end
    returning *
  loop
    perform private.notify_referral_parties(v_r, 'referral_unanswered', false, true, true);
    perform private.log_event('amend', 'referral', 'referral', v_r.id, v_r.patient_id,
      p_reason => 'not accepted in time (alert)', p_actor_role => 'system', p_purpose_of_use => 'referral');
  end loop;
  for v_r in
    update referral.referral set status = 'expired', status_changed_at = now()
    where status in ('sent', 'accepted') and expires_at < now()
    returning *
  loop
    insert into referral.referral_event (referral_id, from_status, to_status, actor_side)
    values (v_r.id, (select e.to_status from referral.referral_event as e where e.referral_id = v_r.id
                     order by e.seq desc limit 1), 'expired', 'system');
    perform private.log_event('amend', 'referral', 'referral', v_r.id, v_r.patient_id,
      p_reason => 'expired', p_actor_role => 'system', p_purpose_of_use => 'referral');
    perform private.notify_referral_parties(v_r, 'referral_status', true, true, false);
  end loop;
end;
$$;
revoke execute on function private.referral_sweep() from public, anon, authenticated;

do $do$
begin
  if exists (select 1 from cron.job where jobname = 'referral-sweep') then
    perform cron.unschedule('referral-sweep');
  end if;
end;
$do$;
select cron.schedule('referral-sweep', '*/15 * * * *', $$select private.referral_sweep()$$);
