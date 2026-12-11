-- 0033 — Sync protocol: continuity for operations first sent with the Step 1.4 (v1) endpoint (offline-sync review of
-- Step 4.2). A phone that sent a household with v1, lost the answer, then updated the app resends the same operation
-- (same op id and idempotency key) under v2. The v2 fingerprint covers only entity, action, payload and base version,
-- so it can never equal the v1 one: without this the answer would be IDEMPOTENCY_MISMATCH and an accepted household
-- would show as rejected. A v1 row is recognised by its result (v1 never stored server_version) and must come from
-- the same device with the same key and for the same table; a genuine mismatch under v2 is still refused.

create or replace function api.sync_batch(p_device_id uuid, p_ops jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op jsonb;
  v_payload jsonb;
  v_results jsonb := '[]'::jsonb;
  v_trust text;
  v_op_id uuid;
  v_key text;
  v_entity text;
  v_action text;
  v_entity_id uuid;
  v_schema integer;
  v_base integer;
  v_seq bigint;
  v_client_time timestamptz;
  v_hash text;
  v_existing sync.operation%rowtype;
  v_state text;
  v_reason text;
  v_version integer;
  v_server_version integer;
  v_fields text[];
  v_table text;
  v_op_kind text;
  v_patient uuid;
  v_review uuid;
  v_answer jsonb;
  v_household community.household%rowtype;
  v_catchment uuid;
  v_lat float8;
  v_lng float8;
  v_has_position boolean;
  v_identity text[];
  v_contact text[];
  v_audit_patient uuid;  -- set only once the caller's authority over an existing patient is established
  v_store_id uuid;
  v_store_key text;
  v_parsed boolean;
  v_device_app text;
  v_previous jsonb;
  v_stale text[];
  v_constraint text;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select d.trust_status, d.app into v_trust, v_device_app
  from identity.device_registration as d
  where d.id = p_device_id and d.user_account_id = auth.uid();
  if not found then
    raise exception 'DEVICE_UNKNOWN' using errcode = '42501';
  elsif v_trust <> 'active' then
    raise exception 'DEVICE_REVOKED' using errcode = '42501';
  end if;
  if jsonb_typeof(p_ops) is distinct from 'array' or jsonb_array_length(p_ops) = 0
     or jsonb_array_length(p_ops) > 100 or octet_length(p_ops::text) > 4194304 then
    -- The Edge Function enforces 1 MB on the wire; this looser bound only stops direct calls that bypass it.
    raise exception 'BATCH_TOO_LARGE' using errcode = '22023';
  end if;

  -- One batch per device at a time (same lock as the spike endpoint): a retry waits, then replays.
  perform pg_advisory_xact_lock(hashtextextended('sync_household_batch:' || p_device_id::text, 0));

  for v_op in select * from jsonb_array_elements(p_ops)
  loop
    v_state := null; v_reason := null; v_version := null; v_server_version := null; v_fields := null;
    v_review := null; v_patient := null; v_answer := null; v_household := null; v_audit_patient := null;
    v_parsed := false; v_seq := null; v_previous := null; v_stale := null; v_constraint := null;
    v_op_id := null; v_entity_id := null; v_key := null; v_schema := null; v_base := null; v_client_time := null;
    v_entity := v_op ->> 'entity';
    v_action := v_op ->> 'action';
    v_payload := case when jsonb_typeof(v_op -> 'payload') = 'object' then v_op -> 'payload' else '{}'::jsonb end;
    -- The fingerprint covers what is changed, not the envelope (a re-registered device id is still the same change).
    v_hash := encode(sha256(convert_to(jsonb_build_object('entity', v_op -> 'entity', 'action', v_op -> 'action',
      'payload', v_op -> 'payload', 'base_row_version', v_op -> 'base_row_version')::text, 'UTF8')), 'hex');
    v_table := case v_entity when 'household' then 'community.household' when 'patient_profile' then 'patient.patient'
      when 'appointment_request' then 'scheduling.appointment' else 'unknown' end;
    v_op_kind := case v_action when 'insert' then 'insert' when 'field_update' then 'field_update' else 'request' end;

    -- Parse: a malformed operation is rejected on its own.
    begin
      v_op_id := (v_op ->> 'op_id')::uuid;
      v_key := v_op ->> 'idempotency_key';
      v_schema := (v_op ->> 'schema_version')::integer;
      v_seq := coalesce((v_op ->> 'local_seq')::bigint, 0);
      v_client_time := (v_op ->> 'client_created_at')::timestamptz;
      v_base := (v_op ->> 'base_row_version')::integer;
      v_entity_id := coalesce((v_payload ->> 'id')::uuid, (v_payload ->> 'patient_id')::uuid);
      if v_op_id is null or v_key is null or char_length(v_key) not between 8 and 200 or v_entity_id is null then
        raise exception 'missing identifiers' using errcode = '22023';
      end if;
      -- Values the operation log would refuse must be refused here, never abort the batch.
      if v_schema is null or v_schema <= 0 or v_seq < 0 or (v_base is not null and v_base <= 0) then
        raise exception 'out of range' using errcode = '22023';
      end if;
      v_parsed := true;
    exception when data_exception then
      v_state := 'rejected'; v_reason := 'INVALID_PAYLOAD';
    end;

    if v_state is null then
      -- The same operation id sent by two devices at once waits for the first.
      perform pg_advisory_xact_lock(hashtextextended('sync_op:' || v_op_id::text, 0));
      -- Idempotency, scoped to this caller: same key or id with the same payload → the stored answer.
      select * into v_existing from sync.operation as o
      where o.user_account_id = auth.uid()
        and ((o.device_id = p_device_id and o.idempotency_key = v_key) or o.id = v_op_id)
      limit 1;
      if found then
        -- Same op id and payload fingerprint → the stored answer. An operation first stored by the v1 endpoint
        -- (Step 1.4: its fingerprint covered the whole envelope, its result has no server_version) and resent
        -- under v2 by the same device with the same key is the same operation, not a mismatch.
        if v_existing.id = v_op_id and (v_existing.payload_sha256 = v_hash
           or (not (v_existing.result ? 'server_version') and v_existing.device_id = p_device_id
               and v_existing.idempotency_key = v_key and v_existing.entity_table = v_table)) then
          v_results := v_results || jsonb_build_object(
            'op_id', v_existing.id, 'status', 'duplicate',
            'first_status', case v_existing.state when 'applied' then 'accepted' else v_existing.state end,
            'reason_code', v_existing.reason_code,
            'remedy', case when v_existing.reason_code is not null then 'sync.remedy.' || v_existing.reason_code end,
            'entity_id', v_existing.entity_id, 'row_version', v_existing.result -> 'row_version',
            'server_version', v_existing.result -> 'server_version', 'review_id', v_existing.result -> 'review_id',
            'received_at', v_existing.received_at);
        else
          -- A different change under a used key: refused, and the first answer is given so the phone does not
          -- mistake an applied record for a lost one.
          v_results := v_results || jsonb_build_object('op_id', v_op_id, 'status', 'rejected',
            'reason_code', 'IDEMPOTENCY_MISMATCH', 'remedy', 'sync.remedy.IDEMPOTENCY_MISMATCH',
            'first_status', case v_existing.state when 'applied' then 'accepted' else v_existing.state end);
        end if;
        continue;
      end if;
      if exists (select 1 from sync.operation as o where o.id = v_op_id) then
        v_results := v_results || jsonb_build_object('op_id', v_op_id, 'status', 'rejected',
          'reason_code', 'IDEMPOTENCY_MISMATCH', 'remedy', 'sync.remedy.IDEMPOTENCY_MISMATCH');
        continue;
      end if;
    end if;

    if v_state is null then
      -- Apply in its own savepoint: any refusal undoes only this operation.
      begin
        if v_schema is distinct from 1 then
          v_state := 'rejected'; v_reason := 'UNSUPPORTED_SCHEMA_VERSION';

        -- Households come from the CHW app; profiles and booking requests from the patient app.
        elsif (v_entity = 'household' and v_device_app <> 'chw')
           or (v_entity in ('patient_profile', 'appointment_request') and v_device_app <> 'patient') then
          v_state := 'rejected'; v_reason := 'NOT_ALLOWED';

        -- ── household ────────────────────────────────────────────────────────────────────────
        elsif v_entity = 'household' and v_action in ('insert', 'field_update') then
          if v_payload - array['id', 'catchment_id', 'name_or_head', 'village', 'lat', 'lng', 'member_count']
             <> '{}'::jsonb then
            raise exception 'unknown field' using errcode = '22023';
          end if;
          v_catchment := (v_payload ->> 'catchment_id')::uuid;
          v_has_position := jsonb_typeof(v_payload -> 'lat') = 'number' and jsonb_typeof(v_payload -> 'lng') = 'number';
          if v_has_position then
            v_lat := (v_payload ->> 'lat')::float8;
            v_lng := (v_payload ->> 'lng')::float8;
            if v_lat not between -90 and 90 or v_lng not between -180 and 180 then
              raise exception 'position out of range' using errcode = '22003';
            end if;
          end if;
          if v_action = 'insert' then
            if v_catchment is null or not private.covers_catchment(v_catchment) then
              v_state := 'rejected'; v_reason := 'NOT_IN_CATCHMENT';
            elsif exists (select 1 from community.household as h where h.id = v_entity_id) then
              v_state := 'rejected'; v_reason := 'ID_EXISTS';
            else
              insert into community.household (id, catchment_id, name_or_head, village, position, member_count,
                origin_device_id, client_created_at)
              values (v_entity_id, v_catchment, v_payload ->> 'name_or_head', v_payload ->> 'village',
                case when v_has_position
                  then extensions.st_setsrid(extensions.st_makepoint(v_lng, v_lat), 4326)::extensions.geography end,
                (v_payload ->> 'member_count')::integer, p_device_id, v_client_time)
              returning row_version into v_version;
              v_state := 'applied';
            end if;
          else
            select * into v_household from community.household as h where h.id = v_entity_id for update;
            if not found or not private.covers_catchment(v_household.catchment_id) then
              v_state := 'rejected'; v_reason := 'NOT_IN_CATCHMENT'; -- same answer: no probing of other catchments
            elsif v_payload ? 'catchment_id' and v_catchment is distinct from v_household.catchment_id then
              v_state := 'conflict'; v_reason := 'CATCHMENT_CHANGE'; v_fields := array['catchment_id'];
              v_server_version := v_household.row_version;
            elsif v_base is distinct from v_household.row_version then
              v_state := 'conflict'; v_reason := 'STALE_VERSION'; v_server_version := v_household.row_version;
              select array_agg(k) into v_fields from jsonb_object_keys(v_payload - 'id') as k;
            else
              update community.household set
                name_or_head = case when v_payload ? 'name_or_head' then v_payload ->> 'name_or_head' else name_or_head end,
                village = case when v_payload ? 'village' then v_payload ->> 'village' else village end,
                member_count = case when v_payload ? 'member_count' then (v_payload ->> 'member_count')::integer
                  else member_count end,
                position = case when v_has_position
                  then extensions.st_setsrid(extensions.st_makepoint(v_lng, v_lat), 4326)::extensions.geography
                  else position end
              where id = v_entity_id
              returning row_version into v_version;
              v_state := 'applied';
            end if;
          end if;

        -- ── patient_profile: field-level merge; identity-critical fields go to review ─────────
        elsif v_entity = 'patient_profile' and v_action = 'field_update' then
          v_patient := v_entity_id;
          if v_payload - array['patient_id', 'phone', 'preferred_language', 'village_or_quarter', 'district',
               'region', 'family_name', 'given_names', 'birth_date', 'birth_date_precision', 'sex', 'reason',
               'previous'] <> '{}'::jsonb then
            raise exception 'unknown field' using errcode = '22023';
          end if;
          if not private.may_manage_profile(v_patient) then
            v_state := 'rejected'; v_reason := 'NOT_ALLOWED';
          else
            v_audit_patient := v_patient;
            select array_agg(k) into v_contact from jsonb_object_keys(v_payload) as k
              where k in ('phone', 'preferred_language', 'village_or_quarter', 'district', 'region');
            select array_agg(k) into v_identity from jsonb_object_keys(v_payload) as k
              where k in ('family_name', 'given_names', 'birth_date', 'birth_date_precision', 'sex');
            v_previous := case when jsonb_typeof(v_payload -> 'previous') = 'object' then v_payload -> 'previous' end;
            if v_contact is null and v_identity is null then
              raise exception 'nothing to change' using errcode = '22023';
            end if;
            if v_contact is not null and v_identity is not null then
              -- One answer per operation: the app sends identity changes on their own (packages/sync).
              v_state := 'rejected'; v_reason := 'MIXED_PROFILE_CHANGE';
            elsif v_payload ? 'phone' and v_payload ->> 'phone' is not null
               and v_payload ->> 'phone' !~ '^\+237[26][0-9]{8}$' then
              v_state := 'rejected'; v_reason := 'PHONE_INVALID';
            elsif v_payload ? 'preferred_language' and v_payload ->> 'preferred_language' is not null
               and v_payload ->> 'preferred_language' not in ('fr', 'en') then
              v_state := 'rejected'; v_reason := 'LANGUAGE_INVALID';
            else
              if v_contact is not null then
                -- Field-level merge: each sent field carries the value the phone last saw ("previous"). A field the
                -- server changed since then is a conflict (the phone keeps its value until reviewed); else applied.
                if v_previous is null or exists (select 1 from unnest(v_contact) as k where not v_previous ? k) then
                  raise exception 'previous values required' using errcode = '22023';
                end if;
                select array_agg(k) into v_stale
                from unnest(v_contact) as k, patient.patient as pa join identity.person as pe on pe.id = pa.person_id
                where pa.id = v_patient
                  and (to_jsonb(pe) ->> k) is distinct from (v_previous ->> k);
              end if;
              if v_stale is not null then
                select pe.row_version into v_server_version
                from patient.patient as pa join identity.person as pe on pe.id = pa.person_id where pa.id = v_patient;
                v_state := 'conflict'; v_reason := 'STALE_VERSION'; v_fields := v_stale;
              elsif v_contact is not null then
                update identity.person as pe set
                  phone = case when v_payload ? 'phone' then v_payload ->> 'phone' else pe.phone end,
                  preferred_language = case when v_payload ? 'preferred_language'
                    then v_payload ->> 'preferred_language' else pe.preferred_language end,
                  village_or_quarter = case when v_payload ? 'village_or_quarter'
                    then left(nullif(trim(v_payload ->> 'village_or_quarter'), ''), 150) else pe.village_or_quarter end,
                  district = case when v_payload ? 'district'
                    then left(nullif(trim(v_payload ->> 'district'), ''), 100) else pe.district end,
                  region = case when v_payload ? 'region'
                    then left(nullif(trim(v_payload ->> 'region'), ''), 100) else pe.region end
                from patient.patient as pa
                where pa.id = v_patient and pe.id = pa.person_id
                returning pe.row_version into v_version;
                v_state := 'applied';
              else
                -- Never overwritten from a device: a correction request for records reviewers (Step 2.2).
                v_review := gen_random_uuid();
                perform api.request_identity_correction(v_review, v_patient, v_payload ->> 'family_name',
                  v_payload ->> 'given_names', (v_payload ->> 'birth_date')::date,
                  v_payload ->> 'birth_date_precision', v_payload ->> 'sex',
                  coalesce(nullif(trim(v_payload ->> 'reason'), ''), 'Changed offline on a device'));
                select pe.row_version into v_server_version
                from patient.patient as pa join identity.person as pe on pe.id = pa.person_id where pa.id = v_patient;
                v_state := 'conflict'; v_reason := 'IDENTITY_REVIEW'; v_fields := v_identity;
              end if;
            end if;
          end if;

        -- ── appointment_request: an offline booking is a request ──────────────────────────────
        elsif v_entity = 'appointment_request' and v_action = 'request' then
          if v_payload - array['id', 'idempotency_key', 'slot_id', 'patient_id', 'accepted_price_xaf']
             <> '{}'::jsonb then
            raise exception 'unknown field' using errcode = '22023';
          end if;
          v_entity_id := (v_payload ->> 'id')::uuid;
          v_patient := (v_payload ->> 'patient_id')::uuid;
          v_answer := api.request_appointment(v_entity_id, (v_payload ->> 'idempotency_key')::uuid,
            (v_payload ->> 'slot_id')::uuid, v_patient, (v_payload ->> 'accepted_price_xaf')::integer,
            p_device_id, v_client_time);
          if v_answer ? 'code' then
            v_state := 'rejected'; v_reason := private.sync_reason(v_answer ->> 'code', 'NOT_ACCEPTED');
          else
            v_state := 'applied';
            v_audit_patient := v_patient; -- booking accepted it: the caller acts for this existing patient
          end if;

        elsif v_entity in ('household', 'patient_profile', 'appointment_request') then
          v_state := 'rejected'; v_reason := 'UNSUPPORTED_OP';
        else
          v_state := 'rejected'; v_reason := 'UNSUPPORTED_ENTITY';
        end if;
      exception
        when insufficient_privilege then
          v_state := 'rejected'; v_reason := 'NOT_ALLOWED';
        when data_exception then
          v_state := 'rejected'; v_reason := private.sync_reason(sqlerrm, 'INVALID_PAYLOAD');
        when integrity_constraint_violation then
          get stacked diagnostics v_constraint = constraint_name;
          v_state := 'rejected';
          v_reason := case
            when v_constraint = 'identity_correction_one_pending' then 'CORRECTION_PENDING'
            when v_constraint in ('household_pkey', 'appointment_pkey') then 'ID_EXISTS'
            else private.sync_reason(sqlerrm, 'INVALID_PAYLOAD') end;
      end;
    end if;

    -- A malformed operation is stored under server-made ids, so resending it can never clash; the device still
    -- gets its own op_id back in the answer.
    v_store_id := case when v_parsed then v_op_id else gen_random_uuid() end;
    v_store_key := case when v_parsed then v_key else 'invalid-' || gen_random_uuid() end;
    begin
      insert into sync.operation (id, device_id, user_account_id, idempotency_key, local_sequence, schema_version,
        entity_table, entity_id, base_row_version, op, payload_sha256, state, reason_code, result, applied_at,
        client_created_at)
      values (v_store_id, p_device_id, auth.uid(), v_store_key, coalesce(v_seq, 0), coalesce(v_schema, 1), v_table,
        coalesce(v_entity_id, '00000000-0000-0000-0000-000000000000'::uuid), v_base, v_op_kind, v_hash, v_state,
        v_reason, jsonb_build_object('row_version', v_version, 'server_version', v_server_version,
          'review_id', v_review),
        case when v_state = 'applied' then now() end, v_client_time);
    exception when unique_violation then
      -- A change that was applied must be logged: abort the batch so the device retries and gets "duplicate".
      if v_state <> 'rejected' then
        raise;
      end if;
      v_results := v_results || jsonb_build_object('op_id', v_op_id, 'status', 'rejected',
        'reason_code', 'IDEMPOTENCY_MISMATCH', 'remedy', 'sync.remedy.IDEMPOTENCY_MISMATCH');
      continue;
    end;

    if v_state = 'conflict' then
      insert into sync.conflict (operation_id, entity_table, entity_id, fields, server_row_version, review_table,
        review_id)
      values (v_store_id, v_table, v_entity_id, coalesce(v_fields, '{}'), v_server_version,
        case when v_review is not null then 'patient.identity_correction' end, v_review);
    end if;

    perform private.log_event(
      case v_op_kind when 'insert' then 'create' when 'field_update' then 'amend' else 'create' end,
      split_part(v_table, '.', 1), coalesce(nullif(split_part(v_table, '.', 2), ''), 'unknown'),
      v_entity_id, v_audit_patient, p_reason => 'sync:' || v_state || coalesce(':' || v_reason, ''),
      p_outcome => case when v_state = 'rejected' then 'denied' else 'success' end,
      p_device_id => p_device_id);

    v_results := v_results || jsonb_build_object(
      'op_id', v_op_id, 'entity_id', v_entity_id,
      'status', case v_state when 'applied' then 'accepted' else v_state end,
      'reason_code', v_reason, 'remedy', case when v_reason is not null then 'sync.remedy.' || v_reason end,
      'row_version', v_version, 'server_version', v_server_version, 'review_id', v_review, 'received_at', now());
  end loop;

  update identity.device_registration set last_sync_at = now() where id = p_device_id;
  return jsonb_build_object('results', v_results, 'received_at', now());
end;
$$;
revoke execute on function api.sync_batch(uuid, jsonb) from public, anon;
grant execute on function api.sync_batch(uuid, jsonb) to authenticated;
