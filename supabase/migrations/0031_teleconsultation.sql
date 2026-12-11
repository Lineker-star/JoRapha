-- 0031 — Teleconsultation: video/audio room access, secure messages per appointment, the consultation queue
-- (playbook Step 3.2, PRD-ID-004, ADR-007).
--
--   1. private.consultation_side: who takes part in a remote appointment — its clinician (own active role, two-step
--      sign-in), the patient, or a caregiver with view_record. Nobody else, not even other staff of the facility.
--   2. api.consultation_join: the room of a confirmed video/audio appointment, only from 15 minutes before its start
--      to 30 minutes after its planned end (DRAFT window). The livekit-token Edge Function calls it AS THE CALLER and
--      only then signs a LiveKit token for that room (2-hour expiry at most, recording never granted). Room and
--      participant names carry no personal data (ADR-007, ADR-004: LiveKit Cloud is a processor).
--      Each join is recorded (scheduling.consultation_join) and audited.
--   3. clinical.consultation_message: an append-only message thread per appointment (video, audio and chat), clearly
--      separate from the live call. Messages can be sent while the appointment is confirmed or under way and for 72
--      hours after it is completed (store-and-forward, DRAFT). Delivered by Realtime (RLS applies); every read
--      through the api is audited. Attachments (PDF/JPEG/PNG, 10 MB) go to a private bucket and follow the same
--      malware-scanner gate as credential documents (provider.evidence_upload_gate): closed until it is approved.
--   4. api.consultation_queue: the clinician's patients waiting today (arrived, or in the video/audio room), with
--      channel and waiting time.
--
-- Notices carry ids and a template only (no message text). DRAFT values for clinical governance: the join window, the
-- 72-hour messaging window, caregivers needing view_record (docs/build-status.md).

