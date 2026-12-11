-- 0036 — Supervisor queue fixes (clinical-safety review of the Step 4.3 supervisor web):
--   - a visit with a follow-up asked stays OPEN: it is in the default queue and in the overview counts until approved;
--   - "all" lists the most recent visits first, and every answer says whether more exist (has_more);
--   - each visit carries its review history (decision, note, who, when) and the reviewer's name.

create or replace function api.supervisor_overview()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'assignment_id', a.id, 'chw_user_id', a.user_account_id,
      'chw_name', (select concat_ws(' ', upper(pe.family_name), pe.given_names) from identity.person as pe
                   where pe.user_account_id = a.user_account_id limit 1),
      'catchment_id', c.id, 'catchment', c.name,
      'activities', coalesce((select jsonb_agg(ca.activity_code order by ca.activity_code)
                     from community.chw_activity as ca where ca.chw_assignment_id = a.id and ca.status = 'active'),
                     '[]'::jsonb),
      'last_sync_at', (select max(d.last_sync_at) from identity.device_registration as d
                       where d.user_account_id = a.user_account_id and d.trust_status = 'active'),
      -- Open = not approved yet (waiting for review, or a follow-up was asked).
      'to_review', (select count(*) from community.visit as v
                    where v.chw_user_id = a.user_account_id and v.catchment_id = c.id
                      and v.review_status in ('submitted', 'follow_up')),
      'danger_to_review', (select count(*) from community.visit as v
                    where v.chw_user_id = a.user_account_id and v.catchment_id = c.id
                      and v.review_status in ('submitted', 'follow_up') and cardinality(v.danger_signs) > 0),
      'refused_7d', (select count(*) from sync.operation as o
                     where o.user_account_id = a.user_account_id and o.state = 'rejected'
                       and o.received_at > now() - interval '7 days'))
      order by c.name, a.valid_from), '[]'::jsonb)
  into v_rows
  from community.chw_assignment as a
  join community.catchment as c on c.id = a.catchment_id
  where a.status = 'active' and private.supervises_catchment(c.id);
  perform private.log_event('read', 'community', 'chw_assignment', null, p_reason => 'supervisor_overview',
    p_actor_role => 'chw_supervisor');
  return jsonb_build_object('as_of', now(), 'chws', v_rows,
    'activity_types', coalesce((select jsonb_agg(jsonb_build_object('code', t.code, 'label_fr', t.label_fr,
      'label_en', t.label_en) order by t.code) from community.activity_type as t where t.status = 'approved'),
      '[]'::jsonb));
end;
$$;
revoke execute on function api.supervisor_overview() from public, anon;
grant execute on function api.supervisor_overview() to authenticated;

/*
 * p_status: 'open' (default: waiting for review or follow-up asked; danger signs first, then referral requests, then
 * oldest), 'all' (most recent first) or one review status. At most p_limit (1–200) visits; has_more says when more
 * exist. Each visit read is audited.
 */
drop function if exists api.supervisor_visits(text, integer);
create or replace function api.supervisor_visits(p_status text default 'open', p_limit integer default 100)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 200);
  v_total integer;
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select count(*) into v_total from community.visit as v
  where private.supervises_catchment(v.catchment_id)
    and (p_status = 'all' or (p_status = 'open' and v.review_status in ('submitted', 'follow_up'))
         or v.review_status = p_status);
  with picked as (
    select v.* from community.visit as v
    where private.supervises_catchment(v.catchment_id)
      and (p_status = 'all' or (p_status = 'open' and v.review_status in ('submitted', 'follow_up'))
           or v.review_status = p_status)
    order by
      case when p_status = 'all' then null else cardinality(v.danger_signs) > 0 end desc nulls last,
      case when p_status = 'all' then null else v.referral_requested end desc nulls last,
      case when p_status = 'all' then v.created_at end desc nulls last,
      v.created_at
    limit v_limit
  ), logged as (
    select p.*, private.log_event('read', 'community', 'visit', p.id, p_reason => 'supervisor_review',
      p_actor_role => 'chw_supervisor') as audit_id
    from picked as p
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', l.id, 'household_id', l.household_id, 'household', h.name_or_head, 'village', h.village,
      'catchment', c.name, 'chw_user_id', l.chw_user_id,
      'chw_name', (select concat_ws(' ', upper(pe.family_name), pe.given_names) from identity.person as pe
                   where pe.user_account_id = l.chw_user_id limit 1),
      'activity_code', l.activity_code, 'form', jsonb_build_object('code', f.code, 'version', f.version,
        'title_fr', f.title_fr, 'title_en', f.title_en, 'fields', f.fields),
      'answers', l.answers, 'danger_signs', l.danger_signs, 'referral_requested', l.referral_requested,
      'referral_facility', (select o.name from provider.organization as o where o.id = l.referral_facility_id),
      'visited_at', l.visited_at, 'received_at', l.created_at, 'review_status', l.review_status,
      'review_note', l.review_note, 'reviewed_at', l.reviewed_at,
      'reviews', coalesce((select jsonb_agg(jsonb_build_object('decision', r.decision, 'note', r.note,
          'at', r.created_at,
          'by', (select concat_ws(' ', upper(pe.family_name), pe.given_names) from identity.person as pe
                 where pe.user_account_id = r.reviewed_by limit 1)) order by r.created_at)
        from community.visit_review as r where r.visit_id = l.id), '[]'::jsonb))
      order by
        case when p_status = 'all' then null else cardinality(l.danger_signs) > 0 end desc nulls last,
        case when p_status = 'all' then null else l.referral_requested end desc nulls last,
        case when p_status = 'all' then l.created_at end desc nulls last,
        l.created_at), '[]'::jsonb)
  into v_rows
  from logged as l
  join community.household as h on h.id = l.household_id
  join community.catchment as c on c.id = l.catchment_id
  join content.form_definition as f on f.id = l.form_id;
  return jsonb_build_object('as_of', now(), 'visits', v_rows, 'total', v_total, 'has_more', v_total > v_limit);
end;
$$;
revoke execute on function api.supervisor_visits(text, integer) from public, anon;
grant execute on function api.supervisor_visits(text, integer) to authenticated;
