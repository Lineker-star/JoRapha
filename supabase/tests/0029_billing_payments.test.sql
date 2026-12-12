-- pgTAP: 0040_billing_payments (playbook Step 5.4). Price disclosure with separate fees, payment start by the
-- patient only, status set only by the (service-role) webhook path, duplicate and forged events, receipts, refunds
-- by a facility admin with two-step sign-in, and the reconciliation queue.
--   users  …e1a00000000NN  01 patient P · 03 other patient O · 41 platform admin · 51 facility admin of A
--   appointments …e1f000000000N  1 in person 5 000 XAF tomorrow · 2 video (free) · 3 in person 5 000 XAF, later cancelled
begin;

create extension if not exists pgtap with schema extensions;

select plan(68);

insert into provider.profession (code, label_fr, label_en, approval_reference, approved_on)
values ('tap_bill', 'TAP', 'TAP', 'TAP test only', current_date);
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on)
values ('tap_bill', 'doctor', 'TAP test only', current_date);
create function private.tap_bill_verify() returns trigger language plpgsql security definer set search_path = ''
as $f$ begin
  insert into provider.profession_verification (practitioner_id, profession_code, official_source, credential_ids, reviewer_id)
  values (new.id, 'tap_bill', 'TAP test only', '{}', (select u.id from identity.user_account as u order by u.id limit 1));
  return null;
end $f$;
create trigger a_tap_bill_verify after insert on provider.practitioner
  for each row execute function private.tap_bill_verify();
select set_config('request.jwt.claims', '', true);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-e1a0000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.bill.' || n || '@jorapha.test'
from unnest(array['01', '03', '31', '41', '51']) as n;
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status, phone) values
  ('00000000-0000-4000-8000-e1b000000001', 'health_centre', 'TAP Billing Centre A', 'verified',
   '00000000-0000-4000-8000-e1a000000041', now(), 'active', '+237222000009');
insert into provider.location (id, organization_id, name) values
  ('00000000-0000-4000-8000-e1b100000001', '00000000-0000-4000-8000-e1b000000001', 'TAP Billing site');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-e1a000000041', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-e1a000000051', 'facility_admin', '00000000-0000-4000-8000-e1b000000001',
   '00000000-0000-4000-8000-e1a000000041'),
  ('00000000-0000-4000-8000-e1a000000031', 'clinician', '00000000-0000-4000-8000-e1b000000001',
   '00000000-0000-4000-8000-e1a000000041');
insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date)
select ('00000000-0000-4000-8000-e1c0000000' || n)::uuid, ('00000000-0000-4000-8000-e1a0000000' || n)::uuid,
  'Bill', 'Person ' || n, 'female', '1985-03-02'
from unnest(array['01', '03', '31']) as n;
insert into patient.patient (id, person_id) values
  ('00000000-0000-4000-8000-e1d000000001', '00000000-0000-4000-8000-e1c000000001'),
  ('00000000-0000-4000-8000-e1d000000003', '00000000-0000-4000-8000-e1c000000003');
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-e1e000000001', '00000000-0000-4000-8000-e1c000000031', 'Dr Bill', 'active');
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, expires_on)
values ('00000000-0000-4000-8000-e1e000000001', 'registration', 'TAP council', 'TAP-BILL-1', 'verified', current_date + 365);
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code) values
  ('00000000-0000-4000-8000-e1e000000002', '00000000-0000-4000-8000-e1e000000001',
   '00000000-0000-4000-8000-e1b000000001', 'doctor');
insert into scheduling.availability_rule (id, practitioner_role_id, practitioner_id, organization_id, location_id,
  channel, weekday, start_time, end_time, slot_minutes, price_xaf, valid_from, status, decided_at, decided_by) values
  ('00000000-0000-4000-8000-e1f000000010', '00000000-0000-4000-8000-e1e000000002',
   '00000000-0000-4000-8000-e1e000000001', '00000000-0000-4000-8000-e1b000000001', '00000000-0000-4000-8000-e1b100000001', 'in_person', 1, '08:00', '12:00', 30,
   5000, current_date, 'approved', now() - interval '3 days', '00000000-0000-4000-8000-e1a000000051'),
  ('00000000-0000-4000-8000-e1f000000020', '00000000-0000-4000-8000-e1e000000002',
   '00000000-0000-4000-8000-e1e000000001', '00000000-0000-4000-8000-e1b000000001', null, 'video', 2, '08:00', '12:00', 30,
   null, current_date, 'approved', now() - interval '3 days', '00000000-0000-4000-8000-e1a000000051');
