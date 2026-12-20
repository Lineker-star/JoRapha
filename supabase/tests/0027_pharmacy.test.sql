-- pgTAP: 0038_pharmacy (playbook Step 5.2). Acceptance: a prescription can be dispensed once in total quantity; stale
-- stock shows the warning; a pharmacist from another pharmacy cannot see the prescription.
--   users …d2a00000000N  1 patient P · 3 clinician D · 5 pharmacist A · 6 pharmacist B (other pharmacy) · 9 admin
begin;

create extension if not exists pgtap with schema extensions;

select plan(41);

insert into provider.profession (code, label_fr, label_en, approval_reference, approved_on)
values ('tap_ph', 'TAP', 'TAP', 'TAP test only', current_date);
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on)
values ('tap_ph', 'doctor', 'TAP test only', current_date);
create function private.tap_ph_verify() returns trigger language plpgsql security definer set search_path = ''
as $f$ begin
  insert into provider.profession_verification (practitioner_id, profession_code, official_source, credential_ids, reviewer_id)
  values (new.id, 'tap_ph', 'TAP test only', '{}', (select u.id from identity.user_account as u order by u.id limit 1));
  return null;
end $f$;
create trigger a_tap_ph_verify after insert on provider.practitioner
  for each row execute function private.tap_ph_verify();
select set_config('request.jwt.claims', '', true);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-d2a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.ph.' || n || '@jorapha.test'
from unnest(array['1', '3', '5', '6', '9']) as n;
insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date)
select ('00000000-0000-4000-8000-d2c00000000' || n)::uuid, ('00000000-0000-4000-8000-d2a00000000' || n)::uuid,
  'Pharma', 'Person ' || n, 'female', '1985-03-02'
from unnest(array['1', '3', '5', '6']) as n;
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status, phone) values
  ('00000000-0000-4000-8000-d2b000000001', 'health_centre', 'TAP Ph Centre', 'verified', '00000000-0000-4000-8000-d2a000000009', now(), 'active', null),
  ('00000000-0000-4000-8000-d2b000000002', 'pharmacy', 'TAP Pharmacy A', 'verified', '00000000-0000-4000-8000-d2a000000009', now(), 'active', '+237222000031'),
  ('00000000-0000-4000-8000-d2b000000003', 'pharmacy', 'TAP Pharmacy B', 'verified', '00000000-0000-4000-8000-d2a000000009', now(), 'active', '+237222000032');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-d2a000000009', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-d2a000000003', 'clinician', '00000000-0000-4000-8000-d2b000000001', '00000000-0000-4000-8000-d2a000000009'),
  ('00000000-0000-4000-8000-d2a000000005', 'pharmacy_staff', '00000000-0000-4000-8000-d2b000000002', '00000000-0000-4000-8000-d2a000000009'),
  ('00000000-0000-4000-8000-d2a000000006', 'pharmacy_staff', '00000000-0000-4000-8000-d2b000000003', '00000000-0000-4000-8000-d2a000000009');
insert into patient.patient (id, person_id) values
  ('00000000-0000-4000-8000-d2d000000001', '00000000-0000-4000-8000-d2c000000001');
insert into patient.consent (patient_id, purpose, policy_text_version) values
  ('00000000-0000-4000-8000-d2d000000001', 'platform_care', 'v1');
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-d2e000000001', '00000000-0000-4000-8000-d2c000000003', 'Dr Pharma Tester', 'active');
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code) values
  ('00000000-0000-4000-8000-d2e000000002', '00000000-0000-4000-8000-d2e000000001', '00000000-0000-4000-8000-d2b000000001', 'doctor');
insert into clinical.encounter (id, patient_id, practitioner_role_id, organization_id) values
  ('00000000-0000-4000-8000-d2f000000001', '00000000-0000-4000-8000-d2d000000001',
   '00000000-0000-4000-8000-d2e000000002', '00000000-0000-4000-8000-d2b000000001');
insert into clinical.medication_request (id, patient_id, encounter_id, code, dose, route, frequency, duration_days,
  quantity, quantity_unit, authorized_by_role_id, verification_code, allergy_override_reason) values
  ('00000000-0000-4000-8000-d29000000001', '00000000-0000-4000-8000-d2d000000001', '00000000-0000-4000-8000-d2f000000001',
   'paracetamol-500-tab', '500 mg', 'oral', '3 times a day', 5, 20, 'tablets',
   '00000000-0000-4000-8000-d2e000000002', 'TAPPHARMA234', 'Tolerated it before without reaction');

