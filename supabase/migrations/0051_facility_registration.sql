-- 0051: facility registration. Hospitals, health centres, clinics, laboratories and pharmacies apply to join.
--
-- Until now nothing in the app created an organization or a location. Decisions (recommended options; the owner asked
-- for facility registration on 2026-12-16):
--   1. Any signed-in person with two-step sign-in may apply for one facility and one place. An application gives no
--      access and is not public: it is stored on its own, never as a half-verified organization.
--   2. A platform admin (two-step sign-in) decides, never on their own application (four eyes). An approval needs
--      (a) a phone call or a site visit, never the applicant's word alone, (b) the official source used to check the
--      authorization to operate, and (c) a confirmation that the facility itself named the applicant as its
--      administrator: a correct facility with the wrong administrator would hand over its schedule and payments.
--      The facility can only confirm a name, and anyone can type the name of a real director. So each application has
--      a random code, shown only to the account that sent it. The admin calls the facility on its official number,
--      asks for that person and types the code they read out: this ties the phone call to the account that gets the
--      role (security review, 2026-12-16). The admin never sees the code. After 5 wrong codes the application can
--      only be refused.
--   3. An approval creates, in one transaction, the verified organization, its place with a dated directory check
--      (RULE-08), its services, and the applicant's facility_admin membership. The place is then in the public search.
--   4. Opening hours are optional. When given, they carry the source and date of the check.
--   5. The position is required and must be inside Cameroon's bounding box. The admin sees it on a map and must
--      confirm it, because patients travel to it. The admin also confirms every detail patients will see (phone,
--      address, services, hours): the listing says they were checked (clinical review, 2026-12-16).
--   6. Possible duplicates (same phone, name or authorization number, or within 300 m) are shown with their state,
--      closed and inactive places included, and searched again at approval: the admin must then say that this is a
--      different facility. When the phone or the number matches a place removed for safety, or its name in the same
--      town or within 30 km (many towns have a "Pharmacie du Centre"), the approval is refused: that place goes through its own check and restore (0022), never around it (clinical review).
--   7. At most 3 open applications and 5 new ones in 24 hours for one account.
--   8. No document upload: hosted uploads wait for the malware scanner. The authorization number is checked with the
--      authority instead.
-- Tested by supabase/tests/0040_facility_registration.test.sql.

-- ── 1. Notices: the full lists of 0045, plus two codes and one table ───────────────────────────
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
  'facility_application_submitted', 'facility_application_decided'));
alter table notification.outbox drop constraint if exists outbox_entity_table_check;
alter table notification.outbox add constraint outbox_entity_table_check check (entity_table in (
  'provider.credential', 'provider.practitioner', 'provider.verification_review', 'provider.affiliation',
  'provider.practitioner_role', 'provider.directory_state', 'provider.directory_removal',
  'patient.related_person', 'patient.identity_correction', 'patient.access_request',
  'scheduling.availability_rule', 'scheduling.appointment', 'referral.referral', 'clinical.medication_request',
  'clinical.service_request', 'pharmacy.prescription_routing', 'billing.invoice', 'clinical.follow_up',
  'support.request', 'support.message', 'support.incident_entry',
  'provider.place_change', 'provider.location', 'provider.organization_application'));

-- ── 2. Applications ────────────────────────────────────────────────────────────────────────────
alter table provider.organization add column if not exists ownership text
  check (ownership in ('public', 'private', 'faith_based', 'association'));
comment on column provider.organization.ownership is 'Who runs the facility, as declared and checked at registration.';

