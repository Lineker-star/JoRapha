-- 0043: moving an appointment (PRD-ID-003) and planned follow-up (PRD-ID-005, PRD-ID-010: antenatal, postnatal, child
-- and vaccination visits).
--
-- Decisions (recommended options; the owner asked on 2026-12-12 to build the remaining PRD features):
--   1. Only a confirmed appointment can be moved (a request is cancelled instead). Moving an appointment is a new request for another time with the SAME clinician at the SAME facility. The old
--      appointment stays valid until the clinician confirms the new one; then it is cancelled automatically. A refusal
--      or no answer leaves the old appointment as it was, so a patient never loses a visit by asking.
--   2. An appointment that was paid ahead is not moved here: cancelling it starts the refund (0040), and the patient
--      books again.
--   3. Follow-up dates are typed by a clinician during a consultation. The platform holds no visit schedule and
--      suggests no date: approved protocols belong to clinical governance (playbook section 14).
--   4. Follow-up entries are append-only: a wrong closure stays, and a new entry linked to it takes its place, with
--      author and reason (RULE-04).
--   5. Reminders carry no health content: "a planned visit is near", never which one.
--   6. When the clinician who planned visits leaves, the facility's admins give them to a colleague. When the patient
--      stopped sharing their record, clinicians only see that such visits exist: who follows them up is a question
--      for clinical governance. So are the delays (3 days before, 7 days late, 14-day list).

-- ── 1. Notices ─────────────────────────────────────────────────────────────────────────────────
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
  'appointment_moved', 'appointment_move_refused'));
alter table notification.outbox drop constraint if exists outbox_entity_table_check;
alter table notification.outbox add constraint outbox_entity_table_check check (entity_table in (
  'provider.credential', 'provider.practitioner', 'provider.verification_review', 'provider.affiliation',
  'provider.practitioner_role', 'provider.directory_state', 'provider.directory_removal',
  'patient.related_person', 'patient.identity_correction', 'patient.access_request',
  'scheduling.availability_rule', 'scheduling.appointment', 'referral.referral', 'clinical.medication_request',
  'clinical.service_request', 'pharmacy.prescription_routing', 'billing.invoice', 'clinical.follow_up'));

-- ── 2. Moving an appointment ───────────────────────────────────────────────────────────────────
alter table scheduling.appointment drop constraint if exists appointment_reason_code_check;
alter table scheduling.appointment add constraint appointment_reason_code_check check (reason_code in (
  'declined', 'not_answered', 'patient_cancelled', 'clinician_cancelled', 'clinician_unavailable',
  'place_unavailable', 'patient_left', 'rescheduled'));