-- ── Denied: a user who does not act for the patient ──────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d2a000000006","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.send_prescription(gen_random_uuid(), '00000000-0000-4000-8000-d29000000001',
  '00000000-0000-4000-8000-d2b000000002')$$, '42501', null, 'someone who does not act for the patient cannot send it');
select is(api.my_prescription_routing('00000000-0000-4000-8000-d2d000000001') ->> 'error', 'not_allowed',
  'nor see where it was sent');
reset role;

-- ── Routing (patient) ───────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d2a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select ok(jsonb_array_length(api.participating_pharmacies()) >= 2, 'the patient sees participating pharmacies');
select lives_ok($$select api.send_prescription('00000000-0000-4000-8000-d28000000001',
  '00000000-0000-4000-8000-d29000000001', '00000000-0000-4000-8000-d2b000000002')$$, 'the patient sends it to pharmacy A');
select is(api.send_prescription('00000000-0000-4000-8000-d28000000001', '00000000-0000-4000-8000-d29000000001',
  '00000000-0000-4000-8000-d2b000000002') ->> 'replayed', 'true', 'resending is the same routing (OFF-004)');
select throws_ok($$select api.send_prescription('00000000-0000-4000-8000-d28000000002',
  '00000000-0000-4000-8000-d29000000001', '00000000-0000-4000-8000-d2b000000003')$$, '22023', 'ALREADY_SENT',
  'it cannot be at two pharmacies at once');
reset role;
select ok(exists (select 1 from notification.outbox where template_code = 'prescription_received'
  and recipient_user_id = '00000000-0000-4000-8000-d2a000000005'), 'pharmacy A is told');

-- ── Another pharmacy sees nothing ───────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d2a000000006","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.pharmacy_queue('00000000-0000-4000-8000-d2b000000002')$$, '42501', null,
  'a pharmacist of another pharmacy cannot open pharmacy A''s queue');
select is(jsonb_array_length(api.pharmacy_queue('00000000-0000-4000-8000-d2b000000003') -> 'items'), 0,
  'and the prescription is not in their own queue');
select throws_ok($$select api.dispense(gen_random_uuid(), '00000000-0000-4000-8000-d28000000001', 1)$$, '42501', null,
  'nor can they dispense it');
select throws_ok($$select * from pharmacy.prescription_routing$$, '42501', null, 'no direct table access');
select throws_ok($$select api.pharmacy_decide('00000000-0000-4000-8000-d28000000001', 'validated')$$, '42501', null,
  'pharmacy B cannot validate pharmacy A''s prescription');
select throws_ok($$select * from clinical.medication_dispense$$, '42501', null, 'no direct access to dispenses');
select throws_ok($$select * from pharmacy.stock_snapshot$$, '42501', null, 'nor to stock rows');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d2a000000005","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.pharmacy_queue('00000000-0000-4000-8000-d2b000000002')$$, '42501', null,
  'a pharmacist needs two-step sign-in');
reset role;

-- ── Pharmacist A: validation and dispensing once in total ───────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d2a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.pharmacy_queue('00000000-0000-4000-8000-d2b000000002') -> 'items' -> 0 -> 'prescription' ->> 'verification_code',
  'TAPPHARMA234', 'pharmacy A sees the prescription with its verification code');
select is(api.pharmacy_queue('00000000-0000-4000-8000-d2b000000002') -> 'items' -> 0 -> 'prescription' ->> 'allergy_override',
  'true', 'and that it was prescribed despite a recorded allergy (0053)');
select ok(api.pharmacy_queue('00000000-0000-4000-8000-d2b000000002')::text not like '%Tolerated it before%',
  'but not the prescriber''s reason');
select throws_ok($$select api.dispense(gen_random_uuid(), '00000000-0000-4000-8000-d28000000001', 5)$$, '22023',
  'NOT_VALIDATED', 'nothing is dispensed before validation');
select throws_ok($$select api.pharmacy_decide('00000000-0000-4000-8000-d28000000001', 'queried', '')$$, '22023',
  'NOTE_REQUIRED', 'a query needs its question');
select lives_ok($$select api.pharmacy_decide('00000000-0000-4000-8000-d28000000001', 'validated')$$,
  'the pharmacist validates');
