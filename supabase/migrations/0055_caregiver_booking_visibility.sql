-- 0055: a caregiver who may book visits for someone sees who that person is (owner decision, 2026-12-20,
-- recommended option A).
--
-- api.my_care_links (0023) gave a helper the patient's id and name only with the view_record scope, so a helper
-- allowed to book (book_appointments) but not to see the record could not pick the person to book for, although
-- request_appointment and my_appointments (0028) already allow it. The id and name are now given for either scope.
-- The record itself stays closed: every record read still requires view_record, and the new can_view_record flag
-- tells the apps whether to offer it. Nothing else changes.

create or replace function api.my_care_links()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_person uuid := identity.current_person_id();
begin
  if auth.uid() is null or v_person is null then
    return jsonb_build_object('as_caregiver', '[]'::jsonb, 'requests', '[]'::jsonb, 'about_me', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'as_caregiver', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rp.id,
        'patient_id', case when private.is_caregiver_of(rp.patient_id, 'view_record')
                             or private.is_caregiver_of(rp.patient_id, 'book_appointments') then rp.patient_id end,
        'can_view_record', private.is_caregiver_of(rp.patient_id, 'view_record'),
        'kind', rp.request_kind, 'relationship', rp.relationship, 'status', rp.verification_status,
        'effective', rp.verification_status = 'verified' and (rp.valid_to is null or rp.valid_to > now())
          and private.caregiver_link_effective(rp.id),
        'can_consent', coalesce(private.consent_authority(rp.patient_id, rp.id) = 'caregiver', false),
        'valid_to', rp.valid_to, 'scopes', rp.authority_scope, 'requested_at', rp.created_at,
        'name', case when (rp.request_kind = 'guardian' and rp.created_by = auth.uid())
                       or private.is_caregiver_of(rp.patient_id, 'view_record')
                       or private.is_caregiver_of(rp.patient_id, 'book_appointments')
                     then pe.given_names || ' ' || pe.family_name end) order by rp.created_at desc)
      from patient.related_person as rp
      join patient.patient as pa on pa.id = rp.patient_id
      join identity.person as pe on pe.id = pa.person_id
      where rp.person_id = v_person and pa.status = 'active'), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'requested_at', r.created_at) order by r.created_at desc)
      from patient.access_request as r
      where r.requester_person_id = v_person and (r.status = 'pending' or r.status = 'declined')), '[]'::jsonb),
    'about_me', coalesce((
      select jsonb_agg(x.item order by x.at desc) from (
        select jsonb_build_object(
          'id', r.id, 'type', 'request', 'kind', r.kind, 'relationship', r.relationship, 'scopes', r.scopes,
          'requested_at', r.created_at, 'caregiver', cg.given_names || ' ' || cg.family_name) as item, r.created_at as at
        from patient.access_request as r
        join patient.patient as pa on pa.id = r.patient_id
        join identity.person as cg on cg.id = r.requester_person_id
        where pa.person_id = v_person and pa.status = 'active' and r.status = 'pending' and r.kind = 'adult_approval'
        union all
        select jsonb_build_object(
          'id', rp.id, 'type', 'link', 'kind', rp.request_kind, 'relationship', rp.relationship,
          'scopes', rp.authority_scope, 'valid_to', rp.valid_to,
          'caregiver', cg.given_names || ' ' || cg.family_name), rp.created_at
        from patient.related_person as rp
        join patient.patient as pa on pa.id = rp.patient_id
        join identity.person as cg on cg.id = rp.person_id
        where pa.person_id = v_person and pa.status = 'active' and rp.verification_status = 'verified'
          and (rp.valid_to is null or rp.valid_to > now()) and private.caregiver_link_effective(rp.id)
      ) as x), '[]'::jsonb));
end;
$$;
revoke execute on function api.my_care_links() from public, anon;
grant execute on function api.my_care_links() to authenticated;