create temporary table tap_bill (n int, rule int, channel text, price int, starts_at timestamptz) on commit drop;
insert into tap_bill values
  (1, 10, 'in_person', 5000, date_trunc('minute', now()) + interval '1 day'),
  (2, 20, 'video', null, date_trunc('minute', now()) + interval '2 days'),
  (3, 10, 'in_person', 5000, date_trunc('minute', now()) + interval '3 days');
insert into scheduling.slot (id, rule_id, practitioner_id, starts_at, ends_at)
select ('00000000-0000-4000-8000-e1f10000000' || n)::uuid, ('00000000-0000-4000-8000-e1f0000000' || rule)::uuid,
  '00000000-0000-4000-8000-e1e000000001', starts_at, starts_at + interval '30 minutes'
from tap_bill;
insert into scheduling.appointment (id, idempotency_key, slot_id, rule_id, patient_id, practitioner_id,
  practitioner_role_id, organization_id, location_id, channel, starts_at, ends_at, price_xaf, status, hold_expires_at,
  requested_by)
select ('00000000-0000-4000-8000-e1f00000000' || n)::uuid, gen_random_uuid(),
  ('00000000-0000-4000-8000-e1f10000000' || n)::uuid, ('00000000-0000-4000-8000-e1f0000000' || rule)::uuid,
  '00000000-0000-4000-8000-e1d000000001', '00000000-0000-4000-8000-e1e000000001',
  '00000000-0000-4000-8000-e1e000000002', '00000000-0000-4000-8000-e1b000000001',
  case when channel = 'in_person' then '00000000-0000-4000-8000-e1b100000001'::uuid end, channel, starts_at,
  starts_at + interval '30 minutes', price, 'confirmed', starts_at, '00000000-0000-4000-8000-e1a000000001'
from tap_bill;

-- ── Privileges and RLS ──────────────────────────────────────────────────────────────────────────
select ok(not has_function_privilege('anon', 'api.quote_appointment_payment(uuid, uuid, text)', 'execute')
  and not has_function_privilege('anon', 'api.start_payment(uuid, uuid, uuid, text)', 'execute'),
  'anonymous visitors cannot quote or pay');
select ok(not has_function_privilege('authenticated', 'api.payments_record_event(text, text, text, text, text, integer, text, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'api.payments_intent_submitted(uuid, text, boolean, text)', 'execute')
  and not has_function_privilege('authenticated', 'api.payments_refund_submitted(uuid, text, boolean, text)', 'execute'),
  'a signed-in user can never record a payment status');
select ok(has_function_privilege('service_role', 'api.payments_record_event(text, text, text, text, text, integer, text, uuid)', 'execute'),
  'the webhook function (service role) can');
select is((select count(*)::int from pg_class as c join pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'billing' and c.relkind = 'r' and c.relrowsecurity and c.relforcerowsecurity), 7,
  'every billing table has forced RLS');
select is((select count(*)::int from information_schema.role_table_grants
  where table_schema = 'billing' and grantee in ('anon', 'authenticated')), 0,
  'and no table grant to API roles (everything goes through the checked functions)');

select ok(not has_function_privilege('authenticated', 'api.payments_claim_intent(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'api.payments_claim_refund(uuid)', 'execute'),
  'nor claim a payment or refund for sending');

-- ── Paying ahead is off until an admin configures a provider ────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select ok(not api.payments_enabled(), 'no provider is configured by the migration');
select throws_ok($$select api.quote_appointment_payment('00000000-0000-4000-8000-e19000000097',
  '00000000-0000-4000-8000-e1f000000001')$$, '22023', 'PAYMENTS_OFF', 'so nothing can be priced for payment');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e1a000000041","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.set_fee('provider:sandbox', 150, 0, 'Sandbox provider (test only)')$$, '42501', null,
  'a platform admin needs two-step sign-in to configure one');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e1a000000041","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.set_fee('provider:sandbox', 150, 0, 'Sandbox provider (test only)')$$,
  'and can then do it');
reset role;

