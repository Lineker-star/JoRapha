-- 0040_billing_payments: price disclosure, payment initiation, webhook confirmation, receipts, refunds and
-- reconciliation (playbook Step 5.4, PRD-ID-011, BRS RULE-11, TA §6 billing).
--
--   1. Amounts are whole XAF (integer). A quote shows the service price (paid to the facility), the platform fee
--      and the payment provider's fee as separate lines, with their source and time (RULE-08, RULE-11).
--   2. Only the server marks a payment as paid: the client starts a payment through the payments-initiate Edge
--      Function (the provider's secret key lives only there); the provider's signed webhook, verified by
--      payments-webhook, is the only thing that can make it "succeeded". Every webhook is stored once per provider
--      event id; a duplicate never changes a status twice.
--   3. Payment ahead is offered only for in-person appointments with a price (remote visits are free until ADR-009,
--      0028 decision 3). The clinician still confirms every booking (0028 decision 1): payment marks the
--      appointment as paid, it does not replace that confirmation.
--   4. Refunds are asked by the facility admin (or a platform admin), both with two-step sign-in, never more than
--      what was paid. A paid appointment that is cancelled or declined appears in the admin queue as "refund due":
--      money never moves automatically.
--   5. A daily reconciliation job puts mismatches in billing.reconciliation_issue (the admin queue).
--   6. No payment credentials are stored: the phone number goes to the provider; the database keeps its last 3
--      digits only.
-- Fees are owner decisions (ADR-009 pricing): the platform fee starts at 0 XAF. No payment provider is configured here:
-- until a platform admin adds one with api.set_fee('provider:<code>', …), paying ahead is off everywhere.

-- ── 1. Fees ─────────────────────────────────────────────────────────────────────────────────────
create table if not exists billing.fee_schedule (
  id uuid not null unique default gen_random_uuid(),
  code text primary key check (code ~ '^(platform|provider:[a-z0-9_]{2,30})$'),
  percent_bp integer not null default 0 check (percent_bp between 0 and 2000), -- basis points: 150 = 1.5 %
  fixed_xaf integer not null default 0 check (fixed_xaf between 0 and 100000),
  source text not null check (char_length(source) between 3 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
select private.add_row_triggers('billing.fee_schedule', array['percent_bp', 'fixed_xaf', 'source']);
alter table billing.fee_schedule enable row level security;
alter table billing.fee_schedule force row level security;
revoke all on billing.fee_schedule from public, anon, authenticated;

insert into billing.fee_schedule (code, percent_bp, fixed_xaf, source) values
  ('platform', 0, 0, 'Owner decision pending (ADR-009): no platform fee')
on conflict (code) do nothing;

-- A fee on an amount: percentage rounded up to the next franc, plus the fixed part.
create or replace function private.fee_xaf(p_code text, p_amount integer)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select (ceil(p_amount::numeric * f.percent_bp / 10000))::integer + f.fixed_xaf
                   from billing.fee_schedule as f where f.code = p_code), 0);
$$;
revoke execute on function private.fee_xaf(text, integer) from public, anon, authenticated;

-- The payment provider in use: the last one a platform admin configured; null while there is none.
create or replace function private.payment_provider()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select substr(f.code, 10) from billing.fee_schedule as f where f.code like 'provider:%'
  order by f.updated_at desc, f.code limit 1;
$$;
revoke execute on function private.payment_provider() from public, anon, authenticated;

-- Can appointments be paid ahead at all? (The apps hide the offer otherwise.)
create or replace function api.payments_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and private.caller_active() and private.payment_provider() is not null;
$$;
revoke execute on function api.payments_enabled() from public, anon;
grant execute on function api.payments_enabled() to authenticated;

-- A platform admin (two-step sign-in) changes a fee; audited. The current fees are shown with every quote.
create or replace function api.set_fee(p_code text, p_percent_bp integer, p_fixed_xaf integer, p_source text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() or not identity.has_role('platform_admin') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  begin
    insert into billing.fee_schedule (code, percent_bp, fixed_xaf, source)
    values (p_code, p_percent_bp, p_fixed_xaf, trim(p_source))
    on conflict (code) do update set percent_bp = excluded.percent_bp, fixed_xaf = excluded.fixed_xaf,
      source = excluded.source;
  exception when check_violation or not_null_violation then
    raise exception 'INVALID' using errcode = '22023';
  end;
  perform private.log_event('amend', 'billing', 'fee_schedule', null, p_reason => p_code, p_actor_role => 'platform_admin');
end;
$$;
revoke execute on function api.set_fee(text, integer, integer, text) from public, anon;
grant execute on function api.set_fee(text, integer, integer, text) to authenticated;

-- ── 2. Quotes, invoices, payment intents ────────────────────────────────────────────────────────
create table if not exists billing.price_quote (
  id uuid primary key, -- client-generated
  appointment_id uuid not null references scheduling.appointment (id),
  patient_id uuid not null references patient.patient (id),
  organization_id uuid not null references provider.organization (id),
  provider text not null check (provider ~ '^[a-z0-9_]{2,30}$'),
  service_xaf integer not null check (service_xaf > 0),
  platform_fee_xaf integer not null check (platform_fee_xaf >= 0),
  provider_fee_xaf integer not null check (provider_fee_xaf >= 0),
  total_xaf integer not null,
  price_source text not null,
  price_updated_at timestamptz not null,
  fee_source text not null,
  expires_at timestamptz not null,
  quoted_by uuid not null references identity.user_account (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint price_quote_total check (total_xaf = service_xaf + platform_fee_xaf + provider_fee_xaf)
);
select private.add_row_triggers('billing.price_quote', '{}');
alter table billing.price_quote enable row level security;
alter table billing.price_quote force row level security;
revoke all on billing.price_quote from public, anon, authenticated;
create index if not exists price_quote_appointment_idx on billing.price_quote (appointment_id);

create sequence if not exists billing.invoice_number_seq;
revoke all on sequence billing.invoice_number_seq from public, anon, authenticated;

create table if not exists billing.invoice (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  quote_id uuid not null unique references billing.price_quote (id),
  appointment_id uuid not null references scheduling.appointment (id),
  patient_id uuid not null references patient.patient (id),
  organization_id uuid not null references provider.organization (id),
  service_xaf integer not null,
  platform_fee_xaf integer not null,
  provider_fee_xaf integer not null,
  total_xaf integer not null check (total_xaf > 0),
  status text not null default 'issued' check (status in ('issued', 'paid', 'partially_refunded', 'refunded', 'void')),
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint invoice_paid_time check (status in ('issued', 'void') or paid_at is not null)
);
select private.add_row_triggers('billing.invoice', array['status', 'paid_at']);
create or replace trigger c_status_transition before update on billing.invoice
  for each row execute function private.guard_status_transition('status', 'issued>paid', 'issued>void',
    'paid>partially_refunded', 'paid>refunded', 'partially_refunded>refunded');
alter table billing.invoice enable row level security;
alter table billing.invoice force row level security;
revoke all on billing.invoice from public, anon, authenticated;
create index if not exists invoice_appointment_idx on billing.invoice (appointment_id);
create index if not exists invoice_org_idx on billing.invoice (organization_id, created_at desc);
-- At most one live (issued or paid) invoice per appointment.
create unique index if not exists invoice_one_live on billing.invoice (appointment_id)
  where status in ('issued', 'paid', 'partially_refunded');

create table if not exists billing.payment_intent (
  id uuid primary key, -- client-generated (OFF-004)
  idempotency_key uuid not null unique,
  invoice_id uuid not null references billing.invoice (id),
  provider text not null,
  provider_ref text check (char_length(provider_ref) between 1 and 200),
  amount_xaf integer not null check (amount_xaf > 0),
  phone_hint text check (phone_hint ~ '^[0-9]{3}$'),
  status text not null default 'created' check (status in ('created', 'submitting', 'pending', 'succeeded',
    'failed', 'expired')),
  error_code text check (char_length(error_code) <= 60),
  payer_user_id uuid not null references identity.user_account (id),
  status_changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
select private.add_row_triggers('billing.payment_intent', array['provider_ref', 'status', 'error_code',
  'status_changed_at']);
-- submitting = claimed by payments-initiate and possibly already with the provider.
create or replace trigger c_status_transition before update on billing.payment_intent
  for each row execute function private.guard_status_transition('status', 'created>submitting', 'created>expired',
    'submitting>pending', 'submitting>failed', 'submitting>succeeded', 'submitting>expired', 'pending>succeeded',
    'pending>failed');
alter table billing.payment_intent enable row level security;
alter table billing.payment_intent force row level security;
revoke all on billing.payment_intent from public, anon, authenticated;
create unique index if not exists payment_intent_ref on billing.payment_intent (provider, provider_ref)
  where provider_ref is not null;
create index if not exists payment_intent_invoice_idx on billing.payment_intent (invoice_id);
-- One payment in flight per invoice.
create unique index if not exists payment_intent_one_open on billing.payment_intent (invoice_id)
  where status in ('created', 'submitting', 'pending');

create table if not exists billing.refund (
  id uuid primary key, -- client-generated
  invoice_id uuid not null references billing.invoice (id),
  intent_id uuid not null references billing.payment_intent (id),
  amount_xaf integer not null check (amount_xaf > 0),
  reason text not null check (char_length(reason) between 5 and 300),
  provider text not null,
  provider_ref text check (char_length(provider_ref) between 1 and 200),
  status text not null default 'requested' check (status in ('requested', 'submitting', 'pending', 'succeeded',
    'failed')),
  error_code text check (char_length(error_code) <= 60),
  requested_by uuid not null references identity.user_account (id),
  status_changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
select private.add_row_triggers('billing.refund', array['provider_ref', 'status', 'error_code', 'status_changed_at']);
create or replace trigger c_status_transition before update on billing.refund
  for each row execute function private.guard_status_transition('status', 'requested>submitting',
    'submitting>pending', 'submitting>failed', 'submitting>succeeded', 'pending>succeeded', 'pending>failed');
alter table billing.refund enable row level security;
alter table billing.refund force row level security;
revoke all on billing.refund from public, anon, authenticated;
create unique index if not exists refund_ref on billing.refund (provider, provider_ref) where provider_ref is not null;
create index if not exists refund_invoice_idx on billing.refund (invoice_id);

-- Every provider event, exactly once per provider event id (append-only).
create table if not exists billing.payment_transaction (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_event_id text not null check (char_length(provider_event_id) between 1 and 200),
  kind text not null check (kind in ('payment', 'refund')),
  provider_ref text not null check (char_length(provider_ref) between 1 and 200),
  status text not null check (status in ('succeeded', 'failed')),
  amount_xaf integer check (amount_xaf >= 0),
  raw_status text check (char_length(raw_status) <= 60),
  intent_id uuid references billing.payment_intent (id),
  refund_id uuid references billing.refund (id),
  outcome text not null check (outcome in ('applied', 'ignored', 'unknown_reference', 'amount_mismatch',
    'conflicting_event')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint payment_transaction_once unique (provider, provider_event_id)
);
select private.add_row_triggers('billing.payment_transaction', '{}');
alter table billing.payment_transaction enable row level security;
alter table billing.payment_transaction force row level security;
revoke all on billing.payment_transaction from public, anon, authenticated;

-- The admin queue: anything reconciliation could not match.
create table if not exists billing.reconciliation_issue (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('amount_mismatch', 'unknown_reference', 'stale_payment', 'refund_due',
    'stale_refund', 'refund_failed', 'conflicting_event')),
  subject_id uuid not null, -- the invoice, intent, refund or transaction it is about
  invoice_id uuid references billing.invoice (id),
  status text not null default 'open' check (status in ('open', 'resolved')),
  resolution_note text check (char_length(resolution_note) <= 500),
  resolved_by uuid references identity.user_account (id),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint reconciliation_issue_resolved check (status = 'open' or (resolved_by is not null and resolved_at is not null
    and resolution_note is not null))
);
select private.add_row_triggers('billing.reconciliation_issue', array['status', 'resolution_note', 'resolved_by',
  'resolved_at']);
alter table billing.reconciliation_issue enable row level security;
alter table billing.reconciliation_issue force row level security;
revoke all on billing.reconciliation_issue from public, anon, authenticated;
create unique index if not exists reconciliation_issue_open on billing.reconciliation_issue (kind, subject_id)
  where status = 'open';

create or replace function private.billing_issue(p_kind text, p_subject uuid, p_invoice uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into billing.reconciliation_issue (kind, subject_id, invoice_id) values (p_kind, p_subject, p_invoice)
  on conflict (kind, subject_id) where status = 'open' do nothing;
$$;
revoke execute on function private.billing_issue(text, uuid, uuid) from public, anon, authenticated;

-- Notices (in app; push/SMS say only "You have a new message in JoRapha", 0039).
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
  'payment_received', 'payment_failed', 'refund_processed'));
alter table notification.outbox drop constraint if exists outbox_entity_table_check;
alter table notification.outbox add constraint outbox_entity_table_check check (entity_table in (
  'provider.credential', 'provider.practitioner', 'provider.verification_review', 'provider.affiliation',
  'provider.practitioner_role', 'provider.directory_state', 'provider.directory_removal',
  'patient.related_person', 'patient.identity_correction', 'patient.access_request',
  'scheduling.availability_rule', 'scheduling.appointment', 'referral.referral', 'clinical.medication_request',
  'clinical.service_request', 'pharmacy.prescription_routing', 'billing.invoice'));

-- ── 3. Price disclosure ────────────────────────────────────────────────────────────────────────
/*
 * The patient (or a caregiver who books for them) asks what paying ahead would cost. Shown before any payment:
 * service price (to the facility), platform fee, provider fee, total, with sources and times. Valid 15 minutes.
 * Replaying the same quote id returns the same quote.
 */
create or replace function api.quote_appointment_payment(p_quote_id uuid, p_appointment_id uuid,
  p_provider text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a scheduling.appointment;
  v_q billing.price_quote;
  v_platform integer;
  v_provider_fee integer;
  v_provider text := coalesce(p_provider, private.payment_provider());
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_q from billing.price_quote as q where q.id = p_quote_id;
  if v_q.id is not null then
    if v_q.quoted_by <> auth.uid() or v_q.appointment_id <> p_appointment_id
       or not private.acts_for_patient(v_q.patient_id, 'book_appointments') then
      raise exception 'NOT_ALLOWED' using errcode = '42501';
    end if;
  else
    select * into v_a from scheduling.appointment as a where a.id = p_appointment_id;
    if v_a.id is null or not private.acts_for_patient(v_a.patient_id, 'book_appointments') then
      raise exception 'NOT_ALLOWED' using errcode = '42501';
    end if;
    if v_a.channel <> 'in_person' or coalesce(v_a.price_xaf, 0) = 0 then
      raise exception 'NOTHING_TO_PAY' using errcode = '22023';
    end if;
    if v_a.status not in ('requested', 'confirmed') or v_a.starts_at <= now()
       or (v_a.status = 'requested' and v_a.hold_expires_at <= now()) then
      raise exception 'NOT_PAYABLE' using errcode = '22023';
    end if;
    if exists (select 1 from billing.invoice as i where i.appointment_id = v_a.id and i.status <> 'void'
               and i.status <> 'issued') then
      raise exception 'ALREADY_PAID' using errcode = '22023';
    end if;
    if v_provider is null then
      raise exception 'PAYMENTS_OFF' using errcode = '22023';
    end if;
    if not exists (select 1 from billing.fee_schedule as f where f.code = 'provider:' || v_provider) then
      raise exception 'INVALID' using errcode = '22023';
    end if;
    v_platform := private.fee_xaf('platform', v_a.price_xaf);
    v_provider_fee := private.fee_xaf('provider:' || v_provider, v_a.price_xaf + v_platform);
    insert into billing.price_quote (id, appointment_id, patient_id, organization_id, provider, service_xaf,
      platform_fee_xaf, provider_fee_xaf, total_xaf, price_source, price_updated_at, fee_source, expires_at, quoted_by)
    select p_quote_id, v_a.id, v_a.patient_id, v_a.organization_id, v_provider, v_a.price_xaf, v_platform,
      v_provider_fee, v_a.price_xaf + v_platform + v_provider_fee, 'facility_approved',
      v_a.created_at, -- the price the patient accepted when booking (0028 decision 3)
      (select string_agg(f.source, ' · ' order by f.code) from billing.fee_schedule as f
       where f.code in ('platform', 'provider:' || v_provider)),
      now() + interval '15 minutes', auth.uid()
    returning * into v_q;
  end if;
  return jsonb_build_object('quote_id', v_q.id, 'appointment_id', v_q.appointment_id, 'provider', v_q.provider,
    'service_xaf', v_q.service_xaf, 'platform_fee_xaf', v_q.platform_fee_xaf, 'provider_fee_xaf', v_q.provider_fee_xaf,
    'total_xaf', v_q.total_xaf, 'price_source', v_q.price_source, 'price_updated_at', v_q.price_updated_at,
    'fee_source', v_q.fee_source, 'fees_updated_at', (select max(f.updated_at) from billing.fee_schedule as f
      where f.code in ('platform', 'provider:' || v_q.provider)),
    'quoted_at', v_q.created_at, 'expires_at', v_q.expires_at);
end;
$$;
revoke execute on function api.quote_appointment_payment(uuid, uuid, text) from public, anon;
grant execute on function api.quote_appointment_payment(uuid, uuid, text) to authenticated;

-- ── 4. Starting a payment (called by payments-initiate AS THE CALLER) ──────────────────────────
/*
 * Turns an unexpired quote into an invoice (once) and a payment intent "created". Idempotent on the key: a retry
 * returns the same intent. The Edge Function then sends it to the provider and reports with
 * api.payments_intent_submitted (service role). The client never sets a payment status.
 */
create or replace function api.start_payment(p_intent_id uuid, p_idempotency_key uuid, p_quote_id uuid,
  p_phone_hint text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_q billing.price_quote;
  v_a scheduling.appointment;
  v_i billing.invoice;
  v_p billing.payment_intent;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_p from billing.payment_intent as p where p.idempotency_key = p_idempotency_key;
  if v_p.id is not null then
    if v_p.payer_user_id <> auth.uid() or v_p.id <> p_intent_id then
      raise exception 'NOT_ALLOWED' using errcode = '42501';
    end if;
    select * into v_i from billing.invoice as i where i.id = v_p.invoice_id;
  else
    select * into v_q from billing.price_quote as q where q.id = p_quote_id for update;
    if v_q.id is null or v_q.quoted_by <> auth.uid() then
      raise exception 'NOT_ALLOWED' using errcode = '42501';
    end if;
    if v_q.expires_at <= now() then
      raise exception 'QUOTE_EXPIRED' using errcode = '22023';
    end if;
    if p_phone_hint is not null and p_phone_hint !~ '^[0-9]{3}$' then
      raise exception 'INVALID' using errcode = '22023';
    end if;
    select * into v_a from scheduling.appointment as a where a.id = v_q.appointment_id for update;
    if not private.acts_for_patient(v_a.patient_id, 'book_appointments') then
      raise exception 'NOT_ALLOWED' using errcode = '42501';
    end if;
    if v_a.status not in ('requested', 'confirmed') or v_a.starts_at <= now()
       or (v_a.status = 'requested' and v_a.hold_expires_at <= now()) then
      raise exception 'NOT_PAYABLE' using errcode = '22023';
    end if;
    select * into v_i from billing.invoice as i
    where i.appointment_id = v_a.id and i.status <> 'void';
    if v_i.id is not null and v_i.status <> 'issued' then
      raise exception 'ALREADY_PAID' using errcode = '22023';
    end if;
    if v_i.id is not null and v_i.quote_id <> v_q.id then
      -- A newer quote replaces an unpaid invoice that has no payment in flight.
      if exists (select 1 from billing.payment_intent as p where p.invoice_id = v_i.id and p.status in ('created', 'submitting', 'pending')) then
        raise exception 'PAYMENT_IN_PROGRESS' using errcode = '22023';
      end if;
      update billing.invoice set status = 'void' where id = v_i.id;
      v_i := null;
    end if;
    if v_i.id is null then
      if exists (select 1 from billing.invoice as i where i.quote_id = v_q.id) then
        raise exception 'QUOTE_EXPIRED' using errcode = '22023'; -- an older quote, already replaced
      end if;
      insert into billing.invoice (number, quote_id, appointment_id, patient_id, organization_id, service_xaf,
        platform_fee_xaf, provider_fee_xaf, total_xaf)
      values ('JR-' || to_char(now() at time zone 'Africa/Douala', 'YYYYMMDD') || '-'
                || lpad(nextval('billing.invoice_number_seq')::text, 6, '0'),
              v_q.id, v_q.appointment_id, v_q.patient_id, v_q.organization_id, v_q.service_xaf, v_q.platform_fee_xaf,
              v_q.provider_fee_xaf, v_q.total_xaf)
      returning * into v_i;
    end if;
    begin
      insert into billing.payment_intent (id, idempotency_key, invoice_id, provider, amount_xaf, phone_hint, payer_user_id)
      values (p_intent_id, p_idempotency_key, v_i.id, v_q.provider, v_i.total_xaf, p_phone_hint, auth.uid())
      returning * into v_p;
    exception when unique_violation then
      raise exception 'PAYMENT_IN_PROGRESS' using errcode = '22023';
    end;
    perform private.log_event('create', 'billing', 'payment_intent', v_p.id, v_i.patient_id);
  end if;
  return jsonb_build_object('intent_id', v_p.id, 'invoice_id', v_i.id, 'invoice_number', v_i.number,
    'provider', v_p.provider, 'amount_xaf', v_p.amount_xaf, 'status', v_p.status);
end;
$$;
revoke execute on function api.start_payment(uuid, uuid, uuid, text) from public, anon;
grant execute on function api.start_payment(uuid, uuid, uuid, text) to authenticated;

-- payments-initiate (service role) claims the payment just before calling the provider. Only one call ever gets true,
-- so a double click, a retry or two requests at once never send it twice.
create or replace function api.payments_claim_intent(p_intent_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  update billing.payment_intent set status = 'submitting', status_changed_at = now()
  where id = p_intent_id and status = 'created';
  return found;
end;
$$;
revoke execute on function api.payments_claim_intent(uuid) from public, anon, authenticated;
grant execute on function api.payments_claim_intent(uuid) to service_role;

-- payments-initiate (service role) reports what the provider answered when the payment was sent.
create or replace function api.payments_intent_submitted(p_intent_id uuid, p_provider_ref text, p_accepted boolean,
  p_error_code text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_accepted and coalesce(p_provider_ref, '') = '' then
    raise exception 'INVALID' using errcode = '22023'; -- no webhook could ever match it
  end if;
  update billing.payment_intent
  set provider_ref = case when p_accepted then p_provider_ref else provider_ref end,
      status = case when p_accepted then 'pending' else 'failed' end,
      error_code = case when p_accepted then null else left(p_error_code, 60) end,
      status_changed_at = now()
  where id = p_intent_id and status = 'submitting';
end;
$$;
revoke execute on function api.payments_intent_submitted(uuid, text, boolean, text) from public, anon, authenticated;
grant execute on function api.payments_intent_submitted(uuid, text, boolean, text) to service_role;

-- ── 5. Webhook (called by payments-webhook after verifying the signature; service role only) ───
/*
 * Stores the event once per (provider, event id); a duplicate returns 'duplicate' and changes nothing. Only a
 * "succeeded" event for the exact invoice total marks the invoice paid; any other amount goes to the admin queue.
 * An event for a payment or refund that is already final is stored but changes nothing.
 */
create or replace function api.payments_record_event(p_provider text, p_event_id text, p_kind text,
  p_provider_ref text, p_status text, p_amount_xaf integer, p_raw_status text default null,
  p_our_ref uuid default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tx uuid;
  v_p billing.payment_intent;
  v_r billing.refund;
  v_i billing.invoice;
  v_outcome text := 'applied';
  v_refunded integer;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_kind not in ('payment', 'refund') or p_status not in ('succeeded', 'failed') then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  if exists (select 1 from billing.payment_transaction as t where t.provider = p_provider and t.provider_event_id = p_event_id) then
    return 'duplicate';
  end if;

  if p_kind = 'payment' then
    select * into v_p from billing.payment_intent as p where p.provider = p_provider and p.provider_ref = p_provider_ref
    for update;
    if v_p.id is null and p_our_ref is not null then
      -- The provider accepted it but its reference was never recorded (payments-initiate failed after sending):
      -- match on our own reference, which the adapter gives the provider as its idempotency key.
      select * into v_p from billing.payment_intent as p
      where p.id = p_our_ref and p.provider = p_provider and p.provider_ref is null and p.status <> 'created' for update;
      if v_p.id is not null then
        update billing.payment_intent set provider_ref = p_provider_ref where id = v_p.id;
      end if;
    end if;
    if v_p.id is null then
      v_outcome := 'unknown_reference';
    else
      select * into v_i from billing.invoice as i where i.id = v_p.invoice_id for update;
      if v_p.status in ('succeeded', 'failed') and v_p.status = p_status then
        v_outcome := 'ignored';
      elsif v_p.status in ('succeeded', 'failed', 'expired') then
        v_outcome := 'conflicting_event'; -- money may have moved: an admin checks with the provider
      elsif p_status = 'succeeded' and p_amount_xaf is distinct from v_p.amount_xaf then
        v_outcome := 'amount_mismatch';
      end if;
    end if;
  else
    select * into v_r from billing.refund as r where r.provider = p_provider and r.provider_ref = p_provider_ref for update;
    if v_r.id is null and p_our_ref is not null then
      select * into v_r from billing.refund as r
      where r.id = p_our_ref and r.provider = p_provider and r.provider_ref is null and r.status <> 'requested' for update;
      if v_r.id is not null then
        update billing.refund set provider_ref = p_provider_ref where id = v_r.id;
      end if;
    end if;
    if v_r.id is null then
      v_outcome := 'unknown_reference';
    elsif v_r.status = p_status then
      v_outcome := 'ignored';
    elsif v_r.status in ('succeeded', 'failed') then
      v_outcome := 'conflicting_event';
    elsif p_status = 'succeeded' and p_amount_xaf is distinct from v_r.amount_xaf then
      v_outcome := 'amount_mismatch';
    end if;
  end if;

  begin
    insert into billing.payment_transaction (provider, provider_event_id, kind, provider_ref, status, amount_xaf,
      raw_status, intent_id, refund_id, outcome)
    values (p_provider, p_event_id, p_kind, p_provider_ref, p_status, p_amount_xaf, left(p_raw_status, 60), v_p.id,
      v_r.id, v_outcome)
    returning id into v_tx;
  exception when unique_violation then
    return 'duplicate'; -- the same event arrived twice at the same moment
  end;

  if v_outcome in ('unknown_reference', 'amount_mismatch', 'conflicting_event') then
    perform private.billing_issue(v_outcome, v_tx, coalesce(v_i.id, v_r.invoice_id));
    return v_outcome;
  elsif v_outcome = 'ignored' then
    return v_outcome;
  end if;

  if p_kind = 'payment' then
    update billing.payment_intent set status = p_status, status_changed_at = now(),
      error_code = case when p_status = 'failed' then left(coalesce(p_raw_status, 'FAILED'), 60) end
    where id = v_p.id;
    if p_status = 'succeeded' then
      update billing.invoice set status = 'paid', paid_at = now() where id = v_i.id and status = 'issued';
      perform private.notify_patient_side(v_i.patient_id, 'payment_received', 'billing.invoice', v_i.id);
      -- Paid after the appointment was cancelled or declined: the refund is due now, not at the next daily run.
      if exists (select 1 from scheduling.appointment as a where a.id = v_i.appointment_id
                 and a.status in ('cancelled', 'declined')) then
        perform private.billing_issue('refund_due', v_i.id, v_i.id);
      end if;
    else
      perform private.notify_patient_side(v_i.patient_id, 'payment_failed', 'billing.invoice', v_i.id);
    end if;
  else
    update billing.refund set status = p_status, status_changed_at = now(),
      error_code = case when p_status = 'failed' then left(coalesce(p_raw_status, 'FAILED'), 60) end
    where id = v_r.id;
    select * into v_i from billing.invoice as i where i.id = v_r.invoice_id for update;
    if p_status = 'succeeded' then
      select coalesce(sum(r.amount_xaf), 0) into v_refunded from billing.refund as r
      where r.invoice_id = v_i.id and r.status = 'succeeded';
      update billing.invoice set status = case when v_refunded >= total_xaf then 'refunded' else 'partially_refunded' end
      where id = v_i.id;
      perform private.notify_patient_side(v_i.patient_id, 'refund_processed', 'billing.invoice', v_i.id);
    else
      perform private.billing_issue('refund_failed', v_r.id, v_i.id);
    end if;
  end if;
  return v_outcome;
end;
$$;
revoke execute on function api.payments_record_event(text, text, text, text, text, integer, text, uuid) from public, anon, authenticated;
grant execute on function api.payments_record_event(text, text, text, text, text, integer, text, uuid) to service_role;

-- ── 6. Refunds ─────────────────────────────────────────────────────────────────────────────────
create or replace function private.may_refund(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and private.caller_active() and identity.aal2()
    and (identity.has_role('facility_admin', p_organization_id) or identity.has_role('platform_admin'));
$$;
revoke execute on function private.may_refund(uuid) from public, anon, authenticated;

-- A facility admin or platform admin (two-step sign-in) asks for a refund of at most what is still refundable.
create or replace function api.request_refund(p_refund_id uuid, p_invoice_id uuid, p_amount_xaf integer, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_i billing.invoice;
  v_p billing.payment_intent;
  v_r billing.refund;
  v_taken integer;
begin
  select * into v_r from billing.refund as r where r.id = p_refund_id;
  if v_r.id is not null then
    if v_r.requested_by is distinct from auth.uid() or not private.may_refund(
        (select i.organization_id from billing.invoice as i where i.id = v_r.invoice_id)) then
      raise exception 'NOT_ALLOWED' using errcode = '42501';
    end if;
    return jsonb_build_object('refund_id', v_r.id, 'status', v_r.status, 'amount_xaf', v_r.amount_xaf);
  end if;
  select * into v_i from billing.invoice as i where i.id = p_invoice_id for update;
  if v_i.id is null or not private.may_refund(v_i.organization_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_i.status not in ('paid', 'partially_refunded') then
    raise exception 'NOT_REFUNDABLE' using errcode = '22023';
  end if;
  select * into v_p from billing.payment_intent as p where p.invoice_id = v_i.id and p.status = 'succeeded' limit 1;
  select coalesce(sum(r.amount_xaf), 0) into v_taken from billing.refund as r
  where r.invoice_id = v_i.id and r.status in ('requested', 'submitting', 'pending', 'succeeded');
  if p_amount_xaf is null or p_amount_xaf <= 0 or p_amount_xaf > v_i.total_xaf - v_taken then
    raise exception 'AMOUNT_TOO_HIGH' using errcode = '22023';
  end if;
  begin
    insert into billing.refund (id, invoice_id, intent_id, amount_xaf, reason, provider, requested_by)
    values (p_refund_id, v_i.id, v_p.id, p_amount_xaf, trim(p_reason), v_p.provider, auth.uid())
    returning * into v_r;
  exception when check_violation or not_null_violation then
    raise exception 'INVALID' using errcode = '22023';
  end;
  update billing.reconciliation_issue set status = 'resolved', resolved_by = auth.uid(), resolved_at = now(),
    resolution_note = 'Refund requested'
  where kind = 'refund_due' and subject_id = v_i.id and status = 'open';
  perform private.log_event('create', 'billing', 'refund', v_r.id, v_i.patient_id, p_reason => 'refund requested');
  return jsonb_build_object('refund_id', v_r.id, 'status', v_r.status, 'amount_xaf', v_r.amount_xaf);
end;
$$;
revoke execute on function api.request_refund(uuid, uuid, integer, text) from public, anon;
grant execute on function api.request_refund(uuid, uuid, integer, text) to authenticated;

-- payments-initiate, AS THE CALLER: may this person send this refund? (Rights checked again; nothing is revealed.)
create or replace function api.refund_for_submission(p_refund_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_org uuid;
begin
  select r.status, i.organization_id into v_status, v_org
  from billing.refund as r join billing.invoice as i on i.id = r.invoice_id where r.id = p_refund_id;
  if v_org is null or not private.may_refund(v_org) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return v_status;
end;
$$;
revoke execute on function api.refund_for_submission(uuid) from public, anon;
grant execute on function api.refund_for_submission(uuid) to authenticated;

-- payments-initiate (service role) claims the refund just before calling the provider; null when it was already
-- claimed, so a refund is never sent twice.
create or replace function api.payments_claim_refund(p_refund_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r billing.refund;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  update billing.refund set status = 'submitting', status_changed_at = now()
  where id = p_refund_id and status = 'requested'
  returning * into v_r;
  if v_r.id is null then
    return null;
  end if;
  return jsonb_build_object('refund_id', v_r.id, 'provider', v_r.provider, 'amount_xaf', v_r.amount_xaf,
    'payment_ref', (select p.provider_ref from billing.payment_intent as p where p.id = v_r.intent_id));
end;
$$;
revoke execute on function api.payments_claim_refund(uuid) from public, anon, authenticated;
grant execute on function api.payments_claim_refund(uuid) to service_role;

create or replace function api.payments_refund_submitted(p_refund_id uuid, p_provider_ref text, p_accepted boolean,
  p_error_code text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invoice uuid;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_accepted and coalesce(p_provider_ref, '') = '' then
    raise exception 'INVALID' using errcode = '22023'; -- no webhook could ever match it
  end if;
  update billing.refund
  set provider_ref = case when p_accepted then p_provider_ref else provider_ref end,
      status = case when p_accepted then 'pending' else 'failed' end,
      error_code = case when p_accepted then null else left(p_error_code, 60) end,
      status_changed_at = now()
  where id = p_refund_id and status = 'submitting'
  returning invoice_id into v_invoice;
  if v_invoice is not null and not p_accepted then
    perform private.billing_issue('refund_failed', p_refund_id, v_invoice);
  end if;
end;
$$;
revoke execute on function api.payments_refund_submitted(uuid, text, boolean, text) from public, anon, authenticated;
grant execute on function api.payments_refund_submitted(uuid, text, boolean, text) to service_role;

-- ── 7. Reading: patient, receipt, facility, admin queue ────────────────────────────────────────
-- Payments for my appointments (or those of a person I book for): newest first.
create or replace function api.my_payments(p_patient_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_patient uuid := p_patient_id;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_patient is null then
    select pa.id into v_patient from patient.patient as pa join identity.person as pe on pe.id = pa.person_id
    where pe.user_account_id = auth.uid() and pa.status = 'active';
    if v_patient is null then
      return '[]'::jsonb;
    end if;
  elsif not private.acts_for_patient(v_patient, 'book_appointments') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('invoice_id', i.id, 'number', i.number, 'appointment_id', i.appointment_id,
        'service_xaf', i.service_xaf, 'platform_fee_xaf', i.platform_fee_xaf, 'provider_fee_xaf', i.provider_fee_xaf,
        'total_xaf', i.total_xaf, 'status', i.status, 'paid_at', i.paid_at, 'created_at', i.created_at,
        'payment_status', (select p.status from billing.payment_intent as p where p.invoice_id = i.id
                           order by p.created_at desc limit 1),
        'refunded_xaf', (select coalesce(sum(r.amount_xaf), 0) from billing.refund as r
                         where r.invoice_id = i.id and r.status = 'succeeded'),
        'refund_pending_xaf', (select coalesce(sum(r.amount_xaf), 0) from billing.refund as r
                               where r.invoice_id = i.id and r.status in ('requested', 'submitting', 'pending')),
        'appointment_status', (select a.status from scheduling.appointment as a where a.id = i.appointment_id))
      order by i.created_at desc)
    from billing.invoice as i where i.patient_id = v_patient and i.status <> 'void'), '[]'::jsonb);
end;
$$;
revoke execute on function api.my_payments(uuid) from public, anon;
grant execute on function api.my_payments(uuid) to authenticated;

-- The receipt of a paid invoice, for the patient side or the facility admin. No clinical detail on it.
create or replace function api.payment_receipt(p_invoice_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_i billing.invoice;
  v_out jsonb;
begin
  select * into v_i from billing.invoice as i where i.id = p_invoice_id;
  if v_i.id is null or auth.uid() is null or not private.caller_active() or not (
      private.acts_for_patient(v_i.patient_id, 'book_appointments')
      or (identity.aal2() and identity.has_role('facility_admin', v_i.organization_id))) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_i.status not in ('paid', 'partially_refunded', 'refunded') then
    raise exception 'NOT_PAID' using errcode = '22023';
  end if;
  select jsonb_build_object('number', v_i.number, 'organization_name', o.name,
      'payer_name', concat_ws(' ', pe.given_names, pe.family_name), 'service_date', a.starts_at,
      'service_xaf', v_i.service_xaf, 'platform_fee_xaf', v_i.platform_fee_xaf,
      'provider_fee_xaf', v_i.provider_fee_xaf, 'total_xaf', v_i.total_xaf, 'paid_at', v_i.paid_at,
      'status', v_i.status, 'provider', p.provider,
      'provider_ref_tail', right(p.provider_ref, 6),
      'phone_hint', case when p.payer_user_id = auth.uid() or identity.has_role('facility_admin', v_i.organization_id)
                         then p.phone_hint end,
      'refunds', coalesce((select jsonb_agg(jsonb_build_object('amount_xaf', r.amount_xaf, 'at', r.status_changed_at)
                                            order by r.status_changed_at)
                           from billing.refund as r where r.invoice_id = v_i.id and r.status = 'succeeded'), '[]'::jsonb))
  into v_out
  from scheduling.appointment as a
  join provider.organization as o on o.id = v_i.organization_id
  join patient.patient as pa on pa.id = v_i.patient_id
  join identity.person as pe on pe.id = pa.person_id
  left join billing.payment_intent as p on p.invoice_id = v_i.id and p.status = 'succeeded'
  where a.id = v_i.appointment_id;
  perform private.log_event('read', 'billing', 'invoice', v_i.id, v_i.patient_id, p_reason => 'receipt');
  return v_out;
end;
$$;
revoke execute on function api.payment_receipt(uuid) from public, anon;
grant execute on function api.payment_receipt(uuid) to authenticated;

-- Facility admin (two-step sign-in): the facility's invoices, newest first.
create or replace function api.facility_payments(p_organization_id uuid, p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2()
     or not identity.has_role('facility_admin', p_organization_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(x order by x ->> 'created_at' desc) from (
      select jsonb_build_object('invoice_id', i.id, 'number', i.number, 'created_at', i.created_at,
        'service_date', a.starts_at, 'patient_name', concat_ws(' ', pe.given_names, pe.family_name),
        'appointment_status', a.status, 'service_xaf', i.service_xaf, 'platform_fee_xaf', i.platform_fee_xaf,
        'provider_fee_xaf', i.provider_fee_xaf, 'total_xaf', i.total_xaf, 'status', i.status, 'paid_at', i.paid_at,
        'refunded_xaf', (select coalesce(sum(r.amount_xaf), 0) from billing.refund as r
                         where r.invoice_id = i.id and r.status = 'succeeded'),
        'refund_pending_xaf', (select coalesce(sum(r.amount_xaf), 0) from billing.refund as r
                               where r.invoice_id = i.id and r.status in ('requested', 'submitting', 'pending'))) as x
      from billing.invoice as i
      join scheduling.appointment as a on a.id = i.appointment_id
      join patient.patient as pa on pa.id = i.patient_id
      join identity.person as pe on pe.id = pa.person_id
      where i.organization_id = p_organization_id and i.status <> 'void' and i.status <> 'issued'
      order by i.created_at desc
      limit least(greatest(p_limit, 1), 500)) as s), '[]'::jsonb);
end;
$$;
revoke execute on function api.facility_payments(uuid, integer) from public, anon;
grant execute on function api.facility_payments(uuid, integer) to authenticated;

-- Platform admin (two-step sign-in): open reconciliation issues, oldest first. Ids and amounts only.
create or replace function api.billing_issues()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() or not identity.has_role('platform_admin') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'created_at', q.created_at,
        'invoice_number', i.number, 'organization_name', o.name, 'total_xaf', i.total_xaf, 'invoice_status', i.status)
      order by q.created_at)
    from billing.reconciliation_issue as q
    left join billing.invoice as i on i.id = q.invoice_id
    left join provider.organization as o on o.id = i.organization_id
    where q.status = 'open'), '[]'::jsonb);
end;
$$;
revoke execute on function api.billing_issues() from public, anon;
grant execute on function api.billing_issues() to authenticated;

create or replace function api.resolve_billing_issue(p_issue_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() or not identity.has_role('platform_admin') then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if char_length(coalesce(trim(p_note), '')) < 5 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  update billing.reconciliation_issue set status = 'resolved', resolution_note = left(trim(p_note), 500),
    resolved_by = auth.uid(), resolved_at = now()
  where id = p_issue_id and status = 'open';
  if not found then
    raise exception 'NOT_FOUND' using errcode = '22023';
  end if;
  perform private.log_event('amend', 'billing', 'reconciliation_issue', p_issue_id, p_actor_role => 'platform_admin');
end;
$$;
revoke execute on function api.resolve_billing_issue(uuid, text) from public, anon;
grant execute on function api.resolve_billing_issue(uuid, text) to authenticated;

-- A paid appointment that is cancelled or declined puts "refund due" in the admin queue at once.
create or replace function private.refund_due_on_cancel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status in ('cancelled', 'declined') and old.status is distinct from new.status then
    perform private.billing_issue('refund_due', i.id, i.id)
    from billing.invoice as i
    where i.appointment_id = new.id and i.status in ('paid', 'partially_refunded')
      and not exists (select 1 from billing.refund as r where r.invoice_id = i.id
                      and r.status in ('requested', 'submitting', 'pending', 'succeeded'));
  end if;
  return null;
end;
$$;
revoke execute on function private.refund_due_on_cancel() from public, anon, authenticated;
drop trigger if exists z_refund_due on scheduling.appointment;
create trigger z_refund_due after update of status on scheduling.appointment
  for each row execute function private.refund_due_on_cancel();

-- ── 8. Daily reconciliation ────────────────────────────────────────────────────────────────────
/*
 * - an intent never sent after 1 h: expired; one sent without a recorded answer: expired and stale_payment (the
 *   provider may have charged);
 * - an intent still pending after 24 h: stale_payment (ask the provider);
 * - a paid appointment that was cancelled or declined, with no refund asked: refund_due;
 * - a refund still requested or pending after 48 h: stale_refund.
 * Returns how many issues are open.
 */
create or replace function private.reconcile_payments()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
begin
  update billing.payment_intent set status = 'expired', status_changed_at = now(), error_code = 'NOT_SENT'
  where status = 'created' and created_at < now() - interval '1 hour';
  -- Claimed but no answer recorded after 1 h: the provider may have charged, so an admin checks it.
  for v_row in update billing.payment_intent set status = 'expired', status_changed_at = now(), error_code = 'NOT_CONFIRMED'
               where status = 'submitting' and status_changed_at < now() - interval '1 hour'
               returning id, invoice_id loop
    perform private.billing_issue('stale_payment', v_row.id, v_row.invoice_id);
  end loop;
  for v_row in select p.id, p.invoice_id from billing.payment_intent as p
               where p.status = 'pending' and p.status_changed_at < now() - interval '24 hours' loop
    perform private.billing_issue('stale_payment', v_row.id, v_row.invoice_id);
  end loop;
  for v_row in select i.id from billing.invoice as i join scheduling.appointment as a on a.id = i.appointment_id
               where i.status in ('paid', 'partially_refunded') and a.status in ('cancelled', 'declined')
                 and not exists (select 1 from billing.refund as r where r.invoice_id = i.id
                                 and r.status in ('requested', 'submitting', 'pending', 'succeeded')) loop
    perform private.billing_issue('refund_due', v_row.id, v_row.id);
  end loop;
  for v_row in select r.id, r.invoice_id from billing.refund as r
               where r.status in ('requested', 'submitting', 'pending') and r.status_changed_at < now() - interval '48 hours' loop
    perform private.billing_issue('stale_refund', v_row.id, v_row.invoice_id);
  end loop;
  return (select count(*)::integer from billing.reconciliation_issue where status = 'open');
end;
$$;
revoke execute on function private.reconcile_payments() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'payments-reconciliation') then
    perform cron.unschedule('payments-reconciliation');
  end if;
  perform cron.schedule('payments-reconciliation', '30 2 * * *', 'select private.reconcile_payments()');
end
$$;
