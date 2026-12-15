-- 0050: patients can search free times by specialty (general practice, paediatrics, …), as the booking page's
-- "browse by specialty" row. find_slots gains an optional p_specialty filter and returns the specialty of each time.
--
-- The specialty is the one on the practitioner_role: the clinician's declared specialty as it stood when a reviewer
-- activated them (0018). Later edits to provider.practitioner.specialty_code are not used. It is not checked against a
-- specialist credential, so patient-facing text must never call it verified (open point for credentialing governance). Everything else is unchanged from 0028: same callers, same checks, same 200-row limit.
--
-- The return type and the arguments change, so the function is dropped and created again with its grants.

drop function if exists api.find_slots(uuid, uuid, text, date, integer);

create function api.find_slots(
  p_organization_id uuid default null,
  p_practitioner_id uuid default null,
  p_channel text default null,
  p_from date default null,
  p_days integer default 14,
  p_specialty text default null
)
returns table (slot_id uuid, starts_at timestamptz, ends_at timestamptz, channel text, connectivity text,
  practitioner_id uuid, practitioner_name text, organization_id uuid, organization_name text, location_id uuid,
  location_name text, price_xaf integer, price_source text, price_updated_at timestamptz, specialty_code text)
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
         case when ar.channel = 'in_person' and ar.price_xaf is null then null else ar.decided_at end,
         ar.role_specialty
  from (
    -- The checks run once per rule, not once per slot (security review: cost of an unfiltered call).
    select r.*, ro.specialty_code as role_specialty
    from scheduling.availability_rule as r
    join provider.practitioner_role as ro on ro.id = r.practitioner_role_id
    where r.status = 'approved'
      and (p_organization_id is null or r.organization_id = p_organization_id)
      and (p_practitioner_id is null or r.practitioner_id = p_practitioner_id)
      and (p_channel is null or r.channel = p_channel)
      and (p_specialty is null or ro.specialty_code = p_specialty)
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

revoke execute on function api.find_slots(uuid, uuid, text, date, integer, text) from public, anon;
grant execute on function api.find_slots(uuid, uuid, text, date, integer, text) to authenticated;

comment on function api.find_slots(uuid, uuid, text, date, integer, text) is
  'Open times of bookable clinicians for an active signed-in user, at most 200, optionally filtered by facility, '
  'clinician, channel and specialty. The specialty is the one recorded on the practitioner role at activation '
  '(declared, not verified against a specialist credential).';

-- api.reschedule_slots (0043) returned `f.*` from the five-argument find_slots; it now names its columns, including
-- the specialty, so the move page shows the same details as booking and a later change to find_slots cannot break
-- it silently. Same checks as 0043; the return type changes, so it is dropped and created again.

drop function if exists api.reschedule_slots(uuid);

create function api.reschedule_slots(p_appointment_id uuid)
returns table (slot_id uuid, starts_at timestamptz, ends_at timestamptz, channel text, connectivity text,
  practitioner_id uuid, practitioner_name text, organization_id uuid, organization_name text, location_id uuid,
  location_name text, price_xaf integer, price_source text, price_updated_at timestamptz, specialty_code text)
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
  select f.slot_id, f.starts_at, f.ends_at, f.channel, f.connectivity, f.practitioner_id, f.practitioner_name,
         f.organization_id, f.organization_name, f.location_id, f.location_name, f.price_xaf, f.price_source,
         f.price_updated_at, f.specialty_code
  from api.find_slots(p_organization_id => v_a.organization_id, p_practitioner_id => v_a.practitioner_id,
    p_from => private.douala_date(now()), p_days => 28) as f;
end;
$$;

revoke execute on function api.reschedule_slots(uuid) from public, anon;
grant execute on function api.reschedule_slots(uuid) to authenticated;
