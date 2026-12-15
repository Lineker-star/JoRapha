-- 0045: facility profile (PRD §5 "Facility administrator: manage facility profile"; RULE-08; PRD-ID-014).
--
-- Decisions (recommended options; the owner asked on 2026-12-12 to build the remaining PRD features):
--   1. A facility admin (two-step sign-in) proposes new details for one of the facility's places: phone, address,
--      town, map position and opening hours. Each proposal is the whole set as the facility declares it today, so a
--      proposal that changes nothing confirms that everything is still right.
--   2. Nothing changes on the public directory until a platform admin (two-step sign-in) checks and approves it. The
--      person who decides may not be the person who proposed nor a member of that facility (four eyes).
--   3. An approval records a new directory check of the place (admin, source), as 0022 requires, except when only the
--      opening hours change: then the admin may approve the hours alone and the check stays as it was. "Declared by the
--      facility" is enough only for a confirmation or new hours of a place that is open and has a current check, and it
--      is dated when the facility made the declaration. A new phone, address, town or position, an unchecked place, an
--      expired check or a closed place needs a phone call or a site visit (clinical review, 2026-12-15). Hours checked by
--      a call or a visit carry that source and date; otherwise the facility's declaration and its date.
--   4. A proposal is tied to the details it was made from. If the place changed in between, it cannot be approved:
--      the admin refuses it as out of date and the facility proposes again.
--   5. When the address or the town changes without a new map position, the admin must confirm that the position is
--      still right. Positions must lie in Cameroon.
--   6. One open proposal per place. The facility can withdraw it. At most 10 proposals per place in 24 hours.
--   7. A place's check lasts 180 days (0022). 30 days before it ends, the facility admins are told once, so that
--      they can confirm the details and the place does not silently leave the directory.
--   8. A facility admin can mark a place as closed: it leaves search and new bookings at once (removing is the safe
--      direction, so it needs no second person) and platform admins are told. Booked visits stay: the page says to tell
--      the patients. It reopens only with an approved proposal checked by a call or a visit.
--   9. A place removed for safety (0022) is never changed here: its own restore flow applies.
--  10. Notices carry no content. Proposals hold no personal or health data, only details of a public place.

-- ── 1. Notices: the full list of 0044, plus three codes and two tables ─────────────────────────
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
  'place_change_submitted', 'place_change_decided', 'place_check_due', 'place_closed'));
alter table notification.outbox drop constraint if exists outbox_entity_table_check;
alter table notification.outbox add constraint outbox_entity_table_check check (entity_table in (
  'provider.credential', 'provider.practitioner', 'provider.verification_review', 'provider.affiliation',
  'provider.practitioner_role', 'provider.directory_state', 'provider.directory_removal',
  'patient.related_person', 'patient.identity_correction', 'patient.access_request',
  'scheduling.availability_rule', 'scheduling.appointment', 'referral.referral', 'clinical.medication_request',
  'clinical.service_request', 'pharmacy.prescription_routing', 'billing.invoice', 'clinical.follow_up',
  'support.request', 'support.message', 'support.incident_entry',
  'provider.place_change', 'provider.location'));

