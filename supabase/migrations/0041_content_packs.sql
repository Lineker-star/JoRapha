-- 0041_content_packs: clinically reviewed content in French, English, Fulfulde and Gbaya, and offline packs
-- (playbook Step 5.5, PRD-ID-012, OFF-009).
--
--   1. UI strings live in packages/i18n (fr, en). This is CONTENT (health messages as text, audio or video), kept apart
--      from UI translation. Codes are ISO 639: fr, en, ff (Fulfulde), gba (Gbaya).
--   2. content.asset: one row per version, code and language. A platform admin adds a draft; an active clinician with
--      a verified licence (RULE-01) and two-step sign-in who did not add it approves it (approved_by = the clinical
--      reviewer), confirming that they read or heard all of it and understand the language, with the governance
--      reference and an expiry of at most 2 years. A version never changes: a correction is a new version (RULE-04).
--   3. Low bitrate: audio at most 48 kbit/s, video at most 500 kbit/s (the length is measured by the admin's browser, so
--      this guards against mistakes; the reviewer sees the length). Files are in the private bucket content-assets,
--      never overwritten, and readable by signed-in users only while their asset is approved and unexpired.
--   4. content.pack: approved items of one language, versioned; it expires with its first item. It has no text
--      of its own: everything patients read was clinically approved. The manifest gives language, version, expiry, sizes and SHA-256 so a phone can check a download and drop an expired pack.
-- No content is seeded: texts and recordings come from clinical governance and native reviewers, never from AI.

create table if not exists content.asset (
  id uuid primary key, -- client-generated
  code text not null check (code ~ '^[a-z0-9][a-z0-9_-]{1,59}$'),
  kind text not null check (kind in ('text', 'audio', 'video')),
  locale text not null check (locale in ('fr', 'en', 'ff', 'gba')),
  version integer not null check (version >= 1),
  title text not null check (char_length(title) between 2 and 200),
  body text check (char_length(body) between 2 and 8000), -- the text, or the transcript of a recording
  storage_path text unique check (storage_path ~ '^[0-9a-f-]{36}\.(mp3|ogg|m4a|mp4|webm)$'),
  mime_type text check (mime_type in ('audio/mpeg', 'audio/ogg', 'audio/mp4', 'video/mp4', 'video/webm')),
  byte_size integer check (byte_size between 1 and 52428800),
  duration_seconds integer check (duration_seconds between 1 and 3600),
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  author_id uuid not null references identity.user_account (id),
  approved_by uuid references identity.user_account (id),
  approval_reference text check (char_length(approval_reference) between 3 and 300),
  approval_confirmed boolean, -- "I read or listened to all of it and I understand the language"
  approved_on timestamptz,
  expires_at timestamptz,
  withdrawn_by uuid references identity.user_account (id),
  withdrawn_on timestamptz,
  withdrawal_reason text check (char_length(withdrawal_reason) between 5 and 200), -- null when replaced by a new version
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint asset_version unique (code, locale, version),
  constraint asset_text check (kind <> 'text' or (body is not null and storage_path is null)),
  constraint asset_media check (kind = 'text' or (storage_path is not null and mime_type is not null
    and byte_size is not null and duration_seconds is not null and sha256 is not null
    and split_part(mime_type, '/', 1) = kind)),
  -- Average bitrate = bytes × 8 / seconds, with 5 % and 10 kB allowed for the file header.
  constraint asset_low_bitrate check (kind = 'text'
    or byte_size::bigint * 8 <= duration_seconds::bigint * case kind when 'audio' then 50400 else 525000 end + 80000),
  constraint asset_approval check (status <> 'approved' or (approved_by is not null and approved_on is not null
    and approval_reference is not null and approval_confirmed and expires_at is not null)),
  constraint asset_four_eyes check (approved_by is null or approved_by <> author_id)
);
select private.add_row_triggers('content.asset', array['status', 'approved_by', 'approval_reference',
  'approval_confirmed', 'approved_on', 'expires_at', 'withdrawn_by', 'withdrawn_on', 'withdrawal_reason']);
create or replace trigger c_status_transition before update on content.asset
  for each row execute function private.guard_status_transition('status', 'draft>approved', 'draft>retired',
    'approved>retired');
