-- 0035 — api.chw_reference gives each organization the catchments it serves for the CHW (clinical-safety review of
-- the Step 4.3 screens): the escalation screen shows the facility of the household's catchment, and a referral goes
-- there; with no match the app shows the fallback instead of guessing.

create or replace function api.chw_reference()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not exists (
      select 1 from community.chw_assignment as a
      where a.user_account_id = auth.uid() and a.status = 'active' and private.covers_catchment(a.catchment_id)) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  perform private.log_event('read', 'community', 'chw_activity', null, p_reason => 'chw_reference',
    p_actor_role => 'chw');
  return jsonb_build_object(
    'as_of', now(),
    'forms', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'code', f.code, 'version', f.version,
        'title_fr', f.title_fr, 'title_en', f.title_en, 'fields', f.fields, 'education_fr', f.education_fr,
        'education_en', f.education_en) order by f.code, f.version)
      from content.form_definition as f where f.status = 'approved'), '[]'::jsonb),
    'activities', coalesce((select jsonb_agg(jsonb_build_object('catchment_id', ca.catchment_id,
        'code', t.code, 'label_fr', t.label_fr, 'label_en', t.label_en, 'form_code', t.form_code)
        order by ca.catchment_id, t.code)
      from community.chw_activity as ca
      join community.chw_assignment as a on a.id = ca.chw_assignment_id
      join community.activity_type as t on t.code = ca.activity_code
      where ca.chw_user_id = auth.uid() and ca.status = 'active' and t.status = 'approved'
        and a.status = 'active' and a.user_account_id = auth.uid()), '[]'::jsonb),
    -- Each organization with the catchments it serves for this CHW, so the escalation screen and a referral use
    -- the facility of the household's own catchment, never another one.
    'organizations', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'phone', o.phone,
        'updated_at', o.updated_at, 'catchment_ids', x.catchment_ids) order by o.name)
      from (select a.organization_id, jsonb_agg(distinct a.catchment_id) as catchment_ids
            from community.chw_assignment as a
            where a.user_account_id = auth.uid() and a.status = 'active' group by a.organization_id) as x
      join provider.organization as o on o.id = x.organization_id), '[]'::jsonb),
    'my_visits', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'review_status', v.review_status,
        'review_note', v.review_note, 'reviewed_at', v.reviewed_at) order by v.created_at desc)
      from community.visit as v
      where v.chw_user_id = auth.uid() and v.created_at > now() - interval '30 days'
        and private.covers_catchment(v.catchment_id)), '[]'::jsonb));
end;
$$;
revoke execute on function api.chw_reference() from public, anon;
grant execute on function api.chw_reference() to authenticated;
