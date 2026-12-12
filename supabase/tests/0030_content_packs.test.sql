-- pgTAP: 0041_content_packs (playbook Step 5.5). Drafts by an admin, approval by a clinician who did not write it, low
-- bitrate, packs of approved items in one language, manifests for signed-in users, files readable while approved.
-- Synthetic text only.
--   users …f1a00000000N  1 patient · 3 clinician (reviewer) · 8 admin and clinician · 9 platform admin
begin;

create extension if not exists pgtap with schema extensions;

select plan(67);

insert into provider.profession (code, label_fr, label_en, approval_reference, approved_on)
values ('tap_cp', 'TAP', 'TAP', 'TAP test only', current_date);
insert into provider.profession_role (profession_code, role_code, approval_reference, approved_on)
values ('tap_cp', 'doctor', 'TAP test only', current_date);
create function private.tap_cp_verify() returns trigger language plpgsql security definer set search_path = ''
as $f$ begin
  insert into provider.profession_verification (practitioner_id, profession_code, official_source, credential_ids, reviewer_id)
  values (new.id, 'tap_cp', 'TAP test only', '{}', '00000000-0000-4000-8000-f1a000000009');
  return null;
end $f$;
create trigger a_tap_cp_verify after insert on provider.practitioner
  for each row execute function private.tap_cp_verify();
select set_config('request.jwt.claims', '', true);
insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-4000-8000-f1a00000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'tap.content.' || n || '@jorapha.test'
from unnest(array['1', '3', '8', '9']) as n;
insert into provider.organization (id, kind, name, verification_status, verified_by, verified_at, status, phone) values
  ('00000000-0000-4000-8000-f1c000000001', 'health_centre', 'TAP Content Centre', 'verified', '00000000-0000-4000-8000-f1a000000009', now(),
   'active', '+237222000010');
insert into identity.membership (user_account_id, role, organization_id, granted_by) values
  ('00000000-0000-4000-8000-f1a000000009', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-f1a000000008', 'platform_admin', null, null),
  ('00000000-0000-4000-8000-f1a000000008', 'clinician', '00000000-0000-4000-8000-f1c000000001', '00000000-0000-4000-8000-f1a000000009'),
  ('00000000-0000-4000-8000-f1a000000003', 'clinician', '00000000-0000-4000-8000-f1c000000001', '00000000-0000-4000-8000-f1a000000009');
insert into identity.person (id, user_account_id, family_name, given_names, sex, birth_date)
select ('00000000-0000-4000-8000-f1d00000000' || n)::uuid, ('00000000-0000-4000-8000-f1a00000000' || n)::uuid,
  'Content', 'Person ' || n, 'female', '1985-03-02'
from unnest(array['3', '8']) as n;
insert into provider.practitioner (id, person_id, display_name, status)
select ('00000000-0000-4000-8000-f1e00000000' || n)::uuid, ('00000000-0000-4000-8000-f1d00000000' || n)::uuid,
  'Dr TAP ' || n, 'active'
from unnest(array['3', '8']) as n;
-- RULE-01: 3 and 8 hold a verified registration.
insert into provider.credential (practitioner_id, kind, issuer, number, verification_status, expires_on)
select ('00000000-0000-4000-8000-f1e00000000' || n)::uuid, 'registration', 'TAP council', 'TAP-C' || n, 'verified',
  current_date + 365
from unnest(array['3', '8']) as n;
insert into storage.objects (bucket_id, name, metadata) values
  ('content-assets', '0f0f0f0f-0000-4000-8000-000000000001.mp3', '{"mimetype": "audio/mpeg", "size": 300000}'),
  ('content-assets', '0f0f0f0f-0000-4000-8000-000000000002.mp3', '{"mimetype": "audio/mpeg", "size": 900000}');

select is((select count(*)::int from pg_class as c join pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'content' and c.relname in ('asset', 'pack', 'pack_item') and c.relrowsecurity
    and c.relforcerowsecurity), 3, 'the content tables have forced RLS');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'content'
  and table_name in ('asset', 'pack', 'pack_item') and grantee in ('anon', 'authenticated')), 0, 'and no API grants');
select ok(not has_function_privilege('anon', 'api.content_packs(text)', 'execute')
  and not has_function_privilege('anon', 'api.approve_content_asset(uuid, text, date, boolean)', 'execute'),
  'signed-out visitors can neither read packs nor approve');

