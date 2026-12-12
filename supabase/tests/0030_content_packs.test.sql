-- pgTAP: 0041_content_packs (playbook Step 5.5). Drafts by an admin, approval by a clinician who did not write it, low
-- bitrate, packs of approved items in one language, manifests for signed-in users, files readable while approved.
-- Synthetic text only.
--   users …f1a00000000N  1 patient · 3 clinician (reviewer) · 8 admin and clinician · 9 platform admin
begin;

create extension if not exists pgtap with schema extensions;

select plan(39);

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
insert into storage.objects (bucket_id, name, metadata) values
  ('content-assets', '0f0f0f0f-0000-4000-8000-000000000001.mp3', '{"mimetype": "audio/mpeg", "size": 300000}'),
  ('content-assets', '0f0f0f0f-0000-4000-8000-000000000002.mp3', '{"mimetype": "audio/mpeg", "size": 900000}');

select is((select count(*)::int from pg_class as c join pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'content' and c.relname in ('asset', 'pack', 'pack_item') and c.relrowsecurity
    and c.relforcerowsecurity), 3, 'the content tables have forced RLS');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'content'
  and table_name in ('asset', 'pack', 'pack_item') and grantee in ('anon', 'authenticated')), 0, 'and no API grants');
select ok(not has_function_privilege('anon', 'api.content_packs(text)', 'execute')
  and not has_function_privilege('anon', 'api.approve_content_asset(uuid, text, date)', 'execute'),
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
select throws_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000001', 'TAP ref', current_date + 90)$$, '42501', 'NOT_ALLOWED',
  'an admin who is not a clinician cannot approve');
reset role;
select is((select count(*)::int from content.asset where code = 'tap-wash'), 2, 'two versions exist');

-- ── Approval: a clinician, two-step sign-in, four eyes ──────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000003","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000001', 'TAP ref', current_date + 90)$$, '42501', 'NOT_ALLOWED',
  'a clinician needs two-step sign-in');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000001', 'TAP ref', current_date - 1)$$, '22023', 'INVALID',
  'an expiry in the past is refused');
select lives_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000002', 'TAP ref', current_date + 90)$$,
  'the clinical reviewer approves version 2');
select throws_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000001', 'TAP ref', current_date + 90)$$, '22023', 'SUPERSEDED',
  'an older draft cannot replace it');
select lives_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000003', 'TAP ref', current_date + 30)$$,
  'and the recording');
select throws_ok($$select api.publish_content_pack('tap-pack', 'ff', 'TAP pack', array['00000000-0000-4000-8000-f1b000000002']::uuid[])$$, '42501', 'NOT_ALLOWED',
  'a clinician does not publish packs');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000008","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select api.add_content_asset('00000000-0000-4000-8000-f1b000000005', 'tap-own', 'text', 'ff', 'TAP title', 'TAP synthetic text')$$,
  'someone who is both admin and clinician adds a draft');
select throws_ok($$select api.approve_content_asset('00000000-0000-4000-8000-f1b000000005', 'TAP ref', current_date + 90)$$, '42501', 'OWN_CONTENT',
  'but cannot approve it');
reset role;
select is((select approved_by from content.asset where id = '00000000-0000-4000-8000-f1b000000002'), '00000000-0000-4000-8000-f1a000000003'::uuid,
  'the reviewer is recorded');
select throws_ok($$update content.asset set body = 'changed' where id = '00000000-0000-4000-8000-f1b000000002'$$, '42501', null,
  'an approved text never changes (RULE-04)');

-- ── Packs ───────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-f1a000000009","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$select api.publish_content_pack('tap-pack', 'ff', 'TAP pack', array['00000000-0000-4000-8000-f1b000000001']::uuid[])$$, '22023', 'ASSET_NOT_APPROVED',
  'a draft cannot be in a pack');
select throws_ok($$select api.publish_content_pack('tap-pack', 'ff', 'TAP pack', array['00000000-0000-4000-8000-f1b000000003']::uuid[])$$, '22023', 'ASSET_NOT_APPROVED',
  'nor an item in another language');
select throws_ok($$select api.publish_content_pack('tap-pack', 'ff', 'TAP pack', array[]::uuid[])$$, '22023', 'ASSET_NOT_APPROVED',
  'nor nothing');
select lives_ok($$select api.publish_content_pack('tap-pack', 'ff', 'TAP pack', array['00000000-0000-4000-8000-f1b000000002']::uuid[])$$,
  'an approved item can');
select lives_ok($$select api.publish_content_pack('tap-pack', 'ff', 'TAP pack', array['00000000-0000-4000-8000-f1b000000002']::uuid[])$$,
  'publishing again makes a new version');
select lives_ok($$select api.publish_content_pack('tap-sound', 'gba', 'TAP pack', array['00000000-0000-4000-8000-f1b000000003']::uuid[])$$,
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

select * from finish();
rollback;
