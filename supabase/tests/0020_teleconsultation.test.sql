-- pgTAP: 0031_teleconsultation (playbook Step 3.2). Who may join the video/audio room and when, the message thread
-- per appointment (participants only, append-only, retries, closing), attachments behind the upload gate, and the
-- clinician's queue.
--   users  …7a00000000NN  01 patient P · 02 caregiver of P (view_record) · 03 other patient O ·
--          04 caregiver of P without view_record · 31 clinician D (facility A, all appointments) · 32 clinician E (A, not on these appointments) · 41 admin
--   appointments …7f000000000N  1 video now+5 min · 2 audio in 3 h · 3 chat now+50 min · 5 video completed 4 days ago ·
--          6 video completed 1 h ago · 8 in person in 6 h · 7 video still in progress, planned end 2.5 h ago
begin;

create extension if not exists pgtap with schema extensions;

select plan(70);

-- Roles need an approved profession (0021). This one exists only inside this test.
insert into provider.profession (code, label_fr, label_en, approval_reference, approved_on)
values ('tap_tc', 'TAP', 'TAP', 'TAP test only', current_date);
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on)
values ('tap_tc', 'doctor', 'TAP test only', current_date);
create function private.tap_tc_verify() returns trigger language plpgsql security definer set search_path = ''
as $f$ begin
  insert into provider.profession_verification (practitioner_id, profession_code, official_source, credential_ids, reviewer_id)
  values (new.id, 'tap_tc', 'TAP test only', '{}', (select u.id from identity.user_account as u order by u.id limit 1));
  return null;
end $f$;
create trigger a_tap_tc_verify after insert on provider.practitioner
  for each row execute function private.tap_tc_verify();
select set_config('request.jwt.claims', '', true);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-7a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.tc.' || n || '@jorapha.test'
from unnest(array['01', '02', '03', '04', '31', '32', '41']) as n;

insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status, phone) values
  ('00000000-0000-4000-8000-7b0000000001', 'health_centre', 'TAP Tele Centre A', 'verified',
   '00000000-0000-4000-8000-7a0000000041', now(), 'active', '+237222000001');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-7a0000000041', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-7a0000000031', 'clinician', '00000000-0000-4000-8000-7b0000000001', '00000000-0000-4000-8000-7a0000000041'),
  ('00000000-0000-4000-8000-7a0000000032', 'clinician', '00000000-0000-4000-8000-7b0000000001', '00000000-0000-4000-8000-7a0000000041');
insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date)
select ('00000000-0000-4000-8000-7c00000000' || n)::uuid, ('00000000-0000-4000-8000-7a00000000' || n)::uuid,
  'Tele', 'Person ' || n, 'female', '1985-03-02'
from unnest(array['01', '02', '03', '04', '31', '32']) as n;
insert into patient.patient (id, person_id) values
  ('00000000-0000-4000-8000-7d0000000001', '00000000-0000-4000-8000-7c0000000001'),
  ('00000000-0000-4000-8000-7d0000000003', '00000000-0000-4000-8000-7c0000000003');
insert into patient.related_person (patient_id, person_id, relationship, authority_scope, verification_status,
  verified_by, verified_at) values
  ('00000000-0000-4000-8000-7d0000000001', '00000000-0000-4000-8000-7c0000000002', 'spouse',
   array['view_record', 'receive_notifications'], 'verified', '00000000-0000-4000-8000-7a0000000041', now()),
  ('00000000-0000-4000-8000-7d0000000001', '00000000-0000-4000-8000-7c0000000004', 'sibling',
   array['receive_notifications'], 'verified', '00000000-0000-4000-8000-7a0000000041', now());
insert into provider.practitioner (id, person_id, display_name, status) values
  ('00000000-0000-4000-8000-7e0000000001', '00000000-0000-4000-8000-7c0000000031', 'Dr Dee Tele', 'active'),
  ('00000000-0000-4000-8000-7e0000000003', '00000000-0000-4000-8000-7c0000000032', 'Dr Eee Tele', 'active');
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, expires_on)
select ('00000000-0000-4000-8000-7e00000000' || n)::uuid, 'registration', 'TAP council', 'TAP-TC-' || n, 'verified',
  current_date + 365