create unique index if not exists asset_one_approved on content.asset (code, locale) where status = 'approved';
alter table content.asset enable row level security;
alter table content.asset force row level security;
revoke all on content.asset from public, anon, authenticated;

create table if not exists content.pack (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[a-z0-9][a-z0-9_-]{1,59}$'),
  locale text not null check (locale in ('fr', 'en', 'ff', 'gba')),
  version integer not null check (version >= 1),
  status text not null default 'published' check (status in ('published', 'retired')),
  published_by uuid not null references identity.user_account (id),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint pack_version unique (code, locale, version)
);
select private.add_row_triggers('content.pack', array['status']);
create or replace trigger c_status_transition before update on content.pack
  for each row execute function private.guard_status_transition('status', 'published>retired');
create unique index if not exists pack_one_published on content.pack (code, locale) where status = 'published';
alter table content.pack enable row level security;
alter table content.pack force row level security;
revoke all on content.pack from public, anon, authenticated;

create table if not exists content.pack_item (
  id uuid primary key default gen_random_uuid(),
  pack_id uuid not null references content.pack (id),
  asset_id uuid not null references content.asset (id),
  position integer not null check (position between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint pack_item_once unique (pack_id, asset_id)
);
select private.add_row_triggers('content.pack_item', array[]::text[]);
create index if not exists pack_item_asset_idx on content.pack_item (asset_id);
alter table content.pack_item enable row level security;
alter table content.pack_item force row level security;
revoke all on content.pack_item from public, anon, authenticated;

-- ── Who ────────────────────────────────────────────────────────────────────────────────────────
-- Both only answer about the caller; storage policies run them with the caller's rights.
create or replace function private.is_content_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and private.caller_active() and identity.aal2() and identity.has_role('platform_admin');
$$;
revoke execute on function private.is_content_admin() from public, anon;
grant execute on function private.is_content_admin() to authenticated;

create or replace function private.is_clinical_reviewer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and private.caller_active() and identity.aal2() and identity.has_role('clinician')
    and exists (select 1 from provider.practitioner as pr join identity.person as pe on pe.id = pr.person_id
                where pe.user_account_id = auth.uid() and private.can_practise(pr.id));
$$;
revoke execute on function private.is_clinical_reviewer() from public, anon;
grant execute on function private.is_clinical_reviewer() to authenticated;

-- ── Assets ─────────────────────────────────────────────────────────────────────────────────────
-- A draft, as the next version of the code in that language. A recording must already be in the bucket; its size and
-- type are read from storage, not from the caller. The same id and content again return the same draft.
create or replace function api.add_content_asset(p_id uuid, p_code text, p_kind text, p_locale text, p_title text,
  p_body text default null, p_storage_path text default null, p_duration_seconds integer default null,
  p_sha256 text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a content.asset;
  v_meta jsonb;
  v_media boolean := p_kind is distinct from 'text';
begin
  if not private.is_content_admin() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('content.asset.id:' || p_id::text, 0)); -- two retries at once
  select * into v_a from content.asset as a where a.id = p_id;
  if v_a.id is null then
    if v_media then
      select o.metadata into v_meta from storage.objects as o
      where o.bucket_id = 'content-assets' and o.name = p_storage_path;
      if v_meta is null then
        raise exception 'FILE_MISSING' using errcode = '22023';
      end if;
    end if;
    perform pg_advisory_xact_lock(hashtextextended('content.asset:' || concat_ws(':', p_code, p_locale), 0));
    begin
      insert into content.asset (id, code, kind, locale, version, title, body, storage_path, mime_type, byte_size,
        duration_seconds, sha256, author_id)
      values (p_id, p_code, p_kind, p_locale,
        coalesce((select max(a.version) from content.asset as a where a.code = p_code and a.locale = p_locale), 0) + 1,
        trim(p_title), nullif(trim(p_body), ''), case when v_media then p_storage_path end,
        v_meta ->> 'mimetype', (v_meta ->> 'size')::integer, case when v_media then p_duration_seconds end,
        case when v_media then lower(p_sha256) end, auth.uid())
      returning * into v_a;
    exception when check_violation or not_null_violation or unique_violation then
      raise exception 'INVALID' using errcode = '22023';
    end;
    perform private.log_event('create', 'content', 'asset', v_a.id, p_actor_role => 'platform_admin');
  elsif v_a.author_id <> auth.uid() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  elsif (v_a.code, v_a.kind, v_a.locale, v_a.title) is distinct from (p_code, p_kind, p_locale, trim(p_title))
     or v_a.body is distinct from nullif(trim(p_body), '')
     or (v_media and (v_a.storage_path, v_a.sha256) is distinct from (p_storage_path, lower(p_sha256))) then
    raise exception 'INVALID' using errcode = '22023'; -- never a silent "saved" for different content
  end if;
  return jsonb_build_object('id', v_a.id, 'version', v_a.version, 'status', v_a.status);
end;
$$;
revoke execute on function api.add_content_asset(uuid, text, text, text, text, text, text, integer, text) from public, anon;
grant execute on function api.add_content_asset(uuid, text, text, text, text, text, text, integer, text) to authenticated;

-- The clinical reviewer approves a draft somebody else added; the version approved before it is retired.
create or replace function api.approve_content_asset(p_asset_id uuid, p_reference text, p_expires_on date,
  p_confirmed boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a content.asset;
begin
  if not private.is_clinical_reviewer() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_a from content.asset as a where a.id = p_asset_id for update;
  if v_a.id is null or v_a.status <> 'draft' then
    raise exception 'NOT_FOUND' using errcode = '22023';
  end if;
  if v_a.author_id = auth.uid() then
    raise exception 'OWN_CONTENT' using errcode = '42501';
  end if;
  if p_confirmed is not true or p_expires_on is null or p_expires_on <= private.douala_date(now())
     or p_expires_on > private.douala_date(now()) + 731
     or char_length(coalesce(trim(p_reference), '')) not between 3 and 300 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('content.asset:' || concat_ws(':', v_a.code, v_a.locale), 0));
  -- An older draft never replaces a newer version that was approved, also when that one was withdrawn since.
  if exists (select 1 from content.asset as a where a.code = v_a.code and a.locale = v_a.locale
             and a.approved_on is not null and a.version > v_a.version) then
    raise exception 'SUPERSEDED' using errcode = '22023';
  end if;
  perform private.log_event('revoke', 'content', 'asset', a.id, p_reason => 'replaced by a new version',
    p_actor_role => 'clinician')
  from content.asset as a where a.code = v_a.code and a.locale = v_a.locale and a.status = 'approved';
  update content.asset set status = 'retired' where code = v_a.code and locale = v_a.locale and status = 'approved';
  update content.asset set status = 'approved', approved_by = auth.uid(), approval_reference = trim(p_reference),
    approval_confirmed = true, approved_on = now(),
    expires_at = ((p_expires_on + 1)::timestamp at time zone 'Africa/Douala') - interval '1 second' -- the whole day
  where id = v_a.id;
  perform private.log_event('grant', 'content', 'asset', v_a.id, p_reason => 'clinical approval',
    p_actor_role => 'clinician');
end;
$$;
revoke execute on function api.approve_content_asset(uuid, text, date, boolean) from public, anon;
grant execute on function api.approve_content_asset(uuid, text, date, boolean) to authenticated;

-- Wrong or outdated content is withdrawn at once by an admin or a clinical reviewer; packs stop listing it.
create or replace function api.retire_content_asset(p_asset_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (private.is_content_admin() or private.is_clinical_reviewer()) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if char_length(coalesce(trim(p_reason), '')) not between 5 and 200 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  update content.asset set status = 'retired', withdrawn_by = auth.uid(), withdrawn_on = now(),
    withdrawal_reason = trim(p_reason)
  where id = p_asset_id and status in ('draft', 'approved');
  if not found then
    raise exception 'NOT_FOUND' using errcode = '22023';
  end if;
  perform private.log_event('revoke', 'content', 'asset', p_asset_id, p_reason => trim(p_reason),
    p_actor_role => case when private.is_content_admin() then 'platform_admin' else 'clinician' end);
end;
$$;
revoke execute on function api.retire_content_asset(uuid, text) from public, anon;
grant execute on function api.retire_content_asset(uuid, text) to authenticated;

-- Every version, for the admin and the reviewers. "replaces": the live version an approval would retire. "withdrawal":
-- the last withdrawal of the same code in any language since this version was approved, so that a wrong message is not
-- left in another language or approved again unnoticed. "correction": another language of the code got a newer version
-- after this one was approved, so this one may need the same correction.
create or replace function api.content_assets()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.is_content_admin() or private.is_clinical_reviewer()) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'kind', a.kind, 'locale', a.locale,
        'version', a.version, 'title', a.title, 'body', a.body, 'status', a.status, 'path', a.storage_path,
        'byte_size', a.byte_size, 'duration_seconds', a.duration_seconds, 'expires_at', a.expires_at,
        'approval_reference', a.approval_reference, 'sha256', a.sha256,
        'withdrawal_reason', a.withdrawal_reason, 'mine', a.author_id = auth.uid(),
        'replaces', case when a.status = 'draft' then (select b.version from content.asset as b
          where b.code = a.code and b.locale = a.locale and b.status = 'approved') end,
        'withdrawal', case when a.status <> 'retired' then (
          select jsonb_build_object('locale', b.locale, 'version', b.version, 'reason', b.withdrawal_reason)
          from content.asset as b
          where b.code = a.code and b.id <> a.id and b.withdrawn_on is not null and b.approved_on is not null
            and b.withdrawn_on > coalesce(a.approved_on, '-infinity'::timestamptz)
          order by b.withdrawn_on desc limit 1) end,
        'correction', case when a.status = 'approved' then (
          select jsonb_build_object('locale', b.locale, 'version', b.version)
          from content.asset as b
          where b.code = a.code and b.locale <> a.locale and b.status = 'approved' and b.approved_on > a.approved_on
            and exists (select 1 from content.asset as c where c.code = b.code and c.locale = b.locale
              and c.version < b.version and c.approved_on is not null)
          order by b.approved_on desc limit 1) end)
      order by a.code, a.locale, a.version desc)
    from content.asset as a), '[]'::jsonb);
