-- 0028_scheduling_booking: availability, slots, appointments and reminders (playbook Step 3.1, PRD-ID-003,
-- Technical_Architecture §6 Appointment and §7.3). Owner decisions of 2026-12-01 (end of docs/build-status.md):
--   1. The clinician confirms every booking; a request holds the slot.
--   2. A hold lasts up to 24 h and ends at the latest 1 h before the start, then is cancelled as "not answered".
--      Patients book at least 2 h ahead and have at most 3 unanswered requests.
--   3. Video, audio and chat are free until ADR-009; in person may show a price paid at the facility; each
--      appointment keeps the price the patient accepted.
--   4. Clinicians publish availability; a facility admin approves it before patients see it. Price, place and
--      channel never change on an approved rule: a change is a new rule, approved again.
--   5. Before confirming, the clinician sees only the patient's name. A confirmed appointment opens record access from
--      24 h before the start to 24 h after the planned end; a cancellation or no-show ends it at once. Booking is not
--      consent: the Step 2.2 consent checks in private.has_care_relationship still apply.
--   6. A clinician who can no longer practise or whose role ends: no new bookings; visits not started are cancelled
--      and patients notified without the reason.
--   7. A place removed for safety: no new bookings; in-person visits not started are cancelled; patients and the
--      facility are notified. Video, audio and chat continue.
--   8. After a consultation starts: no cancellation or no-show; it ends as completed. No-show only for confirmed
--      patients who never checked in, after the start time.
--   9. Reminders are notices in notification.outbox (in app). Push stays off until ADR-004 is approved; SMS is off.
--  10. Offline requests (patient app) reach api.request_appointment through sync-ingest with the same key: the result
--      of every key is stored, refusals too, so a retry never books twice.
-- Clinical governance and the privacy review must approve the access times (5) and the safety cancellations (7)
-- before real use (docs/governance/decisions-needed.md).
--
-- Access: the scheduling tables have no grants for API roles (default deny, like 0001 for this schema); everything
-- goes through the api functions below, which check the caller. Times are shown in Africa/Douala.

create extension if not exists btree_gist with schema extensions;

-- ── 1. Tables ──────────────────────────────────────────────────────────────────────────────────

create table if not exists scheduling.availability_rule (
  id uuid primary key default gen_random_uuid(),
  practitioner_role_id uuid not null references provider.practitioner_role (id),
  practitioner_id uuid not null references provider.practitioner (id),
  organization_id uuid not null references provider.organization (id),
  location_id uuid references provider.location (id),
  channel text not null check (channel in ('in_person', 'video', 'audio', 'chat')),
  weekday smallint not null check (weekday between 1 and 7), -- ISO: 1 = Monday
  start_time time not null,
  end_time time not null,
  slot_minutes smallint not null check (slot_minutes between 10 and 120),
  price_xaf integer check (price_xaf between 0 and 1000000),
  valid_from date not null,
  valid_to date,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  decided_by uuid references identity.user_account (id),
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint rule_times check (
    end_time > start_time and extract(epoch from (end_time - start_time)) >= slot_minutes * 60),
  constraint rule_place check ((channel = 'in_person') = (location_id is not null)),
  constraint rule_remote_free check (channel = 'in_person' or price_xaf is null), -- decision 3
  constraint rule_dates check (valid_to is null or valid_to >= valid_from),
  constraint rule_decision_recorded check (
    status not in ('approved', 'rejected') or (decided_at is not null and decided_by is not null)),
  constraint rule_not_self_approved check (decided_by is null or decided_by is distinct from created_by)
);
comment on table scheduling.availability_rule is
  'Weekly availability a clinician publishes. Patients see it only once a facility admin approved it (decision 4).';
create index if not exists availability_rule_role_idx on scheduling.availability_rule (practitioner_role_id);
create index if not exists availability_rule_org_idx on scheduling.availability_rule (organization_id, status);