from unnest(array['01', '03']) as n;
insert into provider.practitioner_role (id, practitioner_id, organization_id, role_code) values
  ('00000000-0000-4000-8000-7e0000000002', '00000000-0000-4000-8000-7e0000000001', '00000000-0000-4000-8000-7b0000000001', 'doctor'),
  ('00000000-0000-4000-8000-7e0000000004', '00000000-0000-4000-8000-7e0000000003', '00000000-0000-4000-8000-7b0000000001', 'doctor');

-- One rule, then a slot and an appointment per case (inserted directly: booking itself is tested in 0017).
select set_config('tap.t0', date_trunc('minute', now())::text, true);
select set_config('tap.same_day', (private.douala_date(current_setting('tap.t0')::timestamptz + interval '5 minutes')
  = private.douala_date(now()))::text, true);
insert into scheduling.availability_rule (id, practitioner_role_id, practitioner_id, organization_id, channel, weekday,
  start_time, end_time, slot_minutes, valid_from) values
  ('00000000-0000-4000-8000-7f0000000000', '00000000-0000-4000-8000-7e0000000002',
   '00000000-0000-4000-8000-7e0000000001', '00000000-0000-4000-8000-7b0000000001', 'video', 1, '08:00', '12:00', 30,
   current_date);
create temporary table tap_appts (n int, channel text, status text, starts_at timestamptz, changed_at timestamptz)
  on commit drop;
insert into tap_appts values
  (1, 'video', 'confirmed', current_setting('tap.t0')::timestamptz + interval '5 minutes', now()),
  (2, 'audio', 'confirmed', current_setting('tap.t0')::timestamptz + interval '3 hours', now()),
  (3, 'chat', 'confirmed', current_setting('tap.t0')::timestamptz + interval '50 minutes', now()),
  (5, 'video', 'completed', current_setting('tap.t0')::timestamptz - interval '4 days', now() - interval '4 days'),
  (6, 'video', 'completed', current_setting('tap.t0')::timestamptz - interval '2 hours', now() - interval '1 hour'),
  (7, 'video', 'in_progress', current_setting('tap.t0')::timestamptz - interval '3 hours', now() - interval '3 hours'),
  (8, 'in_person', 'confirmed', current_setting('tap.t0')::timestamptz + interval '6 hours', now());
insert into scheduling.slot (id, rule_id, practitioner_id, starts_at, ends_at)
select ('00000000-0000-4000-8000-7f100000000' || n)::uuid, '00000000-0000-4000-8000-7f0000000000',
  '00000000-0000-4000-8000-7e0000000001', starts_at, starts_at + interval '30 minutes'
from tap_appts;
insert into scheduling.appointment (id, idempotency_key, slot_id, rule_id, patient_id, practitioner_id,
  practitioner_role_id, organization_id, channel, starts_at, ends_at, status, hold_expires_at, requested_by,
  status_changed_at)
select ('00000000-0000-4000-8000-7f000000000' || n)::uuid, gen_random_uuid(),
  ('00000000-0000-4000-8000-7f100000000' || n)::uuid, '00000000-0000-4000-8000-7f0000000000',
  '00000000-0000-4000-8000-7d0000000001', '00000000-0000-4000-8000-7e0000000001',
  '00000000-0000-4000-8000-7e0000000002', '00000000-0000-4000-8000-7b0000000001', channel, starts_at,
  starts_at + interval '30 minutes', status, starts_at, '00000000-0000-4000-8000-7a0000000001', changed_at
from tap_appts;

-- The local seed may open the upload gate: start with it closed, as on a hosted project.
insert into provider.evidence_upload_gate (uploads_enabled) values (false)
on conflict (singleton) do update set uploads_enabled = false;