end;
$$;
revoke execute on function api.content_assets() from public, anon;
grant execute on function api.content_assets() to authenticated;

-- ── Packs ──────────────────────────────────────────────────────────────────────────────────────
create or replace function api.publish_content_pack(p_code text, p_locale text, p_asset_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p content.pack;
  v_expires timestamptz;
  v_count integer;
begin
  if not private.is_content_admin() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  perform 1 from content.asset as a where a.id = any (p_asset_ids) for share;
  select count(*), min(a.expires_at) into v_count, v_expires from content.asset as a
  where a.id = any (p_asset_ids) and a.status = 'approved' and a.expires_at > now() and a.locale = p_locale;
  if v_count = 0 or v_count <> cardinality(p_asset_ids) then
    raise exception 'ASSET_NOT_APPROVED' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('content.pack:' || concat_ws(':', p_code, p_locale), 0));
  begin
    perform private.log_event('revoke', 'content', 'pack', k.id, p_reason => 'replaced by a new version',
      p_actor_role => 'platform_admin')
    from content.pack as k where k.code = p_code and k.locale = p_locale and k.status = 'published';
    update content.pack set status = 'retired' where code = p_code and locale = p_locale and status = 'published';
    insert into content.pack (code, locale, version, published_by, expires_at)
    values (p_code, p_locale,
      coalesce((select max(k.version) from content.pack as k where k.code = p_code and k.locale = p_locale), 0) + 1,
      auth.uid(), v_expires)
    returning * into v_p;
    insert into content.pack_item (pack_id, asset_id, position)
    select v_p.id, x.id, x.ord::integer from unnest(p_asset_ids) with ordinality as x (id, ord);
  exception when check_violation or not_null_violation then
    raise exception 'INVALID' using errcode = '22023';
  end;
  perform private.log_event('create', 'content', 'pack', v_p.id, p_actor_role => 'platform_admin');
  return jsonb_build_object('id', v_p.id, 'version', v_p.version, 'expires_at', v_p.expires_at);
