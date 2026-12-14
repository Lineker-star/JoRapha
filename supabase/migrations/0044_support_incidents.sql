-- 0044: support requests (BR-009, PRD §5 platform support) and incidents (PRD-ID-014).
--
-- Decisions (recommended options; the owner asked on 2026-12-12 to build the remaining PRD features):
--   1. Anyone signed in can write to the support team and follow the answer. The form asks not to write health
--      information; staff can open a request only with two-step sign-in, and each opening is audited.
--   2. Support staff see the request and the name the person gave in their profile, never the health record.
--   3. Messages are append-only. A staff note (internal) is never shown to the person.
--   4. Complaints go to platform admins only, so that a complaint about support is not answered by support.
--   5. Incidents are recorded by platform staff and followed by platform admins. Every step is an append-only entry.
--      Incident texts must not name patients: the form says so.
--   6. Notices carry no content: "you have an answer", never which one.

create schema if not exists support;
revoke all on schema support from public, anon, authenticated;
grant usage on schema support to service_role;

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
  'support.request', 'support.incident'));

-- ── 2. Support requests ────────────────────────────────────────────────────────────────────────
create table if not exists support.request (
  id uuid primary key, -- client-generated (OFF-004)
  number bigint generated always as identity unique,
  requester_user_id uuid not null references identity.user_account (id),
  category text not null check (category in (
    'account', 'appointment', 'payment', 'record', 'facility', 'privacy', 'complaint', 'technical', 'other')),
  subject text not null check (char_length(subject) between 3 and 120),
  -- waiting: the team answered and waits for the person.
  status text not null default 'open' check (status in ('open', 'waiting', 'closed')),
  assigned_to uuid references identity.user_account (id),
  last_message_at timestamptz not null default now(),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint request_closed check ((status = 'closed') = (closed_at is not null))
);
comment on table support.request is 'Questions and complaints to the platform team (BR-009). No health data is asked for.';
create index if not exists request_requester_idx on support.request (requester_user_id, last_message_at desc);
create index if not exists request_queue_idx on support.request (status, last_message_at);
create index if not exists request_assigned_idx on support.request (assigned_to);
select private.add_row_triggers('support.request', array['status', 'assigned_to', 'last_message_at', 'closed_at']);