-- ── Privileges ──────────────────────────────────────────────────────────────────────────────────
select ok(not has_function_privilege('anon', 'api.consultation_join(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'api.consultation_messages(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'api.send_consultation_message(uuid, uuid, text, text, boolean)', 'EXECUTE')
  and not has_function_privilege('anon', 'api.consultation_queue()', 'EXECUTE'),
  'anonymous visitors cannot call the teleconsultation functions');
select ok(not has_function_privilege('anon', 'private.consultation_side(uuid)', 'EXECUTE'),
  'nor the participant helper');
select ok((select relrowsecurity and relforcerowsecurity from pg_class
  where oid = 'clinical.consultation_message'::regclass)
  and (select relrowsecurity and relforcerowsecurity from pg_class where oid = 'scheduling.consultation_join'::regclass),
  'both new tables force row level security');
select ok(private.consultation_attachment_appointment(
    '00000000-0000-4000-8000-7f0000000001/aaaaaaaa-0000-4000-8000-000000000001.pdf')
  = '00000000-0000-4000-8000-7f0000000001'
  and private.consultation_attachment_appointment('00000000-0000-4000-8000-7f0000000001/../x.pdf') is null
  and private.consultation_attachment_appointment(
    '00000000-0000-4000-8000-7f0000000001/aaaaaaaa-0000-4000-8000-000000000001.html') is null,
  'attachment names are <appointment>/<message>.<pdf|jpg|png> only');
select ok((select not public from storage.buckets where id = 'consultation-attachments'),
  'the attachment bucket is private');

-- ── Joining the room ────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.consultation_join('00000000-0000-4000-8000-7f0000000001') ->> 'room',
  'jr-000000000000400080007f0000000001', 'the patient joins the room of their confirmed video appointment');
select ok((api.consultation_join('00000000-0000-4000-8000-7f0000000001') ->> 'identity') ~ '^patient-[0-9a-f]{12}$',
  'the participant name carries no personal data');
select ok((api.consultation_join('00000000-0000-4000-8000-7f0000000001') ->> 'expires_at')::timestamptz
  <= now() + interval '2 hours', 'the room access expires within 2 hours');
select throws_ok($$select api.consultation_join('00000000-0000-4000-8000-7f0000000002')$$, '22023', 'NOT_NOW',
  'an appointment in 3 hours cannot be joined yet');
select throws_ok($$select api.consultation_join('00000000-0000-4000-8000-7f0000000006')$$, '22023', 'NOT_NOW',
  'a completed appointment cannot be joined');
select is(api.consultation_join('00000000-0000-4000-8000-7f0000000007') ->> 'side', 'patient',
  'a consultation still under way can be rejoined after its planned end');
select throws_ok($$select api.consultation_join('00000000-0000-4000-8000-7f0000000003')$$, '22023', 'WRONG_CHANNEL',
  'a chat appointment has no room');
select is(api.consultation_join('00000000-0000-4000-8000-7f0000000008') ->> 'error', 'not_allowed',
  'an in-person appointment has no room');
select is(api.consultation_messages('00000000-0000-4000-8000-7f0000000008') ->> 'error', 'not_allowed',
  'nor a message thread');
select is(api.consultation_join(gen_random_uuid()) ->> 'error', 'not_allowed',
  'an unknown appointment is refused');
select throws_ok($$select * from scheduling.consultation_join$$, '42501', null,
  'the join log cannot be read directly');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.consultation_join('00000000-0000-4000-8000-7f0000000001') ->> 'side', 'caregiver',
  'a caregiver with view_record joins as caregiver');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000004","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.consultation_join('00000000-0000-4000-8000-7f0000000001') ->> 'error', 'not_allowed',
  'a caregiver without view_record cannot join');
select is((select count(*)::int from clinical.consultation_message), 0, 'nor read messages');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.consultation_join('00000000-0000-4000-8000-7f0000000001') ->> 'error', 'not_allowed',
  'a third user cannot obtain the room');