-- ── Drafts: platform admin only ─────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.add_content_asset('00000000-0000-4000-8000-f1b000000001', 'tap-wash', 'text', 'ff', 'TAP title', 'TAP synthetic text')$$, '42501', 'NOT_ALLOWED',
  'a patient cannot add content');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000009","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.add_content_asset('00000000-0000-4000-8000-f1b000000001', 'tap-wash', 'text', 'ff', 'TAP title', 'TAP synthetic text')$$, '42501', 'NOT_ALLOWED',
  'an admin needs two-step sign-in');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.add_content_asset('00000000-0000-4000-8000-f1b000000001', 'tap-wash', 'text', 'ff', 'TAP title', 'TAP synthetic text')$$,
  'an admin adds a Fulfulde draft');
select lives_ok($$select api.add_content_asset('00000000-0000-4000-8000-f1b000000001', 'tap-wash', 'text', 'ff', 'TAP title', 'TAP synthetic text')$$,
  'a retry with the same id adds nothing');
select lives_ok($$select api.add_content_asset('00000000-0000-4000-8000-f1b000000002', 'tap-wash', 'text', 'ff', 'TAP title', 'TAP synthetic text')$$,
  'and a second version');
select throws_ok($$select api.add_content_asset('00000000-0000-4000-8000-f1b000000003', 'tap-wash', 'text', 'de', 'TAP title', 'TAP synthetic text')$$, '22023', 'INVALID',
  'an unsupported language is refused');
select throws_ok($$select api.add_content_asset('00000000-0000-4000-8000-f1b000000003', 'tap-audio', 'audio', 'gba', 'TAP audio', null, 'missing.mp3', 60, 'abababababababababababababababababababababababababababababababab')$$, '22023', 'FILE_MISSING',
  'a recording must be uploaded first');
select lives_ok($$select api.add_content_asset('00000000-0000-4000-8000-f1b000000003', 'tap-audio', 'audio', 'gba', 'TAP audio', null, '0f0f0f0f-0000-4000-8000-000000000001.mp3', 60, 'abababababababababababababababababababababababababababababababab')$$,
  'a low-bitrate Gbaya recording is accepted');
select throws_ok($$select api.add_content_asset('00000000-0000-4000-8000-f1b000000004', 'tap-audio', 'audio', 'gba', 'TAP audio', null, '0f0f0f0f-0000-4000-8000-000000000002.mp3', 60, 'abababababababababababababababababababababababababababababababab')$$, '22023', 'INVALID',
  'a recording above 48 kbit/s is refused');
select throws_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000001', 'TAP ref', current_date + 90, true)$$, '42501', 'NOT_ALLOWED',
  'an admin who is not a clinician cannot approve');
reset role;
select is((select count(*)::int from content.asset where code = 'tap-wash'), 2, 'two versions exist');

-- ── Approval: a clinician, two-step sign-in, four eyes ──────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000001', 'TAP ref', current_date + 90, true)$$, '42501', 'NOT_ALLOWED',
  'a clinician needs two-step sign-in');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000001', 'TAP ref', current_date - 1, true)$$, '22023', 'INVALID',
  'an expiry in the past is refused');
select throws_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000002', 'TAP ref', current_date + 900, true)$$, '22023', 'INVALID',
  'so is one after more than 2 years');
select throws_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000002', 'TAP ref', current_date + 90, false)$$, '22023', 'INVALID',
  'and an approval without the confirmation of having read it all');
select lives_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000002', 'TAP ref', current_date + 90, true)$$,
  'the clinical reviewer approves version 2');
select throws_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000001', 'TAP ref', current_date + 90, true)$$, '22023', 'SUPERSEDED',
  'an older draft cannot replace it');
select lives_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000003', 'TAP ref', current_date + 30, true)$$,
  'and the recording');
select throws_ok($$select api.publish_content_pack('tap-pack', 'ff', array['00000000-0000-4000-8000-f1b000000002']::uuid[])$$, '42501', 'NOT_ALLOWED',
  'a clinician does not publish packs');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000008","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.add_content_asset('00000000-0000-4000-8000-f1b000000005', 'tap-own', 'text', 'ff', 'TAP title', 'TAP synthetic text')$$,
  'someone who is both admin and clinician adds a draft');
select throws_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000005', 'TAP ref', current_date + 90, true)$$, '42501', 'OWN_CONTENT',
  'but cannot approve it');
reset role;
select is((select approved_by from content.asset where id = '00000000-0000-4000-8000-f1b000000002'), '00000000-0000-4000-8000-f1a000000003'::uuid,
  'the reviewer is recorded');
select throws_ok($$update content.asset set body = 'changed' where id = '00000000-0000-4000-8000-f1b000000002'$$, '42501', null,
  'an approved text never changes (RULE-04)');