-- A day is closed (null) or one or two periods "07:30-12:00, 14:00-17:00"; a day left out is not given (as 0045).
create or replace function private.valid_place_hours(p_hours jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when not private.valid_opening_hours(p_hours) or p_hours = '{}'::jsonb then false
    else not exists (
      select 1 from jsonb_each(p_hours) as d where jsonb_typeof(d.value) = 'string'
        and (d.value #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-4]):[0-5][0-9](, ([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-4]):[0-5][0-9])?$')
    end;
$$;
revoke execute on function private.valid_place_hours(jsonb) from public, anon, authenticated;

create table if not exists provider.organization_application (
  id uuid primary key, -- client-generated (OFF-004)
  submitted_by uuid not null references identity.user_account (id),
  contact_name text not null check (char_length(contact_name) between 2 and 200),
  contact_role text not null check (char_length(contact_role) between 2 and 100),
  kind text not null check (kind in ('hospital', 'health_centre', 'clinic', 'laboratory', 'pharmacy')),
  ownership text not null check (ownership in ('public', 'private', 'faith_based', 'association')),
  name text not null check (char_length(name) between 2 and 200),
  licence_number text not null check (char_length(licence_number) between 2 and 100),
  phone text not null check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  address_text text not null check (char_length(address_text) between 3 and 300),
  district text not null check (char_length(district) between 2 and 100),
  region text not null check (region in ('Adamaoua', 'Centre', 'Est', 'Extrême-Nord', 'Littoral', 'Nord',
    'Nord-Ouest', 'Ouest', 'Sud', 'Sud-Ouest')),
  lat numeric(8, 5) not null check (lat between 1.6 and 13.1),
  lng numeric(8, 5) not null check (lng between 8.3 and 16.3),
  services text[] not null check (cardinality(services) between 1 and 6 and services <@ array['general_consultation',
    'maternity', 'vaccination', 'laboratory', 'pharmacy', 'other']::text[]),
  opening_hours jsonb check (opening_hours is null or private.valid_opening_hours(opening_hours)),
  -- Shown to the applicant only, never in the admin's queue (decision 2).
  check_code text not null check (check_code ~ '^[0-9]{6}$'),
  wrong_codes integer not null default 0 check (wrong_codes between 0 and 5),
  status text not null default 'pending' check (status in ('pending', 'approved', 'refused', 'withdrawn')),
  decided_by uuid references identity.user_account (id),
  decided_at timestamptz,
  check_source text check (check_source in ('phone_call', 'site_visit')),
  licence_source text check (char_length(licence_source) between 3 and 300),
  refusal text check (refusal in ('not_reached', 'licence_not_confirmed', 'applicant_not_confirmed', 'duplicate',
    'incomplete')),
  organization_id uuid unique references provider.organization (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint organization_application_decided check ((status = 'pending') = (decided_at is null)
    and (decided_at is null) = (decided_by is null)),
  constraint organization_application_refusal check ((status = 'refused') = (refusal is not null)),
  constraint organization_application_approved check ((status = 'approved') = (organization_id is not null)
    and (status = 'approved') = (check_source is not null) and (status = 'approved') = (licence_source is not null))
);
comment on table provider.organization_application is
  'A facility asking to join. Gives no access and is never public; an approval creates the organization (0051).';
create index if not exists organization_application_queue_idx
  on provider.organization_application (status, created_at);
create index if not exists organization_application_user_idx
  on provider.organization_application (submitted_by, created_at desc);
select private.add_row_triggers('provider.organization_application', array['status', 'decided_by', 'decided_at',
  'check_source', 'licence_source', 'refusal', 'organization_id', 'wrong_codes']);
create or replace trigger c_status_transition before update on provider.organization_application
  for each row execute function private.guard_status_transition('status', 'pending>approved', 'pending>refused',
    'pending>withdrawn');
alter table provider.organization_application enable row level security;
alter table provider.organization_application force row level security;
-- No policy and no grant: only the functions below read and write it.
revoke all on provider.organization_application from public, anon, authenticated, service_role;

-- ── 3. Helpers ─────────────────────────────────────────────────────────────────────────────────
-- Names are compared without accents, case or punctuation, numbers without separators: a place removed for safety
-- must not come back through another spelling (clinical review).
create or replace function private.facility_application_matches(p_a provider.organization_application)
returns table (location_id uuid, name text, organization text, town text, metres integer, same_phone boolean,
  same_name boolean, same_licence boolean, state text, blocks boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select m.*, m.state = 'removed' and (m.same_phone or m.same_licence or (m.same_name and (
      coalesce(m.metres <= 30000, false)
      or private.search_text(m.town) = private.search_text(p_a.district)))) as blocks
  from (
    select l.id, l.name, o.name as organization, l.district as town,
      round(extensions.st_distance(l.position, extensions.st_setsrid(extensions.st_makepoint(
        p_a.lng::float8, p_a.lat::float8), 4326)::extensions.geography))::integer as metres,
      coalesce(l.phone = p_a.phone or o.phone = p_a.phone, false) as same_phone,
      private.search_text(p_a.name) <> '' and private.search_text(p_a.name)
        in (private.search_text(o.name), private.search_text(l.name)) as same_name,
      private.normalize_registration(p_a.licence_number) <> '' and private.normalize_registration(o.licence_number)
        = private.normalize_registration(p_a.licence_number) as same_licence,
      case
        when exists (select 1 from private.directory_removal_state() as r where r.location_id = l.id and r.active)
          then 'removed'
        when l.status = 'inactive' or o.status = 'inactive' then 'inactive'
        when l.status = 'suspended' then 'closed'
        when o.status = 'suspended' then 'suspended'
        when exists (select 1 from private.directory_entries(array[l.id])) then 'listed'
        else 'not_listed' end as state
    from provider.location as l
    join provider.organization as o on o.id = l.organization_id
    where o.id is distinct from p_a.organization_id
  ) as m
  where m.same_phone or m.same_name or m.same_licence or m.metres <= 300;
$$;
revoke execute on function private.facility_application_matches(provider.organization_application)
  from public, anon, authenticated;

create or replace function private.facility_application_json(p_a provider.organization_application, p_staff boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', p_a.id, 'status', p_a.status, 'submitted_at', private.iso_time(p_a.created_at),
      'name', p_a.name, 'kind', p_a.kind, 'ownership', p_a.ownership, 'licence_number', p_a.licence_number,
      'phone', p_a.phone, 'address', p_a.address_text, 'town', p_a.district, 'region', p_a.region,
      'lat', p_a.lat, 'lng', p_a.lng, 'services', to_jsonb(p_a.services), 'hours', p_a.opening_hours,
      'contact_name', p_a.contact_name, 'contact_role', p_a.contact_role,
      'decided_at', private.iso_time(p_a.decided_at), 'refusal', p_a.refusal)
    || case when p_staff then jsonb_build_object(
         'mine', p_a.submitted_by = auth.uid(), 'codes_left', 5 - p_a.wrong_codes,
         -- The name on the account that would get the role, next to the name typed in the form.
         'account_name', private.person_name(p_a.submitted_by),
         'other_applications', coalesce((
           select jsonb_agg(jsonb_build_object('name', q.name, 'town', q.district,
               'submitted_at', private.iso_time(q.created_at)) order by q.created_at, q.id)
           from provider.organization_application as q
           where q.status = 'pending' and q.id <> p_a.id and (q.phone = p_a.phone
             or private.search_text(q.name) = private.search_text(p_a.name)
             or private.normalize_registration(q.licence_number)
               = private.normalize_registration(p_a.licence_number))), '[]'::jsonb),
         'similar', coalesce((
           select jsonb_agg(jsonb_build_object('name', m.name, 'organization', m.organization, 'town', m.town,
               'metres', m.metres, 'same_phone', m.same_phone, 'same_name', m.same_name,
               'same_licence', m.same_licence, 'state', m.state, 'blocks', m.blocks)
             order by m.state <> 'removed', m.metres nulls last, m.name)
           from (select * from private.facility_application_matches(p_a) as q
                 order by q.state <> 'removed', q.metres nulls last limit 20) as m), '[]'::jsonb))
       when p_a.status = 'pending' and p_a.submitted_by = auth.uid() then
         jsonb_build_object('check_code', p_a.check_code, 'codes_left', 5 - p_a.wrong_codes)
       else '{}'::jsonb end;
$$;
revoke execute on function private.facility_application_json(provider.organization_application, boolean)
  from public, anon, authenticated;

-- ── 4. The applicant's side ────────────────────────────────────────────────────────────────────
create or replace function api.apply_facility(p_id uuid, p_contact_name text, p_contact_role text, p_kind text,
  p_ownership text, p_name text, p_licence_number text, p_phone text, p_address text, p_town text, p_region text,
  p_lat numeric, p_lng numeric, p_services text[], p_hours jsonb default null,
  p_client_created_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a provider.organization_application;
  v_services text[];
  v_told integer;
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('facility_application:' || auth.uid()::text, 0));
  select array_agg(distinct s order by s) into v_services from unnest(p_services) as s;
  select * into v_a from provider.organization_application as a where a.id = p_id;
  if v_a.id is not null then
    -- A resend of the same form (OFF-004). Anything else under this id is refused, and says nothing about it.
    if v_a.submitted_by = auth.uid() and v_a.name = trim(p_name) and v_a.kind = p_kind and v_a.phone = trim(p_phone)
       and v_a.licence_number = trim(p_licence_number) and v_a.lat = round(p_lat, 5) and v_a.lng = round(p_lng, 5)
       and v_a.contact_name = trim(p_contact_name) and v_a.contact_role = trim(p_contact_role)
       and v_a.ownership = p_ownership and v_a.address_text = trim(p_address) and v_a.district = trim(p_town)
       and v_a.region = p_region and v_a.services = v_services
       and v_a.opening_hours is not distinct from p_hours then
      return jsonb_build_object('id', v_a.id, 'replayed', true,
        'told', case when private.someone_can_decide(null) then 1 else 0 end);
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if p_hours is not null and not private.valid_place_hours(p_hours) then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  if (select count(*) from provider.organization_application as a
      where a.submitted_by = auth.uid() and a.status = 'pending') >= 3
     or (select count(*) from provider.organization_application as a
      where a.submitted_by = auth.uid() and a.created_at > now() - interval '24 hours') >= 5 then
    raise exception 'TOO_MANY' using errcode = '22023';
  end if;
  begin
    insert into provider.organization_application (id, submitted_by, contact_name, contact_role, kind, ownership, name,
      licence_number, phone, address_text, district, region, lat, lng, services, opening_hours, check_code,
      client_created_at)
    values (p_id, auth.uid(), trim(p_contact_name), trim(p_contact_role), p_kind, p_ownership, trim(p_name),
      trim(p_licence_number), trim(p_phone), trim(p_address), trim(p_town), p_region, round(p_lat, 5),
      round(p_lng, 5), v_services, p_hours,
      lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0'),
      p_client_created_at);
  exception when check_violation or not_null_violation or numeric_value_out_of_range then
    raise exception 'INVALID' using errcode = '22023';
  end;
  perform private.log_event('create', 'provider', 'organization_application', p_id);
  v_told := private.notify_platform('facility_application_submitted', 'provider.organization_application', p_id, true);
  -- told 0: nobody can check it for now, and the page says so.
  return jsonb_build_object('id', p_id, 'told', v_told);
end;
$$;

create or replace function api.my_facility_applications()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(private.facility_application_json(s.a, false) order by (s.a).created_at desc, (s.a).id)
    from (select q as a from provider.organization_application as q where q.submitted_by = auth.uid()
          order by q.created_at desc limit 50) as s), '[]'::jsonb);
end;
$$;

create or replace function api.withdraw_facility_application(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a provider.organization_application;
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_a from provider.organization_application as a
  where a.id = p_id and a.submitted_by = auth.uid() for update;
  if v_a.id is null then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_a.status = 'withdrawn' then
    return; -- a resend
  end if;
  if v_a.status <> 'pending' then
    raise exception 'NOT_PENDING' using errcode = '22023';
  end if;
  update provider.organization_application set status = 'withdrawn', decided_by = auth.uid(), decided_at = now()
  where id = p_id;
  perform private.log_event('amend', 'provider', 'organization_application', p_id, p_reason => 'withdrawn');
end;
$$;

-- ── 5. The platform's side ─────────────────────────────────────────────────────────────────────
create or replace function api.facility_application_queue()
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
    'total', (select count(*) from provider.organization_application as a where a.status = 'pending'),
    'pending', coalesce((select jsonb_agg(private.facility_application_json(s.a, true)
        order by (s.a).created_at, (s.a).id)
      from (select q as a from provider.organization_application as q where q.status = 'pending'
            order by q.created_at, q.id limit 50) as s), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'status', a.status, 'name', a.name,
        'town', a.district, 'decided_at', private.iso_time(a.decided_at), 'refusal', a.refusal,
        'decided_by_name', private.person_name(a.decided_by)) order by a.decided_at desc)
      from (select * from provider.organization_application as q where q.status in ('approved', 'refused')
            and q.decided_at > now() - interval '30 days' order by q.decided_at desc limit 50) as a), '[]'::jsonb));