reset role;
select ok((select count(*) from audit.audit_event where action = 'read' and entity_table = 'appointment'
  and reason = 'teleconsultation_join' and outcome = 'denied'
  and actor_user_id = '00000000-0000-4000-8000-7a0000000003') >= 1, 'the refused attempt is audited');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000032","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.consultation_join('00000000-0000-4000-8000-7f0000000001') ->> 'error', 'not_allowed',
  'another clinician of the same facility cannot join');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000031","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.consultation_join('00000000-0000-4000-8000-7f0000000001') ->> 'error', 'not_allowed',
  'the clinician needs two-step sign-in');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(api.consultation_join('00000000-0000-4000-8000-7f0000000001') ->> 'side', 'clinician',
  'the appointment''s clinician joins with two-step sign-in');
reset role;

select is((select count(*)::int from scheduling.consultation_join
  where appointment_id = '00000000-0000-4000-8000-7f0000000001'), 5, 'every join is recorded');
select ok((select count(*) from audit.audit_event where entity_table = 'appointment'
  and reason = 'teleconsultation_join' and outcome = 'success'
  and patient_id = '00000000-0000-4000-8000-7d0000000001') >= 6, 'and audited with the patient');

-- ── Messages ────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select lives_ok($$select api.send_consultation_message('aaaaaaaa-0000-4000-8000-0000000000a1',
  '00000000-0000-4000-8000-7f0000000001', 'Bonjour docteur')$$, 'the patient sends a message');
select is(api.send_consultation_message('aaaaaaaa-0000-4000-8000-0000000000a1',
  '00000000-0000-4000-8000-7f0000000001', 'Bonjour docteur') ->> 'id', 'aaaaaaaa-0000-4000-8000-0000000000a1',
  'sending the same message again returns it (retry)');
select throws_ok($$select api.send_consultation_message('aaaaaaaa-0000-4000-8000-0000000000a1',
  '00000000-0000-4000-8000-7f0000000001', 'Bonjour docteur, j''ai changé le texte')$$, '23505', 'ID_EXISTS',
  'a retry with different text is refused, never reported as sent');
select lives_ok($$select api.send_consultation_message('aaaaaaaa-0000-4000-8000-0000000000a2',
  '00000000-0000-4000-8000-7f0000000003', 'Question par chat')$$, 'a chat appointment has a thread');
select lives_ok($$select api.send_consultation_message('aaaaaaaa-0000-4000-8000-0000000000a3',
  '00000000-0000-4000-8000-7f0000000006', 'Résultat envoyé')$$,
  'messages can follow a consultation completed an hour ago');
select throws_ok($$select api.send_consultation_message(gen_random_uuid(),
  '00000000-0000-4000-8000-7f0000000005', 'Trop tard')$$, '22023', 'NOT_NOW',
  'the thread closes 72 hours after the consultation');
select throws_ok($$select api.send_consultation_message(gen_random_uuid(),
  '00000000-0000-4000-8000-7f0000000001', '   ')$$, '22023', 'INVALID', 'an empty message is refused');
select throws_ok($$select api.send_consultation_message(gen_random_uuid(),
  '00000000-0000-4000-8000-7f0000000001', repeat('x', 4001))$$, '22023', 'INVALID',
  'a message over 4000 characters is refused');
select throws_ok($$select api.send_consultation_message(gen_random_uuid(),
  '00000000-0000-4000-8000-7f0000000001', null, 'scan.pdf', true)$$, '22023', 'UPLOADS_CLOSED',
  'attachments wait for the malware scanner (upload gate closed)');
select throws_ok($$insert into storage.objects (bucket_id, name, owner_id) values ('consultation-attachments',
  '00000000-0000-4000-8000-7f0000000001/aaaaaaaa-0000-4000-8000-0000000000b1.pdf', '00000000-0000-4000-8000-7a0000000001')$$,
  '42501', null, 'nor can a file be uploaded while the gate is closed');
