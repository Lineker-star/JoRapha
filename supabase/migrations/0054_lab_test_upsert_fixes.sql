-- 0054: saving a laboratory test whose code already exists (audit, 2026-12-20).
--
-- api.upsert_lab_test (0037) is both "add" and "edit" for a code. Its update branch:
--   * silently ignored a new specimen type (the column is fixed by the row triggers, since past requests show it),
--     so the admin saw "saved" while nothing changed: a different specimen is now refused with SPECIMEN_FIXED;
--   * wiped a published price when the price field was left blank, and dated the wipe as a price change
--     (RULE-08): a blank price on an existing test now keeps the current price and its date;
--   * cleared the "sensitive" flag (results held back until the clinician's review) whenever an existing code
--     was saved with the box unticked: on an existing test a null name or flag now keeps the current value.
-- A price, once published, can no longer be blanked here; retire the test instead. Saving the same price again
-- keeps its date: the date says when the price last changed.
-- Retiring and restoring (p_active) are unchanged; the facility page now offers them.

create or replace function api.upsert_lab_test(p_organization_id uuid, p_code text, p_name_fr text, p_name_en text,
  p_specimen_type text, p_sensitive boolean, p_price_xaf integer, p_active boolean default true)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_old lab.service_catalogue;
  v_price integer;
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2()
     or not identity.has_role('facility_admin', p_organization_id)
     or not exists (select 1 from provider.organization as o where o.id = p_organization_id and o.kind = 'laboratory'
                    and o.status = 'active' and o.verification_status = 'verified') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_old from lab.service_catalogue as c
  where c.organization_id = p_organization_id and c.code = upper(trim(p_code));
  if v_old.id is null then
    insert into lab.service_catalogue (organization_id, code, name_fr, name_en, specimen_type, sensitive, price_xaf,
      price_updated_at, status)
    values (p_organization_id, upper(trim(p_code)), trim(p_name_fr), trim(p_name_en), p_specimen_type,
      coalesce(p_sensitive, false), p_price_xaf, case when p_price_xaf is not null then now() end,
      case when coalesce(p_active, true) then 'active' else 'retired' end)
    returning id into v_id;
  else
    if p_specimen_type is distinct from v_old.specimen_type then
      raise exception 'SPECIMEN_FIXED' using errcode = '22023';
    end if;
    v_price := coalesce(p_price_xaf, v_old.price_xaf);
    update lab.service_catalogue set name_fr = coalesce(trim(p_name_fr), v_old.name_fr),
      name_en = coalesce(trim(p_name_en), v_old.name_en),
      sensitive = coalesce(p_sensitive, v_old.sensitive), price_xaf = v_price,
      price_updated_at = case when v_price is distinct from v_old.price_xaf then now() else v_old.price_updated_at end,
      status = case when coalesce(p_active, true) then 'active' else 'retired' end
    where id = v_old.id
    returning id into v_id;
  end if;
  perform private.log_event('amend', 'lab', 'service_catalogue', v_id, p_actor_role => 'facility_admin');
  return v_id;
end;
$$;
revoke execute on function api.upsert_lab_test(uuid, text, text, text, text, boolean, integer, boolean) from public, anon;
grant execute on function api.upsert_lab_test(uuid, text, text, text, text, boolean, integer, boolean) to authenticated;