end;
$$;

create or replace function api.decide_facility_application(p_id uuid, p_approve boolean, p_source text default null,
  p_licence_source text default null, p_code text default null,
  p_position_confirmed boolean default false, p_details_confirmed boolean default false,
  p_different_confirmed boolean default false, p_refusal text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a provider.organization_application;
  v_org uuid;
  v_place uuid;
  v_member uuid;
begin
  if not private.is_credential_reviewer() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_a from provider.organization_application as a where a.id = p_id for update;
  if v_a.id is null then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_a.status <> 'pending' then
    raise exception 'NOT_PENDING' using errcode = '22023';
  end if;
  if v_a.submitted_by = auth.uid() then
    raise exception 'OWN_APPLICATION' using errcode = '42501';
  end if;

  if not coalesce(p_approve, false) then
    if p_refusal is null or p_refusal not in ('not_reached', 'licence_not_confirmed', 'applicant_not_confirmed',
        'duplicate', 'incomplete') then
      raise exception 'INVALID' using errcode = '22023';
    end if;
    update provider.organization_application set status = 'refused', refusal = p_refusal, decided_by = auth.uid(),
      decided_at = now() where id = p_id;
    perform private.log_event('amend', 'provider', 'organization_application', p_id,
      p_reason => 'refused:' || p_refusal, p_actor_role => 'platform_admin');
    perform private.notify(v_a.submitted_by, 'facility_application_decided', 'provider.organization_application',
      p_id, private.douala_date(now()));
    return jsonb_build_object('status', 'refused');
  end if;

  if p_source is null or p_source not in ('phone_call', 'site_visit')
     or char_length(trim(coalesce(p_licence_source, ''))) not between 3 and 300 then
    raise exception 'SOURCE_REQUIRED' using errcode = '22023';
  end if;
  if not coalesce(p_position_confirmed, false) or not coalesce(p_details_confirmed, false) then
    raise exception 'CONFIRMATION_REQUIRED' using errcode = '22023';
  end if;
  if v_a.wrong_codes >= 5 then
    raise exception 'CODE_LOCKED' using errcode = '22023';
  end if;
  if coalesce(p_code, '') !~ '^[0-9]{6}$' then
    raise exception 'CODE_REQUIRED' using errcode = '22023';
  end if;
  if p_code <> v_a.check_code then
    -- An answer, not an exception: an exception would undo the count.
    update provider.organization_application set wrong_codes = wrong_codes + 1 where id = p_id;
    perform private.log_event('amend', 'provider', 'organization_application', p_id, p_reason => 'wrong_code',
      p_actor_role => 'platform_admin', p_outcome => 'denied');
    return jsonb_build_object('status', 'wrong_code', 'codes_left', 4 - v_a.wrong_codes);
  end if;
  -- One approval at a time, so two copies of a facility cannot be approved together. The page may also be old.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('facility_approval', 0));
  if exists (select 1 from private.facility_application_matches(v_a) as m where m.blocks) then
    raise exception 'PLACE_REMOVED' using errcode = '22023';
  end if;
  if not coalesce(p_different_confirmed, false)
     and exists (select 1 from private.facility_application_matches(v_a)) then
    raise exception 'DUPLICATE_CHECK_REQUIRED' using errcode = '22023';
  end if;
  -- The account may have been closed or suspended while the application waited.
  if not exists (select 1 from identity.user_account as u where u.id = v_a.submitted_by and u.status = 'active') then
    raise exception 'APPLICANT_INACTIVE' using errcode = '22023';
  end if;

  insert into provider.organization (kind, name, ownership, licence_number, phone, verification_status, verified_by,
    verified_at, status)
  values (v_a.kind, v_a.name, v_a.ownership, v_a.licence_number, v_a.phone, 'verified', auth.uid(), now(), 'active')
  returning id into v_org;
  insert into provider.location (organization_id, name, address_text, district, region, phone, position,
    position_source, opening_hours, opening_hours_updated_at, opening_hours_source)
  values (v_org, v_a.name, v_a.address_text, v_a.district, v_a.region, v_a.phone, extensions.st_setsrid(
      extensions.st_makepoint(v_a.lng::float8, v_a.lat::float8), 4326)::extensions.geography, 'facility_declaration',
    v_a.opening_hours, case when v_a.opening_hours is not null then now() end,
    case when v_a.opening_hours is not null then p_source end)
  returning id into v_place;
  insert into provider.healthcare_service (organization_id, location_id, category)
  select v_org, v_place, s from unnest(v_a.services) as s;
  -- After the services: adding one clears the check of the place (0022).
  update provider.location set last_verified_at = now(), last_verified_by = auth.uid(),
    last_verified_source = p_source where id = v_place;
  insert into identity.membership (user_account_id, role, organization_id, granted_by)
  values (v_a.submitted_by, 'facility_admin', v_org, auth.uid())
  returning id into v_member;
  -- The same event as every other role given (0020), so the audit review finds it.
  perform private.log_event('grant', 'identity', 'membership', v_member, p_reason => 'facility_admin',
    p_actor_role => 'platform_admin');

  update provider.organization_application set status = 'approved', check_source = p_source,
    licence_source = trim(p_licence_source), organization_id = v_org, decided_by = auth.uid(), decided_at = now()
  where id = p_id;
  perform private.log_event('create', 'provider', 'organization', v_org,
    p_reason => 'facility_application:' || p_source, p_actor_role => 'platform_admin');
  perform private.log_event('amend', 'provider', 'organization_application', p_id, p_reason => 'approved',
    p_actor_role => 'platform_admin');
  perform private.notify(v_a.submitted_by, 'facility_application_decided', 'provider.organization_application', p_id,
    private.douala_date(now()));
  return jsonb_build_object('status', 'approved', 'organization_id', v_org,
    'listed', exists (select 1 from private.directory_entries(array[v_place])));
end;
$$;

do $$
declare
  v_f text;
begin
  foreach v_f in array array[
    'api.apply_facility(uuid, text, text, text, text, text, text, text, text, text, text, numeric, numeric, text[], jsonb, timestamptz)',
    'api.my_facility_applications()', 'api.withdraw_facility_application(uuid)', 'api.facility_application_queue()',
    'api.decide_facility_application(uuid, boolean, text, text, text, boolean, boolean, boolean, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', v_f);
    execute format('grant execute on function %s to authenticated', v_f);
  end loop;
end;
$$;
