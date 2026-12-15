-- 0048: the clinician's schedule also shows the patient's birth date (at its recorded precision), sex and JoRapha ID,
-- so the right patient can be confirmed with two identifiers before a visit (wrong-patient safety). Same callers,
-- same checks as 0028: only the clinician's own bookable roles, two-step sign-in, active account.
--
-- The new columns are added at the end, so existing readers keep working. The return type changes, so the function
-- is dropped and created again with the same grants.

drop function if exists api.clinician_appointments(date, integer);

create function api.clinician_appointments(p_from date default null, p_days integer default 14)
returns table (appointment_id uuid, starts_at timestamptz, ends_at timestamptz, channel text, status text,
  reason_code text, hold_expires_at timestamptz, patient_name text, organization_name text, location_name text,
  encounter_id uuid, patient_birth_date date, patient_birth_precision text, patient_sex text,
  patient_jorapha_id text)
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
         -- A birth date is never shown more precisely than it was recorded: the precision travels with it, and an
         -- unknown date is returned as null.
         case when pe.birth_date_precision = 'unknown' then null else pe.birth_date end,
         pe.birth_date_precision,
         pe.sex,
         pa.jorapha_id
  from scheduling.appointment as a
  join patient.patient as pa on pa.id = a.patient_id
  join identity.person as pe on pe.id = pa.person_id
  join provider.organization as o on o.id = a.organization_id
  left join provider.location as l on l.id = a.location_id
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
  'The calling clinician''s appointments (own bookable roles, aal2), with two patient identifiers: birth date at its '
  'recorded precision and JoRapha ID.';