-- ── Price disclosure ────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e1a000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.quote_appointment_payment('00000000-0000-4000-8000-e19000000099',
  '00000000-0000-4000-8000-e1f000000001')$$, '42501', null, 'another patient cannot price my appointment');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.quote_appointment_payment('00000000-0000-4000-8000-e19000000002',
  '00000000-0000-4000-8000-e1f000000002')$$, '22023', 'NOTHING_TO_PAY', 'a remote visit is free (0028 decision 3)');
select throws_ok($$select api.quote_appointment_payment('00000000-0000-4000-8000-e19000000098',
  '00000000-0000-4000-8000-e1f000000001', 'nosuch')$$, '22023', 'INVALID', 'an unknown provider is refused');
select set_config('tap.q', api.quote_appointment_payment('00000000-0000-4000-8000-e19000000001',
  '00000000-0000-4000-8000-e1f000000001')::text, true);
select is((current_setting('tap.q')::jsonb ->> 'service_xaf')::int, 5000, 'the service price is the accepted price');
select is((current_setting('tap.q')::jsonb ->> 'platform_fee_xaf')::int, 0, 'the platform fee is shown on its own');
select is((current_setting('tap.q')::jsonb ->> 'provider_fee_xaf')::int, 75, 'so is the provider fee (1.5 % rounded up)');
select is((current_setting('tap.q')::jsonb ->> 'total_xaf')::int, 5075, 'the total is their sum');
select ok((current_setting('tap.q')::jsonb ->> 'price_source') = 'facility_approved'
  and (current_setting('tap.q')::jsonb ->> 'price_updated_at') is not null
  and (current_setting('tap.q')::jsonb ->> 'fee_source') is not null, 'with the sources and times (RULE-08)');
select is((api.quote_appointment_payment('00000000-0000-4000-8000-e19000000001',
  '00000000-0000-4000-8000-e1f000000001') ->> 'quoted_at'), current_setting('tap.q')::jsonb ->> 'quoted_at',
  'the same quote id returns the same quote');
reset role;

-- ── Starting a payment ──────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e1a000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.start_payment('00000000-0000-4000-8000-e19100000009', gen_random_uuid(),
  '00000000-0000-4000-8000-e19000000001', '123')$$, '42501', null, 'nobody pays with someone else''s quote');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select set_config('tap.p', api.start_payment('00000000-0000-4000-8000-e19100000001',
  '00000000-0000-4000-8000-e19200000001', '00000000-0000-4000-8000-e19000000001', '123')::text, true);
select ok((current_setting('tap.p')::jsonb ->> 'status') = 'created'
  and (current_setting('tap.p')::jsonb ->> 'amount_xaf')::int = 5075, 'the payment starts for the quoted total');
select is(api.start_payment('00000000-0000-4000-8000-e19100000001', '00000000-0000-4000-8000-e19200000001',
  '00000000-0000-4000-8000-e19000000001', '123') ->> 'invoice_id', current_setting('tap.p')::jsonb ->> 'invoice_id',
  'a retry with the same key returns the same payment (OFF-004)');
select throws_ok($$select api.start_payment('00000000-0000-4000-8000-e19100000002', gen_random_uuid(),
  '00000000-0000-4000-8000-e19000000001', '123')$$, '22023', 'PAYMENT_IN_PROGRESS', 'one payment in flight per invoice');
select throws_ok($$select api.payments_record_event('sandbox', 'evt-forged', 'payment', 'x', 'succeeded', 5075)$$,
  '42501', null, 'the patient cannot mark the payment as paid');
reset role;

-- ── Webhook: forged, wrong amount, applied, duplicate ───────────────────────────────────────────
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select ok(api.payments_claim_intent('00000000-0000-4000-8000-e19100000001'), 'the initiate function claims the payment');
select ok(not api.payments_claim_intent('00000000-0000-4000-8000-e19100000001'),
  'a second submit gets nothing: the payment is never sent twice');
select throws_ok($$select api.payments_intent_submitted('00000000-0000-4000-8000-e19100000001', null, true)$$, '22023',
  'INVALID', 'accepted without a provider reference is refused');
select lives_ok($$select api.payments_intent_submitted('00000000-0000-4000-8000-e19100000001', 'sbx_ref_1', true)$$,
  'the initiate function records the provider reference');
select is(api.payments_record_event('sandbox', 'evt-0', 'payment', 'sbx_unknown', 'succeeded', 5075), 'unknown_reference',
  'an event for no known payment changes nothing');