-- ── 1. Who takes part ───────────────────────────────────────────────────────────────────────────
create or replace function private.consultation_side(p_appointment_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.owns_practitioner_role(a.practitioner_role_id) and identity.aal2()
         and private.role_bookable(a.practitioner_role_id) then 'clinician'
    when private.is_self_patient(a.patient_id) then 'patient'
    when private.is_caregiver_of(a.patient_id, 'view_record') then 'caregiver'
  end
  from scheduling.appointment as a
  where a.id = p_appointment_id and a.channel <> 'in_person' and private.caller_active();
$$;
revoke execute on function private.consultation_side(uuid) from public, anon;
-- Used by the message and storage policies, with the caller's own privileges.
grant execute on function private.consultation_side(uuid) to authenticated;

-- Messages may be written while the appointment is confirmed or under way, and for 72 hours after its planned end
-- once it is completed (DRAFT).
create or replace function private.messaging_open(p_appointment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.consultation_side(p_appointment_id) is not null and exists (
    select 1 from scheduling.appointment as a
    where a.id = p_appointment_id and a.channel <> 'in_person'
      and (a.status in ('confirmed', 'checked_in', 'in_progress')
           or (a.status = 'completed' and a.ends_at > now() - interval '72 hours')));
$$;
revoke execute on function private.messaging_open(uuid) from public, anon;
grant execute on function private.messaging_open(uuid) to authenticated;

-- ── 2. Joining the video/audio room ─────────────────────────────────────────────────────────────
create table if not exists scheduling.consultation_join (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references scheduling.appointment (id),
  side text not null check (side in ('patient', 'caregiver', 'clinician')),
  user_id uuid not null references identity.user_account (id),
  joined_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table scheduling.consultation_join is
  'Each time someone was let into the video/audio room (append-only). Read only through api functions.';
create index if not exists consultation_join_appt_idx on scheduling.consultation_join (appointment_id, joined_at);
select private.add_row_triggers('scheduling.consultation_join', '{}');
alter table scheduling.consultation_join enable row level security;
alter table scheduling.consultation_join force row level security;
-- No grant and no policy: only the api functions below read or write it.
revoke all on scheduling.consultation_join from public, anon, authenticated;
grant select on scheduling.consultation_join to service_role;

/*
 * The room of a remote appointment for its participant. Refused: anyone else ({"error":"not_allowed"}, audited), an in-person or
 * chat appointment (WRONG_CHANNEL), outside the window or not confirmed (NOT_NOW). The answer has no personal data:
 * a room name made from the appointment id and a participant name made from the side and a one-way hash.
 */
create or replace function api.consultation_join(p_appointment_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_a scheduling.appointment;
  v_side text;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_a from scheduling.appointment as a where a.id = p_appointment_id;
  v_side := case when v_a.id is not null then private.consultation_side(v_a.id) end;
  if v_side is null then
    -- Answer instead of raising, so the audit row of the refusal is kept (probing leaves a trace).
    perform private.log_event('read', 'scheduling', 'appointment', null, p_reason => 'teleconsultation_join',
      p_outcome => 'denied');
    return jsonb_build_object('error', 'not_allowed');
  end if;
  if v_a.channel not in ('video', 'audio') then
    raise exception 'WRONG_CHANNEL' using errcode = '22023';
  end if;
  -- A consultation under way can always be rejoined (a dropped line, an overrun); otherwise the DRAFT window.
  if v_a.status not in ('confirmed', 'checked_in', 'in_progress')
     or now() < v_a.starts_at - interval '15 minutes'
     or (v_a.status <> 'in_progress' and now() > v_a.ends_at + interval '30 minutes') then
    raise exception 'NOT_NOW' using errcode = '22023';
  end if;
  insert into scheduling.consultation_join (appointment_id, side, user_id) values (v_a.id, v_side, auth.uid());
  perform private.log_event('read', 'scheduling', 'appointment', v_a.id, v_a.patient_id,
    p_reason => 'teleconsultation_join', p_actor_role => v_side, p_purpose_of_use => 'care');
  return jsonb_build_object(
    'room', 'jr-' || replace(v_a.id::text, '-', ''),
    'identity', v_side || '-' || substr(md5(auth.uid()::text || v_a.id::text), 1, 12),
    'side', v_side,
    'channel', v_a.channel,
    'starts_at', v_a.starts_at,
    'ends_at', v_a.ends_at,
    'expires_at', case when v_a.status = 'in_progress' then now() + interval '2 hours'
      else least(now() + interval '2 hours', v_a.ends_at + interval '30 minutes') end);
end;
$$;
revoke execute on function api.consultation_join(uuid) from public, anon;
grant execute on function api.consultation_join(uuid) to authenticated;

-- ── 3. Messages ─────────────────────────────────────────────────────────────────────────────────
create table if not exists clinical.consultation_message (
  id uuid primary key, -- client-generated (OFF-004)
  appointment_id uuid not null references scheduling.appointment (id),
  patient_id uuid not null references patient.patient (id),
  sender_user_id uuid not null references identity.user_account (id),
  sender_side text not null check (sender_side in ('patient', 'caregiver', 'clinician')),
  body text check (char_length(body) between 1 and 4000),
  attachment_path text unique,
  attachment_name text check (char_length(attachment_name) between 1 and 200),
  attachment_mime text check (attachment_mime in ('application/pdf', 'image/jpeg', 'image/png')),
  attachment_size integer check (attachment_size between 1 and 10485760),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint message_not_empty check (body is not null or attachment_path is not null),
  constraint message_attachment_complete check (
    (attachment_path is null) = (attachment_mime is null) and (attachment_path is null) = (attachment_size is null))
);
comment on table clinical.consultation_message is
  'Secure messages of one remote appointment (append-only). Written only through api.send_consultation_message.';
create index if not exists consultation_message_appt_idx on clinical.consultation_message (appointment_id, created_at);
select private.add_row_triggers('clinical.consultation_message', '{}');
alter table clinical.consultation_message enable row level security;
alter table clinical.consultation_message force row level security;
revoke all on clinical.consultation_message from public, anon, authenticated;
grant select on clinical.consultation_message to authenticated, service_role;
drop policy if exists consultation_message_select on clinical.consultation_message;
-- The participants of the appointment only (Realtime delivery applies this policy too).
create policy consultation_message_select on clinical.consultation_message for select to authenticated
  using (private.consultation_side(appointment_id) is not null);

-- Realtime delivery of new messages (the subscriber's RLS applies). Skipped where Realtime is not installed.
do $do$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                     and schemaname = 'clinical' and tablename = 'consultation_message') then
    execute 'alter publication supabase_realtime add table clinical.consultation_message';
  end if;
end;
$do$;

-- Notices: ids and a template only, never the message.
alter table notification.outbox drop constraint if exists outbox_template_code_check;
alter table notification.outbox add constraint outbox_template_code_check check (template_code in (
  'credential_expiring', 'credential_expired', 'verification_decision', 'practitioner_activated',
  'affiliation_requested', 'affiliation_decided', 'affiliation_withdrawn', 'role_ended', 'practitioner_suspended',
  'staff_activated', 'document_quarantined', 'directory_held', 'directory_dropped', 'directory_removal',
  'directory_restored', 'caregiver_requested', 'caregiver_decided', 'identity_correction_decided',
  'availability_requested', 'availability_decided', 'appointment_requested', 'appointment_confirmed',
  'appointment_declined', 'appointment_cancelled', 'appointment_reminder_24h', 'appointment_reminder_1h',
  'referral_received', 'referral_status', 'referral_unanswered', 'prescription_cancelled', 'consultation_message'));

-- Attachments open only with the malware scanner (same gate as credential documents).
create or replace function private.consultation_uploads_open()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select g.uploads_enabled from provider.evidence_upload_gate as g limit 1), false);
$$;
revoke execute on function private.consultation_uploads_open() from public, anon;
grant execute on function private.consultation_uploads_open() to authenticated;

-- <appointment_id>/<message_id>.<ext> → the appointment, or null for any other name.
create or replace function private.consultation_attachment_appointment(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$'
    then split_part(p_name, '/', 1)::uuid end;
$$;
revoke execute on function private.consultation_attachment_appointment(text) from public, anon;
grant execute on function private.consultation_attachment_appointment(text) to authenticated;

/*
 * Send a message (text, an attachment already uploaded, or both). The id comes from the device: sending it again
 * returns the same message (OFF-004). Refused: not a participant (NOT_ALLOWED), thread closed (NOT_NOW), uploads
 * closed (UPLOADS_CLOSED), attachment missing or not in this message's place (FILE_MISSING).
 */
create or replace function api.send_consultation_message(p_id uuid, p_appointment_id uuid, p_body text,
  p_attachment_name text default null, p_with_attachment boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_a scheduling.appointment;
  v_side text;
  v_existing clinical.consultation_message;
  v_body text := nullif(trim(p_body), '');
  v_path text;
  v_mime text;
  v_size bigint;
  v_clinician uuid;
begin
  if auth.uid() is null or not private.caller_active() or p_id is null then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_a from scheduling.appointment as a where a.id = p_appointment_id;
  v_side := case when v_a.id is not null then private.consultation_side(v_a.id) end;
  if v_side is null then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_existing from clinical.consultation_message as m where m.id = p_id;
  if v_existing.id is not null then
    -- A retry is the same message; different content under the same id is refused, never reported as sent.
    if v_existing.sender_user_id = auth.uid() and v_existing.appointment_id = v_a.id
       and v_existing.body is not distinct from v_body
       and (v_existing.attachment_path is not null) = coalesce(p_with_attachment, false) then
      return jsonb_build_object('id', v_existing.id, 'created_at', v_existing.created_at);
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if not private.messaging_open(v_a.id) then
    raise exception 'NOT_NOW' using errcode = '22023';
  end if;
  if p_with_attachment then
    if not private.consultation_uploads_open() then
      raise exception 'UPLOADS_CLOSED' using errcode = '22023';
    end if;
    select o.name, o.metadata ->> 'mimetype', (o.metadata ->> 'size')::bigint into v_path, v_mime, v_size
    from storage.objects as o
    where o.bucket_id = 'consultation-attachments' and o.name like v_a.id::text || '/' || p_id::text || '.%'
      and o.owner_id = auth.uid()::text
    limit 1;
    if v_path is null or v_size is null then
      raise exception 'FILE_MISSING' using errcode = '22023';
    end if;
    -- The bucket only accepts these three types; the name's extension decides when the metadata has none.
    v_mime := coalesce(v_mime, case right(v_path, 3) when 'pdf' then 'application/pdf' when 'jpg' then 'image/jpeg'
      when 'png' then 'image/png' end);
  end if;
  begin
    insert into clinical.consultation_message (id, appointment_id, patient_id, sender_user_id, sender_side, body,
      attachment_path, attachment_name, attachment_mime, attachment_size)
    values (p_id, v_a.id, v_a.patient_id, auth.uid(), v_side, v_body, v_path,
      case when v_path is not null then coalesce(nullif(trim(p_attachment_name), ''), 'document') end,
      v_mime, v_size);
  exception
    when check_violation or not_null_violation then
      raise exception 'INVALID' using errcode = '22023';
    when unique_violation then
      -- Two copies of the same retry arrived together: answer like a retry if it is the same message.
      select * into v_existing from clinical.consultation_message as m where m.id = p_id;
      if v_existing.sender_user_id = auth.uid() and v_existing.appointment_id = v_a.id
         and v_existing.body is not distinct from v_body then
        return jsonb_build_object('id', v_existing.id, 'created_at', v_existing.created_at);
      end if;
      raise exception 'ID_EXISTS' using errcode = '23505';
  end;
  perform private.log_event('create', 'clinical', 'consultation_message', p_id, v_a.patient_id,
    p_actor_role => v_side, p_purpose_of_use => 'care');
  -- Tell the other side (ids and a template only).
  if v_side = 'clinician' then
    perform private.notify_patient_side(v_a.patient_id, 'consultation_message', 'scheduling.appointment', v_a.id);
  else
    select pe.user_account_id into v_clinician
    from provider.practitioner_role as r
    join provider.practitioner as pr on pr.id = r.practitioner_id
    join identity.person as pe on pe.id = pr.person_id
    where r.id = v_a.practitioner_role_id;
    if v_clinician is not null then
      perform private.notify(v_clinician, 'consultation_message', 'scheduling.appointment', v_a.id,
        private.douala_date(now()));
    end if;
  end if;
  return jsonb_build_object('id', p_id, 'created_at', now());
end;
$$;
revoke execute on function api.send_consultation_message(uuid, uuid, text, text, boolean) from public, anon;
grant execute on function api.send_consultation_message(uuid, uuid, text, text, boolean) to authenticated;

-- The thread of one appointment for its participants, oldest first (at most 500). Each read is audited.
create or replace function api.consultation_messages(p_appointment_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_a scheduling.appointment;
  v_side text;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_a from scheduling.appointment as a where a.id = p_appointment_id;
  v_side := case when v_a.id is not null then private.consultation_side(v_a.id) end;
  if v_side is null then
    perform private.log_event('read', 'clinical', 'consultation_message', null, p_outcome => 'denied');
    return jsonb_build_object('error', 'not_allowed');
  end if;
  perform private.log_event('read', 'clinical', 'consultation_message', v_a.id, v_a.patient_id,
    p_actor_role => v_side, p_purpose_of_use => 'care');
  return jsonb_build_object(
    'side', v_side,
    'channel', v_a.channel,
    'status', v_a.status,
    'starts_at', v_a.starts_at,
    'ends_at', v_a.ends_at,
    'can_send', private.messaging_open(v_a.id),
    'uploads_open', private.consultation_uploads_open(),
    'clinician', private.role_display(v_a.practitioner_role_id),
    'organization_phone', (select o.phone from provider.organization as o where o.id = v_a.organization_id),
    'organization', (select o.name from provider.organization as o where o.id = v_a.organization_id),
    -- Who the appointment is for, on every screen (wrong-patient protection).
    'patient', (select jsonb_build_object('family_name', pe.family_name, 'given_names', pe.given_names,
        'birth_date', pe.birth_date, 'birth_date_precision', pe.birth_date_precision, 'sex', pe.sex,
        'jorapha_id', pa.jorapha_id)
      from patient.patient as pa join identity.person as pe on pe.id = pa.person_id where pa.id = v_a.patient_id),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'sender_side', m.sender_side, 'mine', m.sender_user_id = auth.uid(), 'body', m.body,
        'sender_name', case when m.sender_side = 'clinician' then private.role_display(v_a.practitioner_role_id)
          else (select concat_ws(' ', upper(pe.family_name), pe.given_names) from identity.person as pe
                where pe.user_account_id = m.sender_user_id limit 1) end,
        'relationship', case when m.sender_side = 'caregiver' then (
          select rp.relationship from patient.related_person as rp join identity.person as pe on pe.id = rp.person_id
          where rp.patient_id = v_a.patient_id and pe.user_account_id = m.sender_user_id limit 1) end,
        'attachment', case when m.attachment_path is not null then jsonb_build_object(
          'path', m.attachment_path, 'name', m.attachment_name, 'mime', m.attachment_mime,
          'size', m.attachment_size) end,
        'created_at', m.created_at) order by m.created_at, m.id)
      from (select * from clinical.consultation_message as x where x.appointment_id = v_a.id
            order by x.created_at desc limit 500) as m), '[]'::jsonb));
end;
$$;
revoke execute on function api.consultation_messages(uuid) from public, anon;
grant execute on function api.consultation_messages(uuid) to authenticated;

-- Private bucket for attachments.
do $do$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'storage schema not present: consultation-attachments bucket not created';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('consultation-attachments', 'consultation-attachments', false, 10485760,
          array['application/pdf', 'image/jpeg', 'image/png'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
  -- Upload: a participant, while the thread is open and uploads are open, into <appointment_id>/<message_id>.<ext>.
  execute 'drop policy if exists consultation_attachments_insert on storage.objects';
  execute $p$
    create policy consultation_attachments_insert on storage.objects for insert to authenticated
    with check (
      bucket_id = 'consultation-attachments'
      and private.consultation_attachment_appointment(name) is not null
      and private.consultation_side(private.consultation_attachment_appointment(name)) is not null
      and private.messaging_open(private.consultation_attachment_appointment(name))
      and private.consultation_uploads_open()
    )$p$;
  -- Read: participants, and only files attached to a sent message. No update or delete policy (append-only).
  execute 'drop policy if exists consultation_attachments_select on storage.objects';
  execute $p$
    create policy consultation_attachments_select on storage.objects for select to authenticated
    using (
      bucket_id = 'consultation-attachments'
      and private.consultation_attachment_appointment(name) is not null
      and private.consultation_side(private.consultation_attachment_appointment(name)) is not null
      and exists (select 1 from clinical.consultation_message as m where m.attachment_path = name)
    )$p$;
end;
$do$;

-- ── 4. The consultation queue ───────────────────────────────────────────────────────────────────
/*
 * Today's remote and in-person appointments of the clinician's active roles that are confirmed, arrived or under way,
 * with who is waiting and since when: arrived (checked in) or asked to join the video/audio room (the time of the last
 * join, not live presence in the room). Each patient shown is audited.
 */
create or replace function api.consultation_queue()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
  v_day_start timestamptz := (private.douala_date(now())::timestamp at time zone 'Africa/Douala');
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  with q as (
    select a.*,
      (select max(j.joined_at) from scheduling.consultation_join as j
       where j.appointment_id = a.id and j.side in ('patient', 'caregiver')) as patient_joined_at,
      (select max(j.joined_at) from scheduling.consultation_join as j
       where j.appointment_id = a.id and j.side = 'clinician') as clinician_joined_at
    from scheduling.appointment as a
    where private.owns_practitioner_role(a.practitioner_role_id) and private.role_bookable(a.practitioner_role_id)
      and a.status in ('confirmed', 'checked_in', 'in_progress')
      and a.starts_at >= v_day_start - interval '3 hours' and a.starts_at < v_day_start + interval '1 day'
  ), w as (
    select q.*,
      case when q.status = 'checked_in' then q.status_changed_at
           when q.status = 'confirmed' and q.patient_joined_at > q.starts_at - interval '15 minutes'
             then q.patient_joined_at end as waiting_since,
      private.log_event('read', 'scheduling', 'appointment', q.id, q.patient_id, p_reason => 'consultation_queue',
        p_actor_role => 'clinician', p_purpose_of_use => 'care') as audit_id
    from q
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'appointment_id', w.id, 'channel', w.channel, 'status', w.status, 'starts_at', w.starts_at,
      'ends_at', w.ends_at, 'encounter_id', w.encounter_id, 'waiting_since', w.waiting_since,
      'patient_joined_at', w.patient_joined_at,
      'clinician_joined_at', w.clinician_joined_at,
      'patient', jsonb_build_object('family_name', pe.family_name, 'given_names', pe.given_names,
        'birth_date', pe.birth_date, 'birth_date_precision', pe.birth_date_precision, 'sex', pe.sex,
        'jorapha_id', pa.jorapha_id))
      order by (w.status = 'in_progress') desc, w.waiting_since nulls last, w.starts_at), '[]'::jsonb)
  into v_rows
  from w
  join patient.patient as pa on pa.id = w.patient_id
  join identity.person as pe on pe.id = pa.person_id;
  return jsonb_build_object('as_of', now(), 'queue', v_rows);
end;
$$;
revoke execute on function api.consultation_queue() from public, anon;
grant execute on function api.consultation_queue() to authenticated;
