-- 0044: support requests (BR-009, PRD §5 platform support) and incidents (PRD-ID-014).
--
-- Decisions (recommended options; the owner asked on 2026-12-12 to build the remaining PRD features):
--   1. Anyone signed in can write to the support team and follow the answer. The form asks not to write health
--      information; staff can open a request only with two-step sign-in, and each opening is audited.
--   2. Support staff see the request and the name the person gave in their profile, never the health record.
--   3. Messages are append-only. A staff note (internal) is never shown to the person.
--   4. Complaints and problems with care go to platform admins only, so that a complaint about support is not answered
--      by support. Support can pass any other request to the admins, and then no longer sees it.
--   5. Incidents are recorded by platform staff and followed by platform admins. Every step is an append-only entry.
--      Incident texts must not name patients: the form says so. Admins are told when an incident is recorded, becomes
--      high or critical, or is opened again; the person who saves learns whether anybody else was told.
--   6. Notices carry no content: "you have an answer", never which one. Each is tied to a message or an entry, so that
--      a second one on the same day is told too.
--   7. Requests to answer are sorted by how long the person has waited since the first unanswered message.
--   8. An admin can hide a message or a subject (for example health information typed by mistake), with a reason. The original stays
--      in the database and is shown on no screen.

create schema if not exists support;
revoke all on schema support from public, anon, authenticated;

-- ── 1. Notices: the full list of 0043, plus three codes and two tables ─────────────────────────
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
  'support_received', 'support_answered', 'incident_opened'));
alter table notification.outbox drop constraint if exists outbox_entity_table_check;
alter table notification.outbox add constraint outbox_entity_table_check check (entity_table in (
  'provider.credential', 'provider.practitioner', 'provider.verification_review', 'provider.affiliation',
  'provider.practitioner_role', 'provider.directory_state', 'provider.directory_removal',
  'patient.related_person', 'patient.identity_correction', 'patient.access_request',
  'scheduling.availability_rule', 'scheduling.appointment', 'referral.referral', 'clinical.medication_request',
  'clinical.service_request', 'pharmacy.prescription_routing', 'billing.invoice', 'clinical.follow_up',
  'support.request', 'support.message', 'support.incident_entry'));

-- Whether somebody was told about a given message or entry.
create index if not exists outbox_entity_idx on notification.outbox (entity_table, entity_id);

-- ── 2. Support requests ────────────────────────────────────────────────────────────────────────
create table if not exists support.request (
  id uuid primary key, -- client-generated (OFF-004)
  number bigint generated always as identity unique,
  requester_user_id uuid not null references identity.user_account (id),
  category text not null check (category in (
    'account', 'appointment', 'payment', 'record', 'facility', 'privacy', 'care', 'complaint', 'technical', 'other')),
  subject text not null check (char_length(subject) between 3 and 120),
  subject_hidden_at timestamptz,
  subject_hidden_by uuid references identity.user_account (id),
  subject_hidden_reason text check (char_length(subject_hidden_reason) between 5 and 200),
  -- waiting: the team answered and waits for the person.
  status text not null default 'open' check (status in ('open', 'waiting', 'closed')),
  -- Only platform admins may open it (decision 4).
  admins_only boolean not null,
  assigned_to uuid references identity.user_account (id),
  -- Since when the person waits for an answer: the first message that has none.
  waiting_since timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint request_subject_hidden check ((subject_hidden_at is null) = (subject_hidden_by is null)
    and (subject_hidden_at is null) = (subject_hidden_reason is null)),
  constraint request_closed check ((status = 'closed') = (closed_at is not null))
);
comment on table support.request is 'Questions and complaints to the platform team (BR-009). No health data is asked for.';
create index if not exists request_requester_idx on support.request (requester_user_id, last_message_at desc);
create index if not exists request_queue_idx on support.request (status, waiting_since);
create index if not exists request_assigned_idx on support.request (assigned_to);
select private.add_row_triggers('support.request', array['status', 'admins_only', 'assigned_to', 'waiting_since',
  'subject_hidden_at', 'subject_hidden_by', 'subject_hidden_reason',
  'last_message_at', 'closed_at']);