create table if not exists support.message (
  id uuid primary key, -- client-generated (OFF-004)
  request_id uuid not null references support.request (id),
  author_user_id uuid not null references identity.user_account (id),
  from_staff boolean not null,
  internal boolean not null default false,
  body text not null check (char_length(body) between 2 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint message_internal_staff check (from_staff or not internal)
);
comment on table support.message is 'Append-only messages of a support request. internal: a staff note, never shown to the person.';
create index if not exists message_request_idx on support.message (request_id, created_at);
create index if not exists message_author_idx on support.message (author_user_id, created_at);
select private.add_row_triggers('support.message', '{}'::text[]);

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
select private.add_row_triggers('support.incident', array['severity', 'status', 'resolved_at']);
create or replace trigger c_status_transition before update on support.incident
  for each row execute function private.guard_status_transition('status', 'open>investigating', 'open>resolved',
    'investigating>resolved', 'resolved>investigating');

create table if not exists support.incident_entry (
  id uuid primary key, -- client-generated
  incident_id uuid not null references support.incident (id),
  author_user_id uuid not null references identity.user_account (id),
  status text not null check (status in ('open', 'investigating', 'resolved')),
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  body text not null check (char_length(body) between 5 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
comment on table support.incident_entry is 'Append-only history of an incident: what was found or done, with the status and severity set then.';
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
    -- No policies and no grants for anon/authenticated: the api functions are the only way in.
    execute format('revoke all on support.%I from public, anon, authenticated', v_t);
    execute format('grant select on support.%I to service_role', v_t);
  end loop;
end;
$$;
revoke all on all sequences in schema support from public, anon, authenticated;

-- ── 4. Who may do what ─────────────────────────────────────────────────────────────────────────
-- Platform staff with two-step sign-in. A complaint is for platform admins only (decision 4).
create or replace function private.support_staff(p_category text default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and private.caller_active() and identity.aal2()
    and (identity.has_role('platform_admin')
         or (identity.has_role('platform_support') and p_category is distinct from 'complaint'));
$$;

-- Notifies the platform staff who may open the request, except the person who acts.
create or replace function private.notify_platform(p_template text, p_entity_table text, p_entity_id uuid,
  p_admins_only boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.notify(m.user_account_id, p_template, p_entity_table, p_entity_id, private.douala_date(now()))
  from (select distinct m.user_account_id from identity.membership as m
        where (m.role = 'platform_admin' or (m.role = 'platform_support' and not p_admins_only))
          and m.status = 'active' and m.valid_from <= now() and (m.valid_to is null or m.valid_to > now())
          and m.user_account_id is distinct from auth.uid()) as m;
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
  select jsonb_build_object('id', p_r.id, 'number', p_r.number, 'category', p_r.category, 'subject', p_r.subject,
      'status', p_r.status, 'created_at', p_r.created_at, 'last_message_at', p_r.last_message_at)
    || case when p_staff then jsonb_build_object('requester_name', private.person_name(p_r.requester_user_id),
         'assigned_name', private.person_name(p_r.assigned_to), 'assigned_to_me', p_r.assigned_to = auth.uid(),
         'assigned', p_r.assigned_to is not null) else '{}'::jsonb end;
$$;
revoke execute on function private.support_staff(text), private.notify_platform(text, text, uuid, boolean),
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
      return jsonb_build_object('id', v_r.id, 'number', v_r.number, 'replayed', true);
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if p_category is null or p_category not in ('account', 'appointment', 'payment', 'record', 'facility', 'privacy',
      'complaint', 'technical', 'other')
     or char_length(v_subject) not between 3 and 120 or char_length(v_body) not between 2 and 2000 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  if (select count(*) from support.request as r where r.requester_user_id = auth.uid() and r.status <> 'closed') >= 5
     or (select count(*) from support.request as r where r.requester_user_id = auth.uid()
         and r.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'TOO_MANY' using errcode = '22023';
  end if;
  insert into support.request (id, requester_user_id, category, subject, client_created_at)
  values (p_id, auth.uid(), p_category, v_subject, p_client_created_at) returning * into v_r;
  insert into support.message (id, request_id, author_user_id, from_staff, body, client_created_at)
  values (p_message_id, p_id, auth.uid(), false, v_body, p_client_created_at);
  perform private.log_event('create', 'support', 'request', p_id);
  perform private.notify_platform('support_received', 'support.request', p_id, p_category = 'complaint');
  return jsonb_build_object('id', p_id, 'number', v_r.number);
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
  if v_r.id is null or not (v_mine or private.support_staff(v_r.category)) then
    perform private.log_event('read', 'support', 'request', p_id, p_outcome => 'denied');
    return jsonb_build_object('error', 'not_allowed');
  end if;
  if not v_mine then
    perform private.log_event('read', 'support', 'request', p_id, p_actor_role => 'platform_staff');
  end if;
  -- On one's own request one is always the person, whatever other role one has.
  return jsonb_build_object('mine', v_mine, 'request', private.support_request_json(v_r, not v_mine),
    'messages', (select jsonb_agg(jsonb_build_object('id', m.id, 'from_staff', m.from_staff, 'internal', m.internal,
        'body', m.body, 'created_at', m.created_at)
        || case when v_mine then '{}'::jsonb else jsonb_build_object('author_name', private.person_name(m.author_user_id)) end
      order by m.created_at, m.id)
      from support.message as m where m.request_id = v_r.id and not (v_mine and m.internal)));
end;
$$;

-- A message from the person (which opens the request again) or an answer or note from the team.
create or replace function api.reply_support_request(p_message_id uuid, p_request_id uuid, p_body text,
  p_internal boolean default false, p_client_created_at timestamptz default null)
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
begin
  select * into v_r from support.request as r where r.id = p_request_id for update;
  v_mine := v_r.id is not null and v_r.requester_user_id = auth.uid() and private.caller_active();
  if p_message_id is null or v_r.id is null or not (v_mine or private.support_staff(v_r.category))
     or (v_mine and v_internal) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_m from support.message as m where m.id = p_message_id;
  if v_m.id is not null then
    if v_m.request_id = p_request_id and v_m.author_user_id = auth.uid() and v_m.body = v_body
       and v_m.internal = v_internal then
      return v_r.status; -- a resend (OFF-004)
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
    update support.request set status = 'open', closed_at = null, last_message_at = now() where id = v_r.id;
    if v_r.status <> 'open' then
      perform private.notify_platform('support_received', 'support.request', v_r.id, v_r.category = 'complaint');
    end if;
    return 'open';
  end if;
  perform private.log_event('create', 'support', 'message', p_message_id, p_actor_role => 'platform_staff');
  if v_internal then
    return v_r.status;
  end if;
  update support.request set status = 'waiting', closed_at = null, last_message_at = now(),
    assigned_to = coalesce(assigned_to, auth.uid()) where id = v_r.id;
  perform private.notify(v_r.requester_user_id, 'support_answered', 'support.request', v_r.id,
    private.douala_date(now()));
  return 'waiting';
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
  if v_r.id is null or not (v_mine or private.support_staff(v_r.category)) then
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
-- Requests by status, the longest waiting first. Complaints only for platform admins. Subjects are shown: audited.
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
      where private.support_staff(r.category) and r.requester_user_id <> auth.uid()),
    'requests', coalesce((select jsonb_agg(private.support_request_json(q, true)
        order by case when p_status = 'closed' then -extract(epoch from q.last_message_at)
                      else extract(epoch from q.last_message_at) end)
      from (select r.* from support.request as r
            where r.status = p_status and private.support_staff(r.category) and r.requester_user_id <> auth.uid()
            order by case when p_status = 'closed' then -extract(epoch from r.last_message_at)
                          else extract(epoch from r.last_message_at) end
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
  if v_r.id is null or v_r.requester_user_id = auth.uid() or not private.support_staff(v_r.category) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_r.assigned_to is distinct from auth.uid() then
    update support.request set assigned_to = auth.uid() where id = p_id;
    perform private.log_event('amend', 'support', 'request', p_id, p_reason => 'taken', p_actor_role => 'platform_staff');
  end if;
  return 'taken';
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
    if v_i.created_by = auth.uid() and v_i.title = v_title and exists (
      select 1 from support.incident_entry as e where e.id = p_entry_id and e.incident_id = p_id and e.body = v_body) then
      return jsonb_build_object('id', v_i.id, 'number', v_i.number, 'replayed', true);
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if p_kind is null or p_kind not in ('clinical_safety', 'privacy', 'security', 'outage', 'other')
     or p_severity is null or p_severity not in ('low', 'medium', 'high', 'critical')
     or char_length(v_title) not between 3 and 120 or char_length(v_body) not between 5 and 2000
     or p_noticed_at is null or p_noticed_at > now() or p_noticed_at < now() - interval '1 year' then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  if p_request_id is not null and not exists (
    select 1 from support.request as r where r.id = p_request_id and private.support_staff(r.category)) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  insert into support.incident (id, kind, severity, title, request_id, noticed_at)
  values (p_id, p_kind, p_severity, v_title, p_request_id, p_noticed_at) returning * into v_i;
  insert into support.incident_entry (id, incident_id, author_user_id, status, severity, body)
  values (p_entry_id, p_id, auth.uid(), 'open', p_severity, v_body);
  perform private.log_event('create', 'support', 'incident', p_id, p_actor_role => 'platform_staff');
  perform private.notify_platform('incident_opened', 'support.incident', p_id, true);
  return jsonb_build_object('id', p_id, 'number', v_i.number);
end;
$$;

-- What was found or done, with the status and the severity from now on. Platform admins only.
create or replace function api.add_incident_entry(p_entry_id uuid, p_incident_id uuid, p_body text, p_status text,
  p_severity text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_i support.incident;
  v_e support.incident_entry;
  v_body text := trim(coalesce(p_body, ''));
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
       and v_e.status = p_status and v_e.severity = p_severity then
      return v_i.status;
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if char_length(v_body) not between 5 and 2000 or p_status is null or p_status not in ('open', 'investigating', 'resolved')
     or (p_status = 'open' and v_i.status <> 'open')
     or p_severity is null or p_severity not in ('low', 'medium', 'high', 'critical') then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  insert into support.incident_entry (id, incident_id, author_user_id, status, severity, body)
  values (p_entry_id, p_incident_id, auth.uid(), p_status, p_severity, v_body);
  update support.incident set status = p_status, severity = p_severity,
    resolved_at = case when p_status = 'resolved' then coalesce(resolved_at, now()) end where id = p_incident_id;
  perform private.log_event('amend', 'support', 'incident', p_incident_id, p_reason => p_status,
    p_actor_role => 'platform_admin');
  return p_status;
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
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'kind', i.kind,
      'severity', i.severity, 'title', i.title, 'status', i.status, 'noticed_at', i.noticed_at,
      'resolved_at', i.resolved_at, 'created_at', i.created_at, 'entries', (
        select jsonb_agg(jsonb_build_object('id', e.id, 'status', e.status, 'severity', e.severity, 'body', e.body,
          'created_at', e.created_at, 'author_name', private.person_name(e.author_user_id)) order by e.created_at, e.id)
        from support.incident_entry as e where e.incident_id = i.id))
      order by (i.status = 'resolved'), array_position(array['critical', 'high', 'medium', 'low'], i.severity),
        i.created_at desc)
    from (select * from support.incident as x where v_admin or x.created_by = auth.uid()
          order by (x.status = 'resolved'), x.created_at desc limit 200) as i), '[]'::jsonb);
end;
$$;

do $$
declare
  v_f text;
begin
  foreach v_f in array array[
    'api.open_support_request(uuid, uuid, text, text, text, timestamptz)', 'api.my_support_requests()',
    'api.support_thread(uuid)', 'api.reply_support_request(uuid, uuid, text, boolean, timestamptz)',
    'api.close_support_request(uuid)', 'api.support_queue(text)', 'api.take_support_request(uuid)',
    'api.open_incident(uuid, uuid, text, text, text, text, timestamptz, uuid)',
    'api.add_incident_entry(uuid, uuid, text, text, text)', 'api.incidents()'
  ] loop
    execute format('revoke execute on function %s from public, anon', v_f);
    execute format('grant execute on function %s to authenticated', v_f);
  end loop;
end;
$$;
