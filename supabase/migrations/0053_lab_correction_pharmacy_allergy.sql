-- 0053: correcting a released lab result, and the allergy override shown to the pharmacy.
--
-- From the whole-code audit of 20 December 2026 (clinical-safety review):
--   1. A released result could not be corrected: enter_lab_results accepts only received, processing or resulted.
--      A wrong value (wrong tube, typo, wrong unit) stayed in front of the clinician and, for routine tests, the
--      patient. Now lab staff of that laboratory can correct it with a reason. The corrected rows replace the earlier
--      ones (same replace-by-code model as 0037: nothing is deleted, the earlier value stays in the table and the
--      audit trail). The request goes back to "resulted", so the wrong value is withdrawn from the clinician and the
--      patient at once, and it must be released again by a validator who did not enter it (four eyes, as 0037).
--      The ordering clinician is told, and the patient side too when they may have seen the result.
--      A PDF attached before the correction shows the wrong value too: it is withdrawn with the correction
--      (lab.result_document_withdrawal, append-only) and no longer listed or readable outside the laboratory.
--   2. The pharmacy did not see that a medicine was prescribed despite a recorded allergy. pharmacy_queue now says
--      so (a yes/no flag). Neither the allergen nor the prescriber's reason is shown: the pharmacist checks with the
--      prescriber. Showing more is a privacy decision for the owner.

-- ── 1. Correction of a released result ─────────────────────────────────────────────────────────

alter table clinical.service_request add column if not exists corrected_at timestamptz;
alter table clinical.service_request add column if not exists correction_reason text
  check (char_length(correction_reason) between 5 and 300);
comment on column clinical.service_request.correction_reason is
  'Why released results were corrected (lab staff). Shown to lab staff and the clinician, never to the patient side.';
-- The update guard of 0037, with the two new columns.
select private.add_row_triggers('clinical.service_request', array['status', 'rejection_reason', 'released_by',
  'released_at', 'reviewed_by', 'reviewed_at', 'review_note', 'corrected_at', 'correction_reason']);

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
  'prescription_received', 'prescription_decided', 'medication_dispensed', 'medication_reminder',
  'payment_received', 'payment_failed', 'refund_processed',
  'follow_up_due', 'follow_up_missed', 'follow_up_overdue', 'follow_up_unassigned', 'follow_up_assigned',
  'appointment_moved', 'appointment_move_refused',
  'support_received', 'support_answered', 'incident_opened',
  'place_change_submitted', 'place_change_decided', 'place_check_due', 'place_closed',
  'facility_application_submitted', 'facility_application_decided',
  'lab_result_corrected'));