select throws_ok($$insert into clinical.consultation_message (id, appointment_id, patient_id, sender_user_id,
  sender_side, body) values (gen_random_uuid(), '00000000-0000-4000-8000-7f0000000001',
  '00000000-0000-4000-8000-7d0000000001', '00000000-0000-4000-8000-7a0000000001', 'patient', 'x')$$, '42501', null,
  'messages cannot be written directly');
select throws_ok($$update clinical.consultation_message set body = 'changed'
  where id = 'aaaaaaaa-0000-4000-8000-0000000000a1'$$, '42501', null, 'nor changed');
reset role;
select ok((select count(*) from notification.outbox where template_code = 'consultation_message'
  and recipient_user_id = '00000000-0000-4000-8000-7a0000000031'
  and entity_id = '00000000-0000-4000-8000-7f0000000001') = 1, 'the clinician is told (ids only, once a day)');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.send_consultation_message('aaaaaaaa-0000-4000-8000-0000000000a1',
  '00000000-0000-4000-8000-7f0000000001', 'Reuse')$$, '23505', 'ID_EXISTS',
  'another participant cannot reuse a message id');
select lives_ok($$select api.send_consultation_message('aaaaaaaa-0000-4000-8000-0000000000a4',
  '00000000-0000-4000-8000-7f0000000001', 'Bonjour, je vous appelle dans 5 minutes')$$, 'the clinician answers');
select is(jsonb_array_length(api.consultation_messages('00000000-0000-4000-8000-7f0000000001') -> 'messages'), 2,
  'the clinician reads the thread');
reset role;
select ok((select count(*) from notification.outbox where template_code = 'consultation_message'
  and recipient_user_id in ('00000000-0000-4000-8000-7a0000000001', '00000000-0000-4000-8000-7a0000000002')) >= 1,
  'the patient side is told');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select (api.consultation_messages('00000000-0000-4000-8000-7f0000000001') -> 'messages' -> 1 ->> 'sender_side')),
  'clinician', 'the caregiver reads the thread, oldest first');
select is(api.consultation_messages('00000000-0000-4000-8000-7f0000000001') -> 'patient' ->> 'family_name', 'Tele',
  'the thread names the patient (wrong-patient protection)');
select is(api.consultation_messages('00000000-0000-4000-8000-7f0000000001') -> 'messages' -> 0 ->> 'sender_name',
  'TELE Person 01', 'each message names its sender');
select is((select count(*)::int from clinical.consultation_message
  where appointment_id = '00000000-0000-4000-8000-7f0000000001'), 2, 'and receives it directly (Realtime path)');
select lives_ok($$select api.send_consultation_message('aaaaaaaa-0000-4000-8000-0000000000a5',
  '00000000-0000-4000-8000-7f0000000003', 'Question de l''aidant')$$, 'the caregiver writes too');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(api.consultation_messages('00000000-0000-4000-8000-7f0000000001') ->> 'error', 'not_allowed',
  'a third user cannot read the thread');
select is((select count(*)::int from clinical.consultation_message), 0, 'nor see any message directly');
select throws_ok($$select api.send_consultation_message(gen_random_uuid(),
  '00000000-0000-4000-8000-7f0000000001', 'Hello')$$, '42501', 'NOT_ALLOWED', 'nor write in it');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000032","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::int from clinical.consultation_message), 0,
  'another clinician of the facility sees no message');
select is(api.consultation_messages('00000000-0000-4000-8000-7f0000000001') ->> 'error', 'not_allowed',
  'nor reads the thread');
reset role;
select ok((select count(*) from audit.audit_event where entity_table = 'consultation_message' and action = 'read'
  and outcome = 'success' and patient_id = '00000000-0000-4000-8000-7d0000000001') >= 2,
  'thread reads are audited');