end;
$$;
revoke execute on function api.publish_content_pack(text, text, uuid[]) from public, anon;
grant execute on function api.publish_content_pack(text, text, uuid[]) to authenticated;

-- A published pack is withdrawn as a whole, with a reason.
create or replace function api.retire_content_pack(p_pack_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (private.is_content_admin() or private.is_clinical_reviewer()) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if char_length(coalesce(trim(p_reason), '')) not between 5 and 200 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  update content.pack set status = 'retired' where id = p_pack_id and status = 'published';
  if not found then
    raise exception 'NOT_FOUND' using errcode = '22023';
  end if;
  perform private.log_event('revoke', 'content', 'pack', p_pack_id, p_reason => trim(p_reason),
    p_actor_role => case when private.is_content_admin() then 'platform_admin' else 'clinician' end);
end;
$$;
revoke execute on function api.retire_content_pack(uuid, text) from public, anon;
grant execute on function api.retire_content_pack(uuid, text) to authenticated;

-- Published packs for the admin and the reviewers. live < total: an item was corrected, withdrawn or expired since, and
-- patients miss it until the pack is published again.
create or replace function api.content_pack_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.is_content_admin() or private.is_clinical_reviewer()) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', k.id, 'code', k.code, 'locale', k.locale, 'version', k.version,
      'expires_at', k.expires_at, 'total', n.total, 'live', n.live) order by k.code, k.locale)
    from content.pack as k
    cross join lateral (
      select count(*) as total, count(*) filter (where a.status = 'approved' and a.expires_at > now()) as live
      from content.pack_item as i join content.asset as a on a.id = i.asset_id where i.pack_id = k.id) as n
    where k.status = 'published'), '[]'::jsonb);