-- ── Packs ───────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.publish_content_pack('tap-pack', 'ff', array['00000000-0000-4000-8000-f1b000000001']::uuid[])$$, '22023', 'ASSET_NOT_APPROVED',
  'a draft cannot be in a pack');
select throws_ok($$select api.publish_content_pack('tap-pack', 'ff', array['00000000-0000-4000-8000-f1b000000003']::uuid[])$$, '22023', 'ASSET_NOT_APPROVED',
  'nor an item in another language');
select throws_ok($$select api.publish_content_pack('tap-pack', 'ff', array[]::uuid[])$$, '22023', 'ASSET_NOT_APPROVED',
  'nor nothing');
select lives_ok($$select api.publish_content_pack('tap-pack', 'ff', array['00000000-0000-4000-8000-f1b000000002']::uuid[])$$,
  'an approved item can');
select lives_ok($$select api.publish_content_pack('tap-pack', 'ff', array['00000000-0000-4000-8000-f1b000000002']::uuid[])$$,
  'publishing again makes a new version');
select lives_ok($$select api.publish_content_pack('tap-sound', 'gba', array['00000000-0000-4000-8000-f1b000000003']::uuid[])$$,
  'and the Gbaya recording');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select string_agg((p ->> 'locale') || (p ->> 'version'), ',' order by p ->> 'locale')
  from jsonb_array_elements(api.content_packs() -> 'packs') as p where p ->> 'code' like 'tap-%'), 'ff2,gba1',
  'a patient sees the latest version of each pack, with its language');
select ok((select (p ->> 'expires_at')::timestamptz > now() and p -> 'items' -> 0 ->> 'sha256' = 'abababababababababababababababababababababababababababababababab'
  and (p -> 'items' -> 0 ->> 'byte_size')::int = 300000 from jsonb_array_elements(api.content_packs('gba') -> 'packs') as p
  where p ->> 'code' = 'tap-sound'), 'with expiry, size and checksum (OFF-009)');
select throws_ok($$select api.content_assets()$$, '42501', 'NOT_ALLOWED',
  'but not the drafts');
select is((select count(*)::int from storage.objects where bucket_id = 'content-assets' and name in ('0f0f0f0f-0000-4000-8000-000000000001.mp3',
  '0f0f0f0f-0000-4000-8000-000000000002.mp3')), 1, 'and can read only the approved file');
select throws_ok($$select api.retire_content_asset('00000000-0000-4000-8000-f1b000000003', 'TAP wrong text')$$, '42501', 'NOT_ALLOWED',
  'nor withdraw anything');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('content-assets', 'x.mp3')$$, '42501', null,
  'nor upload');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.retire_content_asset('00000000-0000-4000-8000-f1b000000003', 'TAP wrong recording')$$,
  'a reviewer withdraws the recording');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(jsonb_array_length(api.content_packs('gba') -> 'packs'), 0, 'its pack is no longer offered');
select is((select count(*)::int from storage.objects where bucket_id = 'content-assets' and name = '0f0f0f0f-0000-4000-8000-000000000001.mp3'), 0,
  'nor its file readable');
reset role;

-- ── After a withdrawal, a correction and an expiry ──────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.add_content_asset('00000000-0000-4000-8000-f1b000000002', 'tap-wash', 'text', 'ff', 'TAP title', 'TAP other text')$$, '22023', 'INVALID',
  'the same id with another text is refused, not silently ignored');
select lives_ok($$select api.add_content_asset('00000000-0000-4000-8000-f1b000000006', 'tap-two', 'text', 'ff', 'TAP two', 'TAP synthetic two')$$, 'a second item');
select lives_ok($$select api.add_content_asset('00000000-0000-4000-8000-f1b000000007', 'tap-wash', 'text', 'ff', 'TAP title', 'TAP corrected text')$$, 'and a correction');
select is((select x ->> 'replaces' from jsonb_array_elements(api.content_assets()) as x where x ->> 'id' = '00000000-0000-4000-8000-f1b000000007'), '2',
  'the reviewer is told which live version it replaces');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000006', 'TAP ref', current_date + 90, true)$$, 'the second item is approved');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.publish_content_pack('tap-pack', 'ff', array['00000000-0000-4000-8000-f1b000000002', '00000000-0000-4000-8000-f1b000000006']::uuid[])$$, 'a pack of two');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000007', 'TAP ref', current_date + 90, true)$$, 'the correction is approved');
select is((select (x ->> 'live') || '/' || (x ->> 'total') from jsonb_array_elements(api.content_pack_overview()) as x
  where x ->> 'code' = 'tap-pack'), '1/2', 'staff see that the pack must be published again');
