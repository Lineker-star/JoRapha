-- pgTAP: 0039_notification_service (playbook Step 5.3). Neutral push/SMS text enforced, approved templates only,
-- preferences, SMS consent, quiet hours, channel switches, queue → claim → delivery → callback.
--   users …d3a00000000N  1 patient P · 2 other user · 9 platform admin
begin;

create extension if not exists pgtap with schema extensions;

select plan(25);

select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-d3a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.notify.' || n || '@jorapha.test'
from unnest(array['1', '2', '9']) as n;
insert into identity.person (user_account_id, family_name, given_names, sex, phone) values
  ('00000000-0000-4000-8000-d3a000000001', 'Notify', 'Patient', 'female', '+237690000123');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-d3a000000009', 'platform_admin', null, null);
insert into identity.device_registration (id, user_account_id, app, platform) values
  ('00000000-0000-4000-8000-d3d000000001', '00000000-0000-4000-8000-d3a000000001', 'patient', 'android');

-- ── The hard rule ───────────────────────────────────────────────────────────────────────────────
select throws_ok($$insert into content.message_template (code, channel, locale, version, body)
  values ('tap_bad', 'sms', 'en', 1, 'Your HIV test result is ready')$$, '23514', null,
  'an SMS naming a test is refused by the database');
select throws_ok($$insert into content.message_template (code, channel, locale, version, body)
  values ('tap_bad', 'push', 'fr', 1, 'Prenez votre paracétamol')$$, '23514', null,
  'a push naming a medicine is refused');
select lives_ok($$insert into content.message_template (code, channel, locale, version, body)
  values ('tap_ok', 'push', 'fr', 1, 'Vous avez un nouveau message dans JoRapha.')$$,
  'the neutral sentence is accepted');

-- ── Who may call what ───────────────────────────────────────────────────────────────────────────
select ok(not has_function_privilege('authenticated', 'api.notify_claim_jobs(integer, integer)', 'execute')
  and not has_function_privilege('anon', 'api.notify_record_callback(text, text, text, text)', 'execute')
  and has_function_privilege('service_role', 'api.notify_claim_jobs(integer, integer)', 'execute'),
  'only the service role (the worker) claims jobs and records deliveries');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d3a000000002","role":"authenticated"}', true);
select throws_ok($$select api.notify_claim_jobs(1)$$, '42501', 'NOT_ALLOWED',
  'the claim itself refuses a caller without the service role');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d3a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.set_notification_channel('sms', true, 'Trying to turn SMS on')$$, '42501', null,
  'a patient cannot turn a channel on');
select throws_ok($$select api.set_notification_preferences(true, true, false, null, null, 'en')$$, '22023',
  'SMS_CONSENT_REQUIRED', 'SMS needs recorded consent');
select lives_ok($$select api.set_notification_preferences(true, true, false, null, null, 'en', 'sms-notice-v1')$$,
  'the patient turns SMS on with the notice version they saw');
select ok((api.my_notification_preferences() ->> 'sms_consent_at') is not null, 'the consent time is recorded');
select throws_ok($$select api.register_push_token('00000000-0000-4000-8000-d3d000000001', 'not-a-token')$$, '22023',
  'INVALID', 'a malformed push token is refused');
select lives_ok($$select api.register_push_token('00000000-0000-4000-8000-d3d000000001',
  'ExponentPushToken[abcdefghij123456]')$$, 'a push token is registered for the own device');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d3a000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.register_push_token('00000000-0000-4000-8000-d3d000000001',
  'ExponentPushToken[zzzzzzzzzz123456]')$$, '42501', null, 'nobody registers a token on another person''s device');
reset role;

-- ── Channels off, drafts unused ─────────────────────────────────────────────────────────────────
select private.notify('00000000-0000-4000-8000-d3a000000001', 'lab_result_available', 'clinical.service_request',
  gen_random_uuid(), current_date);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is((select count(*)::int from jsonb_array_elements(api.notify_claim_jobs(100)) as j
  where j ->> 'outbox_id' in (select id::text from notification.outbox
    where recipient_user_id = '00000000-0000-4000-8000-d3a000000001')), 0,
  'with SMS and push off, nothing leaves the app (the notice stays in app)');