create table if not exists scheduling.reschedule (
  id uuid primary key default gen_random_uuid(),
  replaced_appointment_id uuid not null references scheduling.appointment (id),
  appointment_id uuid not null unique references scheduling.appointment (id),
  patient_id uuid not null references patient.patient (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint reschedule_two_appointments check (replaced_appointment_id <> appointment_id)
);
comment on table scheduling.reschedule is
  'A request for another time: appointment_id takes the place of replaced_appointment_id once the clinician confirms it.';
create index if not exists reschedule_replaced_idx on scheduling.reschedule (replaced_appointment_id);
create index if not exists reschedule_patient_idx on scheduling.reschedule (patient_id);
select private.add_row_triggers('scheduling.reschedule', array[]::text[]);
alter table scheduling.reschedule enable row level security;
alter table scheduling.reschedule force row level security;
-- No policies and no grants for anon/authenticated: the api functions are the only way in.
revoke all on scheduling.reschedule from public, anon, authenticated;
grant select on scheduling.reschedule to service_role;

/*
 * Asks for another time. Same rules as a booking (api.request_appointment applies them and stores its answer); the
 * old appointment is not touched here. Refusals: those of a booking, plus ALREADY_ASKED and PAID, which are judged
 * again on a resend.
 */
create or replace function api.reschedule_appointment(
  p_replaced_appointment_id uuid,
  p_appointment_id uuid,
  p_idempotency_key uuid,
  p_slot_id uuid,
  p_accepted_price_xaf integer,
  p_client_created_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old scheduling.appointment%rowtype;
  v_previous scheduling.reschedule%rowtype;
  v_result jsonb;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select a.* into v_old from scheduling.appointment as a where a.id = p_replaced_appointment_id for update;
  if v_old.id is null or not private.acts_for_patient(v_old.patient_id, 'book_appointments') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;

  -- The same request again: the stored result, even if the old appointment changed since.
  select r.* into v_previous from scheduling.reschedule as r where r.appointment_id = p_appointment_id;
  if v_previous.id is not null then
    if v_previous.replaced_appointment_id <> v_old.id then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode = '22023';
    end if;
    return api.request_appointment(p_appointment_id, p_idempotency_key, p_slot_id, v_old.patient_id,
      p_accepted_price_xaf, null, p_client_created_at);
  end if;

  if v_old.status <> 'confirmed' or v_old.starts_at <= now() then
    raise exception 'TOO_LATE_TO_MOVE' using errcode = '22023';
  end if;
  if not exists (
    select 1 from scheduling.slot as s join scheduling.availability_rule as ar on ar.id = s.rule_id
    where s.id = p_slot_id and ar.practitioner_id = v_old.practitioner_id
      and ar.organization_id = v_old.organization_id
  ) then
    raise exception 'OTHER_CLINICIAN' using errcode = '22023';
  end if;
  -- A plain booking that already used this id is not a move.
  if exists (select 1 from scheduling.appointment as a where a.id = p_appointment_id) then
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if exists (select 1 from billing.invoice as i
             where i.appointment_id = v_old.id and (i.status in ('paid', 'partially_refunded')
               or exists (select 1 from billing.payment_intent as pi where pi.invoice_id = i.id
                          and pi.status in ('created', 'submitting', 'pending', 'succeeded')))) then
    return jsonb_build_object('outcome', 'refused', 'code', 'PAID');
  end if;
  if exists (
    select 1 from scheduling.reschedule as r join scheduling.appointment as n on n.id = r.appointment_id
    where r.replaced_appointment_id = v_old.id and n.status = 'requested' and n.hold_expires_at > now()
  ) then
    return jsonb_build_object('outcome', 'refused', 'code', 'ALREADY_ASKED');
  end if;

  v_result := api.request_appointment(p_appointment_id, p_idempotency_key, p_slot_id, v_old.patient_id,
    p_accepted_price_xaf, null, p_client_created_at);
  if v_result ->> 'outcome' = 'created' then
    insert into scheduling.reschedule (replaced_appointment_id, appointment_id, patient_id, client_created_at)
    values (v_old.id, p_appointment_id, v_old.patient_id, p_client_created_at);
  end if;
  return v_result;
end;
$$;
revoke execute on function api.reschedule_appointment(uuid, uuid, uuid, uuid, integer, timestamptz) from public, anon;
grant execute on function api.reschedule_appointment(uuid, uuid, uuid, uuid, integer, timestamptz) to authenticated;

-- The free times an appointment can move to: the same clinician and facility, next 28 days. Columns as api.find_slots.
create or replace function api.reschedule_slots(p_appointment_id uuid)
returns table (slot_id uuid, starts_at timestamptz, ends_at timestamptz, channel text, connectivity text,
  practitioner_id uuid, practitioner_name text, organization_id uuid, organization_name text, location_id uuid,
  location_name text, price_xaf integer, price_source text, price_updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_a scheduling.appointment%rowtype;
begin
  select a.* into v_a from scheduling.appointment as a where a.id = p_appointment_id;
  if auth.uid() is null or not private.caller_active() or v_a.id is null
     or not private.acts_for_patient(v_a.patient_id, 'book_appointments') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return query
  select f.* from api.find_slots(v_a.organization_id, v_a.practitioner_id, null, private.douala_date(now()), 28) as f;
end;
$$;
revoke execute on function api.reschedule_slots(uuid) from public, anon;
grant execute on function api.reschedule_slots(uuid) to authenticated;

-- The new time is confirmed: the old appointment ends, in the same transaction. One that already started, or was
-- closed meanwhile, is left alone.
create or replace function private.close_replaced_appointment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old scheduling.appointment%rowtype;
begin
  select a.* into v_old from scheduling.reschedule as r
  join scheduling.appointment as a on a.id = r.replaced_appointment_id
  where r.appointment_id = new.id
  for update of a;
  if v_old.id is null or v_old.status not in ('requested', 'confirmed') or v_old.starts_at <= now() then
    return null;
  end if;
  perform private.end_appointment_access(v_old.id, 'appointment moved');
  perform private.set_appointment_status(v_old.id, 'cancelled', 'rescheduled');
  perform private.log_event('end', 'scheduling', 'appointment', v_old.id, v_old.patient_id,
    p_reason => 'rescheduled', p_actor_role => 'clinician');
  return null;
end;
$$;
revoke execute on function private.close_replaced_appointment() from public, anon, authenticated;
drop trigger if exists e_close_replaced on scheduling.appointment;
create trigger e_close_replaced after update of status on scheduling.appointment
  for each row when (new.status = 'confirmed' and old.status = 'requested')
  execute function private.close_replaced_appointment();

-- While a move waits for an answer, the old appointment cannot be paid: it may be about to end.
create or replace function private.refuse_payment_of_moving()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from billing.invoice as i
    join scheduling.reschedule as r on r.replaced_appointment_id = i.appointment_id
    join scheduling.appointment as n on n.id = r.appointment_id
    where i.id = new.invoice_id and n.status = 'requested' and n.hold_expires_at > now()
  ) then
    raise exception 'NOT_PAYABLE' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function private.refuse_payment_of_moving() from public, anon, authenticated;
create or replace trigger d_not_moving before insert on billing.payment_intent
  for each row execute function private.refuse_payment_of_moving();

/*
 * The accounts told about a patient: their own, and caregivers who receive notifications (same rule as 0028/0030).
 */
create or replace function private.patient_side_users(p_patient_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select pe.user_account_id
  from patient.patient as pa join identity.person as pe on pe.id = pa.person_id
  where pa.id = p_patient_id and pa.status = 'active' and pe.user_account_id is not null
  union
  select pe.user_account_id
  from patient.related_person as rp join identity.person as pe on pe.id = rp.person_id
  where rp.patient_id = p_patient_id and pe.user_account_id is not null
    and rp.verification_status = 'verified' and rp.valid_from <= now()
    and (rp.valid_to is null or rp.valid_to > now())
    and 'receive_notifications' = any (rp.authority_scope)
    and private.caregiver_link_effective(rp.id);
$$;

/*
 * The answer to a request for another time has its own notice: "confirmed", "declined" or "cancelled" alone would not
 * say what became of the appointment the patient already had.
 */
create or replace function private.move_template(p_template text, p_appointment_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when p_template = 'appointment_confirmed' and o.reason_code = 'rescheduled' then 'appointment_moved'
      when (p_template = 'appointment_declined'
            or (p_template = 'appointment_cancelled' and n.reason_code = 'not_answered'))
           and o.status = 'confirmed' and o.starts_at > now() then 'appointment_move_refused'
    end
    from scheduling.reschedule as r
    join scheduling.appointment as n on n.id = r.appointment_id
    join scheduling.appointment as o on o.id = r.replaced_appointment_id
    where r.appointment_id = p_appointment_id), p_template);
$$;
revoke execute on function private.patient_side_users(uuid), private.move_template(text, uuid)
  from public, anon, authenticated;

-- As 0028, with the notices of a move. Grants stay as they were.
create or replace function private.notify_patient_side(p_patient_id uuid, p_template text, p_appointment_id uuid,
  p_about date default null)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.notify(u, private.move_template(p_template, p_appointment_id), 'scheduling.appointment',
    p_appointment_id, coalesce(p_about, private.douala_date(now())))
  from private.patient_side_users(p_patient_id) as u;
$$;

-- Which of my (or my dependant's) appointments ask for another time: new id, old id, old start.
create or replace function api.my_reschedules(p_patient_id uuid default null)
returns table (appointment_id uuid, replaced_appointment_id uuid, replaced_starts_at timestamptz,
  replaced_status text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_patient uuid := coalesce(p_patient_id, (select pa.id from patient.patient as pa
    join identity.person as pe on pe.id = pa.person_id
    where pe.user_account_id = auth.uid() and pa.status = 'active'));
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_patient is null then
    return;
  end if;
  if not (private.acts_for_patient(v_patient, 'view_record')
          or private.is_caregiver_of(v_patient, 'book_appointments')) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return query
  select r.appointment_id, a.id, a.starts_at, a.status
  from scheduling.reschedule as r join scheduling.appointment as a on a.id = r.replaced_appointment_id
  where r.patient_id = v_patient
  order by r.created_at desc
  limit 200;
end;
$$;
revoke execute on function api.my_reschedules(uuid) from public, anon;
grant execute on function api.my_reschedules(uuid) to authenticated;

-- The same for the clinician's own appointments, so that the request shows what it would replace. Times only.
create or replace function api.clinician_reschedules()
returns table (appointment_id uuid, replaced_appointment_id uuid, replaced_starts_at timestamptz,
  replaced_status text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return query
  select r.appointment_id, a.id, a.starts_at, a.status
  from scheduling.reschedule as r
  join scheduling.appointment as n on n.id = r.appointment_id
  join scheduling.appointment as a on a.id = r.replaced_appointment_id
  where private.owns_practitioner_role(n.practitioner_role_id) and private.role_bookable(n.practitioner_role_id)
    and n.starts_at > now() - interval '1 day'
  order by n.starts_at
  limit 200;
end;
$$;
revoke execute on function api.clinician_reschedules() from public, anon;
grant execute on function api.clinician_reschedules() to authenticated;

-- ── 3. Planned follow-up ───────────────────────────────────────────────────────────────────────
create table if not exists clinical.follow_up (
  id uuid primary key, -- client-generated (OFF-004)
  patient_id uuid not null references patient.patient (id),
  encounter_id uuid not null references clinical.encounter (id),
  practitioner_role_id uuid not null references provider.practitioner_role (id),
  -- Who looks after it now: the planner, or the colleague the facility gave it to when the planner left.
  assigned_role_id uuid not null references provider.practitioner_role (id),
  organization_id uuid not null references provider.organization (id),
  programme text not null check (programme in (
    'general', 'antenatal', 'postnatal', 'child', 'vaccination', 'chronic')),
  title text not null check (char_length(title) between 3 and 120),
  instructions text check (char_length(instructions) <= 500),
  due_on date not null,
  status text not null default 'planned' check (status in ('planned', 'done', 'cancelled')),
  done_on date,
  closed_at timestamptz,
  closed_by uuid references identity.user_account (id),
  closed_note text check (char_length(closed_note) <= 500),
  -- A correction: this entry takes the place of one that was closed by mistake (RULE-04).
  corrects_id uuid unique references clinical.follow_up (id),
  correction_reason text check (char_length(correction_reason) between 5 and 500),
  reminded_at timestamptz,
  overdue_at timestamptz,
  unassigned_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint follow_up_closed check ((status = 'planned') = (closed_at is null)),
  constraint follow_up_done_day check ((status = 'done') = (done_on is not null)),
  constraint follow_up_cancel_reason check (status <> 'cancelled' or char_length(coalesce(trim(closed_note), '')) >= 5),
  constraint follow_up_correction check ((corrects_id is null) = (correction_reason is null) and corrects_id <> id)
);
comment on table clinical.follow_up is
  'Visits a clinician planned with the patient, typed by the clinician. Never generated from a protocol.';
create index if not exists follow_up_patient_idx on clinical.follow_up (patient_id, due_on);
create index if not exists follow_up_role_idx on clinical.follow_up (practitioner_role_id);
create index if not exists follow_up_assigned_idx on clinical.follow_up (assigned_role_id, status, due_on);
create index if not exists follow_up_planned_idx on clinical.follow_up (due_on) where status = 'planned';
create index if not exists follow_up_encounter_idx on clinical.follow_up (encounter_id);
create index if not exists follow_up_org_idx on clinical.follow_up (organization_id);
select private.add_row_triggers('clinical.follow_up', array['status', 'done_on', 'closed_at', 'closed_by',
  'closed_note', 'assigned_role_id', 'reminded_at', 'overdue_at', 'unassigned_at']);
create or replace trigger c_status_transition before update on clinical.follow_up
  for each row execute function private.guard_status_transition('status', 'planned>done', 'planned>cancelled');
alter table clinical.follow_up enable row level security;
alter table clinical.follow_up force row level security;
-- No policies and no grants for anon/authenticated: the api functions are the only way in.
revoke all on clinical.follow_up from public, anon, authenticated;
grant select on clinical.follow_up to service_role;

-- A person who can still be followed: an active record, not deceased.
create or replace function private.patient_followed(p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from patient.patient as pa
    where pa.id = p_patient_id and pa.status = 'active' and pa.deceased_at is null);
$$;

-- The name a clinician shows, from their account.
create or replace function private.clinician_name(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select pr.display_name from provider.practitioner as pr
  join identity.person as pe on pe.id = pr.person_id
  where pe.user_account_id = p_user_id limit 1;
$$;

create or replace function private.follow_up_json(p_f clinical.follow_up)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', p_f.id, 'programme', p_f.programme, 'title', p_f.title,
    'instructions', p_f.instructions, 'due_on', p_f.due_on, 'status', p_f.status, 'done_on', p_f.done_on,
    'closed_note', p_f.closed_note, 'closed_at', p_f.closed_at, 'closed_by_name', private.clinician_name(p_f.closed_by),
    'correction_reason', p_f.correction_reason,
    'corrected', exists (select 1 from clinical.follow_up as c where c.corrects_id = p_f.id),
    'created_at', p_f.created_at,
    'overdue', p_f.status = 'planned' and p_f.due_on < private.douala_date(now()),
    'practitioner_name', coalesce(private.clinician_name(p_f.created_by),
      (select pr.display_name from provider.practitioner_role as r
       join provider.practitioner as pr on pr.id = r.practitioner_id where r.id = p_f.practitioner_role_id)),
    'organization_name', (select o.name from provider.organization as o where o.id = p_f.organization_id));
$$;
revoke execute on function private.patient_followed(uuid), private.clinician_name(uuid),
  private.follow_up_json(clinical.follow_up) from public, anon, authenticated;

/*
 * Plans a follow-up visit, from a consultation in progress (or its late-note window) with the identity confirmed.
 * A resend with the same id gives the same entry back.
 */
create or replace function api.plan_follow_up(p_id uuid, p_encounter_id uuid, p_programme text, p_title text,
  p_due_on date, p_instructions text default null, p_client_created_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e clinical.encounter;
  v_existing clinical.follow_up;
  v_title text := trim(coalesce(p_title, ''));
  v_instructions text := nullif(trim(coalesce(p_instructions, '')), '');
begin
  if p_id is null or auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('follow-up:' || p_id::text, 0));
  select * into v_existing from clinical.follow_up as f where f.id = p_id;
  if v_existing.id is not null then
    if identity.aal2() and private.owns_practitioner_role(v_existing.practitioner_role_id)
       and v_existing.encounter_id = p_encounter_id and v_existing.title = v_title
       and v_existing.due_on = p_due_on and v_existing.programme = p_programme
       and v_existing.instructions is not distinct from v_instructions then
      return jsonb_build_object('id', v_existing.id, 'replayed', true);
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  v_e := private.documenting_encounter(p_encounter_id);
  if p_programme is null or p_programme not in ('general', 'antenatal', 'postnatal', 'child', 'vaccination', 'chronic')
     or char_length(v_title) not between 3 and 120 or char_length(coalesce(v_instructions, '')) > 500 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  if p_due_on is null or p_due_on <= private.douala_date(now())
     or p_due_on > private.douala_date(now()) + 730 then
    raise exception 'DATE_INVALID' using errcode = '22023';
  end if;
  insert into clinical.follow_up (id, patient_id, encounter_id, practitioner_role_id, assigned_role_id,
    organization_id, programme, title, instructions, due_on, client_created_at)
  values (p_id, v_e.patient_id, v_e.id, v_e.practitioner_role_id, v_e.practitioner_role_id, v_e.organization_id,
    p_programme, v_title, v_instructions, p_due_on, p_client_created_at);
  perform private.log_event('create', 'clinical', 'follow_up', p_id, v_e.patient_id, p_actor_role => 'clinician',
    p_purpose_of_use => 'care');
  return jsonb_build_object('id', p_id);
end;
$$;
revoke execute on function api.plan_follow_up(uuid, uuid, text, text, date, text, timestamptz) from public, anon;
grant execute on function api.plan_follow_up(uuid, uuid, text, text, date, text, timestamptz) to authenticated;

-- May this clinician act on the entry: one who treats the patient now, or the one who looks after the entry while
-- the patient still shares their record with that facility.
create or replace function private.can_close_follow_up(p_f clinical.follow_up)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select identity.aal2() and private.caller_active() and private.patient_followed(p_f.patient_id) and (
    private.has_care_relationship(p_f.patient_id)
    or (private.owns_practitioner_role(p_f.assigned_role_id) and private.role_bookable(p_f.assigned_role_id)
        and private.has_active_consent(p_f.patient_id, 'platform_care', p_f.organization_id,
          p_f.assigned_role_id)));
$$;
revoke execute on function private.can_close_follow_up(clinical.follow_up) from public, anon, authenticated;

-- The visit took place (with its day), or is no longer needed (with a reason). Final: see correct_follow_up.
create or replace function api.close_follow_up(p_id uuid, p_outcome text, p_done_on date default null,
  p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_f clinical.follow_up;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into v_f from clinical.follow_up as f where f.id = p_id for update;
  if auth.uid() is null or v_f.id is null or not private.can_close_follow_up(v_f) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_outcome is null or p_outcome not in ('done', 'cancelled') or char_length(coalesce(v_note, '')) > 500 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  if v_f.status <> 'planned' then
    -- The same tap twice; other details are never dropped in silence.
    if v_f.status = p_outcome and v_f.closed_note is not distinct from v_note
       and (p_outcome <> 'done' or v_f.done_on = p_done_on) then
      return v_f.status;
    end if;
    raise exception 'ALREADY_CLOSED' using errcode = '22023';
  end if;
  if p_outcome = 'cancelled' and char_length(coalesce(v_note, '')) < 5 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  if p_outcome = 'done' and (p_done_on is null or p_done_on > private.douala_date(now())
      or p_done_on < private.douala_date(v_f.created_at)) then
    raise exception 'DATE_INVALID' using errcode = '22023';
  end if;
  update clinical.follow_up
  set status = p_outcome, done_on = case when p_outcome = 'done' then p_done_on end, closed_at = now(),
      closed_by = auth.uid(), closed_note = v_note
  where id = v_f.id;
  perform private.log_event('amend', 'clinical', 'follow_up', v_f.id, v_f.patient_id, p_reason => p_outcome,
    p_actor_role => 'clinician', p_purpose_of_use => 'care');
  return p_outcome;
end;
$$;
revoke execute on function api.close_follow_up(uuid, text, date, text) from public, anon;
grant execute on function api.close_follow_up(uuid, text, date, text) to authenticated;

/*
 * Closed by mistake: the original stays as it was, and a new planned entry linked to it takes its place, with the
 * author and the reason (RULE-04). The day is the original one or a later day. A resend gives the same entry back.
 */
create or replace function api.correct_follow_up(p_id uuid, p_corrects_id uuid, p_due_on date, p_reason text,
  p_client_created_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_f clinical.follow_up;
  v_c clinical.follow_up;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  select * into v_f from clinical.follow_up as f where f.id = p_corrects_id for update;
  if p_id is null or auth.uid() is null or v_f.id is null or not private.can_close_follow_up(v_f) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_c from clinical.follow_up as f where f.corrects_id = v_f.id;
  if v_c.id is not null then
    if v_c.id = p_id and v_c.due_on = p_due_on and v_c.correction_reason = v_reason then
      return jsonb_build_object('id', v_c.id, 'replayed', true);
    end if;
    raise exception 'ALREADY_CORRECTED' using errcode = '22023';
  end if;
  if v_f.status = 'planned' then
    raise exception 'NOT_CLOSED' using errcode = '22023';
  end if;
  if char_length(v_reason) not between 5 and 500 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  if p_due_on is null or (p_due_on <> v_f.due_on and p_due_on <= private.douala_date(now()))
     or p_due_on > private.douala_date(now()) + 730 then
    raise exception 'DATE_INVALID' using errcode = '22023';
  end if;
  insert into clinical.follow_up (id, patient_id, encounter_id, practitioner_role_id, assigned_role_id,
    organization_id, programme, title, instructions, due_on, corrects_id, correction_reason, client_created_at)
  values (p_id, v_f.patient_id, v_f.encounter_id, v_f.practitioner_role_id, v_f.assigned_role_id,
    v_f.organization_id, v_f.programme, v_f.title, v_f.instructions, p_due_on, v_f.id, v_reason,
    p_client_created_at);
  perform private.log_event('amend', 'clinical', 'follow_up', p_id, v_f.patient_id, p_reason => 'correction',
    p_actor_role => 'clinician', p_purpose_of_use => 'care');
  return jsonb_build_object('id', p_id);
exception
  when unique_violation then
    raise exception 'ID_EXISTS' using errcode = '23505';
end;
$$;
revoke execute on function api.correct_follow_up(uuid, uuid, date, text, timestamptz) from public, anon;
grant execute on function api.correct_follow_up(uuid, uuid, date, text, timestamptz) to authenticated;

-- A patient's plan, for a clinician who treats them, and whether anybody on the patient side gets reminders. Audited.
create or replace function api.patient_follow_ups(p_patient_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2()
     or not private.has_care_relationship(p_patient_id) then
    perform private.log_event('read', 'clinical', 'follow_up', null, p_outcome => 'denied');
    return jsonb_build_object('error', 'not_allowed');
  end if;
  perform private.log_event('read', 'clinical', 'follow_up', null, p_patient_id, p_actor_role => 'clinician',
    p_purpose_of_use => 'care');
  return jsonb_build_object(
    'reminders', exists (select 1 from private.patient_side_users(p_patient_id)),
    'follow_ups', coalesce((select jsonb_agg(private.follow_up_json(f) order by (f.status = 'planned') desc, f.due_on)
      from clinical.follow_up as f where f.patient_id = p_patient_id), '[]'::jsonb));
end;
$$;
revoke execute on function api.patient_follow_ups(uuid) from public, anon;
grant execute on function api.patient_follow_ups(uuid) to authenticated;

-- My planned visits, or those of a person whose record I may see. Audited.
create or replace function api.my_follow_ups(p_patient_id uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_patient uuid := coalesce(p_patient_id, (select pa.id from patient.patient as pa
    join identity.person as pe on pe.id = pa.person_id
    where pe.user_account_id = auth.uid() and pa.status = 'active'));
begin
  if auth.uid() is null or not private.caller_active() or v_patient is null
     or not (private.is_self_patient(v_patient) or private.is_caregiver_of(v_patient, 'view_record')) then
    perform private.log_event('read', 'clinical', 'follow_up', null, p_outcome => 'denied');
    return jsonb_build_object('error', 'not_allowed');
  end if;
  perform private.log_event('read', 'clinical', 'follow_up', null, v_patient,
    p_actor_role => case when private.is_self_patient(v_patient) then 'patient' else 'caregiver' end);
  return jsonb_build_object('follow_ups', coalesce((select jsonb_agg(private.follow_up_json(f)
      order by (f.status = 'planned') desc, f.due_on)
    from clinical.follow_up as f where f.patient_id = v_patient), '[]'::jsonb));
end;
$$;
revoke execute on function api.my_follow_ups(uuid) from public, anon;
grant execute on function api.my_follow_ups(uuid) to authenticated;

/*
 * The visits I look after that are due within p_days or late, and those I closed in the last 7 days (to check, or to
 * correct a mistake). Only patients who still share their record with the facility; the others are counted, without a
 * name, so that the list never says "nothing is late" when something is. Audited per patient shown.
 */
create or replace function api.follow_up_worklist(p_days integer default 14)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_until date := private.douala_date(now()) + least(greatest(coalesce(p_days, 14), 1), 60);
  v_row record;
  v_open jsonb := '[]'::jsonb;
  v_closed jsonb := '[]'::jsonb;
  v_hidden integer := 0;
  v_more boolean := false;
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  for v_row in
    select f.id, f.patient_id, f.status, private.follow_up_json(f) as entry,
           concat_ws(' ', pe.given_names, pe.family_name) as patient_name, pa.jorapha_id, pe.birth_date,
           private.has_active_consent(f.patient_id, 'platform_care', f.organization_id, f.assigned_role_id) as shared
    from clinical.follow_up as f
    join patient.patient as pa on pa.id = f.patient_id
    join identity.person as pe on pe.id = pa.person_id
    where ((f.status = 'planned' and f.due_on <= v_until)
           or (f.closed_by = auth.uid() and f.closed_at > now() - interval '7 days'))
      and pa.status = 'active' and pa.deceased_at is null
      and private.owns_practitioner_role(f.assigned_role_id) and private.role_bookable(f.assigned_role_id)
    order by (f.status = 'planned') desc, f.due_on
  loop
    if not v_row.shared then
      v_hidden := v_hidden + (v_row.status = 'planned')::integer;
    elsif jsonb_array_length(v_open) + jsonb_array_length(v_closed) >= 200 then
      v_more := true;
    else
      perform private.log_event('read', 'clinical', 'follow_up', v_row.id, v_row.patient_id,
        p_reason => 'follow_up_worklist', p_actor_role => 'clinician', p_purpose_of_use => 'care');
      v_row.entry := v_row.entry || jsonb_build_object('patient_name', v_row.patient_name,
        'jorapha_id', v_row.jorapha_id, 'birth_year', extract(year from v_row.birth_date)::integer);
      if v_row.status = 'planned' then
        v_open := v_open || jsonb_build_array(v_row.entry);
      else
        v_closed := v_closed || jsonb_build_array(v_row.entry);
      end if;
    end if;
  end loop;
  return jsonb_build_object('as_of', now(), 'follow_ups', v_open, 'closed', v_closed, 'hidden', v_hidden,
    'more', v_more);
end;
$$;
revoke execute on function api.follow_up_worklist(integer) from public, anon;
grant execute on function api.follow_up_worklist(integer) to authenticated;

/*
 * Visits nobody looks after any more, because the clinician left or may no longer practise: a facility admin gives
 * them to a colleague. The admin sees the JoRapha ID and the day, never what the visit is for. Audited.
 * hidden: the visits left out because the patient no longer shares the record, so that the list never says
 * "nothing to hand over" when there is something. more: the list is cut at 200.
 */
create or replace function api.facility_unassigned_follow_ups(p_organization_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_rows jsonb := '[]'::jsonb;
  v_shared integer;
  v_hidden integer;
begin
  perform private.require_facility_admin(p_organization_id);
  select count(*) filter (where x.shared), count(*) filter (where not x.shared) into v_shared, v_hidden
  from (select private.has_active_consent(f.patient_id, 'platform_care', f.organization_id, f.assigned_role_id) as shared
        from clinical.follow_up as f
        join patient.patient as pa on pa.id = f.patient_id
        where f.organization_id = p_organization_id and f.status = 'planned'
          and pa.status = 'active' and pa.deceased_at is null and not private.role_bookable(f.assigned_role_id)) as x;
  for v_row in
    select f.id, f.patient_id, f.due_on, pa.jorapha_id, pr.display_name
    from clinical.follow_up as f
    join patient.patient as pa on pa.id = f.patient_id
    join provider.practitioner_role as r on r.id = f.assigned_role_id
    join provider.practitioner as pr on pr.id = r.practitioner_id
    where f.organization_id = p_organization_id and f.status = 'planned'
      and pa.status = 'active' and pa.deceased_at is null and not private.role_bookable(f.assigned_role_id)
      and private.has_active_consent(f.patient_id, 'platform_care', f.organization_id, f.assigned_role_id)
    order by f.due_on
    limit 200
  loop
    perform private.log_event('read', 'clinical', 'follow_up', v_row.id, v_row.patient_id,
      p_reason => 'follow_up_unassigned', p_actor_role => 'facility_admin');
    v_rows := v_rows || jsonb_build_array(jsonb_build_object('id', v_row.id, 'due_on', v_row.due_on,
      'overdue', v_row.due_on < private.douala_date(now()), 'jorapha_id', v_row.jorapha_id,
      'practitioner_name', v_row.display_name));
  end loop;
  return jsonb_build_object('follow_ups', v_rows, 'hidden', v_hidden, 'more', v_shared > 200, 'clinicians', coalesce((
    select jsonb_agg(jsonb_build_object('role_id', r.id, 'name', pr.display_name) order by pr.display_name)
    from provider.practitioner_role as r join provider.practitioner as pr on pr.id = r.practitioner_id
    join identity.person as pe on pe.id = pr.person_id
    where r.organization_id = p_organization_id and private.role_bookable(r.id)
      and pe.user_account_id is distinct from auth.uid()), '[]'::jsonb));
end;
$$;
revoke execute on function api.facility_unassigned_follow_ups(uuid) from public, anon;
grant execute on function api.facility_unassigned_follow_ups(uuid) to authenticated;

-- The new clinician gets to see the visit, so: never the admin who assigns (as in decide_availability), never the
-- patient or someone who helps them (as in confirm_appointment), and only while the patient shares with that clinician.
-- The audit event names both roles.
create or replace function api.assign_follow_up(p_id uuid, p_practitioner_role_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_f clinical.follow_up;
  v_practitioner uuid;
  v_person uuid;
  v_user uuid;
begin
  select * into v_f from clinical.follow_up as f where f.id = p_id;
  if v_f.id is null then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  perform private.require_facility_admin(v_f.organization_id);
  select * into v_f from clinical.follow_up as f where f.id = p_id for update;
  if v_f.assigned_role_id = p_practitioner_role_id then
    return 'assigned'; -- the same tap twice
  end if;
  -- Only an entry left without a clinician: an admin does not take patients away from a colleague here.
  if v_f.status <> 'planned' or private.role_bookable(v_f.assigned_role_id) then
    raise exception 'ALREADY_ASSIGNED' using errcode = '22023';
  end if;
  select r.practitioner_id, pe.id, pe.user_account_id into v_practitioner, v_person, v_user
  from provider.practitioner_role as r
  join provider.practitioner as pr on pr.id = r.practitioner_id
  join identity.person as pe on pe.id = pr.person_id
  where r.id = p_practitioner_role_id and r.organization_id = v_f.organization_id and private.role_bookable(r.id);
  if v_practitioner is null then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  if v_user = auth.uid() then
    raise exception 'SELF_ASSIGNMENT' using errcode = '42501';
  end if;
  if exists (select 1 from patient.patient as pa where pa.id = v_f.patient_id and pa.person_id = v_person)
     or exists (select 1 from patient.related_person as rp
                where rp.patient_id = v_f.patient_id and rp.person_id = v_person) then
    raise exception 'OTHER_CLINICIAN_NEEDED' using errcode = '42501';
  end if;
  if not private.patient_followed(v_f.patient_id)
     or not private.has_active_consent(v_f.patient_id, 'platform_care', v_f.organization_id, p_practitioner_role_id) then
    raise exception 'NOT_SHARED' using errcode = '22023';
  end if;
  update clinical.follow_up set assigned_role_id = p_practitioner_role_id, unassigned_at = null where id = v_f.id;
  perform private.log_event('amend', 'clinical', 'follow_up', v_f.id, v_f.patient_id,
    p_reason => format('assigned from role %s to role %s', v_f.assigned_role_id, p_practitioner_role_id),
    p_actor_role => 'facility_admin');
  perform private.notify_practitioner(v_practitioner, 'follow_up_assigned', 'clinical.follow_up', v_f.id);
  return 'assigned';
end;
$$;
revoke execute on function api.assign_follow_up(uuid, uuid) from public, anon;
grant execute on function api.assign_follow_up(uuid, uuid) to authenticated;

/*
 * Every morning: the patient side is told from 3 days before the day, and once more when the visit is a week late; the
 * clinician who looks after it is told then too. When that clinician may no longer practise there, the facility's
 * admins are told, once per clinician, to give the visits to a colleague. The marks keep each notice to one, even if a
 * day's run was missed. Nobody is told about a person who died or whose record is closed.
 */
create or replace function private.follow_up_reminders()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := private.douala_date(now());
  v_f record;
begin
  for v_f in
    select f.id, f.patient_id from clinical.follow_up as f
    where f.status = 'planned' and f.reminded_at is null and f.due_on between v_today and v_today + 3
      and private.patient_followed(f.patient_id)
    for update skip locked
  loop
    perform private.notify_patient_side(v_f.patient_id, 'follow_up_due', 'clinical.follow_up', v_f.id);
    update clinical.follow_up set reminded_at = now() where id = v_f.id;
  end loop;
  -- The clinician came back: a later departure is told again.
  update clinical.follow_up as f set unassigned_at = null
  where f.status = 'planned' and f.unassigned_at is not null and private.role_bookable(f.assigned_role_id);
  for v_f in
    select f.id, f.organization_id, f.assigned_role_id from clinical.follow_up as f
    where f.status = 'planned' and f.unassigned_at is null and not private.role_bookable(f.assigned_role_id)
      and private.patient_followed(f.patient_id)
    for update skip locked
  loop
    -- One notice per clinician and day (outbox_once), whatever the number of visits.
    perform private.notify_facility_admins(v_f.organization_id, 'follow_up_unassigned', 'provider.practitioner_role',
      v_f.assigned_role_id);
    update clinical.follow_up set unassigned_at = now() where id = v_f.id;
  end loop;
  for v_f in
    select f.id, f.patient_id, r.practitioner_id, private.role_bookable(r.id) as bookable
    from clinical.follow_up as f
    join provider.practitioner_role as r on r.id = f.assigned_role_id
    where f.status = 'planned' and f.overdue_at is null and f.due_on <= v_today - 7
      and private.patient_followed(f.patient_id)
    for update of f skip locked
  loop
    perform private.notify_patient_side(v_f.patient_id, 'follow_up_missed', 'clinical.follow_up', v_f.id);
    if v_f.bookable then
      perform private.notify_practitioner(v_f.practitioner_id, 'follow_up_overdue', 'clinical.follow_up', v_f.id);
    end if;
    update clinical.follow_up set overdue_at = now() where id = v_f.id;
  end loop;
end;
$$;
revoke execute on function private.follow_up_reminders() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'follow-up-reminders';
select cron.schedule('follow-up-reminders', '15 6 * * *', $$select private.follow_up_reminders()$$);