-- ── 2. Proposals ───────────────────────────────────────────────────────────────────────────────
create table if not exists provider.place_change (
  id uuid primary key, -- client-generated (OFF-004)
  location_id uuid not null references provider.location (id),
  organization_id uuid not null references provider.organization (id),
  submitted_by uuid not null references identity.user_account (id),
  -- md5 of private.place_profile when the proposal was made (decision 4).
  base_version text not null check (base_version ~ '^[0-9a-f]{32}$'),
  phone text not null check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  address_text text not null check (char_length(address_text) between 3 and 300),
  district text not null check (char_length(district) between 2 and 100),
  opening_hours jsonb check (opening_hours is null or private.valid_opening_hours(opening_hours)),
  lat numeric(8, 5) check (lat between 1.6 and 13.1),
  lng numeric(8, 5) check (lng between 8.3 and 16.3),
  -- What differs from the place: phone, address, town, position, hours. Empty: a confirmation.
  changes text[] not null check (changes <@ array['phone', 'address', 'town', 'position', 'hours']::text[]),
  status text not null default 'pending' check (status in ('pending', 'approved', 'refused', 'withdrawn')),
  decided_by uuid references identity.user_account (id),
  decided_at timestamptz,
  check_source text check (check_source in ('facility_declaration', 'phone_call', 'site_visit')),
  refusal text check (refusal in ('not_reached', 'not_confirmed', 'incomplete', 'outdated')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint place_change_position check ((lat is null) = (lng is null)),
  constraint place_change_decided check ((status = 'pending') = (decided_at is null)
    and (decided_at is null) = (decided_by is null)),
  constraint place_change_refusal check ((status = 'refused') = (refusal is not null)),
  constraint place_change_source check (check_source is null or status = 'approved')
);
comment on table provider.place_change is
  'New details of a place proposed by its facility, applied only after a platform admin checks them (RULE-08).';
create unique index if not exists place_change_one_pending on provider.place_change (location_id)
  where status = 'pending';
create index if not exists place_change_queue_idx on provider.place_change (status, created_at);
create index if not exists place_change_location_idx on provider.place_change (location_id, created_at desc);
create index if not exists place_change_org_idx on provider.place_change (organization_id);
select private.add_row_triggers('provider.place_change',
  array['status', 'decided_by', 'decided_at', 'check_source', 'refusal']);
create or replace trigger c_status_transition before update on provider.place_change
  for each row execute function private.guard_status_transition('status', 'pending>approved', 'pending>refused',
    'pending>withdrawn');
alter table provider.place_change enable row level security;
alter table provider.place_change force row level security;
-- No policy and no grant: only the functions below read and write it.
revoke all on provider.place_change from public, anon, authenticated;

-- ── 3. Helpers ─────────────────────────────────────────────────────────────────────────────────
-- What the facility sees and proposes against. Its md5 is the version of a place (decision 4).
create or replace function private.place_profile(p_location_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', l.id, 'name', l.name, 'organization', o.name, 'kind', o.kind, 'address', l.address_text,
    'town', l.district, 'region', l.region, 'phone', coalesce(l.phone, o.phone),
    'lat', round(extensions.st_y(l.position::extensions.geometry)::numeric, 5),
    'lng', round(extensions.st_x(l.position::extensions.geometry)::numeric, 5),
    'hours', l.opening_hours, 'hours_updated_at', private.iso_time(l.opening_hours_updated_at),
    'hours_source', l.opening_hours_source, 'status', l.status,
    'services', coalesce((
      select jsonb_agg(distinct s.category order by s.category) from provider.healthcare_service as s
      where s.organization_id = o.id and s.status = 'active' and (s.location_id is null or s.location_id = l.id)
    ), '[]'::jsonb))
  from provider.location as l
  join provider.organization as o on o.id = l.organization_id
  where l.id = p_location_id;
$$;

create or replace function private.place_version(p_location_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select md5(private.place_profile(p_location_id)::text);
$$;

-- Listed in search now, and removed for safety now.
create or replace function private.place_state(p_location_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'checked_at', private.iso_time(l.last_verified_at), 'check_source', l.last_verified_source,
    'check_expires_at', private.iso_time(l.last_verified_at + interval '180 days'),
    'listed', exists (select 1 from private.directory_entries(array[l.id]) as e),
    'removed', exists (select 1 from private.directory_removal_state() as r where r.location_id = l.id and r.active))
  from provider.location as l where l.id = p_location_id;
$$;

create or replace function private.place_change_json(p_c provider.place_change, p_staff boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', p_c.id, 'location_id', p_c.location_id, 'status', p_c.status,
      'submitted_at', private.iso_time(p_c.created_at), 'changes', to_jsonb(p_c.changes), 'phone', p_c.phone,
      'address', p_c.address_text, 'town', p_c.district, 'hours', p_c.opening_hours, 'lat', p_c.lat, 'lng', p_c.lng,
      'decided_at', private.iso_time(p_c.decided_at), 'refusal', p_c.refusal, 'check_source', p_c.check_source,
      'submitted_by_me', p_c.submitted_by = auth.uid(), 'submitted_by_name', private.person_name(p_c.submitted_by))
    || case when p_staff then jsonb_build_object(
         'before', private.place_profile(p_c.location_id), 'version', private.place_version(p_c.location_id),
         'state', private.place_state(p_c.location_id),
         'stale', p_c.base_version is distinct from private.place_version(p_c.location_id),
         'own_facility', p_c.submitted_by = auth.uid() or identity.in_org(p_c.organization_id),
         'moved_km', (select round((extensions.st_distance(l.position,
             extensions.st_setsrid(extensions.st_makepoint(p_c.lng::float8, p_c.lat::float8), 4326)::extensions.geography)
             / 1000)::numeric, 1)
           from provider.location as l where l.id = p_c.location_id and p_c.lat is not null and l.position is not null))
       else '{}'::jsonb end;
$$;

-- Is there a platform admin, other than the caller, who does not work at this facility (four eyes)?
create or replace function private.someone_can_decide(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from identity.membership as m
    join identity.user_account as u on u.id = m.user_account_id and u.status = 'active'
    where m.role = 'platform_admin' and m.status = 'active' and m.valid_from <= now()
      and (m.valid_to is null or m.valid_to > now()) and m.user_account_id is distinct from auth.uid()
      and not exists (select 1 from identity.membership as o where o.user_account_id = m.user_account_id
        and o.organization_id = p_organization_id and o.status = 'active'
        and (o.valid_to is null or o.valid_to > now())));
$$;

revoke execute on function private.place_profile(uuid), private.place_version(uuid), private.place_state(uuid),
  private.place_change_json(provider.place_change, boolean), private.someone_can_decide(uuid)
  from public, anon, authenticated;

-- ── 4. The facility's side ─────────────────────────────────────────────────────────────────────
-- The places of one facility, with their check, the open proposal and the last decision.
create or replace function api.my_facility_places(p_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_facility_admin(p_organization_id);
  return (select jsonb_build_object(
    'organization', jsonb_build_object('id', o.id, 'name', o.name, 'kind', o.kind, 'phone', o.phone,
      'verification_status', o.verification_status, 'status', o.status),
    'places', coalesce((
      select jsonb_agg(private.place_profile(l.id) || private.place_state(l.id) || jsonb_build_object(
          'version', private.place_version(l.id),
          'pending', (select private.place_change_json(c, false) from provider.place_change as c
            where c.location_id = l.id and c.status = 'pending'),
          'last_decision', (select private.place_change_json(c, false) from provider.place_change as c
            where c.location_id = l.id and c.status <> 'pending' order by c.decided_at desc, c.id desc limit 1))
        order by l.name, l.id)
      from provider.location as l where l.organization_id = o.id and l.status <> 'inactive'), '[]'::jsonb))
    from provider.organization as o where o.id = p_organization_id);
end;
$$;

create or replace function api.propose_place_change(p_id uuid, p_location_id uuid, p_version text, p_phone text,
  p_address text, p_town text, p_hours jsonb, p_lat numeric default null, p_lng numeric default null,
  p_client_created_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_l provider.location;
  v_old jsonb;
  v_c provider.place_change;
  v_phone text := trim(coalesce(p_phone, ''));
  v_address text := trim(coalesce(p_address, ''));
  v_town text := trim(coalesce(p_town, ''));
  v_lat numeric := round(p_lat, 5);
  v_lng numeric := round(p_lng, 5);
  v_changes text[] := '{}';
  v_told integer;
begin
  if p_id is null or p_location_id is null then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_l from provider.location as l where l.id = p_location_id;
  if v_l.id is null then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  perform private.require_facility_admin(v_l.organization_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('place_change:' || p_location_id::text, 0));
  -- The place cannot change while its version is compared and the proposal is built from it.
  select * into v_l from provider.location as l where l.id = p_location_id for share;
  select * into v_c from provider.place_change as c where c.id = p_id;
  if v_c.id is not null then
    if v_c.submitted_by = auth.uid() and v_c.location_id = p_location_id and v_c.phone = v_phone
       and v_c.address_text = v_address and v_c.district = v_town
       and v_c.opening_hours is not distinct from p_hours
       and v_c.lat is not distinct from v_lat and v_c.lng is not distinct from v_lng then
      return jsonb_build_object('id', v_c.id, 'replayed', true, 'changes', to_jsonb(v_c.changes),
        'told', (select count(*) from notification.outbox as o where o.entity_table = 'provider.place_change'
          and o.entity_id = p_id and o.template_code = 'place_change_submitted'));
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if v_l.status = 'inactive' then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_phone !~ '^\+[1-9][0-9]{6,14}$' or char_length(v_address) not between 3 and 300
     or char_length(v_town) not between 2 and 100 or (v_lat is null) <> (v_lng is null)
     or v_lat not between 1.6 and 13.1 or v_lng not between 8.3 and 16.3 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  -- Hours: a day is closed (null) or one or two periods "07:30-12:00, 14:00-17:00". A day left out is not given.
  -- A period may end before it starts: it runs past midnight (night pharmacies, night duty).
  if p_hours is not null and (not private.valid_opening_hours(p_hours) or p_hours = '{}'::jsonb or exists (
      select 1 from jsonb_each(p_hours) as d where jsonb_typeof(d.value) = 'string'
        and (d.value #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-4]):[0-5][0-9](, ([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-4]):[0-5][0-9])?$')) then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  -- Known hours are never taken away by leaving them out.
  if p_hours is null and v_l.opening_hours is not null then
    raise exception 'HOURS_REQUIRED' using errcode = '22023';
  end if;
  if p_version is null or p_version is distinct from private.place_version(p_location_id) then
    raise exception 'PLACE_CHANGED' using errcode = '22023';
  end if;
  if exists (select 1 from provider.place_change as c where c.location_id = p_location_id and c.status = 'pending') then
    raise exception 'ALREADY_PENDING' using errcode = '22023';
  end if;
  if (select count(*) from provider.place_change as c where c.location_id = p_location_id
      and c.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'TOO_MANY' using errcode = '22023';
  end if;
  v_old := private.place_profile(p_location_id);
  if v_phone is distinct from v_old ->> 'phone' then v_changes := array_append(v_changes, 'phone'); end if;
  if v_address is distinct from v_old ->> 'address' then v_changes := array_append(v_changes, 'address'); end if;
  if v_town is distinct from v_old ->> 'town' then v_changes := array_append(v_changes, 'town'); end if;
  if v_lat is not null and (v_lat is distinct from (v_old ->> 'lat')::numeric
      or v_lng is distinct from (v_old ->> 'lng')::numeric) then
    v_changes := array_append(v_changes, 'position');
  end if;
  if p_hours is distinct from v_l.opening_hours then v_changes := array_append(v_changes, 'hours'); end if;
  insert into provider.place_change (id, location_id, organization_id, submitted_by, base_version, phone,
    address_text, district, opening_hours, lat, lng, changes, client_created_at)
  values (p_id, p_location_id, v_l.organization_id, auth.uid(), p_version, v_phone,
    v_address, v_town, p_hours, case when 'position' = any (v_changes) then v_lat end,
    case when 'position' = any (v_changes) then v_lng end, v_changes, p_client_created_at);
  perform private.log_event('create', 'provider', 'place_change', p_id, p_actor_role => 'facility_admin');
  -- told 0: no platform admin can check it for now, and the page says so.
  v_told := private.notify_platform('place_change_submitted', 'provider.place_change', p_id, true);
  return jsonb_build_object('id', p_id, 'changes', to_jsonb(v_changes),
    'told', case when private.someone_can_decide(v_l.organization_id) then v_told else 0 end);
end;
$$;

create or replace function api.withdraw_place_change(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c provider.place_change;
begin
  select * into v_c from provider.place_change as c where c.id = p_id for update;
  if v_c.id is null then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  perform private.require_facility_admin(v_c.organization_id);
  if v_c.status <> 'pending' then
    raise exception 'NOT_PENDING' using errcode = '22023';
  end if;
  update provider.place_change set status = 'withdrawn', decided_by = auth.uid(), decided_at = now()
  where id = p_id;
  perform private.log_event('end', 'provider', 'place_change', p_id, p_actor_role => 'facility_admin');
end;
$$;

-- A place closed now (decision 8). A resend of the same request changes nothing.
create or replace function api.close_place(p_location_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_l provider.location;
begin
  select * into v_l from provider.location as l where l.id = p_location_id for update;
  if v_l.id is null then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  perform private.require_facility_admin(v_l.organization_id);
  if v_l.status = 'suspended' then
    return jsonb_build_object('replayed', true);
  end if;
  if v_l.status <> 'active' then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  update provider.location set status = 'suspended' where id = p_location_id;
  -- A proposal made for the open place is out of date now: the facility sends a new one to reopen it.
  update provider.place_change set status = 'withdrawn', decided_by = auth.uid(), decided_at = now()
  where location_id = p_location_id and status = 'pending';
  perform private.log_event('end', 'provider', 'location', p_location_id, p_reason => 'closed_by_facility',
    p_actor_role => 'facility_admin');
  return jsonb_build_object('told',
    private.notify_platform('place_closed', 'provider.location', p_location_id, true));
end;
$$;

-- ── 5. The platform's side ─────────────────────────────────────────────────────────────────────
-- Open proposals, oldest first, and the decisions of the last 30 days.
create or replace function api.place_change_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_credential_reviewer() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'total', (select count(*) from provider.place_change as c where c.status = 'pending'),
    -- A place whose check ends within 30 days first: otherwise it may leave the directory while it waits.
    'pending', coalesce((select jsonb_agg(private.place_change_json(s.c, true) order by s.urgent, (s.c).created_at)
      from (select q as c, case when l.last_verified_at > now() - interval '180 days'
              and l.last_verified_at <= now() - interval '150 days' then 0 else 1 end as urgent
            from provider.place_change as q join provider.location as l on l.id = q.location_id
            where q.status = 'pending' order by urgent, q.created_at, q.id limit 100) as s), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'status', c.status,
        'place', l.name, 'organization', o.name, 'decided_at', private.iso_time(c.decided_at),
        'refusal', c.refusal, 'check_source', c.check_source, 'changes', to_jsonb(c.changes),
        'decided_by_name', private.person_name(c.decided_by)) order by c.decided_at desc)
      from (select * from provider.place_change as q where q.status in ('approved', 'refused')
            and q.decided_at > now() - interval '30 days' order by q.decided_at desc limit 50) as c
      join provider.location as l on l.id = c.location_id
      join provider.organization as o on o.id = c.organization_id), '[]'::jsonb));
end;
$$;

create or replace function api.decide_place_change(p_id uuid, p_version text, p_approve boolean,
  p_source text default null, p_position_ok boolean default false, p_refusal text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c provider.place_change;
  v_l provider.location;
  v_hours_only boolean;
  v_declared_ok boolean;
  v_visited boolean := coalesce(p_source in ('phone_call', 'site_visit'), false);
  v_set_check boolean;
  v_renew_hours boolean;
begin
  if not private.is_credential_reviewer() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_c from provider.place_change as c where c.id = p_id for update;
  if v_c.id is null then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_c.status <> 'pending' then
    raise exception 'NOT_PENDING' using errcode = '22023';
  end if;
  -- Four eyes (decision 2).
  if v_c.submitted_by = auth.uid() or identity.in_org(v_c.organization_id) then
    raise exception 'OWN_FACILITY' using errcode = '42501';
  end if;
  select * into v_l from provider.location as l where l.id = v_c.location_id for update;

  if not coalesce(p_approve, false) then
    if p_refusal is null or p_refusal not in ('not_reached', 'not_confirmed', 'incomplete', 'outdated') then
      raise exception 'INVALID' using errcode = '22023';
    end if;
    update provider.place_change set status = 'refused', refusal = p_refusal, decided_by = auth.uid(),
      decided_at = now() where id = p_id;
    perform private.log_event('amend', 'provider', 'place_change', p_id, p_reason => 'refused:' || p_refusal,
      p_actor_role => 'platform_admin');
    perform private.notify_facility_admins(v_c.organization_id, 'place_change_decided', 'provider.place_change', p_id);
    return jsonb_build_object('status', 'refused');
  end if;

  if p_version is null or p_version is distinct from private.place_version(v_c.location_id)
     or v_c.base_version is distinct from p_version then
    raise exception 'PLACE_CHANGED' using errcode = '22023';
  end if;
  if p_source is not null and p_source not in ('facility_declaration', 'phone_call', 'site_visit') then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  -- Decision 9: a removed place goes through its own restore flow.
  if (private.place_state(v_c.location_id) ->> 'removed')::boolean then
    raise exception 'PLACE_REMOVED' using errcode = '22023';
  end if;
  v_hours_only := v_c.changes = array['hours']::text[];
  -- Decision 3: the facility's word alone is enough only for a confirmation or hours of an open, currently checked place.
  v_declared_ok := coalesce(v_c.changes <@ array['hours']::text[] and v_l.status = 'active'
    and v_l.last_verified_at > now() - interval '180 days', false);
  if (p_source = 'facility_declaration' and not v_declared_ok)
     or (v_l.status <> 'active' and not v_visited) then
    raise exception 'SOURCE_NOT_ENOUGH' using errcode = '22023';
  end if;
  -- Every other approval is a new check of all the details of the place (decision 3).
  if p_source is null and not v_hours_only then
    raise exception 'SOURCE_REQUIRED' using errcode = '22023';
  end if;
  if (v_c.changes && array['address', 'town']::text[]) and not ('position' = any (v_c.changes))
     and not coalesce(p_position_ok, false) then
    raise exception 'POSITION_CHECK_REQUIRED' using errcode = '22023';
  end if;
  -- A declaration is dated when the facility made it, and never makes a newer check older.
  v_set_check := p_source is not null and (v_visited or coalesce(v_c.created_at > v_l.last_verified_at, false));
  -- New hours, or the same hours declared again with this proposal.
  v_renew_hours := v_c.opening_hours is not null and ('hours' = any (v_c.changes) or v_set_check);

  update provider.location as l set
    phone = case when 'phone' = any (v_c.changes) then v_c.phone else l.phone end,
    address_text = case when 'address' = any (v_c.changes) then v_c.address_text else l.address_text end,
    district = case when 'town' = any (v_c.changes) then v_c.district else l.district end,
    position = case when 'position' = any (v_c.changes) then extensions.st_setsrid(
        extensions.st_makepoint(v_c.lng::float8, v_c.lat::float8), 4326)::extensions.geography
      else l.position end,
    position_source = case when 'position' = any (v_c.changes) then 'facility_declaration' else l.position_source end,
    opening_hours = case when v_renew_hours then v_c.opening_hours else l.opening_hours end,
    opening_hours_source = case when not v_renew_hours then l.opening_hours_source
      when v_visited then p_source else 'facility_declaration' end,
    opening_hours_updated_at = case when not v_renew_hours then l.opening_hours_updated_at
      when v_visited then now() else v_c.created_at end,
    last_verified_at = case when not v_set_check then l.last_verified_at
      when v_visited then now() else v_c.created_at end,
    last_verified_by = case when v_set_check then auth.uid() else l.last_verified_by end,
    last_verified_source = case when v_set_check then p_source else l.last_verified_source end,
    -- A closed place reopens only after a call or a visit (decision 8). Only close_place sets 'suspended', inactive
    -- places are refused, and any change of status makes the proposal out of date. If a platform-side suspension is
    -- ever added, it must not be undone here.
    status = 'active'
  where l.id = v_c.location_id;

  update provider.place_change set status = 'approved', check_source = p_source, decided_by = auth.uid(),
    decided_at = now() where id = p_id;
  perform private.log_event('amend', 'provider', 'location', v_c.location_id,
    p_reason => 'place_change:' || coalesce(p_source, 'hours_only'), p_actor_role => 'platform_admin');
  perform private.notify_facility_admins(v_c.organization_id, 'place_change_decided', 'provider.place_change', p_id);
  return jsonb_build_object('status', 'approved') || private.place_state(v_c.location_id);
end;
$$;

do $$
declare
  v_f text;
begin
  foreach v_f in array array[
    'api.my_facility_places(uuid)',
    'api.propose_place_change(uuid, uuid, text, text, text, text, jsonb, numeric, numeric, timestamptz)',
    'api.withdraw_place_change(uuid)', 'api.place_change_queue()', 'api.close_place(uuid)',
    'api.decide_place_change(uuid, text, boolean, text, boolean, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', v_f);
    execute format('grant execute on function %s to authenticated', v_f);
  end loop;
end;
$$;

-- ── 6. Checks that end soon (decision 7) ───────────────────────────────────────────────────────
-- Once per check: the notice is dated with the day the check ends.
create or replace function private.place_check_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_told integer := 0;
  v_l record;
begin
  for v_l in
    select l.id, l.organization_id, l.last_verified_at from private.directory_entries() as e
    join provider.location as l on l.id = e.id
    where l.last_verified_at <= now() - interval '150 days'
      and not exists (select 1 from provider.place_change as c where c.location_id = l.id and c.status = 'pending')
  loop
    insert into notification.outbox (recipient_user_id, template_code, entity_table, entity_id, about_date)
    select m.user_account_id, 'place_check_due', 'provider.location', v_l.id,
      private.douala_date(v_l.last_verified_at + interval '180 days')
    from identity.membership as m
    join identity.user_account as u on u.id = m.user_account_id and u.status = 'active'
    where m.organization_id = v_l.organization_id and m.role = 'facility_admin' and m.status = 'active'
      and m.valid_from <= now() and (m.valid_to is null or m.valid_to > now())
    on conflict on constraint outbox_once do nothing;
    v_told := v_told + 1;
  end loop;
  return v_told;
end;
$$;
revoke execute on function private.place_check_reminders() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'place-check-reminders';
select cron.schedule('place-check-reminders', '30 6 * * *', $$select private.place_check_reminders()$$);