create table if not exists support.message (
  id uuid primary key, -- client-generated (OFF-004)
  -- Order within a request: written while the request is locked.
  seq bigint generated always as identity,
  request_id uuid not null references support.request (id),
  author_user_id uuid not null references identity.user_account (id),
  from_staff boolean not null,
  internal boolean not null default false,
  body text not null check (char_length(body) between 2 and 2000),
  hidden_at timestamptz,
  hidden_by uuid references identity.user_account (id),
  hidden_reason text check (char_length(hidden_reason) between 5 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint message_internal_staff check (from_staff or not internal),
  constraint message_hidden check ((hidden_at is null) = (hidden_by is null)
    and (hidden_at is null) = (hidden_reason is null))
);
comment on table support.message is 'Append-only messages of a support request. internal: a staff note, never shown to the person.';
create index if not exists message_request_idx on support.message (request_id, seq);
create index if not exists message_author_idx on support.message (author_user_id, created_at);
select private.add_row_triggers('support.message', array['hidden_at', 'hidden_by', 'hidden_reason']);

-- ── 3. Incidents ───────────────────────────────────────────────────────────────────────────────
create table if not exists support.incident (
  id uuid primary key, -- client-generated
  number bigint generated always as identity unique,
  kind text not null check (kind in ('clinical_safety', 'privacy', 'security', 'outage', 'other')),
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  title text not null check (char_length(title) between 3 and 120),
  status text not null default 'open' check (status in ('open', 'investigating', 'resolved')),
  request_id uuid references support.request (id),
  noticed_at timestamptz not null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint incident_resolved check ((status = 'resolved') = (resolved_at is not null))
);
comment on table support.incident is 'Clinical, privacy, security and service incidents (BRS: recorded and investigated). Never names a patient.';
create index if not exists incident_status_idx on support.incident (status, created_at desc);
create index if not exists incident_request_idx on support.incident (request_id);
select private.add_row_triggers('support.incident', array['kind', 'severity', 'status', 'resolved_at']);
create or replace trigger c_status_transition before update on support.incident
  for each row execute function private.guard_status_transition('status', 'open>investigating', 'open>resolved',
    'investigating>resolved', 'resolved>investigating');

create table if not exists support.incident_entry (
  id uuid primary key, -- client-generated
  incident_id uuid not null references support.incident (id),
  author_user_id uuid not null references identity.user_account (id),
  kind text not null check (kind in ('clinical_safety', 'privacy', 'security', 'outage', 'other')),
  status text not null check (status in ('open', 'investigating', 'resolved')),
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  body text not null check (char_length(body) between 5 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table support.incident_entry is 'Append-only history of an incident: what was found or done, with the kind, status and severity set then.';
create index if not exists incident_entry_idx on support.incident_entry (incident_id, created_at);
create index if not exists incident_entry_author_idx on support.incident_entry (author_user_id);
select private.add_row_triggers('support.incident_entry', '{}'::text[]);

do $$
declare
  v_t text;
begin
  foreach v_t in array array['request', 'message', 'incident', 'incident_entry'] loop
    execute format('alter table support.%I enable row level security', v_t);
    execute format('alter table support.%I force row level security', v_t);
    -- No policies and no grants for any API role: the api functions are the only way in.
    execute format('revoke all on support.%I from public, anon, authenticated', v_t);
  end loop;
end;
$$;
revoke all on all sequences in schema support from public, anon, authenticated;

-- ── 4. Who may do what ─────────────────────────────────────────────────────────────────────────
-- Platform staff with two-step sign-in. Some requests are for platform admins only (decision 4).
create or replace function private.support_staff(p_admins_only boolean default false)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and private.caller_active() and identity.aal2()
    and (identity.has_role('platform_admin')
         or (identity.has_role('platform_support') and not p_admins_only));
$$;

-- Notifies the platform staff who may open the request, except the person who acts. Returns how many were told.
create or replace function private.notify_platform(p_template text, p_entity_table text, p_entity_id uuid,
  p_admins_only boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_told integer := 0;
begin
  for v_user in
    select distinct m.user_account_id from identity.membership as m
    join identity.user_account as u on u.id = m.user_account_id and u.status = 'active'
    where (m.role = 'platform_admin' or (m.role = 'platform_support' and not p_admins_only))
      and m.status = 'active' and m.valid_from <= now() and (m.valid_to is null or m.valid_to > now())
      and m.user_account_id is distinct from auth.uid()
  loop
    perform private.notify(v_user, p_template, p_entity_table, p_entity_id, private.douala_date(now()));
    v_told := v_told + 1;
  end loop;
  return v_told;
end;
$$;

-- The name a person gave in their profile, or null. Never an email or a phone number.
create or replace function private.person_name(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(concat_ws(' ', pe.given_names, pe.family_name), '') from identity.person as pe
  where pe.user_account_id = p_user_id limit 1;
$$;

create or replace function private.support_request_json(p_r support.request, p_staff boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', p_r.id, 'number', p_r.number, 'category', p_r.category,
      'subject', case when p_r.subject_hidden_at is null then p_r.subject end,
      'status', p_r.status, 'created_at', p_r.created_at, 'last_message_at', p_r.last_message_at)
    || case when p_staff then jsonb_build_object('requester_name', private.person_name(p_r.requester_user_id),
         'assigned_name', private.person_name(p_r.assigned_to), 'assigned_to_me', p_r.assigned_to = auth.uid(),
         'assigned', p_r.assigned_to is not null, 'admins_only', p_r.admins_only, 'waiting_since', p_r.waiting_since,
         'unanswered', (select count(*) from support.message as m where m.request_id = p_r.id and not m.from_staff
           and p_r.status = 'open' and m.created_at >= p_r.waiting_since)) else '{}'::jsonb end;
$$;
revoke execute on function private.support_staff(boolean), private.notify_platform(text, text, uuid, boolean),
  private.person_name(uuid), private.support_request_json(support.request, boolean)
  from public, anon, authenticated;

-- ── 5. The person's side ───────────────────────────────────────────────────────────────────────
-- Opens a request with its first message. A resend with the same ids gives the same request back.
create or replace function api.open_support_request(p_id uuid, p_message_id uuid, p_category text, p_subject text,
  p_body text, p_client_created_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r support.request;
  v_subject text := trim(coalesce(p_subject, ''));
  v_body text := trim(coalesce(p_body, ''));
  v_admins_only boolean := coalesce(p_category in ('complaint', 'care'), false);
begin
  if p_id is null or p_message_id is null or auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  -- One at a time per person: the limits below count what is already there.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('support:' || auth.uid()::text, 0));
  select * into v_r from support.request as r where r.id = p_id;
  if v_r.id is not null then
    if v_r.requester_user_id = auth.uid() and v_r.category = p_category and v_r.subject = v_subject and exists (
      select 1 from support.message as m where m.id = p_message_id and m.request_id = p_id and m.body = v_body) then
      return jsonb_build_object('id', v_r.id, 'number', v_r.number, 'replayed', true,
        'told', (select count(*) from notification.outbox as o where o.entity_table = 'support.message'
          and o.entity_id = p_message_id));
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if exists (select 1 from support.message as m where m.id = p_message_id) then
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if p_category is null or p_category not in ('account', 'appointment', 'payment', 'record', 'facility', 'privacy',
      'care', 'complaint', 'technical', 'other')
     or char_length(v_subject) not between 3 and 120 or char_length(v_body) not between 2 and 2000 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  -- Open questions never keep anyone from a complaint or from reporting a problem with care.
  if (not v_admins_only and (select count(*) from support.request as r where r.requester_user_id = auth.uid()
        and r.status <> 'closed' and r.category not in ('complaint', 'care')) >= 5)
     or (select count(*) from support.request as r where r.requester_user_id = auth.uid()
         and r.admins_only = v_admins_only and r.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'TOO_MANY' using errcode = '22023';
  end if;
  insert into support.request (id, requester_user_id, category, subject, admins_only, client_created_at)
  values (p_id, auth.uid(), p_category, v_subject, v_admins_only, p_client_created_at) returning * into v_r;
  insert into support.message (id, request_id, author_user_id, from_staff, body, client_created_at)
  values (p_message_id, p_id, auth.uid(), false, v_body, p_client_created_at);
  perform private.log_event('create', 'support', 'request', p_id);
  -- told 0: nobody can read it for now, and the page says so.
  return jsonb_build_object('id', p_id, 'number', v_r.number,
    'told', private.notify_platform('support_received', 'support.message', p_message_id, v_admins_only));
end;
$$;

create or replace function api.my_support_requests()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(private.support_request_json(r, false)
      order by (r.status = 'closed'), r.last_message_at desc)
    from (select * from support.request as q where q.requester_user_id = auth.uid()
          order by q.last_message_at desc limit 100) as r), '[]'::jsonb);
end;
$$;

-- ── 6. Both sides ──────────────────────────────────────────────────────────────────────────────
-- One request with its messages. The person never sees staff notes or staff names; a staff opening is audited.
create or replace function api.support_thread(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_r support.request;
  v_mine boolean;
begin
  select * into v_r from support.request as r where r.id = p_id;
  v_mine := v_r.id is not null and v_r.requester_user_id = auth.uid() and private.caller_active();
  if v_r.id is null or not (v_mine or private.support_staff(v_r.admins_only)) then
    perform private.log_event('read', 'support', 'request', p_id, p_outcome => 'denied');
    return jsonb_build_object('error', 'not_allowed');
  end if;
  if not v_mine then
    perform private.log_event('read', 'support', 'request', p_id, p_actor_role => 'platform_staff');
  end if;
  -- On one's own request one is always the person, whatever other role one has.
  return jsonb_build_object('mine', v_mine, 'request', private.support_request_json(v_r, not v_mine),
    'messages', (select jsonb_agg(jsonb_build_object('id', m.id, 'from_staff', m.from_staff, 'internal', m.internal,
        'hidden', m.hidden_at is not null, 'body', case when m.hidden_at is null then m.body end,
        'created_at', m.created_at)
        || case when v_mine then '{}'::jsonb else jsonb_build_object('author_name', private.person_name(m.author_user_id)) end
      order by m.seq)
      from support.message as m where m.request_id = v_r.id and not (v_mine and m.internal)));
end;
$$;

-- A message from the person (which opens the request again) or an answer or note from the team. p_last_seen_id: the last
-- message the team member had on screen. When the person wrote again meanwhile, the request stays to be answered
-- ('newer').
create or replace function api.reply_support_request(p_message_id uuid, p_request_id uuid, p_body text,
  p_internal boolean default false, p_last_seen_id uuid default null, p_client_created_at timestamptz default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r support.request;
  v_m support.message;
  v_mine boolean;
  v_body text := trim(coalesce(p_body, ''));
  v_internal boolean := coalesce(p_internal, false);
  v_newer timestamptz;
begin
  -- The daily limit counts the messages of one person over all their requests.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('support:' || coalesce(auth.uid()::text, ''), 0));
  select * into v_r from support.request as r where r.id = p_request_id for update;
  v_mine := v_r.id is not null and v_r.requester_user_id = auth.uid() and private.caller_active();
  if p_message_id is null or v_r.id is null or not (v_mine or private.support_staff(v_r.admins_only))
     or (v_mine and v_internal) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_m from support.message as m where m.id = p_message_id;
  if v_m.id is not null then
    if v_m.request_id = p_request_id and v_m.author_user_id = auth.uid() and v_m.body = v_body
       and v_m.internal = v_internal then
      -- A resend (OFF-004). An open request after an answer: the person wrote something the team has not answered.
      return case when not v_mine and not v_internal and v_r.status = 'open' then 'newer' else v_r.status end;
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if char_length(v_body) not between 2 and 2000 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  if v_mine and (select count(*) from support.message as m where m.author_user_id = auth.uid()
      and m.created_at > now() - interval '24 hours') >= 40 then
    raise exception 'TOO_MANY' using errcode = '22023';
  end if;
  insert into support.message (id, request_id, author_user_id, from_staff, internal, body, client_created_at)
  values (p_message_id, p_request_id, auth.uid(), not v_mine, v_internal, v_body, p_client_created_at);
  if v_mine then
    -- A person who adds something keeps their place in the queue.
    update support.request set status = 'open', closed_at = null, last_message_at = now(),
      waiting_since = case when v_r.status = 'open' then waiting_since else now() end where id = v_r.id;
    -- Told each time, but not for every line of somebody who writes in short messages.
    if v_r.status <> 'open' or not exists (
      select 1 from notification.outbox as o join support.message as m on m.id = o.entity_id
      where o.entity_table = 'support.message' and o.template_code = 'support_received'
        and m.request_id = v_r.id and o.created_at > now() - interval '15 minutes') then
      perform private.notify_platform('support_received', 'support.message', p_message_id, v_r.admins_only);
    end if;
    return 'open';
  end if;
  perform private.log_event('create', 'support', 'message', p_message_id, p_actor_role => 'platform_staff');
  if v_internal then
    return v_r.status;
  end if;
  select min(m.created_at) into v_newer from support.message as m
  where m.request_id = v_r.id and not m.from_staff and m.seq > coalesce(
    (select x.seq from support.message as x where x.id = p_last_seen_id and x.request_id = v_r.id), 0);
  update support.request set status = case when v_newer is null then 'waiting' else 'open' end, closed_at = null,
    last_message_at = now(), waiting_since = coalesce(v_newer, waiting_since),
    assigned_to = coalesce(assigned_to, auth.uid()) where id = v_r.id;
  perform private.notify(v_r.requester_user_id, 'support_answered', 'support.message', p_message_id,
    private.douala_date(now()));
  return case when v_newer is null then 'waiting' else 'newer' end;
end;
$$;

-- The person, or the team once it answered. A message from the person opens it again.
create or replace function api.close_support_request(p_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r support.request;
  v_mine boolean;
begin
  select * into v_r from support.request as r where r.id = p_id for update;
  v_mine := v_r.id is not null and v_r.requester_user_id = auth.uid() and private.caller_active();
  if v_r.id is null or not (v_mine or private.support_staff(v_r.admins_only)) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_r.status = 'closed' then
    return 'closed';
  end if;
  if not v_mine and v_r.status <> 'waiting' then
    raise exception 'ANSWER_FIRST' using errcode = '22023';
  end if;
  update support.request set status = 'closed', closed_at = now() where id = p_id;
  perform private.log_event('end', 'support', 'request', p_id,
    p_actor_role => case when v_mine then null else 'platform_staff' end);
  return 'closed';
end;
$$;

-- ── 7. The team's side ─────────────────────────────────────────────────────────────────────────
-- Requests by status; those to answer in the order people started to wait. Complaints only for platform admins. Subjects are shown: audited.
create or replace function api.support_queue(p_status text default 'open')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not private.support_staff() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('open', 'waiting', 'closed') then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  perform private.log_event('read', 'support', 'request', null, p_actor_role => 'platform_staff');
  return jsonb_build_object('as_of', now(),
    'counts', (select jsonb_build_object('open', count(*) filter (where r.status = 'open'),
        'waiting', count(*) filter (where r.status = 'waiting'), 'closed', count(*) filter (where r.status = 'closed'))
      from support.request as r
      where private.support_staff(r.admins_only) and r.requester_user_id <> auth.uid()),
    'requests', coalesce((select jsonb_agg(private.support_request_json(q, true)
        order by case p_status when 'open' then extract(epoch from q.waiting_since)
                      else -extract(epoch from q.last_message_at) end)
      from (select r.* from support.request as r
            where r.status = p_status and private.support_staff(r.admins_only) and r.requester_user_id <> auth.uid()
            order by case p_status when 'open' then extract(epoch from r.waiting_since)
                          else -extract(epoch from r.last_message_at) end
            limit 100) as q), '[]'::jsonb));
end;
$$;

create or replace function api.take_support_request(p_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r support.request;
begin
  select * into v_r from support.request as r where r.id = p_id for update;
  if v_r.id is null or v_r.requester_user_id = auth.uid() or not private.support_staff(v_r.admins_only) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_r.assigned_to is distinct from auth.uid() then
    update support.request set assigned_to = auth.uid() where id = p_id;
    perform private.log_event('amend', 'support', 'request', p_id, p_reason => 'taken', p_actor_role => 'platform_staff');
  end if;
  return 'taken';
end;
$$;

-- From support to the admins: support no longer sees the request. There is no way back.
create or replace function api.pass_support_request(p_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r support.request;
begin
  select * into v_r from support.request as r where r.id = p_id for update;
  if v_r.id is null or v_r.requester_user_id = auth.uid() or not private.support_staff(v_r.admins_only) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if not v_r.admins_only then
    update support.request set admins_only = true, assigned_to = null where id = p_id;
    perform private.log_event('amend', 'support', 'request', p_id, p_reason => 'passed to admins',
      p_actor_role => 'platform_staff');
    -- A request never disappears from support when no admin can receive it.
    if private.notify_platform('support_received', 'support.request', p_id, true) = 0 then
      raise exception 'NO_ADMIN' using errcode = '22023';
    end if;
  end if;
  return 'passed';
end;
$$;

-- Decision 8. Platform admins only, and only once per message.
create or replace function api.hide_support_message(p_message_id uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m support.message;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if not private.support_staff(true) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_m from support.message as m where m.id = p_message_id for update;
  if v_m.id is null or exists (select 1 from support.request as r
      where r.id = v_m.request_id and r.requester_user_id = auth.uid()) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_m.hidden_at is not null then
    return 'hidden';
  end if;
  if char_length(v_reason) not between 5 and 200 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  update support.message set hidden_at = now(), hidden_by = auth.uid(), hidden_reason = v_reason where id = v_m.id;
  perform private.log_event('amend', 'support', 'message', v_m.id, p_reason => 'hidden', p_actor_role => 'platform_admin');
  return 'hidden';
end;
$$;

create or replace function api.hide_support_subject(p_id uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r support.request;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if not private.support_staff(true) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_r from support.request as r where r.id = p_id for update;
  if v_r.id is null or v_r.requester_user_id = auth.uid() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_r.subject_hidden_at is not null then
    return 'hidden';
  end if;
  if char_length(v_reason) not between 5 and 200 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  update support.request set subject_hidden_at = now(), subject_hidden_by = auth.uid(), subject_hidden_reason = v_reason
  where id = p_id;
  perform private.log_event('amend', 'support', 'request', p_id, p_reason => 'subject hidden',
    p_actor_role => 'platform_admin');
  return 'hidden';
end;
$$;

-- For the admin home: what must not be forgotten. Support sees the incidents it recorded.
create or replace function api.support_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.support_staff() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'to_answer', (select count(*) from support.request as r where r.status = 'open'
      and private.support_staff(r.admins_only) and r.requester_user_id <> auth.uid()),
    'serious_incidents', (select count(*) from support.incident as i where i.status <> 'resolved'
      and i.severity in ('high', 'critical') and (identity.has_role('platform_admin') or i.created_by = auth.uid())));
end;
$$;

-- ── 8. Incidents ───────────────────────────────────────────────────────────────────────────────
create or replace function api.open_incident(p_id uuid, p_entry_id uuid, p_kind text, p_severity text, p_title text,
  p_body text, p_noticed_at timestamptz, p_request_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_i support.incident;
  v_title text := trim(coalesce(p_title, ''));
  v_body text := trim(coalesce(p_body, ''));
begin
  if p_id is null or p_entry_id is null or not private.support_staff() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('incident:' || p_id::text, 0));
  select * into v_i from support.incident as i where i.id = p_id;
  if v_i.id is not null then
    -- Compared with the first entry: a severity corrected before the resend is never dropped in silence.
    if v_i.created_by = auth.uid() and v_i.title = v_title and v_i.noticed_at = p_noticed_at
       and v_i.request_id is not distinct from p_request_id and exists (
      select 1 from support.incident_entry as e where e.id = p_entry_id and e.incident_id = p_id and e.body = v_body
        and e.kind = p_kind and e.severity = p_severity) then
      return jsonb_build_object('id', v_i.id, 'number', v_i.number, 'replayed', true,
        'told', (select count(*) from notification.outbox as o where o.entity_table = 'support.incident_entry'
          and o.entity_id = p_entry_id));
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if exists (select 1 from support.incident_entry as e where e.id = p_entry_id) then
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if p_kind is null or p_kind not in ('clinical_safety', 'privacy', 'security', 'outage', 'other')
     or p_severity is null or p_severity not in ('low', 'medium', 'high', 'critical')
     or char_length(v_title) not between 3 and 120 or char_length(v_body) not between 5 and 2000
     or p_noticed_at is null or p_noticed_at > now() or p_noticed_at < now() - interval '1 year' then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  if p_request_id is not null and not exists (
    select 1 from support.request as r where r.id = p_request_id and private.support_staff(r.admins_only)) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  insert into support.incident (id, kind, severity, title, request_id, noticed_at)
  values (p_id, p_kind, p_severity, v_title, p_request_id, p_noticed_at) returning * into v_i;
  insert into support.incident_entry (id, incident_id, author_user_id, kind, status, severity, body)
  values (p_entry_id, p_id, auth.uid(), p_kind, 'open', p_severity, v_body);
  perform private.log_event('create', 'support', 'incident', p_id, p_actor_role => 'platform_staff');
  return jsonb_build_object('id', p_id, 'number', v_i.number,
    'told', private.notify_platform('incident_opened', 'support.incident_entry', p_entry_id, true));
end;
$$;

-- What was found or done, with the kind, the status and the severity from now on. Platform admins only. The other admins
-- are told when it becomes high or critical or is opened again; told is null when there was nothing to tell.
create or replace function api.add_incident_entry(p_entry_id uuid, p_incident_id uuid, p_body text, p_kind text,
  p_status text, p_severity text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_i support.incident;
  v_e support.incident_entry;
  v_body text := trim(coalesce(p_body, ''));
  v_told integer;
begin
  if p_entry_id is null or not private.support_staff() or not identity.has_role('platform_admin') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_i from support.incident as i where i.id = p_incident_id for update;
  if v_i.id is null then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_e from support.incident_entry as e where e.id = p_entry_id;
  if v_e.id is not null then
    if v_e.incident_id = p_incident_id and v_e.author_user_id = auth.uid() and v_e.body = v_body
       and v_e.kind = p_kind and v_e.status = p_status and v_e.severity = p_severity then
      return jsonb_build_object('status', v_i.status, 'replayed', true);
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if char_length(v_body) not between 5 and 2000 or p_status is null or p_status not in ('open', 'investigating', 'resolved')
     or (p_status = 'open' and v_i.status <> 'open')
     or p_kind is null or p_kind not in ('clinical_safety', 'privacy', 'security', 'outage', 'other')
     or p_severity is null or p_severity not in ('low', 'medium', 'high', 'critical') then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  insert into support.incident_entry (id, incident_id, author_user_id, kind, status, severity, body)
  values (p_entry_id, p_incident_id, auth.uid(), p_kind, p_status, p_severity, v_body);
  update support.incident set kind = p_kind, status = p_status, severity = p_severity,
    resolved_at = case when p_status = 'resolved' then coalesce(resolved_at, now()) end where id = p_incident_id;
  perform private.log_event('amend', 'support', 'incident', p_incident_id, p_reason => p_status,
    p_actor_role => 'platform_admin');
  if (v_i.status = 'resolved' and p_status <> 'resolved')
     or (p_status <> 'resolved' and p_severity in ('high', 'critical')
         and array_position(array['low', 'medium', 'high', 'critical'], p_severity)
           > array_position(array['low', 'medium', 'high', 'critical'], v_i.severity)) then
    v_told := private.notify_platform('incident_opened', 'support.incident_entry', p_entry_id, true);
  end if;
  return jsonb_build_object('status', p_status, 'told', v_told);
end;
$$;

-- Admins see every incident with its history; support staff see those they recorded.
create or replace function api.incidents()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_admin boolean := identity.has_role('platform_admin');
begin
  if not private.support_staff() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  perform private.log_event('read', 'support', 'incident', null, p_actor_role => 'platform_staff');
  return jsonb_build_object('more', (select count(*) > 200 from support.incident as x
      where v_admin or x.created_by = auth.uid()), 'incidents', coalesce((
    select jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'kind', i.kind,
      'severity', i.severity, 'title', i.title, 'status', i.status, 'noticed_at', i.noticed_at,
      'resolved_at', i.resolved_at, 'created_at', i.created_at,
      'request_id', (select r.id from support.request as r where r.id = i.request_id
        and private.support_staff(r.admins_only) and r.requester_user_id <> auth.uid()),
      'entries', (
        select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'status', e.status, 'severity', e.severity,
          'body', e.body, 'created_at', e.created_at, 'author_name', private.person_name(e.author_user_id))
          order by e.created_at, e.id)
        from support.incident_entry as e where e.incident_id = i.id))
      order by i.done, i.rank, i.created_at desc)
    from (select x.*, x.status = 'resolved' as done,
            array_position(array['critical', 'high', 'medium', 'low'], x.severity) as rank
          from support.incident as x where v_admin or x.created_by = auth.uid()
          order by done, rank, x.created_at desc limit 200) as i), '[]'::jsonb));
end;
$$;

do $$
declare
  v_f text;
begin
  foreach v_f in array array[
    'api.open_support_request(uuid, uuid, text, text, text, timestamptz)', 'api.my_support_requests()',
    'api.support_thread(uuid)', 'api.reply_support_request(uuid, uuid, text, boolean, uuid, timestamptz)',
    'api.close_support_request(uuid)', 'api.support_queue(text)', 'api.take_support_request(uuid)',
    'api.open_incident(uuid, uuid, text, text, text, text, timestamptz, uuid)',
    'api.add_incident_entry(uuid, uuid, text, text, text, text)', 'api.incidents()',
    'api.pass_support_request(uuid)', 'api.hide_support_message(uuid, text)',
    'api.hide_support_subject(uuid, text)', 'api.support_overview()'
  ] loop
    execute format('revoke execute on function %s from public, anon', v_f);
    execute format('grant execute on function %s to authenticated', v_f);
  end loop;
end;
$$;