end;
$$;
revoke execute on function api.content_pack_overview() from public, anon;
grant execute on function api.content_pack_overview() to authenticated;

/*
 * The manifests of published, unexpired packs for signed-in users (OFF-009). An item withdrawn or expired since is
 * left out and "complete" becomes false; a pack with nothing left is not listed. "checked_at" lets a phone show how
 * old its list is.
 */
create or replace function api.content_packs(p_locale text default null)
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
  return jsonb_build_object('checked_at', now(), 'packs', coalesce((
    select jsonb_agg(jsonb_build_object('id', k.id, 'code', k.code, 'locale', k.locale, 'version', k.version,
        'published_at', k.created_at, 'expires_at', k.expires_at,
        'complete', jsonb_array_length(l.items) = l.total, 'items', l.items) order by k.locale, k.code)
    from content.pack as k
    cross join lateral (
      select count(*)::integer as total, coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code,
          'kind', a.kind, 'version', a.version, 'title', a.title, 'body', a.body, 'path', a.storage_path,
          'mime_type', a.mime_type, 'byte_size', a.byte_size, 'duration_seconds', a.duration_seconds,
          'sha256', a.sha256, 'approved_on', a.approved_on, 'expires_at', a.expires_at) order by i.position)
          filter (where a.status = 'approved' and a.expires_at > now()), '[]'::jsonb) as items
      from content.pack_item as i join content.asset as a on a.id = i.asset_id where i.pack_id = k.id) as l
    where k.status = 'published' and k.expires_at > now() and (p_locale is null or k.locale = p_locale)
      and jsonb_array_length(l.items) > 0), '[]'::jsonb));
end;
$$;
revoke execute on function api.content_packs(text) from public, anon;
grant execute on function api.content_packs(text) to authenticated;

-- ── Files ──────────────────────────────────────────────────────────────────────────────────────
create or replace function private.content_file_readable(p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and private.caller_active() and (
    private.is_content_admin() or private.is_clinical_reviewer()
    or exists (select 1 from content.asset as a
               where a.storage_path = p_path and a.status = 'approved' and a.expires_at > now()));
$$;
revoke execute on function private.content_file_readable(text) from public, anon;
grant execute on function private.content_file_readable(text) to authenticated;

do $do$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'storage schema not present: content-assets bucket not created';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('content-assets', 'content-assets', false, 52428800,
    array['audio/mpeg', 'audio/ogg', 'audio/mp4', 'video/mp4', 'video/webm'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
  -- Insert and read only: a file is never overwritten or deleted through the API.
  execute 'drop policy if exists content_assets_insert on storage.objects';
  execute $p$
    create policy content_assets_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'content-assets' and private.is_content_admin()
      and name ~ '^[0-9a-f-]{36}\.(mp3|ogg|m4a|mp4|webm)$')$p$;
  execute 'drop policy if exists content_assets_select on storage.objects';
  execute $p$
    create policy content_assets_select on storage.objects for select to authenticated
    using (bucket_id = 'content-assets' and private.content_file_readable(name))$p$;
end;
$do$;
