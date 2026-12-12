-- 0039 — Provider-agnostic notification service (playbook Step 5.3, TA §11).
--
--   notification.outbox        (exists) what to tell whom: ids and a template code, never health data
--   pgmq queue "notify"        every new outbox row is queued for the worker (Edge Function notify-worker)
--   content.message_template   per channel and locale, versioned; usable only once approved (approved_by required).
--                              HARD RULE (database check + linter in packages/domain): push and SMS text is only the
--                              neutral sentence "You have a new message in JoRapha" — never a diagnosis, test,
--                              medicine or specialty.
--   notification.preference    per person: channels, quiet hours (Africa/Douala), language; SMS needs recorded consent
--   notification.channel_setting  feature flags per channel (in_app on; push, sms, email, ussd, ivr OFF): push waits
--                              for ADR-004, SMS/email for a provider contract (ADR-009), USSD/IVR for telecom contracts
--   notification.push_token    Expo push tokens per device
--   notification.delivery / delivery_event  one row per attempt per channel, and provider status callbacks
--
-- The worker runs with service_role (Edge Function secret only; these api functions are granted to service_role
-- only, never to anon or authenticated). It claims jobs with api.notify_claim_jobs, which
-- resolves the channels allowed for each person right now and the approved template text, then reports each attempt
-- with api.notify_record_delivery. The in-app notice always stays in api.my_notifications.