select is(api.payments_record_event('sandbox', 'evt-1', 'payment', 'sbx_ref_1', 'succeeded', 100), 'amount_mismatch',
  'an event with another amount changes nothing');
reset role;
select is((select status from billing.invoice where id = (current_setting('tap.p')::jsonb ->> 'invoice_id')::uuid), 'issued',
  'so the invoice is still unpaid');
select is((select count(*)::int from billing.reconciliation_issue where status = 'open'
  and kind in ('unknown_reference', 'amount_mismatch')), 2, 'and both went to the admin queue');
set local role service_role;
select is(api.payments_record_event('sandbox', 'evt-2', 'payment', 'sbx_ref_1', 'succeeded', 5075, 'SUCCESSFUL'),
  'applied', 'the provider''s confirmation is applied');
select is(api.payments_record_event('sandbox', 'evt-2', 'payment', 'sbx_ref_1', 'succeeded', 5075, 'SUCCESSFUL'),
  'duplicate', 'the same webhook again is a duplicate');
select is(api.payments_record_event('sandbox', 'evt-3', 'payment', 'sbx_ref_1', 'failed', 5075, 'FAILED'),
  'conflicting_event', 'a contradicting event changes nothing and goes to the admin queue');
select is(api.payments_record_event('sandbox', 'evt-4', 'payment', 'sbx_ref_1', 'succeeded', 5075), 'ignored',
  'the same news under another event id is only stored');
reset role;
select ok((select status = 'paid' and paid_at is not null from billing.invoice
  where id = (current_setting('tap.p')::jsonb ->> 'invoice_id')::uuid), 'the invoice is paid');
select is((select status from billing.payment_intent where id = '00000000-0000-4000-8000-e19100000001'), 'succeeded',
  'the payment stays succeeded');
select is((select count(*)::int from notification.outbox where template_code = 'payment_received'
  and entity_id = (current_setting('tap.p')::jsonb ->> 'invoice_id')::uuid), 1, 'one status change: one notice');
select is((select count(*)::int from billing.payment_transaction where provider_ref = 'sbx_ref_1'), 4,
  'every distinct event is kept once');

-- ── After payment: patient side, receipt ────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.quote_appointment_payment('00000000-0000-4000-8000-e19000000003',
  '00000000-0000-4000-8000-e1f000000001')$$, '22023', 'ALREADY_PAID', 'a paid appointment is not priced again');
select is(api.my_payments() -> 0 ->> 'status', 'paid', 'the patient sees the payment as paid');
select is((api.payment_receipt((current_setting('tap.p')::jsonb ->> 'invoice_id')::uuid) ->> 'total_xaf')::int, 5075,
  'and gets the receipt');
select throws_ok($$select api.request_refund(gen_random_uuid(), (current_setting('tap.p')::jsonb ->> 'invoice_id')::uuid,
  5075, 'I want my money back')$$, '42501', null, 'a patient cannot refund themselves');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e1a000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.payment_receipt((current_setting('tap.p')::jsonb ->> 'invoice_id')::uuid)$$, '42501', null,
  'another patient cannot read the receipt');
select throws_ok($$select api.my_payments('00000000-0000-4000-8000-e1d000000001')$$, '42501', null,
  'nor the payments of someone else');
select throws_ok($$select api.facility_payments('00000000-0000-4000-8000-e1b000000001')$$, '42501', null,
  'nor the facility list');
reset role;

-- ── Refunds ─────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e1a000000051","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.request_refund(gen_random_uuid(), (current_setting('tap.p')::jsonb ->> 'invoice_id')::uuid,
  5075, 'Visit cancelled by the centre')$$, '42501', null, 'the facility admin needs two-step sign-in');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e1a000000051","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.request_refund(gen_random_uuid(), (current_setting('tap.p')::jsonb ->> 'invoice_id')::uuid,
  6000, 'Visit cancelled by the centre')$$, '22023', 'AMOUNT_TOO_HIGH', 'never more than was paid');
select lives_ok($$select api.request_refund('00000000-0000-4000-8000-e19300000001',
  (current_setting('tap.p')::jsonb ->> 'invoice_id')::uuid, 5075, 'Visit cancelled by the centre')$$,
  'the facility admin asks for the refund');