select is(api.dispense('00000000-0000-4000-8000-d27000000001', '00000000-0000-4000-8000-d28000000001', 10) ->> 'dispensed',
  '10', 'a partial dispense of 10 of 20');
select is(api.dispense('00000000-0000-4000-8000-d27000000001', '00000000-0000-4000-8000-d28000000001', 10) ->> 'replayed',
  'true', 'resending the same dispense changes nothing');
select throws_ok($$select api.dispense(gen_random_uuid(), '00000000-0000-4000-8000-d28000000001', 15)$$, '22023',
  'EXCEEDS_PRESCRIPTION', 'more than the prescribed total is refused');
select lives_ok($$select api.dispense(gen_random_uuid(), '00000000-0000-4000-8000-d28000000001', 10)$$,
  'the remaining 10 are dispensed');
select throws_ok($$select api.dispense(gen_random_uuid(), '00000000-0000-4000-8000-d28000000001', 1)$$, '22023', null,
  'nothing more can be dispensed');
reset role;
select is((select sum(quantity) from clinical.medication_dispense
  where medication_request_id = '00000000-0000-4000-8000-d29000000001'), 20::numeric,
  'the prescription was dispensed once in total quantity');
select is((select status from clinical.medication_request where id = '00000000-0000-4000-8000-d29000000001'),
  'completed', 'and is completed');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d2a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.my_prescription_routing('00000000-0000-4000-8000-d2d000000001') -> 'items' -> 0 ->> 'status', 'completed',
  'the patient sees it completed');
reset role;
select ok(private.medication_reminders() >= 1, 'a dispensed medicine within its duration gets a daily reminder');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d2a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.withdraw_prescription('00000000-0000-4000-8000-d28000000001')$$, '22023', 'NOT_NOW',
  'a dispensed prescription cannot be withdrawn');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d2a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.mark_dispense_in_error('00000000-0000-4000-8000-d27000000001', 'x')$$, '22023',
  'REASON_REQUIRED', 'marking a dispense in error needs a reason');
select lives_ok($$select api.mark_dispense_in_error('00000000-0000-4000-8000-d27000000001', 'Wrong quantity entered')$$,
  'a wrong dispense is marked in error (the original stays)');
select is(api.pharmacy_queue('00000000-0000-4000-8000-d2b000000002') -> 'items' -> 0 ->> 'dispensed', '10',
  'it no longer counts toward the total');
select lives_ok($$select api.dispense(gen_random_uuid(), '00000000-0000-4000-8000-d28000000001', 10)$$,
  'so the remaining quantity can be dispensed, still never more than prescribed');
reset role;
select is((select count(*)::int from clinical.medication_dispense
  where medication_request_id = '00000000-0000-4000-8000-d29000000001'), 3, 'nothing was deleted');

-- ── Stock with freshness ────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d2a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.update_stock('00000000-0000-4000-8000-d26000000001', '00000000-0000-4000-8000-d2b000000002',
  'paracetamol-500-tab', 'available', 150, now() - interval '30 hours')$$,
  'an update queued offline 30 hours ago keeps the time it was observed');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d2a000000006","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.update_stock(gen_random_uuid(), '00000000-0000-4000-8000-d2b000000002',
  'paracetamol-500-tab', 'out')$$, '42501', null, 'another pharmacy cannot change pharmacy A''s stock');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d2a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((api.pharmacy_stock('00000000-0000-4000-8000-d2b000000002') -> 'items' -> 0 ->> 'stale')::boolean, true,
  'stock older than 24 hours is marked stale (the app says "call to confirm")');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d2a000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.update_stock(gen_random_uuid(), '00000000-0000-4000-8000-d2b000000002',
  'paracetamol-500-tab', 'low', 150)$$, 'a fresh update');
select is((api.pharmacy_stock('00000000-0000-4000-8000-d2b000000002') -> 'items' -> 0 ->> 'band') || '|' ||
  (api.pharmacy_stock('00000000-0000-4000-8000-d2b000000002') -> 'items' -> 0 ->> 'stale') || '|' ||
  (api.pharmacy_stock('00000000-0000-4000-8000-d2b000000002') -> 'items' -> 0 ->> 'source'), 'low|false|pharmacy',
  'the latest band is shown, fresh, with its source');
reset role;

select * from finish();
rollback;
