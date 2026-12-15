-- 0049: the clinician's schedule also says when a caregiver booked a confirmed visit, so the clinician can expect
-- the patient to come with someone (for example a parent with a child). Open point from the #44 reviews. Only a yes/no:
-- never who the caregiver is. Same rule as 0048: only for confirmed and later visits; requests show the name only
-- (0028 decision 5). Same callers, same checks.
--
-- The new column is added at the end; the return type changes, so the function is dropped and created again.

drop function if exists api.clinician_appointments(date, integer);

create function api.clinician_appointments(p_from date default null, p_days integer default 14)
returns table (appointment_id uuid, starts_at timestamptz, ends_at timestamptz, channel text, status text,
  reason_code text, hold_expires_at timestamptz, patient_name text, organization_name text, location_name text,
  encounter_id uuid, patient_birth_date date, patient_birth_precision text, patient_jorapha_id text,
  booked_by_caregiver boolean)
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
         concat_ws(' ', pe.given_names, pe.family_name), o.name, l.name, a.encounter_id,
         -- Identifiers only for visits: confirmed, checked in, in progress, completed or not attended.
         -- A birth date never leaves more precisely than recorded: a year alone comes back as 1 January of that
         -- year with its precision, and an unknown date as null.
         case when v.visit then
           case pe.birth_date_precision
             when 'exact' then pe.birth_date
             when 'year_month' then date_trunc('month', pe.birth_date)::date
             when 'year' then date_trunc('year', pe.birth_date)::date
             when 'estimated' then date_trunc('year', pe.birth_date)::date
           end
         end,
         case when v.visit then pe.birth_date_precision end,
         case when v.visit then pa.jorapha_id end,
         -- Booked by someone other than the patient themself: a caregiver (request_appointment only lets the patient
         -- or a caregiver with book_appointments book). A patient without an account was always booked by someone else.
         case when v.visit then pe.user_account_id is distinct from a.requested_by end
  from scheduling.appointment as a
  join patient.patient as pa on pa.id = a.patient_id
  join identity.person as pe on pe.id = pa.person_id
  join provider.organization as o on o.id = a.organization_id
  left join provider.location as l on l.id = a.location_id
  cross join lateral (select a.status in ('confirmed', 'checked_in', 'in_progress', 'completed', 'no_show')
    as visit) as v
  where private.owns_practitioner_role(a.practitioner_role_id)
    -- A role that ended or can no longer practise lists nothing (security review of 0028).
    and private.role_bookable(a.practitioner_role_id)
    and a.starts_at >= v_from and a.starts_at < v_from + make_interval(days => least(greatest(p_days, 1), 60))
  order by a.starts_at;
end;
$$;

revoke execute on function api.clinician_appointments(date, integer) from public, anon;
grant execute on function api.clinician_appointments(date, integer) to authenticated;

comment on function api.clinician_appointments(date, integer) is
  'The calling clinician''s appointments (own bookable roles, aal2). Confirmed visits also carry the birth date at '
  'its recorded precision, the JoRapha ID and whether a caregiver booked; requests show the name only '
  '(0028 decision 5).';