select is(api.refund_for_submission('00000000-0000-4000-8000-e19300000001'), 'requested', 'who may also send it');
select throws_ok($$select api.request_refund(gen_random_uuid(), (current_setting('tap.p')::jsonb ->> 'invoice_id')::uuid,
  1, 'One franc too many')$$, '22023', 'AMOUNT_TOO_HIGH', 'a second refund cannot go over what was paid');
select is((api.facility_payments('00000000-0000-4000-8000-e1b000000001') -> 0 ->> 'refund_pending_xaf')::int, 5075,
  'the facility list shows the refund in progress');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is(api.payments_claim_refund('00000000-0000-4000-8000-e19300000001') ->> 'payment_ref', 'sbx_ref_1',
  'the initiate function claims it and gets what to send');
select ok(api.payments_claim_refund('00000000-0000-4000-8000-e19300000001') is null, 'once: a refund is never sent twice');
select api.payments_refund_submitted('00000000-0000-4000-8000-e19300000001', 'sbx_rf_1', true);
select is(api.payments_record_event('sandbox', 'evt-r1', 'refund', 'sbx_rf_1', 'succeeded', 5075), 'applied',
  'the provider confirms the refund');
reset role;
select is((select status from billing.invoice where id = (current_setting('tap.p')::jsonb ->> 'invoice_id')::uuid),
  'refunded', 'the invoice is refunded');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.refund_for_submission('00000000-0000-4000-8000-e19300000001')$$, '42501', null,
  'a patient cannot send a refund');
reset role;

-- ── Reconciliation ──────────────────────────────────────────────────────────────────────────────
-- Appointment 3 is paid, then cancelled, and nobody asks for the refund.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select api.quote_appointment_payment('00000000-0000-4000-8000-e19000000004', '00000000-0000-4000-8000-e1f000000003');
select set_config('tap.p3', api.start_payment('00000000-0000-4000-8000-e19100000004',
  '00000000-0000-4000-8000-e19200000004', '00000000-0000-4000-8000-e19000000004', null)::text, true);
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
-- The webhook arrives before our record of the provider reference: matched on our own reference.
select api.payments_claim_intent('00000000-0000-4000-8000-e19100000004');
select is(api.payments_record_event('sandbox', 'evt-31', 'payment', 'sbx_ref_3', 'succeeded', 5075, null,
  '00000000-0000-4000-8000-e19100000004'), 'applied', 'a webhook faster than our own record still counts');
reset role;
update scheduling.appointment set status = 'cancelled', reason_code = 'patient_cancelled'
where id = '00000000-0000-4000-8000-e1f000000003';
select is((select count(*)::int from billing.reconciliation_issue where kind = 'refund_due' and status = 'open'
  and invoice_id = (current_setting('tap.p3')::jsonb ->> 'invoice_id')::uuid), 1, 'the refund is due at once');
select ok(private.reconcile_payments() >= 1, 'the daily reconciliation runs');
select is((select count(*)::int from billing.reconciliation_issue where kind = 'refund_due' and status = 'open'
  and invoice_id = (current_setting('tap.p3')::jsonb ->> 'invoice_id')::uuid), 1,
  'a paid, cancelled appointment without refund goes to the admin queue');
select private.reconcile_payments();
select is((select count(*)::int from billing.reconciliation_issue where kind = 'refund_due'
  and invoice_id = (current_setting('tap.p3')::jsonb ->> 'invoice_id')::uuid), 1, 'once, however often it runs');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e1a000000051","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.billing_issues()$$, '42501', null, 'the queue is for platform admins');
select throws_ok($$select api.resolve_billing_issue(gen_random_uuid(), 'Trying to close it')$$, '42501', null,
  'who alone can close an issue');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e1a000000041","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select ok(jsonb_array_length(api.billing_issues()) >= 3, 'the platform admin sees the open issues');
select lives_ok($$select api.resolve_billing_issue((select (x ->> 'id')::uuid from jsonb_array_elements(api.billing_issues()) as x
  where x ->> 'kind' = 'unknown_reference' limit 1), 'Test event from the sandbox, nothing to do')$$,
  'and resolves one with a note');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-e1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.set_fee('platform', 500, 0, 'Trying to change the fee')$$, '42501', null,
  'a patient cannot change a fee');
reset role;

select * from finish();
rollback;