-- ── Templates ───────────────────────────────────────────────────────────────────────────────────
create or replace function private.template_problem(p_channel text, p_locale text, p_body text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_body is null or char_length(trim(p_body)) = 0 then 'empty'
    -- Push and SMS may only carry the neutral sentence (lock screens and shared phones).
    when p_channel in ('push', 'sms') and trim(p_body) <> case p_locale
        when 'fr' then 'Vous avez un nouveau message dans JoRapha.'
        else 'You have a new message in JoRapha.' end then 'not_neutral'
    when p_channel = 'sms' and char_length(p_body) > 160 then 'too_long'
    when char_length(p_body) > 1000 then 'too_long'
  end;
$$;
revoke execute on function private.template_problem(text, text, text) from public, anon, authenticated;

create table if not exists content.message_template (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[a-z][a-z0-9_]{2,60}$'),
  channel text not null check (channel in ('in_app', 'push', 'sms', 'email')),
  locale text not null check (locale in ('fr', 'en')),
  version integer not null check (version > 0),
  subject text check (char_length(subject) <= 150),
  body text not null,
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  approval_reference text check (char_length(approval_reference) <= 300),
  approved_by uuid references identity.user_account (id),
  approved_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint message_template_version unique (code, channel, locale, version),
  constraint message_template_safe check (private.template_problem(channel, locale, body) is null),
  constraint message_template_approval check (
    status = 'draft' or (approved_by is not null and approved_on is not null and approval_reference is not null))
);
select private.add_row_triggers('content.message_template', array['status', 'approval_reference', 'approved_by',
  'approved_on']);
alter table content.message_template enable row level security;
alter table content.message_template force row level security;
revoke all on content.message_template from public, anon, authenticated;

-- Starter templates: the neutral push/SMS sentence (one per code is not needed: the code "neutral" serves all).
insert into content.message_template (code, channel, locale, version, subject, body) values
  ('neutral', 'push', 'fr', 1, null, 'Vous avez un nouveau message dans JoRapha.'),
  ('neutral', 'push', 'en', 1, null, 'You have a new message in JoRapha.'),
  ('neutral', 'sms', 'fr', 1, null, 'Vous avez un nouveau message dans JoRapha.'),
  ('neutral', 'sms', 'en', 1, null, 'You have a new message in JoRapha.'),
  ('neutral', 'email', 'fr', 1, 'JoRapha', 'Vous avez un nouveau message dans JoRapha. Ouvrez l''application ou le site pour le lire.'),
  ('neutral', 'email', 'en', 1, 'JoRapha', 'You have a new message in JoRapha. Open the app or the website to read it.')
on conflict (code, channel, locale, version) do nothing;

-- A platform admin records the approval of a template (governance reference required).
create or replace function api.approve_message_template(p_template_id uuid, p_reference text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() or not identity.has_role('platform_admin') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if char_length(coalesce(trim(p_reference), '')) < 5 then
    raise exception 'REFERENCE_REQUIRED' using errcode = '22023';
  end if;
  update content.message_template set status = 'approved', approval_reference = trim(p_reference),
    approved_by = auth.uid(), approved_on = current_date
  where id = p_template_id and status = 'draft';
  if not found then
    raise exception 'NOT_FOUND' using errcode = '22023';
  end if;
  perform private.log_event('grant', 'content', 'message_template', p_template_id, p_actor_role => 'platform_admin');
end;
$$;
revoke execute on function api.approve_message_template(uuid, text) from public, anon;
grant execute on function api.approve_message_template(uuid, text) to authenticated;

-- ── Channel switches (feature flags) ────────────────────────────────────────────────────────────
create table if not exists notification.channel_setting (
  channel text primary key check (channel in ('in_app', 'push', 'sms', 'email', 'ussd', 'ivr')),
  id uuid not null unique default gen_random_uuid(),
  enabled boolean not null default false,
  provider text check (provider in ('internal', 'expo', 'sandbox', 'mock')),
  reason text check (char_length(reason) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
insert into notification.channel_setting (channel, enabled, provider, reason) values
  ('in_app', true, 'internal', 'Always on'),
  ('push', false, 'expo', 'Off until the ADR-004 privacy and hosting reviews and the owner approve (Step 3.1, decision 9)'),
  ('sms', false, 'sandbox', 'Off until an SMS provider contract (ADR-009); sandbox adapter for tests'),
  ('email', false, 'sandbox', 'Off until an email provider is chosen'),
  ('ussd', false, 'mock', 'Interface and mock only, pending telecom contracts'),
  ('ivr', false, 'mock', 'Interface and mock only, pending telecom contracts')
on conflict (channel) do nothing;
select private.add_row_triggers('notification.channel_setting', array['enabled', 'provider', 'reason']);
alter table notification.channel_setting enable row level security;
alter table notification.channel_setting force row level security;
revoke all on notification.channel_setting from public, anon, authenticated;

-- A platform admin turns a channel on or off (in_app cannot be turned off). Audited.
create or replace function api.set_notification_channel(p_channel text, p_enabled boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() or not identity.has_role('platform_admin') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_channel = 'in_app' or char_length(coalesce(trim(p_reason), '')) < 5 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  update notification.channel_setting set enabled = p_enabled, reason = trim(p_reason) where channel = p_channel;
  if not found then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  perform private.log_event(case when p_enabled then 'grant' else 'revoke' end, 'notification', 'channel_setting',
    null, p_reason => p_channel || ': ' || trim(p_reason), p_actor_role => 'platform_admin');
end;
$$;
revoke execute on function api.set_notification_channel(text, boolean, text) from public, anon;
grant execute on function api.set_notification_channel(text, boolean, text) to authenticated;

-- ── Preferences, consent, push tokens ───────────────────────────────────────────────────────────
create table if not exists notification.preference (
  user_account_id uuid primary key references identity.user_account (id),
  id uuid not null unique default gen_random_uuid(),
  push_enabled boolean not null default true,
  sms_enabled boolean not null default false,
  sms_consent_at timestamptz,
  sms_consent_version text check (char_length(sms_consent_version) <= 50),
  email_enabled boolean not null default false,
  quiet_start time,
  quiet_end time,
  locale text not null default 'fr' check (locale in ('fr', 'en')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint preference_sms_consent check (not sms_enabled or sms_consent_at is not null),
  constraint preference_quiet_pair check ((quiet_start is null) = (quiet_end is null))
);
select private.add_row_triggers('notification.preference', array['push_enabled', 'sms_enabled', 'sms_consent_at',
  'sms_consent_version', 'email_enabled', 'quiet_start', 'quiet_end', 'locale']);
alter table notification.preference enable row level security;
alter table notification.preference force row level security;
revoke all on notification.preference from public, anon, authenticated;

create table if not exists notification.push_token (
  id uuid primary key default gen_random_uuid(),
  user_account_id uuid not null references identity.user_account (id),
  device_id uuid not null references identity.device_registration (id),
  token text not null check (token ~ '^ExponentPushToken\[[A-Za-z0-9_-]{10,100}\]$'),
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
create unique index if not exists push_token_one_active on notification.push_token (device_id) where status = 'active';
select private.add_row_triggers('notification.push_token', array['status']);
alter table notification.push_token enable row level security;
alter table notification.push_token force row level security;
revoke all on notification.push_token from public, anon, authenticated;

create or replace function api.my_notification_preferences()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'push_enabled', coalesce(p.push_enabled, true), 'sms_enabled', coalesce(p.sms_enabled, false),
    'sms_consent_at', p.sms_consent_at, 'email_enabled', coalesce(p.email_enabled, false),
    'quiet_start', p.quiet_start, 'quiet_end', p.quiet_end, 'locale', coalesce(p.locale, 'fr'),
    'channels', (select jsonb_object_agg(c.channel, c.enabled) from notification.channel_setting as c)) end
  from (select 1) as one left join notification.preference as p on p.user_account_id = auth.uid();
$$;
revoke execute on function api.my_notification_preferences() from public, anon;
grant execute on function api.my_notification_preferences() to authenticated;

/*
 * Sets the caller's preferences. Turning SMS on records the consent (with the notice version the person saw);
 * turning it off keeps the record of when consent was given. Quiet hours are Douala time, both or neither.
 */
create or replace function api.set_notification_preferences(p_push boolean, p_sms boolean, p_email boolean,
  p_quiet_start time, p_quiet_end time, p_locale text, p_sms_consent_version text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old notification.preference;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if (p_quiet_start is null) <> (p_quiet_end is null) or p_locale not in ('fr', 'en') then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  select * into v_old from notification.preference as p where p.user_account_id = auth.uid();
  if p_sms and (v_old.sms_consent_at is null or not v_old.sms_enabled) and char_length(coalesce(trim(p_sms_consent_version), '')) = 0 then
    raise exception 'SMS_CONSENT_REQUIRED' using errcode = '22023';
  end if;
  insert into notification.preference as p (user_account_id, push_enabled, sms_enabled, sms_consent_at,
    sms_consent_version, email_enabled, quiet_start, quiet_end, locale)
  values (auth.uid(), coalesce(p_push, true), coalesce(p_sms, false),
    case when p_sms then now() end, case when p_sms then trim(p_sms_consent_version) end,
    coalesce(p_email, false), p_quiet_start, p_quiet_end, p_locale)
  on conflict (user_account_id) do update set
    push_enabled = excluded.push_enabled, sms_enabled = excluded.sms_enabled,
    sms_consent_at = case when not excluded.sms_enabled then null when p.sms_consent_at is null then now()
      else p.sms_consent_at end,
    sms_consent_version = case when not excluded.sms_enabled then null when p.sms_consent_at is null
      then excluded.sms_consent_version else p.sms_consent_version end,
    email_enabled = excluded.email_enabled, quiet_start = excluded.quiet_start, quiet_end = excluded.quiet_end,
    locale = excluded.locale;
  perform private.log_event('amend', 'notification', 'preference', null, p_reason => case when p_sms then 'sms on' else 'sms off' end);
end;
$$;
revoke execute on function api.set_notification_preferences(boolean, boolean, boolean, time, time, text, text) from public, anon;
grant execute on function api.set_notification_preferences(boolean, boolean, boolean, time, time, text, text) to authenticated;

-- Registers this device's Expo push token (own active device only); replaces the previous token of the device.
create or replace function api.register_push_token(p_device_id uuid, p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not exists (
      select 1 from identity.device_registration as d
      where d.id = p_device_id and d.user_account_id = auth.uid() and d.trust_status = 'active') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  update notification.push_token set status = 'revoked' where device_id = p_device_id and status = 'active'
    and token <> p_token;
  -- A token now used by this person stops reaching anybody else who used the phone before.
  update notification.push_token set status = 'revoked'
  where token = p_token and status = 'active' and user_account_id <> auth.uid();
  begin
    insert into notification.push_token (user_account_id, device_id, token) values (auth.uid(), p_device_id, p_token)
    on conflict (device_id) where status = 'active' do nothing;
  exception when check_violation then
    raise exception 'INVALID' using errcode = '22023';
  end;
end;
$$;
revoke execute on function api.register_push_token(uuid, text) from public, anon;
grant execute on function api.register_push_token(uuid, text) to authenticated;

-- ── Queue, deliveries, callbacks ────────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pgmq.list_queues() as q where q.queue_name = 'notify') then
    perform pgmq.create('notify');
  end if;
end
$$;

create or replace function private.enqueue_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- The job carries the outbox id only.
  perform pgmq.send('notify', jsonb_build_object('outbox_id', new.id));
  return null;
end;
$$;
revoke execute on function private.enqueue_notification() from public, anon, authenticated;
drop trigger if exists z_enqueue on notification.outbox;
create trigger z_enqueue after insert on notification.outbox
  for each row execute function private.enqueue_notification();

create table if not exists notification.delivery (
  id uuid primary key default gen_random_uuid(),
  outbox_id uuid not null references notification.outbox (id),
  channel text not null check (channel in ('push', 'sms', 'email', 'ussd', 'ivr')),
  provider text not null check (char_length(provider) <= 40),
  provider_ref text check (char_length(provider_ref) <= 200),
  status text not null check (status in ('sent', 'delivered', 'failed', 'skipped')),
  error_code text check (char_length(error_code) <= 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint delivery_once unique (outbox_id, channel)
);
create unique index if not exists delivery_provider_ref on notification.delivery (provider, provider_ref)
  where provider_ref is not null;
select private.add_row_triggers('notification.delivery', array['status', 'error_code', 'provider_ref']);
alter table notification.delivery enable row level security;
alter table notification.delivery force row level security;
revoke all on notification.delivery from public, anon, authenticated;

create table if not exists notification.delivery_event (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references notification.delivery (id),
  status text not null check (status in ('sent', 'delivered', 'failed')),
  raw_status text check (char_length(raw_status) <= 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
select private.add_row_triggers('notification.delivery_event', '{}');
alter table notification.delivery_event enable row level security;
alter table notification.delivery_event force row level security;
revoke all on notification.delivery_event from public, anon, authenticated;

-- Is a time inside quiet hours (which may cross midnight)?
create or replace function private.in_quiet_hours(p_start time, p_end time, p_at time)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_start is not null and case when p_start <= p_end then p_at >= p_start and p_at < p_end
    else p_at >= p_start or p_at < p_end end;
$$;
revoke execute on function private.in_quiet_hours(time, time, time) from public, anon, authenticated;

/*
 * For the worker (service_role only): reads up to p_limit jobs and returns, for each, the channels allowed for that
 * person right now (switch on, preference on, SMS consent, not in quiet hours, an approved template in their
 * language, an address/token) with the approved neutral text. A job in quiet hours is left for later (visibility
 * timeout); a job with nothing to send is archived. Phone numbers and tokens go only to the worker.
 */
create or replace function api.notify_claim_jobs(p_limit integer default 20, p_visibility_seconds integer default 300)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_msg record;
  v_out jsonb := '[]'::jsonb;
  v_o notification.outbox;
  v_p notification.preference;
  v_locale text;
  v_quiet boolean;
  v_channels jsonb;
  v_phone text;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  for v_msg in select * from pgmq.read('notify', p_visibility_seconds, least(greatest(p_limit, 1), 100))
  loop
    select * into v_o from notification.outbox as o where o.id = (v_msg.message ->> 'outbox_id')::uuid;
    if v_o.id is null then
      perform pgmq.archive('notify', v_msg.msg_id);
      continue;
    end if;
    select * into v_p from notification.preference as p where p.user_account_id = v_o.recipient_user_id;
    v_locale := coalesce(v_p.locale, 'fr');
    v_quiet := private.in_quiet_hours(v_p.quiet_start, v_p.quiet_end,
      (now() at time zone 'Africa/Douala')::time);
    select pe.phone into v_phone from identity.person as pe where pe.user_account_id = v_o.recipient_user_id limit 1;
    select coalesce(jsonb_agg(jsonb_build_object('channel', c.channel, 'provider', c.provider,
        'body', t.body, 'subject', t.subject,
        'to', case c.channel when 'sms' then to_jsonb(v_phone)
          when 'push' then (select coalesce(jsonb_agg(pt.token), '[]'::jsonb) from notification.push_token as pt
                            join identity.device_registration as dr on dr.id = pt.device_id and dr.trust_status = 'active'
                            where pt.user_account_id = v_o.recipient_user_id and pt.status = 'active')
          when 'email' then to_jsonb((select u.email from auth.users as u where u.id = v_o.recipient_user_id)) end)),
      '[]'::jsonb)
    into v_channels
    from notification.channel_setting as c
    join lateral (select tt.body, tt.subject from content.message_template as tt
                  where tt.code = 'neutral' and tt.channel = c.channel and tt.locale = v_locale and tt.status = 'approved'
                  order by tt.version desc limit 1) as t on true
    where c.enabled and c.channel in ('push', 'sms', 'email')
      and not exists (select 1 from notification.delivery as d where d.outbox_id = v_o.id and d.channel = c.channel)
      and case c.channel
        when 'push' then coalesce(v_p.push_enabled, true)
        when 'sms' then coalesce(v_p.sms_enabled, false) and v_p.sms_consent_at is not null and v_phone is not null
        when 'email' then coalesce(v_p.email_enabled, false) end;
    if jsonb_array_length(v_channels) = 0 then
      perform pgmq.archive('notify', v_msg.msg_id);
    elsif v_quiet then
      null; -- left in the queue; it becomes visible again after the visibility timeout
    else
      v_out := v_out || jsonb_build_object('msg_id', v_msg.msg_id, 'outbox_id', v_o.id, 'channels', v_channels);
    end if;
  end loop;
  return v_out;
end;
$$;
revoke execute on function api.notify_claim_jobs(integer, integer) from public, anon, authenticated;
grant execute on function api.notify_claim_jobs(integer, integer) to service_role;

-- The worker reports one attempt; when every channel of a job is reported, the job is archived.
create or replace function api.notify_record_delivery(p_msg_id bigint, p_outbox_id uuid, p_channel text,
  p_provider text, p_provider_ref text, p_status text, p_error_code text default null, p_done boolean default false)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  insert into notification.delivery (outbox_id, channel, provider, provider_ref, status, error_code)
  values (p_outbox_id, p_channel, p_provider, nullif(p_provider_ref, ''), p_status, p_error_code)
  on conflict (outbox_id, channel) do update set status = excluded.status, error_code = excluded.error_code,
    provider_ref = coalesce(excluded.provider_ref, notification.delivery.provider_ref);
  if p_status in ('sent', 'delivered') then
    update notification.outbox set delivered_at = coalesce(delivered_at, now()) where id = p_outbox_id;
  end if;
  if p_done then
    perform pgmq.archive('notify', p_msg_id);
  end if;
end;
$$;
revoke execute on function api.notify_record_delivery(bigint, uuid, text, text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function api.notify_record_delivery(bigint, uuid, text, text, text, text, text, boolean) to service_role;

-- A provider's status callback (the Edge Function verified its signature first). Idempotent per status.
create or replace function api.notify_record_callback(p_provider text, p_provider_ref text, p_status text, p_raw text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_d notification.delivery;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_d from notification.delivery as d where d.provider = p_provider and d.provider_ref = p_provider_ref;
  if v_d.id is null or p_status not in ('sent', 'delivered', 'failed') then
    return false;
  end if;
  if not exists (select 1 from notification.delivery_event as e where e.delivery_id = v_d.id and e.status = p_status) then
    insert into notification.delivery_event (delivery_id, status, raw_status) values (v_d.id, p_status, left(p_raw, 60));
    -- Delivered and failed are final: a late or replayed callback never changes them.
    update notification.delivery set status = p_status
    where id = v_d.id and status not in ('delivered', 'failed');
  end if;
  return true;
end;
$$;
revoke execute on function api.notify_record_callback(text, text, text, text) from public, anon, authenticated;
grant execute on function api.notify_record_callback(text, text, text, text) to service_role;