-- PDFs withdrawn by a correction. Append-only (the documents themselves never change, 0037).
create table if not exists lab.result_document_withdrawal (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null unique references lab.result_document (id),
  withdrawn_by uuid not null references identity.user_account (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
select private.add_row_triggers('lab.result_document_withdrawal', '{}');
alter table lab.result_document_withdrawal enable row level security;
alter table lab.result_document_withdrawal force row level security;
revoke all on lab.result_document_withdrawal from public, anon, authenticated;
grant select on lab.result_document_withdrawal to service_role;

-- Who may read one result PDF: as 0037 for the request, and outside the laboratory only if not withdrawn.
create or replace function private.can_read_lab_document(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.lab_document_request(p_name) is not null
    and private.can_read_lab_result(private.lab_document_request(p_name))
    and (
      exists (select 1 from clinical.service_request as r
              where r.id = private.lab_document_request(p_name) and private.is_lab_staff(r.lab_organization_id))
      or not exists (select 1 from lab.result_document as d
                     join lab.result_document_withdrawal as w on w.document_id = d.id
                     where d.path = p_name));
$$;
revoke execute on function private.can_read_lab_document(text) from public, anon;
grant execute on function private.can_read_lab_document(text) to authenticated;

do $do$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage schema not present: lab-results read policy not changed';
    return;
  end if;
  execute 'drop policy if exists lab_results_select on storage.objects';
  execute $p$
    create policy lab_results_select on storage.objects for select to authenticated
    using (bucket_id = 'lab-results' and private.can_read_lab_document(name))$p$;
end;
$do$;

create or replace function api.correct_lab_result(p_request_id uuid, p_results jsonb, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r clinical.service_request;
  v_item jsonb;
  v_prev uuid;
  v_reason text := nullif(trim(p_reason), '');
  v_patient_saw boolean;
  v_changed integer := 0;
begin
  select * into v_r from clinical.service_request as s where s.id = p_request_id for update;
  if v_r.id is null or not private.is_lab_staff(v_r.lab_organization_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  -- Before release, results are simply entered again (enter_lab_results).
  if v_r.status not in ('released', 'reviewed') then
    raise exception 'NOT_NOW' using errcode = '22023';
  end if;
  if v_reason is null or char_length(v_reason) < 5 or char_length(v_reason) > 300 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  if jsonb_typeof(p_results) is distinct from 'array' or jsonb_array_length(p_results) not between 1 and 50 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  begin
    for v_item in select * from jsonb_array_elements(p_results)
    loop
      v_prev := null;
      select o.id into v_prev from lab.result_observation as o
      where o.service_request_id = v_r.id and o.code = trim(v_item ->> 'code')
        and not exists (select 1 from lab.result_observation as n where n.replaces_id = o.id)
      order by o.created_at desc limit 1;
      -- The same as the current row: nothing to correct there.
      continue when exists (select 1 from lab.result_observation as o where o.id = v_prev
        and o.label = trim(v_item ->> 'label') and o.value = trim(v_item ->> 'value')
        and o.unit is not distinct from nullif(trim(v_item ->> 'unit'), '')
        and o.reference_range is not distinct from nullif(trim(v_item ->> 'reference_range'), '')
        and o.flag is not distinct from nullif(v_item ->> 'flag', ''));
      v_changed := v_changed + 1;
      insert into lab.result_observation (service_request_id, code, label, value, unit, reference_range, flag,
        entered_by, replaces_id)
      values (v_r.id, trim(v_item ->> 'code'), trim(v_item ->> 'label'), trim(v_item ->> 'value'),
        nullif(trim(v_item ->> 'unit'), ''), nullif(trim(v_item ->> 'reference_range'), ''),
        nullif(v_item ->> 'flag', ''), auth.uid(), v_prev);
    end loop;
  exception when check_violation or not_null_violation then
    raise exception 'INVALID' using errcode = '22023';
  end;
  if v_changed = 0 then
    raise exception 'NOTHING_CHANGED' using errcode = '22023';
  end if;
  -- Earlier PDFs show the values being corrected.
  insert into lab.result_document_withdrawal (document_id, withdrawn_by)
  select d.id, auth.uid() from lab.result_document as d
  where d.service_request_id = v_r.id
    and not exists (select 1 from lab.result_document_withdrawal as w where w.document_id = d.id);
  -- Withdrawn from the clinician and the patient side until a validator releases it again.
  v_patient_saw := not v_r.sensitive or v_r.status = 'reviewed';
  update clinical.service_request
  set status = 'resulted', released_by = null, released_at = null, reviewed_by = null, reviewed_at = null,
      corrected_at = now(), correction_reason = v_reason
  where id = v_r.id;
  perform private.log_event('amend', 'lab', 'result_observation', v_r.id, v_r.patient_id,
    p_reason => 'lab:corrected', p_actor_role => 'lab_staff');
  perform private.notify(private.ordering_clinician(v_r.practitioner_role_id), 'lab_result_corrected',
    'clinical.service_request', v_r.id, private.douala_date(now()));
  if v_patient_saw then
    perform private.notify_patient_side(v_r.patient_id, 'lab_result_corrected', 'clinical.service_request', v_r.id);
  end if;
end;
$$;
revoke execute on function api.correct_lab_result(uuid, jsonb, text) from public, anon;
grant execute on function api.correct_lab_result(uuid, jsonb, text) to authenticated;

-- As 0037, plus when results were corrected; the reason never goes to the patient side.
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
    'corrected_at', p_r.corrected_at,
    'correction_reason', case when p_audience = 'patient' then null else p_r.correction_reason end,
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
      from lab.result_document as d where d.service_request_id = p_r.id
        and not exists (select 1 from lab.result_document_withdrawal as w where w.document_id = d.id)),
      '[]'::jsonb) end);
$$;
revoke execute on function private.lab_request_json(clinical.service_request, boolean, text) from public, anon, authenticated;

-- The audit review shows only known reasons (0046): the correction is one of them.
create or replace function private.audit_reason_codes()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
      'a new version was approved', 'accepted', 'access_ended', 'activated', 'ai explanation', 'allergy_override',
      'applicant identity viewed', 'approve', 'assisted enrolment', 'audit_review', 'cancel', 'cancelled',
      'caregiver rejected', 'caregiver verified', 'check in', 'chw_reference', 'clinical approval',
      'closed_by_facility', 'complete', 'confirm', 'consultation_queue', 'contact details', 'correction',
      'correction applied', 'correction rejected', 'create', 'credential document opened',
      'credential expired (daily sweep)', 'decline', 'declined', 'dependant registered', 'device id collision',
      'empty_directory_confirmed', 'ended by a records reviewer', 'ended by the patient',
      'entered in error', 'entered_in_error', 'expired', 'follow_up_unassigned', 'follow_up_worklist', 'hidden',
      'lab:corrected', 'lab:released', 'lab:reviewed', 'lab_label', 'lab_team', 'lab_worklist', 'legal authority refused',
      'legal authority verified', 'merge approved', 'merge proposed', 'merge rejected', 'more info sent', 'no show',
      'not a duplicate', 'not accepted in time (alert)', 'passed to admins', 'pharmacy_queue', 'print',
      'profession_verified', 'receipt', 'refund requested', 'reject', 'renewal submitted',
      'replaced by a new version', 'rescheduled', 'sealed_document_infected', 'sent', 'signed', 'sms off', 'sms on',
      'start', 'subject hidden', 'supervisor_overview', 'supervisor_review', 'suspended', 'taken',
      'teleconsultation_join', 'test environment: first platform administrator', 'test registration closed',
      'test registration opened', 'upload_limit_reset', 'withdraw', 'withdrawn'];
$$;
revoke execute on function private.audit_reason_codes() from public, anon, authenticated;

-- ── 2. The allergy override, shown to the pharmacy ─────────────────────────────────────────────
-- As 0038, plus prescription.allergy_override.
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
        'prescriber', private.role_display(m.authorized_by_role_id),
        -- Prescribed despite a recorded allergy (0030). Yes or no only: the pharmacist checks with the prescriber.
        'allergy_override', m.allergy_override_reason is not null),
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