-- ── Attachments (gate open) ─────────────────────────────────────────────────────────────────────
insert into provider.evidence_upload_gate (uploads_enabled) values (true)
on conflict (singleton) do update set uploads_enabled = true;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.send_consultation_message('aaaaaaaa-0000-4000-8000-0000000000b1',
  '00000000-0000-4000-8000-7f0000000001', null, 'scan.pdf', true)$$, '22023', 'FILE_MISSING',
  'an attachment must be uploaded first');
select lives_ok($$insert into storage.objects (bucket_id, name, owner_id, metadata) values ('consultation-attachments',
  '00000000-0000-4000-8000-7f0000000001/aaaaaaaa-0000-4000-8000-0000000000b1.pdf', '00000000-0000-4000-8000-7a0000000001',
  '{"mimetype":"application/pdf","size":2048}')$$, 'a participant uploads into the appointment''s folder');
select throws_ok($$insert into storage.objects (bucket_id, name, owner_id) values ('consultation-attachments',
  '00000000-0000-4000-8000-7f0000000005/aaaaaaaa-0000-4000-8000-0000000000b2.pdf', '00000000-0000-4000-8000-7a0000000001')$$,
  '42501', null, 'not into a closed thread');
select is((select count(*)::int from storage.objects where bucket_id = 'consultation-attachments'), 0,
  'an uploaded file is not readable until it is attached to a message');
select is((select count(*)::int from clinical.consultation_message
  where appointment_id = '00000000-0000-4000-8000-7f0000000001'), 2, 'the patient reads the thread directly');
select is(api.send_consultation_message('aaaaaaaa-0000-4000-8000-0000000000b1',
  '00000000-0000-4000-8000-7f0000000001', null, 'scan.pdf', true) ->> 'id', 'aaaaaaaa-0000-4000-8000-0000000000b1',
  'the patient sends the attachment');
select is((select count(*)::int from storage.objects where bucket_id = 'consultation-attachments'), 1,
  'then participants can read it');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$insert into storage.objects (bucket_id, name, owner_id) values ('consultation-attachments',
  '00000000-0000-4000-8000-7f0000000001/aaaaaaaa-0000-4000-8000-0000000000b4.png', '00000000-0000-4000-8000-7a0000000031')$$,
  'the clinician uploads too');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$insert into storage.objects (bucket_id, name, owner_id) values ('consultation-attachments',
  '00000000-0000-4000-8000-7f0000000001/aaaaaaaa-0000-4000-8000-0000000000b3.pdf', '00000000-0000-4000-8000-7a0000000003')$$,
  '42501', null, 'a third user cannot upload into the appointment');
select is((select count(*)::int from storage.objects where bucket_id = 'consultation-attachments'), 0,
  'nor read its files');
reset role;

-- ── The clinician's queue ───────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000031","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select set_config('tap.queue', api.consultation_queue()::text, true);
select ok(exists (select 1 from jsonb_array_elements(current_setting('tap.queue')::jsonb -> 'queue') as q
    where q ->> 'appointment_id' = '00000000-0000-4000-8000-7f0000000001' and q ->> 'patient_joined_at' is not null
      and q -> 'patient' ->> 'family_name' = 'Tele')
  or not current_setting('tap.same_day')::boolean,
  'the queue shows today''s video patient, when they joined, with their identity');
select ok(not exists (select 1 from jsonb_array_elements(current_setting('tap.queue')::jsonb -> 'queue') as q
    where q ->> 'status' = 'completed'), 'completed appointments leave the queue');
reset role;
select ok((select count(*) from audit.audit_event where reason = 'consultation_queue'
  and actor_user_id = '00000000-0000-4000-8000-7a0000000031') >= 1
  or not current_setting('tap.same_day')::boolean,
  'queue reads are audited per patient shown');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000032","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(jsonb_array_length(api.consultation_queue() -> 'queue'), 0,
  'another clinician''s queue does not show these patients');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000031","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.consultation_queue()$$, '42501', 'NOT_ALLOWED', 'the queue needs two-step sign-in');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-7a0000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.consultation_queue()$$, '42501', 'NOT_ALLOWED', 'patients have no queue');
reset role;

select * from finish();
rollback;