create table if not exists scheduling.slot (
  id uuid primary key default gen_random_uuid(),
  rule_id uuid not null references scheduling.availability_rule (id),
  practitioner_id uuid not null references provider.practitioner (id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  period tstzrange generated always as (tstzrange(starts_at, ends_at, '[)')) stored,
  status text not null default 'open' check (status in ('open', 'withdrawn')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint slot_order check (ends_at > starts_at),
  constraint slot_once unique (rule_id, starts_at),
  -- One clinician, one open slot at a time, across all their facilities.
  constraint slot_no_overlap exclude using gist (practitioner_id with =, period with &&) where (status = 'open')
);
comment on table scheduling.slot is 'Bookable times generated from approved rules for the next 28 days.';
create index if not exists slot_starts_idx on scheduling.slot (starts_at) where status = 'open';

create table if not exists scheduling.appointment (
  id uuid primary key, -- client-generated (OFF-004)
  idempotency_key uuid not null unique,
  slot_id uuid not null references scheduling.slot (id),
  rule_id uuid not null references scheduling.availability_rule (id),
  patient_id uuid not null references patient.patient (id),
  practitioner_id uuid not null references provider.practitioner (id),
  practitioner_role_id uuid not null references provider.practitioner_role (id),
  organization_id uuid not null references provider.organization (id),
  location_id uuid references provider.location (id),
  channel text not null check (channel in ('in_person', 'video', 'audio', 'chat')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  period tstzrange generated always as (tstzrange(starts_at, ends_at, '[)')) stored,
  price_xaf integer check (price_xaf >= 0), -- the price the patient accepted (decision 3)
  status text not null default 'requested' check (status in (
    'requested', 'confirmed', 'declined', 'checked_in', 'in_progress', 'completed', 'no_show', 'cancelled')),
  hold_expires_at timestamptz not null,
  -- Why the system or a person closed it, translated by the apps. "note" holds only text typed by the clinician.
  reason_code text check (reason_code in (
    'declined', 'not_answered', 'patient_cancelled', 'clinician_cancelled', 'clinician_unavailable',
    'place_unavailable', 'patient_left')),
  note text check (char_length(note) <= 500),
  care_relationship_id uuid references clinical.care_relationship (id),
  encounter_id uuid references clinical.encounter (id),
  requested_by uuid not null references identity.user_account (id),
  status_changed_at timestamptz not null default now(),
  status_changed_by uuid references identity.user_account (id),
  origin_device_id uuid references identity.device_registration (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint appointment_order check (ends_at > starts_at),
  constraint appointment_hold_before_start check (hold_expires_at <= starts_at),
  constraint appointment_closed_with_reason check (
    status not in ('declined', 'cancelled') or reason_code is not null),
  -- Double booking is impossible: one live appointment per clinician and per patient at any moment.
  constraint appointment_clinician_free exclude using gist (practitioner_id with =, period with &&)
    where (status in ('requested', 'confirmed', 'checked_in', 'in_progress')),
  constraint appointment_patient_free exclude using gist (patient_id with =, period with &&)
    where (status in ('requested', 'confirmed', 'checked_in', 'in_progress'))
);
comment on table scheduling.appointment is
  'Server-controlled booking state (TA §7.3). Status changes only through the api functions of 0028.';
create index if not exists appointment_patient_idx on scheduling.appointment (patient_id, starts_at);
create index if not exists appointment_role_idx on scheduling.appointment (practitioner_role_id, starts_at);
create index if not exists appointment_org_idx on scheduling.appointment (organization_id, starts_at);
create index if not exists appointment_live_idx on scheduling.appointment (status, starts_at)
  where status in ('requested', 'confirmed', 'checked_in');

create table if not exists scheduling.appointment_event (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references scheduling.appointment (id),
  from_status text,
  to_status text not null,
  reason_code text,
  actor_user_id uuid references identity.user_account (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table scheduling.appointment_event is 'Append-only history of appointment status changes.';
create index if not exists appointment_event_appointment_idx on scheduling.appointment_event (appointment_id);

-- Every idempotency key keeps its result, refusals included (decision 10).
create table if not exists scheduling.booking_request (
  id uuid primary key default gen_random_uuid(),
  idempotency_key uuid not null unique,
  requested_by uuid not null references identity.user_account (id),
  appointment_id uuid not null,
  slot_id uuid not null,
  patient_id uuid not null references patient.patient (id),
  outcome text not null check (outcome in ('created', 'refused')),
  refusal_code text check (refusal_code in (
    'SLOT_UNAVAILABLE', 'SLOT_TAKEN', 'PATIENT_BUSY', 'TOO_LATE', 'TOO_MANY_REQUESTS', 'PRICE_CHANGED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint booking_request_refusal check ((outcome = 'refused') = (refusal_code is not null))
);

select private.add_row_triggers('scheduling.availability_rule',
  array['status', 'decided_by', 'decided_at', 'decision_note']);
create or replace trigger c_status_transition before update on scheduling.availability_rule
  for each row execute function private.guard_status_transition('status',
    'pending>approved', 'pending>rejected', 'pending>withdrawn', 'approved>withdrawn');
-- "period" is generated from the fixed start and end: NEW holds no value for it in a BEFORE trigger, so the
-- append-only guard must not compare it.
select private.add_row_triggers('scheduling.slot', array['status', 'period']);
create or replace trigger c_status_transition before update on scheduling.slot
  for each row execute function private.guard_status_transition('status', 'open>withdrawn');
select private.add_row_triggers('scheduling.appointment',
  array['status', 'reason_code', 'note', 'care_relationship_id', 'encounter_id', 'status_changed_at',
        'status_changed_by', 'period']);
create or replace trigger c_status_transition before update on scheduling.appointment
  for each row execute function private.guard_status_transition('status',
    'requested>confirmed', 'requested>declined', 'requested>cancelled',
    'confirmed>checked_in', 'confirmed>in_progress', 'confirmed>cancelled', 'confirmed>no_show',
    'checked_in>in_progress', 'checked_in>cancelled',
    'in_progress>completed');
select private.add_row_triggers('scheduling.appointment_event', array[]::text[]);
select private.add_row_triggers('scheduling.booking_request', array[]::text[]);

alter table scheduling.availability_rule enable row level security;
alter table scheduling.availability_rule force row level security;
alter table scheduling.slot enable row level security;
alter table scheduling.slot force row level security;
alter table scheduling.appointment enable row level security;
alter table scheduling.appointment force row level security;
alter table scheduling.appointment_event enable row level security;
alter table scheduling.appointment_event force row level security;
alter table scheduling.booking_request enable row level security;
alter table scheduling.booking_request force row level security;
-- No policies and no grants for anon/authenticated: the api functions are the only way in.
revoke all on all tables in schema scheduling from public, anon, authenticated;
grant usage on schema scheduling to service_role;
grant select on all tables in schema scheduling to service_role;

-- History row for every status change (trigger: no grant needed).
create or replace function private.log_appointment_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into scheduling.appointment_event (appointment_id, from_status, to_status, reason_code, actor_user_id)
    values (new.id, case when tg_op = 'UPDATE' then old.status end, new.status, new.reason_code, auth.uid());
  end if;
  return null;
end;
$$;
create or replace trigger d_log_status after insert or update on scheduling.appointment
  for each row execute function private.log_appointment_status();

-- ── 2. Notices ─────────────────────────────────────────────────────────────────────────────────

alter table notification.outbox drop constraint if exists outbox_template_code_check;
alter table notification.outbox add constraint outbox_template_code_check check (template_code in (
  'credential_expiring', 'credential_expired', 'verification_decision', 'practitioner_activated',
  'affiliation_requested', 'affiliation_decided', 'affiliation_withdrawn', 'role_ended', 'practitioner_suspended',
  'staff_activated', 'document_quarantined', 'directory_held', 'directory_dropped', 'directory_removal',
  'directory_restored', 'caregiver_requested', 'caregiver_decided', 'identity_correction_decided',
  'availability_requested', 'availability_decided', 'appointment_requested', 'appointment_confirmed',
  'appointment_declined', 'appointment_cancelled', 'appointment_reminder_24h', 'appointment_reminder_1h'));
alter table notification.outbox drop constraint if exists outbox_entity_table_check;
alter table notification.outbox add constraint outbox_entity_table_check check (entity_table in (
  'provider.credential', 'provider.practitioner', 'provider.verification_review', 'provider.affiliation',
  'provider.practitioner_role', 'provider.directory_state', 'provider.directory_removal',
  'patient.related_person', 'patient.identity_correction', 'patient.access_request',
  'scheduling.availability_rule', 'scheduling.appointment'));

create or replace function private.douala_date(p_at timestamptz)
returns date
language sql
stable
set search_path = ''
as $$
  select (p_at at time zone 'Africa/Douala')::date;
$$;

-- The patient (if they have an account) and caregivers who receive notifications. Ids only (no health data).
-- p_about: the day the notice is about. Reminders pass the visit's day, so each one is sent once (outbox_once).
create or replace function private.notify_patient_side(p_patient_id uuid, p_template text, p_appointment_id uuid,
  p_about date default null)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.notify(u.user_id, p_template, 'scheduling.appointment', p_appointment_id,
    coalesce(p_about, private.douala_date(now())))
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

create or replace function private.notify_practitioner(p_practitioner_id uuid, p_template text,
  p_entity_table text, p_entity_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.notify(pe.user_account_id, p_template, p_entity_table, p_entity_id, private.douala_date(now()))
  from provider.practitioner as pr join identity.person as pe on pe.id = pr.person_id
  where pr.id = p_practitioner_id and pe.user_account_id is not null;
$$;

create or replace function private.notify_facility_admins(p_organization_id uuid, p_template text,
  p_entity_table text, p_entity_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.notify(m.user_account_id, p_template, p_entity_table, p_entity_id, private.douala_date(now()))
  from identity.membership as m
  where m.organization_id = p_organization_id and m.role = 'facility_admin' and m.status = 'active'
    and m.valid_from <= now() and (m.valid_to is null or m.valid_to > now());
$$;

revoke execute on function private.douala_date(timestamptz), private.notify_patient_side(uuid, text, uuid, date),
  private.notify_practitioner(uuid, text, text, uuid), private.notify_facility_admins(uuid, text, text, uuid)
  from public, anon, authenticated;

-- ── 3. Who may do what ─────────────────────────────────────────────────────────────────────────

-- The role can take bookings now: active and current role, verified active facility, clinician membership, and a
-- practitioner who may practise (decision 6).
create or replace function private.role_bookable(p_practitioner_role_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from provider.practitioner_role as r
    join provider.organization as o on o.id = r.organization_id
    join provider.practitioner as pr on pr.id = r.practitioner_id
    join identity.person as pe on pe.id = pr.person_id
    where r.id = p_practitioner_role_id
      and r.status = 'active' and r.valid_from <= now() and (r.valid_to is null or r.valid_to > now())
      and o.status = 'active' and o.verification_status = 'verified'
      and pe.user_account_id is not null
      and private.user_has_role(pe.user_account_id, 'clinician', r.organization_id)
      and private.can_practise(pr.id)
  );
$$;

-- The place can receive in-person visits (decision 7).
create or replace function private.place_bookable(p_location_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_location_id is null or exists (
    select 1 from provider.location as l
    where l.id = p_location_id and l.status = 'active' and not private.service_hidden_for_safety(l.id));
$$;

-- The caller holds this practitioner role as an active clinician with MFA.
create or replace function private.require_own_bookable_role(p_practitioner_role_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2()
     or not private.owns_practitioner_role(p_practitioner_role_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if not private.role_bookable(p_practitioner_role_id) then
    raise exception 'ROLE_NOT_BOOKABLE' using errcode = '42501';
  end if;
end;
$$;

create or replace function private.require_facility_admin(p_organization_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2()
     or not identity.has_role('facility_admin', p_organization_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
end;
$$;

-- The patient themself or a caregiver with the given scope.
create or replace function private.acts_for_patient(p_patient_id uuid, p_scope text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_self_patient(p_patient_id) or private.is_caregiver_of(p_patient_id, p_scope);
$$;

revoke execute on function private.role_bookable(uuid), private.place_bookable(uuid),
  private.require_own_bookable_role(uuid), private.require_facility_admin(uuid),
  private.acts_for_patient(uuid, text) from public, anon, authenticated;

-- ── 4. Availability: publish, approve, withdraw, generate slots ───────────────────────────────

create or replace function private.generate_slots(p_rule_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  with rule as (
    select ar.*, r.valid_to as role_valid_to
    from scheduling.availability_rule as ar
    join provider.practitioner_role as r on r.id = ar.practitioner_role_id
    where ar.id = p_rule_id and ar.status = 'approved'
  ), days as (
    select rule.*, d::date as day
    from rule, generate_series(private.douala_date(now())::timestamp,
                                 (private.douala_date(now()) + 27)::timestamp, interval '1 day') as d
    where extract(isodow from d) = rule.weekday
      and d::date >= rule.valid_from and (rule.valid_to is null or d::date <= rule.valid_to)
  ), times as (
    select days.*,
      ((days.day + days.start_time + make_interval(mins => k * days.slot_minutes)) at time zone 'Africa/Douala')
        as starts_at
    from days, generate_series(0, (extract(epoch from (days.end_time - days.start_time))::integer
                                   / (days.slot_minutes * 60)) - 1) as k
  ), inserted as (
    insert into scheduling.slot (rule_id, practitioner_id, starts_at, ends_at)
    select times.id, times.practitioner_id, times.starts_at,
           times.starts_at + make_interval(mins => times.slot_minutes)
    from times
    where times.starts_at > now()
      -- None after the role ends (owner plan: no slots after a role or registration ends).
      and (times.role_valid_to is null
           or times.starts_at + make_interval(mins => times.slot_minutes) <= times.role_valid_to)
    on conflict do nothing -- an existing slot, or an overlap with another open slot of the same clinician
    returning 1
  )
  select count(*) into v_count from inserted;
  return v_count;
end;
$$;

create or replace function private.generate_all_slots()
returns integer
language sql
security definer
set search_path = ''
as $$
  select coalesce(sum(private.generate_slots(ar.id)), 0)::integer
  from scheduling.availability_rule as ar
  where ar.status = 'approved' and (ar.valid_to is null or ar.valid_to >= private.douala_date(now()))
    and private.role_bookable(ar.practitioner_role_id);
$$;
revoke execute on function private.generate_slots(uuid), private.generate_all_slots()
  from public, anon, authenticated;

create or replace function api.propose_availability(
  p_rule_id uuid,
  p_practitioner_role_id uuid,
  p_channel text,
  p_location_id uuid,
  p_weekday integer,
  p_start_time time,
  p_end_time time,
  p_slot_minutes integer,
  p_price_xaf integer,
  p_valid_from date,
  p_valid_to date default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role provider.practitioner_role%rowtype;
begin
  if p_rule_id is null then
    raise exception 'a client-generated id is required' using errcode = '22023';
  end if;
  perform private.require_own_bookable_role(p_practitioner_role_id);
  if exists (select 1 from scheduling.availability_rule as ar where ar.id = p_rule_id) then
    if exists (select 1 from scheduling.availability_rule as ar
               where ar.id = p_rule_id and ar.created_by = auth.uid()
                 and ar.practitioner_role_id = p_practitioner_role_id) then
      return p_rule_id; -- the same request sent twice
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  select r.* into v_role from provider.practitioner_role as r where r.id = p_practitioner_role_id;
  if p_channel = 'in_person' and not exists (
    select 1 from provider.location as l
    where l.id = p_location_id and l.organization_id = v_role.organization_id and l.status = 'active'
  ) then
    raise exception 'LOCATION_INVALID' using errcode = '22023';
  end if;
  if p_valid_from is null or p_valid_from < private.douala_date(now()) then
    raise exception 'DATES_INVALID' using errcode = '22023';
  end if;
  insert into scheduling.availability_rule (id, practitioner_role_id, practitioner_id, organization_id, location_id,
    channel, weekday, start_time, end_time, slot_minutes, price_xaf, valid_from, valid_to)
  values (p_rule_id, p_practitioner_role_id, v_role.practitioner_id, v_role.organization_id,
    case when p_channel = 'in_person' then p_location_id end, p_channel, p_weekday, p_start_time, p_end_time,
    p_slot_minutes, case when p_channel = 'in_person' then p_price_xaf end, p_valid_from, p_valid_to);
  perform private.log_event('create', 'scheduling', 'availability_rule', p_rule_id, p_reason => 'create', p_actor_role => 'clinician');
  perform private.notify_facility_admins(v_role.organization_id, 'availability_requested',
    'scheduling.availability_rule', p_rule_id);
  return p_rule_id;
exception
  when check_violation then
    raise exception 'RULE_INVALID' using errcode = '22023';
end;
$$;

create or replace function api.decide_availability(p_rule_id uuid, p_approve boolean, p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rule scheduling.availability_rule%rowtype;
begin
  -- Check the caller before locking anything.
  perform private.require_facility_admin(
    (select ar.organization_id from scheduling.availability_rule as ar where ar.id = p_rule_id));
  select ar.* into v_rule from scheduling.availability_rule as ar where ar.id = p_rule_id for update;
  if v_rule.created_by = auth.uid() then
    raise exception 'SELF_APPROVAL' using errcode = '42501';
  end if;
  if v_rule.status <> 'pending' then
    raise exception 'ALREADY_DECIDED' using errcode = '22023';
  end if;
  if p_approve is null or (not p_approve and char_length(coalesce(trim(p_note), '')) < 5) then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  update scheduling.availability_rule
  set status = case when p_approve then 'approved' else 'rejected' end,
      decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '')
  where id = p_rule_id;
  perform private.log_event(case when p_approve then 'grant' else 'revoke' end, 'scheduling', 'availability_rule',
    p_rule_id, p_reason => case when p_approve then 'approve' else 'reject' end, p_actor_role => 'facility_admin');
  perform private.notify_practitioner(v_rule.practitioner_id, 'availability_decided',
    'scheduling.availability_rule', p_rule_id);
  if p_approve then
    perform private.generate_slots(p_rule_id);
  end if;
  return case when p_approve then 'approved' else 'rejected' end;
end;
$$;

-- Withdrawing stops new bookings; appointments already made stay until the clinician cancels them one by one.
create or replace function api.withdraw_availability(p_rule_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rule scheduling.availability_rule%rowtype;
begin
  select ar.* into v_rule from scheduling.availability_rule as ar where ar.id = p_rule_id for update;
  if not found or auth.uid() is null or not identity.aal2()
     or not private.owns_practitioner_role(v_rule.practitioner_role_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_rule.status not in ('pending', 'approved') then
    return v_rule.status;
  end if;
  update scheduling.availability_rule set status = 'withdrawn' where id = p_rule_id;
  update scheduling.slot set status = 'withdrawn' where rule_id = p_rule_id and status = 'open';
  perform private.log_event('end', 'scheduling', 'availability_rule', p_rule_id, p_reason => 'withdraw', p_actor_role => 'clinician');
  return 'withdrawn';
end;
$$;

-- The clinician's own rules.
create or replace function api.my_availability()
returns table (rule_id uuid, practitioner_role_id uuid, organization_name text, location_name text, channel text,
  weekday smallint, start_time time, end_time time, slot_minutes smallint, price_xaf integer, valid_from date,
  valid_to date, status text, decision_note text, decided_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not identity.aal2() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return query
  select ar.id, ar.practitioner_role_id, o.name, l.name, ar.channel, ar.weekday, ar.start_time, ar.end_time,
         ar.slot_minutes, ar.price_xaf, ar.valid_from, ar.valid_to, ar.status, ar.decision_note, ar.decided_at
  from scheduling.availability_rule as ar
  join provider.organization as o on o.id = ar.organization_id
  left join provider.location as l on l.id = ar.location_id
  where private.owns_practitioner_role(ar.practitioner_role_id)
  order by ar.status = 'pending' desc, ar.weekday, ar.start_time;
end;
$$;

-- Rules waiting for (or decided by) this facility's admins.
create or replace function api.facility_availability(p_organization_id uuid)
returns table (rule_id uuid, practitioner_name text, location_name text, channel text, weekday smallint,
  start_time time, end_time time, slot_minutes smallint, price_xaf integer, valid_from date, valid_to date,
  status text, decision_note text, created_at timestamptz, proposed_by_me boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_facility_admin(p_organization_id);
  return query
  select ar.id, pr.display_name, l.name, ar.channel, ar.weekday, ar.start_time, ar.end_time, ar.slot_minutes,
         ar.price_xaf, ar.valid_from, ar.valid_to, ar.status, ar.decision_note, ar.created_at,
         ar.created_by = auth.uid()
  from scheduling.availability_rule as ar
  join provider.practitioner as pr on pr.id = ar.practitioner_id
  left join provider.location as l on l.id = ar.location_id
  where ar.organization_id = p_organization_id and ar.status in ('pending', 'approved')
  order by ar.status = 'pending' desc, ar.created_at;
end;
$$;

-- ── 5. Finding a slot (BR-002: price, channel and connectivity before booking) ─────────────────

create or replace function api.find_slots(
  p_organization_id uuid default null,
  p_practitioner_id uuid default null,
  p_channel text default null,
  p_from date default null,
  p_days integer default 14
)
returns table (slot_id uuid, starts_at timestamptz, ends_at timestamptz, channel text, connectivity text,
  practitioner_id uuid, practitioner_name text, organization_id uuid, organization_name text, location_id uuid,
  location_name text, price_xaf integer, price_source text, price_updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := greatest(now() + interval '2 hours',
    (coalesce(p_from, private.douala_date(now()))::timestamp at time zone 'Africa/Douala'));
  v_to timestamptz := (coalesce(p_from, private.douala_date(now())) + least(greatest(coalesce(p_days, 14), 1), 28))
    ::timestamp at time zone 'Africa/Douala';
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return query
  select s.id, s.starts_at, s.ends_at, ar.channel,
         case ar.channel when 'video' then 'video_call' when 'audio' then 'phone_call'
                         when 'chat' then 'messages' else 'none' end,
         pr.id, pr.display_name, o.id, o.name, l.id, l.name,
         case when ar.channel = 'in_person' then ar.price_xaf else 0 end,
         case when ar.channel <> 'in_person' then 'free_remote'
              when ar.price_xaf is null then null else 'facility_approved' end,
         case when ar.channel = 'in_person' and ar.price_xaf is null then null else ar.decided_at end
  from (
    -- The checks run once per rule, not once per slot (security review: cost of an unfiltered call).
    select r.* from scheduling.availability_rule as r
    where r.status = 'approved'
      and (p_organization_id is null or r.organization_id = p_organization_id)
      and (p_practitioner_id is null or r.practitioner_id = p_practitioner_id)
      and (p_channel is null or r.channel = p_channel)
      and private.role_bookable(r.practitioner_role_id)
      and (r.channel <> 'in_person' or private.place_bookable(r.location_id))
    offset 0 -- keeps the planner from merging it into the slot scan
  ) as ar
  join scheduling.slot as s on s.rule_id = ar.id
  join provider.practitioner as pr on pr.id = s.practitioner_id
  join provider.organization as o on o.id = ar.organization_id
  left join provider.location as l on l.id = ar.location_id
  where s.status = 'open'
    and s.starts_at >= v_from and s.starts_at < v_to
    and not exists (
      select 1 from scheduling.appointment as a
      where a.practitioner_id = s.practitioner_id and a.period && s.period
        and a.status in ('requested', 'confirmed', 'checked_in', 'in_progress'))
  order by s.starts_at, pr.display_name
  limit 200;
end;
$$;

-- ── 6. Requesting an appointment (idempotent, OFF-004) ─────────────────────────────────────────

create or replace function api.request_appointment(
  p_appointment_id uuid,
  p_idempotency_key uuid,
  p_slot_id uuid,
  p_patient_id uuid,
  p_accepted_price_xaf integer,
  p_device_id uuid default null,
  p_client_created_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous scheduling.booking_request%rowtype;
  v_slot scheduling.slot%rowtype;
  v_rule scheduling.availability_rule%rowtype;
  v_price integer;
  v_refusal text;
  v_constraint text;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_appointment_id is null or p_idempotency_key is null or p_slot_id is null or p_patient_id is null then
    raise exception 'a client-generated id and an idempotency key are required (OFF-004)' using errcode = '22023';
  end if;

  -- Only someone acting for the patient learns anything, stored results included.
  if not private.acts_for_patient(p_patient_id, 'book_appointments') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  -- One request at a time per key (two retries of one offline request) and per patient (the limit of 3).
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('booking-key:' || p_idempotency_key::text, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('booking-patient:' || p_patient_id::text, 0));

  -- The same key again: the stored result, whatever it was.
  select br.* into v_previous from scheduling.booking_request as br where br.idempotency_key = p_idempotency_key;
  if found then
    if v_previous.requested_by <> auth.uid() or v_previous.appointment_id <> p_appointment_id
       or v_previous.slot_id <> p_slot_id or v_previous.patient_id <> p_patient_id then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode = '22023';
    end if;
    if v_previous.outcome = 'refused' then
      return jsonb_build_object('outcome', 'refused', 'code', v_previous.refusal_code);
    end if;
    return jsonb_build_object('outcome', 'created', 'appointment_id', p_appointment_id, 'status',
      (select a.status from scheduling.appointment as a where a.id = p_appointment_id));
  end if;

  perform private.check_own_device(p_device_id);
  if exists (select 1 from scheduling.appointment as a where a.id = p_appointment_id) then
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;

  -- Requests for one slot queue here; the exclusion constraints stay the final guarantee.
  select s.* into v_slot from scheduling.slot as s where s.id = p_slot_id for update;
  if found then
    select ar.* into v_rule from scheduling.availability_rule as ar where ar.id = v_slot.rule_id;
  end if;
  v_price := case when v_rule.channel = 'in_person' then v_rule.price_xaf else 0 end;

  if v_slot.id is null or v_slot.status <> 'open' or v_rule.status <> 'approved'
     or not private.role_bookable(v_rule.practitioner_role_id)
     or (v_rule.channel = 'in_person' and not private.place_bookable(v_rule.location_id)) then
    v_refusal := 'SLOT_UNAVAILABLE';
  elsif v_slot.starts_at < now() + interval '2 hours' then
    v_refusal := 'TOO_LATE';
  elsif v_price is distinct from p_accepted_price_xaf then
    v_refusal := 'PRICE_CHANGED'; -- the patient must see and accept the current price
  elsif (select count(*) from scheduling.appointment as a
         where a.patient_id = p_patient_id and a.status = 'requested' and a.hold_expires_at > now()) >= 3 then
    v_refusal := 'TOO_MANY_REQUESTS';
  else
    begin
      insert into scheduling.appointment (id, idempotency_key, slot_id, rule_id, patient_id, practitioner_id,
        practitioner_role_id, organization_id, location_id, channel, starts_at, ends_at, price_xaf, hold_expires_at,
        requested_by, status_changed_by, origin_device_id, client_created_at)
      values (p_appointment_id, p_idempotency_key, v_slot.id, v_rule.id, p_patient_id, v_rule.practitioner_id,
        v_rule.practitioner_role_id, v_rule.organization_id, v_rule.location_id, v_rule.channel, v_slot.starts_at,
        v_slot.ends_at, v_price,
        least(now() + interval '24 hours', v_slot.starts_at - interval '1 hour'),
        auth.uid(), auth.uid(), p_device_id, p_client_created_at);
    exception
      when exclusion_violation then
        get stacked diagnostics v_constraint = constraint_name;
        v_refusal := case when v_constraint = 'appointment_patient_free' then 'PATIENT_BUSY' else 'SLOT_TAKEN' end;
    end;
  end if;

  insert into scheduling.booking_request (idempotency_key, requested_by, appointment_id, slot_id, patient_id,
    outcome, refusal_code, client_created_at)
  values (p_idempotency_key, auth.uid(), p_appointment_id, p_slot_id, p_patient_id,
    case when v_refusal is null then 'created' else 'refused' end, v_refusal, p_client_created_at);

  if v_refusal is not null then
    return jsonb_build_object('outcome', 'refused', 'code', v_refusal);
  end if;
  perform private.log_event('create', 'scheduling', 'appointment', p_appointment_id, p_patient_id,
    p_reason => 'create', p_actor_role => case when private.is_self_patient(p_patient_id) then 'patient' else 'caregiver' end,
    p_device_id => p_device_id);
  perform private.notify_practitioner(v_rule.practitioner_id, 'appointment_requested', 'scheduling.appointment',
    p_appointment_id);
  return jsonb_build_object('outcome', 'created', 'appointment_id', p_appointment_id, 'status', 'requested');
end;
$$;

-- ── 7. Status changes ──────────────────────────────────────────────────────────────────────────

-- Ends the record access an appointment opened, at once (decision 5). A system change (no user) only shortens
-- valid_to; a person's change also marks it ended with their id.
create or replace function private.end_appointment_access(p_appointment_id uuid, p_reason text)
returns void
language sql
security definer
set search_path = ''
as $$
  update clinical.care_relationship as cr
  set valid_to = greatest(cr.valid_from, least(cr.valid_to, now())),
      status = case when auth.uid() is null then cr.status else 'ended' end,
      ended_by = case when auth.uid() is null then cr.ended_by else auth.uid() end,
      end_reason = case when auth.uid() is null then cr.end_reason else p_reason end
  from scheduling.appointment as a
  where a.id = p_appointment_id and cr.id = a.care_relationship_id and cr.status = 'active';
$$;

create or replace function private.set_appointment_status(p_appointment_id uuid, p_status text,
  p_reason_code text default null, p_note text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update scheduling.appointment
  set status = p_status, reason_code = coalesce(p_reason_code, reason_code), note = coalesce(p_note, note),
      status_changed_at = now(), status_changed_by = auth.uid()
  where id = p_appointment_id;
$$;

revoke execute on function private.end_appointment_access(uuid, text),
  private.set_appointment_status(uuid, text, text, text), private.log_appointment_status()
  from public, anon, authenticated;

-- The appointment, locked, if the caller is its clinician (MFA, owns the role).
-- A role that can no longer take bookings can only finish a consultation already started.
create or replace function private.clinician_appointment(p_appointment_id uuid, p_finishing boolean default false)
returns scheduling.appointment
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role uuid := (select a.practitioner_role_id from scheduling.appointment as a where a.id = p_appointment_id);
  v_appointment scheduling.appointment%rowtype;
begin
  if v_role is null or auth.uid() is null or not private.caller_active() or not identity.aal2()
     or not private.owns_practitioner_role(v_role)
     or not (p_finishing or private.role_bookable(v_role)) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select a.* into v_appointment from scheduling.appointment as a where a.id = p_appointment_id for update;
  return v_appointment;
end;
$$;
revoke execute on function private.clinician_appointment(uuid, boolean) from public, anon, authenticated;

create or replace function api.confirm_appointment(p_appointment_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a scheduling.appointment := private.clinician_appointment(p_appointment_id);
  v_relationship uuid;
begin
  if v_a.status = 'confirmed' then
    return 'confirmed'; -- the same tap twice
  end if;
  if v_a.status <> 'requested' or v_a.hold_expires_at <= now() then
    raise exception 'NOT_PENDING' using errcode = '22023';
  end if;
  -- A clinician never confirms a visit they asked for, for themself or someone they help: that would open record
  -- access the caregiver link does not give.
  if v_a.requested_by = auth.uid() or private.is_self_patient(v_a.patient_id) or exists (
    select 1 from patient.related_person as rp join identity.person as pe on pe.id = rp.person_id
    where rp.patient_id = v_a.patient_id and pe.user_account_id = auth.uid()
  ) then
    raise exception 'SELF_BOOKING' using errcode = '42501';
  end if;
  insert into clinical.care_relationship (patient_id, practitioner_role_id, basis, basis_ref_id, valid_from,
    valid_to)
  values (v_a.patient_id, v_a.practitioner_role_id, 'appointment', v_a.id, v_a.starts_at - interval '24 hours',
    v_a.ends_at + interval '24 hours')
  returning id into v_relationship;
  update scheduling.appointment set care_relationship_id = v_relationship where id = v_a.id;
  perform private.set_appointment_status(v_a.id, 'confirmed');
  perform private.log_event('grant', 'scheduling', 'appointment', v_a.id, v_a.patient_id,
    p_reason => 'confirm', p_actor_role => 'clinician');
  perform private.notify_patient_side(v_a.patient_id, 'appointment_confirmed', v_a.id);
  return 'confirmed';
end;
$$;

create or replace function api.decline_appointment(p_appointment_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a scheduling.appointment := private.clinician_appointment(p_appointment_id);
begin
  if v_a.status = 'declined' then
    return 'declined';
  end if;
  if v_a.status <> 'requested' then
    raise exception 'NOT_PENDING' using errcode = '22023';
  end if;
  perform private.set_appointment_status(v_a.id, 'declined', 'declined');
  perform private.log_event('end', 'scheduling', 'appointment', v_a.id, v_a.patient_id,
    p_reason => 'decline', p_actor_role => 'clinician');
  perform private.notify_patient_side(v_a.patient_id, 'appointment_declined', v_a.id);
  return 'declined';
end;
$$;

-- Patient or caregiver: a request or a confirmed visit, before it starts. Clinician: a confirmed visit before it
-- starts, or a checked-in patient who left (with a note). Never after the consultation started (decision 8).
create or replace function api.cancel_appointment(p_appointment_id uuid, p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a scheduling.appointment%rowtype;
  v_reason text;
begin
  select a.* into v_a from scheduling.appointment as a where a.id = p_appointment_id for update;
  if not found or auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if not (private.acts_for_patient(v_a.patient_id, 'book_appointments')
          or (identity.aal2() and private.owns_practitioner_role(v_a.practitioner_role_id))) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_a.status = 'cancelled' then
    return 'cancelled';
  end if;
  if private.acts_for_patient(v_a.patient_id, 'book_appointments') then
    if v_a.status not in ('requested', 'confirmed') or v_a.starts_at <= now() then
      raise exception 'TOO_LATE_TO_CANCEL' using errcode = '22023';
    end if;
    v_reason := 'patient_cancelled';
  elsif identity.aal2() and private.owns_practitioner_role(v_a.practitioner_role_id) then
    if v_a.status = 'confirmed' and v_a.starts_at > now() then
      v_reason := 'clinician_cancelled';
    elsif v_a.status = 'checked_in' then
      if char_length(coalesce(trim(p_note), '')) < 5 then
        raise exception 'REASON_REQUIRED' using errcode = '22023';
      end if;
      v_reason := 'patient_left';
    elsif v_a.status = 'requested' then
      raise exception 'USE_DECLINE' using errcode = '22023';
    else
      raise exception 'TOO_LATE_TO_CANCEL' using errcode = '22023';
    end if;
  else
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  perform private.end_appointment_access(v_a.id, 'appointment cancelled');
  perform private.set_appointment_status(v_a.id, 'cancelled', v_reason,
    case when v_reason = 'patient_left' then trim(p_note) end);
  perform private.log_event('end', 'scheduling', 'appointment', v_a.id, v_a.patient_id,
    p_reason => 'cancel', p_actor_role => case when v_reason = 'patient_cancelled' then 'patient' else 'clinician' end);
  if v_reason = 'patient_cancelled' then
    perform private.notify_practitioner(v_a.practitioner_id, 'appointment_cancelled', 'scheduling.appointment',
      v_a.id);
  else
    perform private.notify_patient_side(v_a.patient_id, 'appointment_cancelled', v_a.id);
  end if;
  return 'cancelled';
end;
$$;

create or replace function api.check_in_appointment(p_appointment_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a scheduling.appointment := private.clinician_appointment(p_appointment_id);
begin
  if v_a.status = 'checked_in' then
    return 'checked_in';
  end if;
  if v_a.status <> 'confirmed' or now() < v_a.starts_at - interval '2 hours' or now() >= v_a.ends_at then
    raise exception 'NOT_NOW' using errcode = '22023';
  end if;
  perform private.set_appointment_status(v_a.id, 'checked_in');
  perform private.log_event('amend', 'scheduling', 'appointment', v_a.id, v_a.patient_id,
    p_reason => 'check in', p_actor_role => 'clinician');
  return 'checked_in';
end;
$$;

-- Starting the consultation creates the encounter (owner plan).
create or replace function api.start_consultation(p_appointment_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a scheduling.appointment := private.clinician_appointment(p_appointment_id);
  v_encounter uuid;
begin
  if v_a.status = 'in_progress' then
    return v_a.encounter_id;
  end if;
  if v_a.status not in ('confirmed', 'checked_in')
     or now() < v_a.starts_at - interval '15 minutes' or now() >= v_a.ends_at + interval '1 hour' then
    raise exception 'NOT_NOW' using errcode = '22023';
  end if;
  if not private.role_bookable(v_a.practitioner_role_id) then
    raise exception 'ROLE_NOT_BOOKABLE' using errcode = '42501';
  end if;
  insert into clinical.encounter (patient_id, practitioner_role_id, organization_id)
  values (v_a.patient_id, v_a.practitioner_role_id, v_a.organization_id)
  returning id into v_encounter;
  update scheduling.appointment set encounter_id = v_encounter where id = v_a.id;
  perform private.set_appointment_status(v_a.id, 'in_progress');
  perform private.log_event('create', 'scheduling', 'appointment', v_a.id, v_a.patient_id,
    p_reason => 'start', p_actor_role => 'clinician');
  return v_encounter;
end;
$$;

create or replace function api.complete_appointment(p_appointment_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a scheduling.appointment := private.clinician_appointment(p_appointment_id, true);
begin
  if v_a.status = 'completed' then
    return 'completed';
  end if;
  if v_a.status <> 'in_progress' then
    raise exception 'NOT_STARTED' using errcode = '22023';
  end if;
  update clinical.encounter set status = 'finished', ended_at = now()
  where id = v_a.encounter_id and status = 'in_progress';
  perform private.set_appointment_status(v_a.id, 'completed');
  perform private.log_event('end', 'scheduling', 'appointment', v_a.id, v_a.patient_id,
    p_reason => 'complete', p_actor_role => 'clinician');
  return 'completed';
end;
$$;

create or replace function api.mark_no_show(p_appointment_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a scheduling.appointment := private.clinician_appointment(p_appointment_id);
begin
  if v_a.status = 'no_show' then
    return 'no_show';
  end if;
  if v_a.status <> 'confirmed' or now() < v_a.starts_at then
    raise exception 'NOT_NOW' using errcode = '22023';
  end if;
  perform private.end_appointment_access(v_a.id, 'patient did not come');
  perform private.set_appointment_status(v_a.id, 'no_show');
  perform private.log_event('end', 'scheduling', 'appointment', v_a.id, v_a.patient_id,
    p_reason => 'no show', p_actor_role => 'clinician');
  return 'no_show';
end;
$$;

-- ── 8. Views of appointments ───────────────────────────────────────────────────────────────────

-- Patient (own appointments) or caregiver (one dependant's, with view_record or book_appointments).
create or replace function api.my_appointments(p_patient_id uuid default null)
returns table (appointment_id uuid, patient_id uuid, patient_name text, booked_by_me boolean, starts_at timestamptz,
  ends_at timestamptz, channel text, status text, reason_code text, hold_expires_at timestamptz,
  practitioner_name text, organization_name text, location_name text, price_xaf integer, price_source text,
  price_accepted_at timestamptz, can_cancel boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_patient uuid := p_patient_id;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_patient is null then
    select pa.id into v_patient
    from patient.patient as pa join identity.person as pe on pe.id = pa.person_id
    where pe.user_account_id = auth.uid() and pa.status = 'active';
    if v_patient is null then
      return;
    end if;
  elsif not (private.acts_for_patient(v_patient, 'view_record')
             or private.is_caregiver_of(v_patient, 'book_appointments')) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return query
  select a.id, a.patient_id, concat_ws(' ', pe.given_names, pe.family_name), a.requested_by = auth.uid(),
         a.starts_at, a.ends_at, a.channel, a.status, a.reason_code, a.hold_expires_at,
         pr.display_name, o.name, l.name, a.price_xaf,
         case when a.channel <> 'in_person' then 'free_remote'
              when a.price_xaf is null then null else 'facility_approved' end,
         a.created_at,
         a.status in ('requested', 'confirmed') and a.starts_at > now()
           and private.acts_for_patient(a.patient_id, 'book_appointments')
  from scheduling.appointment as a
  join patient.patient as pa on pa.id = a.patient_id
  join identity.person as pe on pe.id = pa.person_id
  join provider.practitioner as pr on pr.id = a.practitioner_id
  join provider.organization as o on o.id = a.organization_id
  left join provider.location as l on l.id = a.location_id
  where a.patient_id = v_patient
  order by a.starts_at desc
  limit 200;
end;
$$;

-- The clinician's appointments: the patient's name only (decision 5); the record needs the care relationship.
create or replace function api.clinician_appointments(p_from date default null, p_days integer default 14)
returns table (appointment_id uuid, starts_at timestamptz, ends_at timestamptz, channel text, status text,
  reason_code text, hold_expires_at timestamptz, patient_name text, organization_name text, location_name text,
  encounter_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- At most 30 days back.
  v_from timestamptz := (greatest(coalesce(p_from, private.douala_date(now())), private.douala_date(now()) - 30)
    ::timestamp at time zone 'Africa/Douala');
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return query
  select a.id, a.starts_at, a.ends_at, a.channel, a.status, a.reason_code, a.hold_expires_at,
         concat_ws(' ', pe.given_names, pe.family_name), o.name, l.name, a.encounter_id
  from scheduling.appointment as a
  join patient.patient as pa on pa.id = a.patient_id
  join identity.person as pe on pe.id = pa.person_id
  join provider.organization as o on o.id = a.organization_id
  left join provider.location as l on l.id = a.location_id
  where private.owns_practitioner_role(a.practitioner_role_id)
    -- A role that ended or can no longer practise lists nothing (security review).
    and private.role_bookable(a.practitioner_role_id)
    and a.starts_at >= v_from and a.starts_at < v_from + make_interval(days => least(greatest(p_days, 1), 60))
  order by a.starts_at;
end;
$$;

-- Facility admins: times, channels and statuses, never patient names (owner plan).
create or replace function api.facility_schedule(p_organization_id uuid, p_from date default null,
  p_days integer default 14)
returns table (appointment_id uuid, starts_at timestamptz, ends_at timestamptz, channel text, status text,
  practitioner_name text, location_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := (coalesce(p_from, private.douala_date(now()))::timestamp at time zone 'Africa/Douala');
begin
  perform private.require_facility_admin(p_organization_id);
  return query
  select a.id, a.starts_at, a.ends_at, a.channel, a.status, pr.display_name, l.name
  from scheduling.appointment as a
  join provider.practitioner as pr on pr.id = a.practitioner_id
  left join provider.location as l on l.id = a.location_id
  where a.organization_id = p_organization_id
    and a.starts_at >= v_from and a.starts_at < v_from + make_interval(days => least(greatest(p_days, 1), 60))
  order by a.starts_at;
end;
$$;

-- ── 9. Every 5 minutes: holds, unavailable clinicians and places, reminders ───────────────────

create or replace function private.scheduling_sweep()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a record;
begin
  -- Requests not answered in time (decision 2).
  for v_a in
    select a.id, a.patient_id from scheduling.appointment as a
    where a.status = 'requested' and a.hold_expires_at <= now()
    for update skip locked
  loop
    perform private.set_appointment_status(v_a.id, 'cancelled', 'not_answered');
    perform private.notify_patient_side(v_a.patient_id, 'appointment_cancelled', v_a.id);
  end loop;

  -- The clinician can no longer take them (decision 6): cancelled, patients told without the reason.
  for v_a in
    select a.id, a.patient_id, a.organization_id from scheduling.appointment as a
    where a.status in ('requested', 'confirmed', 'checked_in') and not private.role_bookable(a.practitioner_role_id)
    for update skip locked
  loop
    perform private.end_appointment_access(v_a.id, 'clinician unavailable');
    perform private.set_appointment_status(v_a.id, 'cancelled', 'clinician_unavailable');
    perform private.notify_patient_side(v_a.patient_id, 'appointment_cancelled', v_a.id);
    -- Someone at the facility must look after a patient who may already be waiting.
    perform private.notify_facility_admins(v_a.organization_id, 'appointment_cancelled', 'scheduling.appointment',
      v_a.id);
  end loop;

  -- Place removed for safety (decision 7): in-person visits only; the facility is told too.
  for v_a in
    select a.id, a.patient_id, a.organization_id, a.practitioner_id from scheduling.appointment as a
    where a.status in ('requested', 'confirmed', 'checked_in') and a.channel = 'in_person'
      and not private.place_bookable(a.location_id)
    for update skip locked
  loop
    perform private.end_appointment_access(v_a.id, 'place unavailable');
    perform private.set_appointment_status(v_a.id, 'cancelled', 'place_unavailable');
    perform private.notify_patient_side(v_a.patient_id, 'appointment_cancelled', v_a.id);
    perform private.notify_facility_admins(v_a.organization_id, 'appointment_cancelled', 'scheduling.appointment',
      v_a.id);
    perform private.notify_practitioner(v_a.practitioner_id, 'appointment_cancelled', 'scheduling.appointment',
      v_a.id);
  end loop;

  -- Reminders 24 h and 1 h before (decision 9: in-app notices; outbox_once sends each one once).
  perform private.notify_patient_side(a.patient_id,
    case when a.starts_at <= now() + interval '1 hour' then 'appointment_reminder_1h'
         else 'appointment_reminder_24h' end, a.id, private.douala_date(a.starts_at))
  from scheduling.appointment as a
  where a.status = 'confirmed' and a.starts_at > now() and a.starts_at <= now() + interval '24 hours';
end;
$$;
revoke execute on function private.scheduling_sweep() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname in ('scheduling-sweep', 'scheduling-slots');
select cron.schedule('scheduling-sweep', '*/5 * * * *', $$select private.scheduling_sweep()$$);
select cron.schedule('scheduling-slots', '20 2 * * *', $$select private.generate_all_slots()$$);

-- ── 10. Privileges ─────────────────────────────────────────────────────────────────────────────

revoke execute on function
  api.propose_availability(uuid, uuid, text, uuid, integer, time, time, integer, integer, date, date),
  api.decide_availability(uuid, boolean, text),
  api.withdraw_availability(uuid),
  api.my_availability(),
  api.facility_availability(uuid),
  api.find_slots(uuid, uuid, text, date, integer),
  api.request_appointment(uuid, uuid, uuid, uuid, integer, uuid, timestamptz),
  api.confirm_appointment(uuid),
  api.decline_appointment(uuid),
  api.cancel_appointment(uuid, text),
  api.check_in_appointment(uuid),
  api.start_consultation(uuid),
  api.complete_appointment(uuid),
  api.mark_no_show(uuid),
  api.my_appointments(uuid),
  api.clinician_appointments(date, integer),
  api.facility_schedule(uuid, date, integer)
  from public, anon;
grant execute on function
  api.propose_availability(uuid, uuid, text, uuid, integer, time, time, integer, integer, date, date),
  api.decide_availability(uuid, boolean, text),
  api.withdraw_availability(uuid),
  api.my_availability(),
  api.facility_availability(uuid),
  api.find_slots(uuid, uuid, text, date, integer),
  api.request_appointment(uuid, uuid, uuid, uuid, integer, uuid, timestamptz),
  api.confirm_appointment(uuid),
  api.decline_appointment(uuid),
  api.cancel_appointment(uuid, text),
  api.check_in_appointment(uuid),
  api.start_consultation(uuid),
  api.complete_appointment(uuid),
  api.mark_no_show(uuid),
  api.my_appointments(uuid),
  api.clinician_appointments(date, integer),
  api.facility_schedule(uuid, date, integer)
  to authenticated;