select lives_ok($$select api.retire_content_asset('00000000-0000-4000-8000-f1b000000007', 'TAP dangerous text')$$, 'the correction is withdrawn');
select is((select x -> 'withdrawal' ->> 'reason' from jsonb_array_elements(api.content_assets()) as x where x ->> 'id' = '00000000-0000-4000-8000-f1b000000001'),
  'TAP dangerous text', 'the reason is shown on the other drafts of the code');
select throws_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000001', 'TAP ref', current_date + 90, true)$$, '22023', 'SUPERSEDED',
  'and an older draft cannot come back after it');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select ok((select not (p ->> 'complete')::boolean and jsonb_array_length(p -> 'items') = 1
  from jsonb_array_elements(api.content_packs('ff') -> 'packs') as p where p ->> 'code' = 'tap-pack'),
  'patients get the rest of the pack, marked incomplete');
select throws_ok($$select api.content_pack_overview()$$, '42501', 'NOT_ALLOWED', 'a patient cannot read the staff list');
select throws_ok($$select api.retire_content_pack('00000000-0000-4000-8000-f1b000000001', 'TAP reason')$$, '42501', 'NOT_ALLOWED', 'nor withdraw a pack');
reset role;
update content.asset set expires_at = now() - interval '1 minute' where code = 'tap-two';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from jsonb_array_elements(api.content_packs('ff') -> 'packs') as p where p ->> 'code' = 'tap-pack'), 0,
  'an expired item is no longer offered (OFF-009)');
reset role;
-- ── Uploads: an admin with two-step sign-in, under the expected name ────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000009","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$insert into storage.objects (bucket_id, name) values ('content-assets', '0f0f0f0f-0000-4000-8000-000000000003.mp3')$$, '42501', null, 'an admin without two-step sign-in cannot upload');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$insert into storage.objects (bucket_id, name) values ('content-assets', '0f0f0f0f-0000-4000-8000-000000000003.mp3')$$, '42501', null, 'nor a clinician');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$insert into storage.objects (bucket_id, name) values ('content-assets', 'notes.mp3')$$, '42501', null, 'nor anyone under another name');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('content-assets', '0f0f0f0f-0000-4000-8000-000000000003.mp3')$$, 'the admin uploads a recording');
select is((select count(*)::int from storage.objects where bucket_id = 'content-assets' and name = '0f0f0f0f-0000-4000-8000-000000000003.mp3'), 1,
  'and staff can read it before approval');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'content-assets' and name = '0f0f0f0f-0000-4000-8000-000000000003.mp3'), 0,
  'a patient cannot');
reset role;
select set_config('tap.pack', (select id::text from content.pack where code = 'tap-pack' and status = 'published'), true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.retire_content_pack(current_setting('tap.pack')::uuid, 'TAP wrong pack')$$, 'an admin withdraws the pack');
reset role;
select is((select status from content.pack where id = current_setting('tap.pack')::uuid), 'retired', 'and it is retired');
-- ── A correction in one language flags the others ───────────────────────────────────────────────
insert into content.asset (id, code, kind, locale, version, title, body, author_id, status, approved_by, approval_reference,
  approval_confirmed, approved_on, expires_at)
select x.id::uuid, 'tap-dose', 'text', x.locale, x.version, 'TAP dose', 'TAP synthetic text',
  '00000000-0000-4000-8000-f1a000000009', x.status, '00000000-0000-4000-8000-f1a000000003', 'TAP ref', true,
  now() - x.age, now() + interval '30 days'
from (values ('00000000-0000-4000-8000-f1b00000000a', 'fr', 1, 'retired', interval '3 days'), ('00000000-0000-4000-8000-f1b00000000b', 'gba', 1, 'approved', interval '2 days'),
  ('00000000-0000-4000-8000-f1b00000000c', 'fr', 2, 'approved', interval '1 day')) as x (id, locale, version, status, age);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select string_agg((x ->> 'locale') || ':' || (x -> 'correction' ->> 'locale'), ',')
  from jsonb_array_elements(api.content_assets()) as x where x ->> 'code' = 'tap-dose'), 'gba:fr',
  'a corrected French text flags the Gbaya one, and only that one');
reset role;
update provider.credential set expires_on = current_date - 1 where number = 'TAP-C3';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.content_assets()$$, '42501', 'NOT_ALLOWED', 'a clinician whose registration expired reviews nothing (RULE-01)');
reset role;
update identity.user_account set status = 'suspended' where id = '00000000-0000-4000-8000-f1a000000001';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000001","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.content_packs()$$, '42501', 'NOT_ALLOWED', 'a suspended account reads nothing');
reset role;

select * from finish();
rollback;