reset role;

-- ── Turned on by an admin, approved template, then delivered ────────────────────────────────────
select set_config('tap.tpl', (select id::text from content.message_template
  where code = 'neutral' and channel = 'sms' and locale = 'en' and version = 1), true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d3a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.set_notification_channel('sms', true, 'Sandbox test of the SMS channel')$$,
  'the admin turns the sandbox SMS channel on');
select lives_ok($$select api.approve_message_template(current_setting('tap.tpl')::uuid, 'TAP governance ref')$$,
  'and records the approval of the neutral SMS text');
reset role;
select private.notify('00000000-0000-4000-8000-d3a000000001', 'lab_result_available', 'clinical.service_request',
  '00000000-0000-4000-8000-d39000000001', current_date);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select set_config('tap.jobs', api.notify_claim_jobs(100)::text, true);
select is((select j -> 'channels' -> 0 ->> 'body' from jsonb_array_elements(current_setting('tap.jobs')::jsonb) as j
  where j -> 'channels' -> 0 ->> 'channel' = 'sms' limit 1), 'You have a new message in JoRapha.',
  'the job carries only the approved neutral text');
select is((select j -> 'channels' -> 0 ->> 'to' from jsonb_array_elements(current_setting('tap.jobs')::jsonb) as j
  where j -> 'channels' -> 0 ->> 'channel' = 'sms' limit 1), '+237690000123', 'to the person''s phone');
select lives_ok($$select api.notify_record_delivery(
  (select (j ->> 'msg_id')::bigint from jsonb_array_elements(current_setting('tap.jobs')::jsonb) as j limit 1),
  (select (j ->> 'outbox_id')::uuid from jsonb_array_elements(current_setting('tap.jobs')::jsonb) as j limit 1),
  'sms', 'sandbox', 'sandbox-ref-1', 'sent', null, true)$$, 'the worker records the attempt');
select ok(api.notify_record_callback('sandbox', 'sandbox-ref-1', 'delivered', 'DELIVRD')
  and api.notify_record_callback('sandbox', 'sandbox-ref-1', 'delivered', 'DELIVRD'), 'a delivery callback, twice');
reset role;
select is((select count(*)::int from notification.delivery_event as e join notification.delivery as d on d.id = e.delivery_id
  where d.provider_ref = 'sandbox-ref-1'), 1, 'a repeated callback is stored once');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select ok(api.notify_record_callback('sandbox', 'sandbox-ref-1', 'failed', 'UNDELIV'), 'a late failed callback');
reset role;
select is((select status from notification.delivery where provider_ref = 'sandbox-ref-1'), 'delivered',
  'does not change a final status');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-d3a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select api.set_notification_preferences(true, false, false, null, null, 'en');
select throws_ok($$select api.set_notification_preferences(true, true, false, null, null, 'en')$$, '22023',
  'SMS_CONSENT_REQUIRED', 'after opting out, SMS needs the notice again');
select lives_ok($$select api.set_notification_preferences(true, true, false, null, null, 'en', 'sms-notice-v1')$$,
  'and is turned back on with it');
reset role;

-- ── Quiet hours ─────────────────────────────────────────────────────────────────────────────────
update notification.preference set quiet_start = ((now() at time zone 'Africa/Douala') - interval '1 hour')::time,
  quiet_end = ((now() at time zone 'Africa/Douala') + interval '1 hour')::time
where user_account_id = '00000000-0000-4000-8000-d3a000000001';
select private.notify('00000000-0000-4000-8000-d3a000000001', 'lab_result_available', 'clinical.service_request',
  '00000000-0000-4000-8000-d39000000002', current_date);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is((select count(*)::int from jsonb_array_elements(api.notify_claim_jobs(100)) as j
  where j ->> 'outbox_id' = (select id::text from notification.outbox
    where entity_id = '00000000-0000-4000-8000-d39000000002')), 0,
  'during quiet hours the SMS waits in the queue');
reset role;

select * from finish();
rollback;
