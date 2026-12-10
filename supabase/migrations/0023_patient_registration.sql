-- 0023_patient_registration: Step 2.2. Patient registration, assisted enrolment by a CHW, the JoRapha ID, possible
-- duplicates and supervised merges, caregivers (dependants and adults), identity corrections, emergency contacts,
-- and consent checks on every clinical path.
--
-- Decisions approved by the product owner on 2026-12-02 (docs/governance/decisions-needed.md lists what is still
-- open). Nothing here invents a legal rule: the adult age, the privacy notice version and the switch that opens
-- registration are EMPTY or OFF until counsel and the owner set them. Until then:
--   * registration and CHW enrolment are refused (REGISTRATION_CLOSED);
--   * no guardian link gives access to a child's record (no adult age = no minor).
-- seed.sql sets clearly SYNTHETIC values on the local stack only.
--
-- 1. Records reviewer role                      7. Caregiver links (child, adult approval, legal documents)
-- 2. Registration policy (switch, ages, notice) 8. Consent checks (clinicians, caregivers, consent authority)
-- 3. Patient columns and the JoRapha ID         9. Identity corrections
-- 4. Duplicate scoring and candidates          10. Emergency contacts
-- 5. Self-registration and CHW enrolment       11. Review queue for records reviewers
-- 6. Supervised merges (two reviewers)         12. Notifications, privileges

-- ── 1. Records reviewer role ────────────────────────────────────────────────────────────────────
-- Reviews caregiver evidence, identity corrections, possible duplicates and merges. Assigned by a platform admin,
-- needs MFA, sees only what a case needs, never clinical records, and never a case they are part of.

alter table identity.membership drop constraint if exists membership_role_check;
alter table identity.membership add constraint membership_role_check check (role in (
  'patient', 'caregiver', 'clinician', 'facility_admin', 'chw', 'chw_supervisor',
  'lab_staff', 'pharmacy_staff', 'platform_support', 'platform_admin', 'records_reviewer'));
alter table identity.membership drop constraint if exists membership_org_scope;
alter table identity.membership add constraint membership_org_scope check (
  (role in ('patient', 'caregiver', 'platform_support', 'platform_admin', 'records_reviewer'))
  = (organization_id is null));

create or replace function private.is_records_reviewer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.caller_active() and identity.aal2() and identity.has_role('records_reviewer');
$$;
revoke execute on function private.is_records_reviewer() from public, anon;
grant execute on function private.is_records_reviewer() to authenticated, service_role;

-- A reviewer never decides a case about themselves: their own person, a record they created or enrolled, or a
-- patient they are linked to.
create or replace function private.reviewer_involved(p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from patient.patient as pa
    join identity.person as pe on pe.id = pa.person_id
    where pa.id = p_patient_id
      and (pe.user_account_id = auth.uid() or pa.created_by = auth.uid() or pa.assisted_by_user_id = auth.uid())
  ) or exists (
    select 1 from patient.related_person as rp
    join identity.person as pe on pe.id = rp.person_id
    where rp.patient_id = p_patient_id and pe.user_account_id = auth.uid()
  );
$$;
revoke execute on function private.reviewer_involved(uuid) from public, anon, authenticated;

-- ── 2. Registration policy ──────────────────────────────────────────────────────────────────────
-- One row. Written only by migrations or seed.sql (no client grant, no RPC): opening registration on a hosted
-- project needs the product owner's approval, an approved privacy notice and counsel's age rules.

create table if not exists patient.registration_policy (
  singleton boolean primary key default true check (singleton),
  registration_enabled boolean not null default false,
  assisted_enrolment_enabled boolean not null default false,
  -- Counsel: age at which a person is an adult (guardian access ends). Null = unknown: no guardian access at all.
  adult_age smallint check (adult_age between 10 and 25),
  -- Version of the approved privacy notice that people accept. Null = none approved: registration closed.
  privacy_notice_version text check (char_length(privacy_notice_version) between 1 and 50),
  -- True when the values above are made up for tests (seed.sql). Shown on screen; never true on a hosted project.
  synthetic boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into patient.registration_policy (singleton) values (true) on conflict (singleton) do nothing;
alter table patient.registration_policy enable row level security;
alter table patient.registration_policy force row level security;
revoke all on patient.registration_policy from public, anon, authenticated;
grant select on patient.registration_policy to authenticated, service_role;
drop policy if exists registration_policy_select on patient.registration_policy;
-- Not personal data: the switch and the notice version are shown on the registration screen.
create policy registration_policy_select on patient.registration_policy for select to authenticated using (true);

create or replace function private.registration_policy()
returns patient.registration_policy
language sql
stable
security definer
set search_path = ''
as $$
  select p from patient.registration_policy as p where p.singleton;
$$;
revoke execute on function private.registration_policy() from public, anon, authenticated;

-- ── 3. Patient columns and the JoRapha ID ───────────────────────────────────────────────────────

alter table patient.patient drop constraint if exists patient_registration_channel_check;
alter table patient.patient add constraint patient_registration_channel_check
  check (registration_channel in ('self', 'assisted_chw', 'facility', 'caregiver'));
alter table patient.patient
  add column if not exists jorapha_id text unique
    check (jorapha_id ~ '^JR-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]$'),
  -- How the person's identity was confirmed at registration. Registration never proves identity on its own.
  add column if not exists identity_confirmation_method text
    check (identity_confirmation_method in (
      'self_declared', 'document_seen', 'known_to_worker', 'vouched_by_household', 'not_confirmed')),
  add column if not exists privacy_notice_version text check (char_length(privacy_notice_version) <= 50),
  -- OFF-004: the key of the request that created the record (with the client-generated id).
  add column if not exists idempotency_key uuid unique;

-- Families share phones: the same phone may belong to several patients, so phone identifiers are never unique.
drop index if exists patient.patient_identifier_unique_active;
create unique index if not exists patient_identifier_unique_active
  on patient.patient_identifier (system, value_hash)
  where status = 'active' and value_hash is not null and system <> 'phone';

-- Luhn mod 32 over an alphabet without 0, 1, I and O (they are easily confused). Detects every single wrong
-- character and most swapped neighbours. Mirrored in packages/domain (joraphaId.ts).
create or replace function private.jorapha_check_char(p_body text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_sum integer := 0;
  v_factor integer := 2;
  v_code integer;
  v_addend integer;
  i integer;
begin
  for i in reverse char_length(p_body)..1 loop
    v_code := strpos(v_alphabet, substr(p_body, i, 1)) - 1;
    if v_code < 0 then
      return null;
    end if;
    v_addend := v_factor * v_code;
    v_addend := (v_addend / 32) + (v_addend % 32);
    v_sum := v_sum + v_addend;
    v_factor := case v_factor when 2 then 1 else 2 end;
  end loop;
  return substr(v_alphabet, ((32 - (v_sum % 32)) % 32) + 1, 1);
end;
$$;
revoke execute on function private.jorapha_check_char(text) from public, anon, authenticated;

-- Random (never sequential, never derived from personal data). Knowing an ID never gives access to anything.
create or replace function private.new_jorapha_id()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_bytes bytea;
  v_body text;
  v_id text;
  i integer;
begin
  loop
    v_bytes := extensions.gen_random_bytes(8);
    v_body := '';
    for i in 0..7 loop
      v_body := v_body || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1); -- 256 = 8 x 32: no bias
    end loop;
    v_id := 'JR-' || substr(v_body, 1, 4) || '-' || substr(v_body, 5, 4) || '-' || private.jorapha_check_char(v_body);
    exit when not exists (select 1 from patient.patient as pa where pa.jorapha_id = v_id);
  end loop;
  return v_id;
end;
$$;
revoke execute on function private.new_jorapha_id() from public, anon, authenticated;

-- ── 4. Duplicate scoring and candidates ─────────────────────────────────────────────────────────
-- Scores are a hint for a reviewer, never a decision: nothing is linked or merged automatically, and a shared
-- phone or a common name alone never reaches the flag threshold.

create or replace function private.duplicate_score(
  a_family text, a_given text, a_birth date, a_precision text, a_sex text, a_village text, a_phone text,
  b_family text, b_given text, b_birth date, b_precision text, b_sex text, b_village text, b_phone text
)
returns table (score integer, reasons text[])
language plpgsql
stable
set search_path = ''
as $$
declare
  af text := private.search_text(a_family);
  ag text := private.search_text(a_given);
  bf text := private.search_text(b_family);
  bg text := private.search_text(b_given);
  v integer := 0;
  r text[] := array[]::text[];
begin
  if af = bf and ag = bg then
    v := v + 45; r := array_append(r, 'same_name');
  elsif af = bg and ag = bf then
    v := v + 40; r := array_append(r, 'same_name_swapped');
  elsif af = bf and split_part(ag, ' ', 1) = split_part(bg, ' ', 1) then
    v := v + 30; r := array_append(r, 'same_family_and_first_name');
  elsif af = bf then
    v := v + 15; r := array_append(r, 'same_family_name');
  end if;
  if a_birth is not null and b_birth is not null then
    if a_birth = b_birth and a_precision = 'exact' and b_precision = 'exact' then
      v := v + 25; r := array_append(r, 'same_birth_date');
    elsif extract(year from a_birth) = extract(year from b_birth) then
      v := v + 10; r := array_append(r, 'same_birth_year');
    elsif a_precision = 'exact' and b_precision = 'exact' then
      v := v - 20;
    end if;
  end if;
  if a_sex in ('female', 'male') and b_sex in ('female', 'male') then
    if a_sex = b_sex then
      v := v + 5;
    else
      v := v - 30; r := array_append(r, 'different_sex');
    end if;
  end if;
  if nullif(private.search_text(a_village), '') = private.search_text(b_village) then
    v := v + 10; r := array_append(r, 'same_village');
  end if;
  if a_phone is not null and a_phone = b_phone then
    v := v + 15; r := array_append(r, 'same_phone');
  end if;
  return query select v, r;
end;
$$;
revoke execute on function private.duplicate_score(text, text, date, text, text, text, text, text, text, date, text,
  text, text, text) from public, anon, authenticated;

create table if not exists patient.duplicate_candidate (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patient.patient (id),           -- the newer record
  candidate_patient_id uuid not null references patient.patient (id), -- an existing record that looks the same
  score integer not null,
  reasons text[] not null default '{}',
  status text not null default 'open' check (status in ('open', 'not_duplicate', 'merged')),
  decided_by uuid references identity.user_account (id),
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint duplicate_candidate_distinct check (patient_id <> candidate_patient_id),
  constraint duplicate_candidate_decided check ((status = 'open') = (decided_at is null))
);
create unique index if not exists duplicate_candidate_pair
  on patient.duplicate_candidate (least(patient_id, candidate_patient_id), greatest(patient_id, candidate_patient_id));
select private.add_row_triggers('patient.duplicate_candidate', array['status', 'decided_by', 'decided_at', 'decision_note']);

-- Compares one person with every active patient sharing a name or the phone, and returns the matches.
create or replace function private.matching_patients(
  p_family text, p_given text, p_birth date, p_precision text, p_sex text, p_village text, p_phone text,
  p_min_score integer
)
returns table (patient_id uuid, score integer, reasons text[])
language sql
stable
security definer
set search_path = ''
as $$
  select pa.id, s.score, s.reasons
  from patient.patient as pa
  join identity.person as pe on pe.id = pa.person_id
  cross join lateral private.duplicate_score(
    p_family, p_given, p_birth, coalesce(p_precision, 'unknown'), coalesce(p_sex, 'unknown'), p_village, p_phone,
    pe.family_name, pe.given_names, pe.birth_date, pe.birth_date_precision, pe.sex, pe.village_or_quarter, pe.phone
  ) as s
  where pa.status = 'active'
    and (
      private.search_text(pe.family_name) in (private.search_text(p_family), private.search_text(p_given))
      or private.search_text(pe.given_names) in (private.search_text(p_family), private.search_text(p_given))
      or (p_phone is not null and pe.phone = p_phone)
    )
    and s.score >= p_min_score
  order by s.score desc
  limit 20;
$$;
revoke execute on function private.matching_patients(text, text, date, text, text, text, text, integer)
  from public, anon, authenticated;

-- Records possible duplicates of a new patient for a reviewer. Never tells the person who registered.
create or replace function private.flag_duplicates(p_patient_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  pe identity.person%rowtype;
begin
  select p.* into pe from identity.person as p join patient.patient as pa on pa.person_id = p.id
  where pa.id = p_patient_id;
  insert into patient.duplicate_candidate (patient_id, candidate_patient_id, score, reasons)
  select p_patient_id, m.patient_id, m.score, m.reasons
  from private.matching_patients(pe.family_name, pe.given_names, pe.birth_date, pe.birth_date_precision, pe.sex,
    pe.village_or_quarter, pe.phone, 60) as m
  where m.patient_id <> p_patient_id
  on conflict do nothing;
end;
$$;
revoke execute on function private.flag_duplicates(uuid) from public, anon, authenticated;

-- Search for reviewers (any patient) and CHWs (patients of their own catchments only), before registering someone.
-- Limited to 30 searches an hour per account; every search is audited (without the search terms).
create or replace function api.find_possible_duplicates(
  p_family_name text,
  p_given_names text,
  p_birth_date date default null,
  p_sex text default null,
  p_village text default null,
  p_phone text default null
)
returns table (patient_id uuid, jorapha_id text, family_name text, given_names text, birth_year integer,
  village text, score integer, reasons text[])
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_reviewer boolean := private.is_records_reviewer();
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not v_reviewer and not identity.has_role('chw') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if char_length(coalesce(trim(p_family_name), '')) < 1 or char_length(coalesce(trim(p_given_names), '')) < 1 then
    raise exception 'NAME_REQUIRED' using errcode = '22023';
  end if;
  if (select count(*) from audit.audit_event as e
      where e.actor_user_id = auth.uid() and e.entity_table = 'duplicate_search'
        and e.occurred_at > now() - interval '1 hour') >= 30 then
    raise exception 'RATE_LIMITED' using errcode = 'PT429';
  end if;
  perform private.log_event('read', 'patient', 'duplicate_search', null,
    p_actor_role => case when v_reviewer then 'records_reviewer' else 'chw' end);
  return query
    select m.patient_id, pa.jorapha_id, pe.family_name, pe.given_names,
      extract(year from pe.birth_date)::integer, pe.village_or_quarter, m.score, m.reasons
    from private.matching_patients(p_family_name, p_given_names, p_birth_date, 'exact', p_sex, p_village, p_phone, 50)
      as m
    join patient.patient as pa on pa.id = m.patient_id
    join identity.person as pe on pe.id = pa.person_id
    where v_reviewer or private.in_chw_catchment(m.patient_id)
    order by m.score desc
    limit 10;
end;
$$;
revoke execute on function api.find_possible_duplicates(text, text, date, text, text, text) from public, anon;
grant execute on function api.find_possible_duplicates(text, text, date, text, text, text) to authenticated;

-- ── 5. Self-registration and CHW enrolment ──────────────────────────────────────────────────────

-- Shared checks of the person details sent by a client.
create or replace function private.check_person_details(
  p_family_name text, p_given_names text, p_birth_date date, p_birth_date_precision text, p_sex text, p_phone text
)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if char_length(coalesce(trim(p_family_name), '')) not between 1 and 100
     or char_length(coalesce(trim(p_given_names), '')) not between 1 and 150 then
    raise exception 'NAME_REQUIRED' using errcode = '22023';
  end if;
  if p_birth_date is not null and (p_birth_date > current_date or p_birth_date <= date '1900-01-01') then
    raise exception 'BIRTH_DATE_INVALID' using errcode = '22023';
  end if;
  if coalesce(p_birth_date_precision, 'unknown') not in ('exact', 'year_month', 'year', 'estimated', 'unknown')
     or (p_birth_date is null) <> (coalesce(p_birth_date_precision, 'unknown') = 'unknown') then
    raise exception 'BIRTH_DATE_INVALID' using errcode = '22023';
  end if;
  if coalesce(p_sex, 'unknown') not in ('female', 'male', 'other', 'unknown') then
    raise exception 'SEX_INVALID' using errcode = '22023';
  end if;
  if p_phone is not null and p_phone !~ '^\+237[26][0-9]{8}$' then
    raise exception 'PHONE_INVALID' using errcode = '22023';
  end if;
end;
$$;
revoke execute on function private.check_person_details(text, text, date, text, text, text) from public, anon, authenticated;

-- A signed-in person registers themselves. Reuses their existing person (for example a clinician) and only fills
-- empty fields: names, birth date and sex are changed later through a reviewed correction. Retrying with the same
-- key returns the same record; a second registration of the same account returns the first record.
create or replace function api.register_patient(
  p_patient_id uuid,
  p_idempotency_key uuid,
  p_family_name text,
  p_given_names text,
  p_birth_date date,
  p_birth_date_precision text,
  p_sex text,
  p_phone text,
  p_village text,
  p_district text,
  p_region text,
  p_preferred_language text,
  p_privacy_notice_version text,
  p_device_id uuid default null,
  p_client_created_at timestamptz default null
)
returns table (patient_id uuid, jorapha_id text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_policy patient.registration_policy := private.registration_policy();
  v_person uuid;
  v_existing patient.patient%rowtype;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_patient_id is null or p_idempotency_key is null then
    raise exception 'a client-generated id and an idempotency key are required (OFF-004)' using errcode = '22023';
  end if;
  -- A retry of a request that already succeeded gets the same answer, even if registration closed since.
  select pa.* into v_existing from patient.patient as pa where pa.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.created_by is distinct from auth.uid() or v_existing.id <> p_patient_id then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode = '22023';
    end if;
    return query select v_existing.id, v_existing.jorapha_id;
    return;
  end if;
  select pa.* into v_existing from patient.patient as pa
  join identity.person as pe on pe.id = pa.person_id
  where pe.user_account_id = auth.uid() and pa.status = 'active';
  if found then
    return query select v_existing.id, v_existing.jorapha_id; -- already registered: never a second record
    return;
  end if;
  if not v_policy.registration_enabled or v_policy.privacy_notice_version is null then
    raise exception 'REGISTRATION_CLOSED' using errcode = '42501';
  end if;
  if p_privacy_notice_version is distinct from v_policy.privacy_notice_version then
    raise exception 'NOTICE_OUTDATED' using errcode = '22023';
  end if;
  perform private.check_person_details(p_family_name, p_given_names, p_birth_date, p_birth_date_precision, p_sex,
    p_phone);
  perform private.check_own_device(p_device_id);
  if exists (select 1 from patient.patient as pa where pa.id = p_patient_id) then
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;

  v_person := identity.current_person_id();
  if v_person is null then
    insert into identity.person (user_account_id, family_name, given_names, birth_date, birth_date_precision, sex,
      phone, preferred_language, village_or_quarter, district, region, origin_device_id, client_created_at)
    values (auth.uid(), trim(p_family_name), trim(p_given_names), p_birth_date,
      coalesce(p_birth_date_precision, 'unknown'), coalesce(p_sex, 'unknown'), p_phone, p_preferred_language,
      nullif(trim(p_village), ''), nullif(trim(p_district), ''), nullif(trim(p_region), ''), p_device_id,
      p_client_created_at)
    returning id into v_person;
  else
    update identity.person as pe set
      birth_date = coalesce(pe.birth_date, p_birth_date),
      birth_date_precision = case when pe.birth_date is null then coalesce(p_birth_date_precision, 'unknown')
                                  else pe.birth_date_precision end,
      sex = case when pe.sex = 'unknown' then coalesce(p_sex, 'unknown') else pe.sex end,
      phone = coalesce(pe.phone, p_phone),
      preferred_language = coalesce(pe.preferred_language, p_preferred_language),
      village_or_quarter = coalesce(pe.village_or_quarter, nullif(trim(p_village), '')),
      district = coalesce(pe.district, nullif(trim(p_district), '')),
      region = coalesce(pe.region, nullif(trim(p_region), ''))
    where pe.id = v_person;
  end if;

  insert into patient.patient (id, person_id, registration_channel, identity_confirmation_method, jorapha_id,
    privacy_notice_version, idempotency_key, origin_device_id, created_by, client_created_at)
  values (p_patient_id, v_person, 'self', 'self_declared', private.new_jorapha_id(), p_privacy_notice_version,
    p_idempotency_key, p_device_id, auth.uid(), p_client_created_at);
  if not identity.has_role('patient') then
    insert into identity.membership (user_account_id, role) values (auth.uid(), 'patient');
  end if;
  perform private.log_event('create', 'patient', 'patient', p_patient_id, p_patient_id,
    p_actor_role => 'patient', p_device_id => p_device_id);
  perform private.flag_duplicates(p_patient_id);
  return query select pa.id, pa.jorapha_id from patient.patient as pa where pa.id = p_patient_id;
end;
$$;
revoke execute on function api.register_patient(uuid, uuid, text, text, date, text, text, text, text, text, text, text,
  text, uuid, timestamptz) from public, anon;
grant execute on function api.register_patient(uuid, uuid, text, text, date, text, text, text, text, text, text, text,
  text, uuid, timestamptz) to authenticated;

-- A CHW enrols a person without a login into a household of their own catchment. The person, the patient, the
-- household link and the care consent are saved together or not at all. Online only in Step 2.2 (OFF-002 waits
-- for Steps 4.1-4.3). Assisted consent needs an evidence path (0014). The path is NOT yet checked against a stored,
-- scanned file (no upload flow for consent evidence exists), so assisted enrolment stays closed on hosted projects
-- until it does (docs/governance/decisions-needed.md, section 7).
create or replace function api.enrol_patient(
  p_patient_id uuid,
  p_idempotency_key uuid,
  p_household_id uuid,
  p_relationship_to_head text,
  p_family_name text,
  p_given_names text,
  p_birth_date date,
  p_birth_date_precision text,
  p_sex text,
  p_phone text,
  p_village text,
  p_identity_confirmation_method text,
  p_authorization_basis text,
  p_consent_id uuid,
  p_consent_policy_version text,
  p_consent_evidence_path text,
  p_device_id uuid,
  p_client_created_at timestamptz default null
)
returns table (patient_id uuid, jorapha_id text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_policy patient.registration_policy := private.registration_policy();
  v_catchment uuid;
  v_person uuid;
  v_existing patient.patient%rowtype;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_patient_id is null or p_idempotency_key is null or p_consent_id is null then
    raise exception 'client-generated ids and an idempotency key are required (OFF-004)' using errcode = '22023';
  end if;
  select h.catchment_id into v_catchment from community.household as h
  where h.id = p_household_id and h.status = 'active';
  -- Only the CHW assigned to the household's catchment (not a supervisor). Unknown households get the same answer.
  if v_catchment is null or not exists (
    select 1 from community.chw_assignment as a
    join community.catchment as c on c.id = a.catchment_id
    join provider.organization as o on o.id = c.organization_id
    where a.catchment_id = v_catchment and a.user_account_id = auth.uid()
      and a.status = 'active' and a.valid_from <= now() and (a.valid_to is null or a.valid_to > now())
      and c.status = 'active' and o.status = 'active' and o.verification_status = 'verified'
      and identity.has_role('chw', c.organization_id)
  ) then
    raise exception 'not allowed to enrol into this household' using errcode = '42501';
  end if;
  select pa.* into v_existing from patient.patient as pa where pa.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.created_by is distinct from auth.uid() or v_existing.id <> p_patient_id then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode = '22023';
    end if;
    return query select v_existing.id, v_existing.jorapha_id;
    return;
  end if;
  if not v_policy.assisted_enrolment_enabled or v_policy.privacy_notice_version is null then
    raise exception 'REGISTRATION_CLOSED' using errcode = '42501';
  end if;
  if p_consent_policy_version is distinct from v_policy.privacy_notice_version then
    raise exception 'NOTICE_OUTDATED' using errcode = '22023';
  end if;
  perform private.check_person_details(p_family_name, p_given_names, p_birth_date, p_birth_date_precision, p_sex,
    p_phone);
  if coalesce(p_identity_confirmation_method, '') not in (
       'document_seen', 'known_to_worker', 'vouched_by_household', 'not_confirmed') then
    raise exception 'IDENTITY_METHOD_REQUIRED' using errcode = '22023';
  end if;
  if char_length(coalesce(trim(p_authorization_basis), '')) not between 3 and 300 then
    raise exception 'AUTHORIZATION_BASIS_REQUIRED' using errcode = '22023';
  end if;
  if char_length(coalesce(trim(p_consent_evidence_path), '')) not between 1 and 500 then
    raise exception 'CONSENT_EVIDENCE_REQUIRED' using errcode = '22023';
  end if;
  if p_device_id is null then
    raise exception 'DEVICE_REQUIRED' using errcode = '22023';
  end if;
  perform private.check_own_device(p_device_id);
  if exists (select 1 from patient.patient as pa where pa.id = p_patient_id)
     or exists (select 1 from patient.consent as c where c.id = p_consent_id) then
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;

  insert into identity.person (family_name, given_names, birth_date, birth_date_precision, sex, phone,
    village_or_quarter, origin_device_id, created_by, client_created_at)
  values (trim(p_family_name), trim(p_given_names), p_birth_date, coalesce(p_birth_date_precision, 'unknown'),
    coalesce(p_sex, 'unknown'), p_phone, nullif(trim(p_village), ''), p_device_id, auth.uid(), p_client_created_at)
  returning id into v_person;
  insert into patient.patient (id, person_id, registration_channel, assisted_by_user_id,
    assistance_authorization_basis, identity_confirmation_method, jorapha_id, privacy_notice_version,
    idempotency_key, origin_device_id, created_by, client_created_at)
  values (p_patient_id, v_person, 'assisted_chw', auth.uid(), trim(p_authorization_basis),
    p_identity_confirmation_method, private.new_jorapha_id(), p_consent_policy_version, p_idempotency_key,
    p_device_id, auth.uid(), p_client_created_at);
  insert into community.household_member (household_id, patient_id, relationship_to_head, origin_device_id,
    created_by, client_created_at)
  values (p_household_id, p_patient_id, nullif(trim(p_relationship_to_head), ''), p_device_id, auth.uid(),
    p_client_created_at);
  insert into patient.consent (id, patient_id, grantor_kind, purpose, status, policy_text_version, recorded_by,
    evidence_object_path, origin_device_id, client_created_at)
  values (p_consent_id, p_patient_id, 'assisted_chw', 'platform_care', 'active', p_consent_policy_version, auth.uid(),
    trim(p_consent_evidence_path), p_device_id, p_client_created_at);
  perform private.log_event('create', 'patient', 'patient', p_patient_id, p_patient_id,
    p_reason => 'assisted enrolment', p_actor_role => 'chw', p_device_id => p_device_id);
  perform private.log_event('create', 'patient', 'consent', p_consent_id, p_patient_id,
    p_actor_role => 'chw', p_purpose_of_use => 'platform_care', p_device_id => p_device_id);
  perform private.flag_duplicates(p_patient_id);
  return query select pa.id, pa.jorapha_id from patient.patient as pa where pa.id = p_patient_id;
end;
$$;
revoke execute on function api.enrol_patient(uuid, uuid, uuid, text, text, text, date, text, text, text, text, text,
  text, uuid, text, text, uuid, timestamptz) from public, anon;
grant execute on function api.enrol_patient(uuid, uuid, uuid, text, text, text, date, text, text, text, text, text,
  text, uuid, text, text, uuid, timestamptz) to authenticated;

-- ── 6. Supervised merges (two reviewers) ────────────────────────────────────────────────────────
-- A merge marks the duplicate (source) as merged into the record that stays (target). Both rows are kept, nothing
-- is moved, and no caregiver, consent or access is added to the target. It cannot be undone, so it is refused when
-- either record has clinical data, when both have an account, or when only the source has one. Clinical governance
-- and counsel must approve the full rules before real use (docs/governance/decisions-needed.md).

create table if not exists patient.merge_request (
  id uuid primary key default gen_random_uuid(),
  source_patient_id uuid not null references patient.patient (id),
  target_patient_id uuid not null references patient.patient (id),
  duplicate_candidate_id uuid references patient.duplicate_candidate (id),
  reason text not null check (char_length(reason) between 10 and 500),
  proposed_by uuid not null references identity.user_account (id),
  status text not null default 'proposed' check (status in ('proposed', 'approved', 'rejected')),
  decided_by uuid references identity.user_account (id),
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint merge_request_distinct check (source_patient_id <> target_patient_id),
  constraint merge_request_second_person check (decided_by is null or decided_by <> proposed_by),
  constraint merge_request_decided check ((status = 'proposed') = (decided_at is null))
);
create unique index if not exists merge_request_one_open
  on patient.merge_request (least(source_patient_id, target_patient_id), greatest(source_patient_id, target_patient_id))
  where status = 'proposed';
select private.add_row_triggers('patient.merge_request', array['status', 'decided_by', 'decided_at', 'decision_note']);

create or replace function private.merge_blocker(p_source uuid, p_target uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_source_account uuid;
  v_target_account uuid;
begin
  if (select count(*) from patient.patient as pa where pa.id in (p_source, p_target) and pa.status = 'active') <> 2 then
    return 'MERGE_NOT_ACTIVE';
  end if;
  -- EVERY clinical table must be listed here when it is created (results, prescriptions, appointments…).
  if exists (select 1 from clinical.encounter as e where e.patient_id in (p_source, p_target))
     or exists (select 1 from clinical.care_relationship as cr where cr.patient_id in (p_source, p_target)) then
    return 'MERGE_CLINICAL_DATA';
  end if;
  select pe.user_account_id into v_source_account
  from patient.patient as pa join identity.person as pe on pe.id = pa.person_id where pa.id = p_source;
  select pe.user_account_id into v_target_account
  from patient.patient as pa join identity.person as pe on pe.id = pa.person_id where pa.id = p_target;
  if v_source_account is not null then
    return 'MERGE_ACCOUNTS'; -- both accounts, or only the source's: its owner would lose their record
  end if;
  return null;
end;
$$;
revoke execute on function private.merge_blocker(uuid, uuid) from public, anon, authenticated;

create or replace function api.propose_merge(p_request_id uuid, p_source_patient_id uuid, p_target_patient_id uuid,
  p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_blocker text;
  v_candidate uuid;
begin
  if not private.is_records_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'a client-generated id is required' using errcode = '22023';
  end if;
  if exists (select 1 from patient.merge_request as m where m.id = p_request_id) then
    if exists (select 1 from patient.merge_request as m where m.id = p_request_id and m.proposed_by = auth.uid()
               and m.source_patient_id = p_source_patient_id and m.target_patient_id = p_target_patient_id) then
      return p_request_id;
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if private.reviewer_involved(p_source_patient_id) or private.reviewer_involved(p_target_patient_id) then
    raise exception 'REVIEWER_INVOLVED' using errcode = '42501';
  end if;
  if char_length(coalesce(trim(p_reason), '')) < 10 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  v_blocker := private.merge_blocker(p_source_patient_id, p_target_patient_id);
  if v_blocker is not null then
    raise exception '%', v_blocker using errcode = '22023';
  end if;
  select d.id into v_candidate from patient.duplicate_candidate as d
  where least(d.patient_id, d.candidate_patient_id) = least(p_source_patient_id, p_target_patient_id)
    and greatest(d.patient_id, d.candidate_patient_id) = greatest(p_source_patient_id, p_target_patient_id);
  insert into patient.merge_request (id, source_patient_id, target_patient_id, duplicate_candidate_id, reason,
    proposed_by)
  values (p_request_id, p_source_patient_id, p_target_patient_id, v_candidate, trim(p_reason), auth.uid());
  perform private.log_event('create', 'patient', 'merge_request', p_request_id, p_source_patient_id,
    p_reason => 'merge proposed', p_actor_role => 'records_reviewer');
  return p_request_id;
end;
$$;
revoke execute on function api.propose_merge(uuid, uuid, uuid, text) from public, anon;
grant execute on function api.propose_merge(uuid, uuid, uuid, text) to authenticated;

create or replace function api.decide_merge(p_request_id uuid, p_approve boolean, p_note text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m patient.merge_request%rowtype;
  v_blocker text;
begin
  if not private.is_records_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_m from patient.merge_request as m where m.id = p_request_id for update;
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_m.status <> 'proposed' then
    if v_m.decided_by = auth.uid() and (v_m.status = 'approved') = p_approve then
      return v_m.status; -- retry
    end if;
    raise exception 'ALREADY_DECIDED' using errcode = '22023';
  end if;
  if v_m.proposed_by = auth.uid() then
    raise exception 'SECOND_REVIEWER_REQUIRED' using errcode = '42501';
  end if;
  if private.reviewer_involved(v_m.source_patient_id) or private.reviewer_involved(v_m.target_patient_id) then
    raise exception 'REVIEWER_INVOLVED' using errcode = '42501';
  end if;
  if char_length(coalesce(trim(p_note), '')) < 3 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  if p_approve then
    -- Checked again: clinical data or an account may have appeared since the proposal.
    perform 1 from patient.patient as pa where pa.id in (v_m.source_patient_id, v_m.target_patient_id) for update;
    v_blocker := private.merge_blocker(v_m.source_patient_id, v_m.target_patient_id);
    if v_blocker is not null then
      raise exception '%', v_blocker using errcode = '22023';
    end if;
    update patient.patient set status = 'merged', merged_into_id = v_m.target_patient_id,
      status_changed_by = auth.uid(), status_reason = left('merge ' || p_request_id::text || ': ' || trim(p_note), 500)
    where id = v_m.source_patient_id;
    update patient.duplicate_candidate set status = 'merged', decided_by = auth.uid(), decided_at = now(),
      decision_note = 'merged'
    where id = v_m.duplicate_candidate_id and status = 'open';
  end if;
  update patient.merge_request set status = case when p_approve then 'approved' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = trim(p_note)
  where id = p_request_id;
  perform private.log_event(case when p_approve then 'amend' else 'end' end, 'patient', 'merge_request',
    p_request_id, v_m.source_patient_id, p_reason => case when p_approve then 'merge approved' else 'merge rejected' end,
    p_actor_role => 'records_reviewer');
  return case when p_approve then 'approved' else 'rejected' end;
end;
$$;
revoke execute on function api.decide_merge(uuid, boolean, text) from public, anon;
grant execute on function api.decide_merge(uuid, boolean, text) to authenticated;

create or replace function api.close_duplicate_candidate(p_candidate_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d patient.duplicate_candidate%rowtype;
begin
  if not private.is_records_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_d from patient.duplicate_candidate as d where d.id = p_candidate_id for update;
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if private.reviewer_involved(v_d.patient_id) or private.reviewer_involved(v_d.candidate_patient_id) then
    raise exception 'REVIEWER_INVOLVED' using errcode = '42501';
  end if;
  if v_d.status <> 'open' then
    return;
  end if;
  if char_length(coalesce(trim(p_note), '')) < 3 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  update patient.duplicate_candidate set status = 'not_duplicate', decided_by = auth.uid(), decided_at = now(),
    decision_note = trim(p_note)
  where id = p_candidate_id;
  perform private.log_event('end', 'patient', 'duplicate_candidate', p_candidate_id, v_d.patient_id,
    p_reason => 'not a duplicate', p_actor_role => 'records_reviewer');
end;
$$;
revoke execute on function api.close_duplicate_candidate(uuid, text) from public, anon;
grant execute on function api.close_duplicate_candidate(uuid, text) to authenticated;

-- ── 7. Caregiver links ──────────────────────────────────────────────────────────────────────────
-- request_kind:
--   guardian        parent or legal guardian of a child; a reviewer checks the evidence. Ends at the earliest date
--                   the child could be an adult; blocked while counsel has not set the adult age.
--   adult_approval  an adult approves from their own account, for up to 12 months, and can end it at any time.
--   legal_document  documented legal authority over an adult, checked by a reviewer, for up to 12 months.
-- A relative or CHW can never approve for an adult. Links created before 0023 (null kind) keep the rules of 0014.

alter table patient.related_person
  add column if not exists request_kind text check (request_kind in ('guardian', 'adult_approval', 'legal_document')),
  add column if not exists decision_note text check (char_length(decision_note) <= 500);
select private.add_row_triggers('patient.related_person', array[
  'valid_to', 'verification_status', 'verification_method', 'verified_by', 'verified_at',
  'evidence_object_path', 'revoked_at', 'revoked_by', 'revocation_reason', 'decision_note']);
create unique index if not exists related_person_one_open
  on patient.related_person (patient_id, person_id) where verification_status in ('pending', 'verified');

-- The earliest moment a person could be an adult, from the birth date and its precision. Null when it cannot be
-- known (no adult age from counsel, unknown or estimated birth date): guardian access is then refused.
create or replace function private.adult_from(p_patient_id uuid)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_age smallint := (private.registration_policy()).adult_age;
  v_birth date;
  v_precision text;
begin
  select pe.birth_date, pe.birth_date_precision into v_birth, v_precision
  from patient.patient as pa join identity.person as pe on pe.id = pa.person_id where pa.id = p_patient_id;
  if v_age is null or v_birth is null or v_precision not in ('exact', 'year_month', 'year') then
    return null;
  end if;
  return (case v_precision
            when 'exact' then v_birth
            when 'year_month' then date_trunc('month', v_birth)::date
            else date_trunc('year', v_birth)::date
          end + make_interval(years => v_age))::timestamptz;
end;
$$;
revoke execute on function private.adult_from(uuid) from public, anon, authenticated;

-- Whether a verified link may be used now, beyond its own dates and scope.
create or replace function private.caregiver_link_effective(p_link_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rp patient.related_person%rowtype;
  v_adult timestamptz;
begin
  select * into v_rp from patient.related_person as rp where rp.id = p_link_id;
  if not found or v_rp.verification_status <> 'verified' then
    return false;
  end if;
  if v_rp.request_kind = 'guardian' then
    v_adult := private.adult_from(v_rp.patient_id);
    return v_adult is not null and v_adult > now();
  end if;
  if v_rp.request_kind = 'adult_approval' then
    -- The adult's approval is their consent: withdrawing it ends the access at once.
    return exists (
      select 1 from patient.consent as c
      where c.patient_id = v_rp.patient_id and c.purpose = 'caregiver_access'
        and c.recipient_related_person_id = p_link_id and c.status = 'active'
        and c.period_start <= now() and (c.period_end is null or c.period_end > now())
    );
  end if;
  return true; -- legal_document (reviewer-verified) and links from before 0023
end;
$$;
revoke execute on function private.caregiver_link_effective(uuid) from public, anon, authenticated;

-- The consent of an adult to one caregiver: recorded against that link.
alter table patient.consent
  add column if not exists recipient_related_person_id uuid references patient.related_person (id);
drop index if exists patient.consent_one_active;
create or replace function private.guard_consent_recipient()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A withdrawal (api.withdraw_consent, 0014) keeps the caregiver of the version it replaces.
  if new.purpose = 'caregiver_access' and new.recipient_related_person_id is null and new.supersedes_id is not null then
    new.recipient_related_person_id := (select c.recipient_related_person_id from patient.consent as c
                                        where c.id = new.supersedes_id and c.purpose = 'caregiver_access');
  end if;
  if (new.purpose = 'caregiver_access') <> (new.recipient_related_person_id is not null) then
    raise exception 'CONSENT_PURPOSE_INVALID' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function private.guard_consent_recipient() from public, anon, authenticated;
create or replace trigger e_guard_consent_recipient before insert on patient.consent
  for each row execute function private.guard_consent_recipient();
create unique index if not exists consent_one_active
  on patient.consent (patient_id, purpose,
    coalesce(recipient_organization_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(recipient_practitioner_role_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(recipient_related_person_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status = 'active';

create or replace function private.own_person_or_fail()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_person uuid := identity.current_person_id();
begin
  if v_person is null or not exists (
    select 1 from patient.patient as pa where pa.person_id = v_person and pa.status = 'active'
  ) then
    raise exception 'REGISTER_FIRST' using errcode = '42501'; -- a caregiver registers themselves first
  end if;
  return v_person;
end;
$$;
revoke execute on function private.own_person_or_fail() from public, anon, authenticated;

-- A registered caregiver adds a child. The child's record is created now; the caregiver sees nothing until a
-- records reviewer has checked the evidence of parenthood or guardianship.
create or replace function api.register_dependant(
  p_patient_id uuid,
  p_idempotency_key uuid,
  p_link_id uuid,
  p_relationship text,
  p_family_name text,
  p_given_names text,
  p_birth_date date,
  p_birth_date_precision text,
  p_sex text,
  p_village text,
  p_privacy_notice_version text,
  p_device_id uuid default null,
  p_client_created_at timestamptz default null
)
returns table (patient_id uuid, jorapha_id text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_policy patient.registration_policy := private.registration_policy();
  v_caregiver uuid;
  v_person uuid;
  v_existing patient.patient%rowtype;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_patient_id is null or p_idempotency_key is null or p_link_id is null then
    raise exception 'client-generated ids and an idempotency key are required (OFF-004)' using errcode = '22023';
  end if;
  v_caregiver := private.own_person_or_fail();
  select pa.* into v_existing from patient.patient as pa where pa.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.created_by is distinct from auth.uid() or v_existing.id <> p_patient_id then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode = '22023';
    end if;
    return query select v_existing.id, v_existing.jorapha_id;
    return;
  end if;
  if not v_policy.registration_enabled or v_policy.privacy_notice_version is null then
    raise exception 'REGISTRATION_CLOSED' using errcode = '42501';
  end if;
  if p_privacy_notice_version is distinct from v_policy.privacy_notice_version then
    raise exception 'NOTICE_OUTDATED' using errcode = '22023';
  end if;
  if p_relationship not in ('parent', 'legal_guardian') then
    raise exception 'RELATIONSHIP_INVALID' using errcode = '22023';
  end if;
  perform private.check_person_details(p_family_name, p_given_names, p_birth_date, p_birth_date_precision, p_sex,
    null);
  if p_birth_date is null then
    raise exception 'BIRTH_DATE_REQUIRED' using errcode = '22023';
  end if;
  -- An estimated date cannot tell when the child becomes an adult, so no guardian access could ever be approved.
  if p_birth_date_precision not in ('exact', 'year_month', 'year') then
    raise exception 'BIRTH_DATE_UNCERTAIN' using errcode = '22023';
  end if;
  perform private.check_own_device(p_device_id);
  if exists (select 1 from patient.patient as pa where pa.id = p_patient_id)
     or exists (select 1 from patient.related_person as rp where rp.id = p_link_id) then
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  insert into identity.person (family_name, given_names, birth_date, birth_date_precision, sex, village_or_quarter,
    origin_device_id, created_by, client_created_at)
  values (trim(p_family_name), trim(p_given_names), p_birth_date, p_birth_date_precision, coalesce(p_sex, 'unknown'),
    nullif(trim(p_village), ''), p_device_id, auth.uid(), p_client_created_at)
  returning id into v_person;
  insert into patient.patient (id, person_id, registration_channel, identity_confirmation_method, jorapha_id,
    privacy_notice_version, idempotency_key, origin_device_id, created_by, client_created_at)
  values (p_patient_id, v_person, 'caregiver', 'not_confirmed', private.new_jorapha_id(), p_privacy_notice_version,
    p_idempotency_key, p_device_id, auth.uid(), p_client_created_at);
  insert into patient.related_person (id, patient_id, person_id, relationship, authority_scope, request_kind,
    verification_status, origin_device_id, created_by, client_created_at)
  values (p_link_id, p_patient_id, v_caregiver, p_relationship,
    array['view_record', 'view_results', 'book_appointments', 'manage_profile', 'give_consent',
          'receive_notifications'],
    'guardian', 'pending', p_device_id, auth.uid(), p_client_created_at);
  perform private.log_event('create', 'patient', 'patient', p_patient_id, p_patient_id,
    p_reason => 'dependant registered', p_actor_role => 'caregiver', p_device_id => p_device_id);
  perform private.log_event('create', 'patient', 'related_person', p_link_id, p_patient_id,
    p_actor_role => 'caregiver', p_device_id => p_device_id);
  perform private.flag_duplicates(p_patient_id);
  return query select pa.id, pa.jorapha_id from patient.patient as pa where pa.id = p_patient_id;
end;
$$;
revoke execute on function api.register_dependant(uuid, uuid, uuid, text, text, text, date, text, text, text, text,
  uuid, timestamptz) from public, anon;
grant execute on function api.register_dependant(uuid, uuid, uuid, text, text, text, date, text, text, text, text,
  uuid, timestamptz) to authenticated;

-- Requests to an adult are kept apart from the links, and no client can read them. A request is saved whether or not
-- the JoRapha ID and family name match an eligible adult (patient_id stays null when they do not), so the requester
-- always sees the same "request sent" and can never find out who is registered. A link is created only when the
-- adult approves, or when a records reviewer has checked legal documents.
create table if not exists patient.access_request (
  id uuid primary key,
  requester_person_id uuid not null references identity.person (id),
  requested_by uuid not null references identity.user_account (id),
  patient_id uuid references patient.patient (id), -- null: no eligible match (never shown to the requester)
  kind text not null check (kind in ('adult_approval', 'legal_document')),
  relationship text not null check (relationship in ('spouse', 'child', 'sibling', 'parent', 'legal_guardian', 'other')),
  scopes text[] not null check (cardinality(scopes) > 0 and scopes <@ array['view_record', 'view_results',
    'book_appointments', 'manage_profile', 'receive_notifications']::text[]),
  legal_note text check (char_length(legal_note) between 10 and 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  link_id uuid references patient.related_person (id),
  decided_by uuid references identity.user_account (id),
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint access_request_note check ((kind = 'legal_document') = (legal_note is not null)),
  constraint access_request_decided check ((status = 'pending') = (decided_at is null))
);
create index if not exists access_request_requester_idx on patient.access_request (requester_person_id);
create index if not exists access_request_patient_idx on patient.access_request (patient_id) where status = 'pending';
create unique index if not exists access_request_one_pending
  on patient.access_request (requester_person_id, patient_id) where status = 'pending' and patient_id is not null;
select private.add_row_triggers('patient.access_request', array['status', 'link_id', 'decided_by', 'decided_at',
  'decision_note']);
alter table patient.access_request enable row level security;
alter table patient.access_request force row level security;
revoke all on patient.access_request from public, anon, authenticated;
grant select, insert, update on patient.access_request to service_role;

-- An adult whose adulthood is known: counsel's adult age is set, the birth date is precise enough, and it has passed.
-- Anyone else (a child, or a person whose age is unknown) can never approve access or be reached by legal documents.
create or replace function private.known_adult(p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.adult_from(p_patient_id) <= now(), false);
$$;
revoke execute on function private.known_adult(uuid) from public, anon, authenticated;

-- A registered person asks an adult for access, with the adult's JoRapha ID and family name. Only an adult with an
-- own account can approve; legal documents are only for an adult without an account (who cannot approve). The answer
-- and what the requester can see afterwards are the same whether or not anything matched.
create or replace function api.request_caregiver_access(
  p_request_id uuid,
  p_jorapha_id text,
  p_family_name text,
  p_relationship text,
  p_scopes text[],
  p_legal_document_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caregiver uuid;
  v_patient uuid;
  v_account uuid;
  v_kind text;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'a client-generated id is required' using errcode = '22023';
  end if;
  v_caregiver := private.own_person_or_fail();
  if exists (select 1 from patient.access_request as r where r.id = p_request_id) then
    return; -- retry (or a used id): same neutral answer
  end if;
  v_kind := case when p_legal_document_note is null then 'adult_approval' else 'legal_document' end;
  if p_relationship not in ('spouse', 'child', 'sibling', 'parent', 'legal_guardian', 'other')
     or p_scopes is null or cardinality(p_scopes) = 0
     or not p_scopes <@ array['view_record', 'view_results', 'book_appointments', 'manage_profile',
                              'receive_notifications']::text[]
     or (v_kind = 'legal_document' and char_length(trim(p_legal_document_note)) not between 10 and 300) then
    raise exception 'REQUEST_INVALID' using errcode = '22023';
  end if;
  -- Every request counts, matched or not, so guessing is limited like any other use.
  if (select count(*) from patient.access_request as r
      where r.requested_by = auth.uid() and r.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'RATE_LIMITED' using errcode = 'PT429';
  end if;
  select pa.id, pe.user_account_id into v_patient, v_account
  from patient.patient as pa join identity.person as pe on pe.id = pa.person_id
  where pa.jorapha_id = upper(trim(p_jorapha_id)) and pa.status = 'active'
    and private.search_text(pe.family_name) = private.search_text(p_family_name)
    and pe.id <> v_caregiver;
  if v_patient is not null and (
       not private.known_adult(v_patient)
       or (v_kind = 'adult_approval') <> (v_account is not null)
       or exists (select 1 from patient.related_person as rp where rp.patient_id = v_patient
                  and rp.person_id = v_caregiver and rp.verification_status in ('pending', 'verified'))
       or exists (select 1 from patient.access_request as r where r.patient_id = v_patient
                  and r.requester_person_id = v_caregiver and r.status = 'pending')) then
    v_patient := null;
  end if;
  insert into patient.access_request (id, requester_person_id, requested_by, patient_id, kind, relationship, scopes,
    legal_note)
  values (p_request_id, v_caregiver, auth.uid(), v_patient, v_kind, p_relationship, p_scopes,
    case when v_kind = 'legal_document' then trim(p_legal_document_note) end);
  perform private.log_event('create', 'patient', 'access_request', p_request_id, v_patient,
    p_actor_role => 'caregiver');
  if v_patient is not null and v_kind = 'adult_approval' then
    perform private.notify(v_account, 'caregiver_requested', 'patient.access_request', p_request_id, current_date);
  end if;
end;
$$;
revoke execute on function api.request_caregiver_access(uuid, text, text, text, text[], text) from public, anon;
grant execute on function api.request_caregiver_access(uuid, text, text, text, text[], text) to authenticated;

-- Creates the verified link for an approved request (adult approval or legal documents).
create or replace function private.grant_requested_access(p_request patient.access_request, p_method text,
  p_valid_to timestamptz)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link uuid := gen_random_uuid();
begin
  insert into patient.related_person (id, patient_id, person_id, relationship, authority_scope, request_kind,
    verification_status, verification_method, verified_by, verified_at, valid_to, legal_basis, created_by)
  values (v_link, p_request.patient_id, p_request.requester_person_id, p_request.relationship, p_request.scopes,
    p_request.kind, 'verified', p_method, auth.uid(), now(), p_valid_to,
    case when p_request.kind = 'legal_document' then left(p_request.legal_note, 100) end, p_request.requested_by);
  return v_link;
end;
$$;
revoke execute on function private.grant_requested_access(patient.access_request, text, timestamptz)
  from public, anon, authenticated;

-- The adult answers from their own account. Approving creates the link and records their consent to that caregiver.
-- Declining tells the requester nothing (their request simply stays "sent").
create or replace function api.answer_caregiver_request(p_request_id uuid, p_approve boolean, p_months integer default 12)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r patient.access_request%rowtype;
  v_link uuid;
  v_requester uuid;
begin
  select * into v_r from patient.access_request as r where r.id = p_request_id for update;
  if not found or v_r.kind <> 'adult_approval' or v_r.patient_id is null
     or not private.is_self_patient(v_r.patient_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_r.status <> 'pending' then
    if (v_r.status = 'approved') = p_approve then
      return; -- retry
    end if;
    raise exception 'ALREADY_DECIDED' using errcode = '22023';
  end if;
  if p_approve then
    if p_months is null or p_months not between 1 and 12 then
      raise exception 'DURATION_INVALID' using errcode = '22023';
    end if;
    -- Checked again: only a person known to be an adult approves access to their own record.
    if not private.known_adult(v_r.patient_id) then
      raise exception 'AGE_RULES_MISSING' using errcode = '22023';
    end if;
    v_link := private.grant_requested_access(v_r, 'adult_approval', now() + make_interval(months => p_months));
    insert into patient.consent (patient_id, grantor_kind, purpose, scope_categories, recipient_related_person_id,
      status, period_end, policy_text_version, recorded_by)
    values (v_r.patient_id, 'patient', 'caregiver_access', v_r.scopes, v_link, 'active',
      now() + make_interval(months => p_months),
      coalesce((private.registration_policy()).privacy_notice_version, 'none'), auth.uid());
  end if;
  update patient.access_request set status = case when p_approve then 'approved' else 'declined' end,
    link_id = v_link, decided_by = auth.uid(), decided_at = now()
  where id = p_request_id;
  perform private.log_event(case when p_approve then 'grant' else 'end' end, 'patient', 'access_request',
    p_request_id, v_r.patient_id, p_actor_role => 'patient');
  if p_approve then
    select pe.user_account_id into v_requester from identity.person as pe where pe.id = v_r.requester_person_id;
    perform private.notify(v_requester, 'caregiver_decided', 'patient.related_person', v_link, current_date);
  end if;
end;
$$;
revoke execute on function api.answer_caregiver_request(uuid, boolean, integer) from public, anon;
grant execute on function api.answer_caregiver_request(uuid, boolean, integer) to authenticated;

-- The adult ends an access they approved, at any time. Withdraws the consent (a new version) and revokes the link.
create or replace function api.end_caregiver_access(p_link_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rp patient.related_person%rowtype;
  v_requester uuid;
begin
  select * into v_rp from patient.related_person as rp where rp.id = p_link_id for update;
  if not found or v_rp.request_kind is distinct from 'adult_approval' or not private.is_self_patient(v_rp.patient_id) then
    raise exception 'not allowed' using errcode = '42501'; -- legal authority is ended by a records reviewer
  end if;
  if v_rp.verification_status = 'revoked' then
    return;
  end if;
  if v_rp.verification_status <> 'verified' then
    raise exception 'NOT_ACTIVE' using errcode = '22023';
  end if;
  insert into patient.consent (patient_id, grantor_kind, purpose, scope_categories, recipient_related_person_id,
    status, period_start, supersedes_id, policy_text_version, locale, recorded_by)
  select c.patient_id, 'patient', c.purpose, c.scope_categories, c.recipient_related_person_id, 'withdrawn', now(),
    c.id, c.policy_text_version, c.locale, auth.uid()
  from patient.consent as c
  where c.patient_id = v_rp.patient_id and c.purpose = 'caregiver_access' and c.recipient_related_person_id = p_link_id
    and c.status = 'active';
  update patient.consent set status = 'superseded'
  where patient_id = v_rp.patient_id and purpose = 'caregiver_access' and recipient_related_person_id = p_link_id
    and status = 'active';
  update patient.related_person set verification_status = 'revoked', revoked_at = now(), revoked_by = auth.uid(),
    revocation_reason = left(coalesce(nullif(trim(p_reason), ''), 'ended by the patient'), 500)
  where id = p_link_id;
  perform private.log_event('revoke', 'patient', 'related_person', p_link_id, v_rp.patient_id,
    p_reason => 'ended by the patient', p_actor_role => 'patient');
  select pe.user_account_id into v_requester from identity.person as pe where pe.id = v_rp.person_id;
  if v_requester is not null then
    perform private.notify(v_requester, 'caregiver_decided', 'patient.related_person', p_link_id, current_date);
  end if;
end;
$$;
revoke execute on function api.end_caregiver_access(uuid, text) from public, anon;
grant execute on function api.end_caregiver_access(uuid, text) to authenticated;

-- A records reviewer decides a parent or guardian link of a child, after seeing the original proof in person (no
-- evidence file can be stored yet: uploads are closed). Never a link the reviewer is part of.
create or replace function api.decide_caregiver_link(p_link_id uuid, p_approve boolean, p_method text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rp patient.related_person%rowtype;
  v_adult timestamptz;
  v_requester uuid;
begin
  if not private.is_records_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_rp from patient.related_person as rp where rp.id = p_link_id for update;
  if not found or v_rp.request_kind is distinct from 'guardian' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if private.reviewer_involved(v_rp.patient_id)
     or exists (select 1 from identity.person as pe where pe.id = v_rp.person_id and pe.user_account_id = auth.uid()) then
    raise exception 'REVIEWER_INVOLVED' using errcode = '42501';
  end if;
  if v_rp.verification_status <> 'pending' then
    if (v_rp.verification_status = 'verified') = p_approve then
      return;
    end if;
    raise exception 'ALREADY_DECIDED' using errcode = '22023';
  end if;
  if char_length(coalesce(trim(p_note), '')) not between 3 and 500 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  if p_approve then
    if p_method is distinct from 'document_seen_in_person' then
      raise exception 'METHOD_REQUIRED' using errcode = '22023';
    end if;
    v_adult := private.adult_from(v_rp.patient_id);
    if v_adult is null then
      raise exception 'AGE_RULES_MISSING' using errcode = '22023'; -- or an uncertain birth date
    end if;
    if v_adult <= now() then
      raise exception 'NOT_A_CHILD' using errcode = '22023';
    end if;
    update patient.related_person set verification_status = 'verified', verification_method = p_method,
      verified_by = auth.uid(), verified_at = now(), valid_to = v_adult, decision_note = trim(p_note)
    where id = p_link_id;
  else
    update patient.related_person set verification_status = 'rejected', verified_by = auth.uid(), verified_at = now(),
      decision_note = trim(p_note)
    where id = p_link_id;
  end if;
  perform private.log_event(case when p_approve then 'grant' else 'end' end, 'patient', 'related_person', p_link_id,
    v_rp.patient_id, p_reason => case when p_approve then 'caregiver verified' else 'caregiver rejected' end,
    p_actor_role => 'records_reviewer');
  select pe.user_account_id into v_requester from identity.person as pe where pe.id = v_rp.person_id;
  if v_requester is not null then
    perform private.notify(v_requester, 'caregiver_decided', 'patient.related_person', p_link_id, current_date);
  end if;
end;
$$;
revoke execute on function api.decide_caregiver_link(uuid, boolean, text, text) from public, anon;
grant execute on function api.decide_caregiver_link(uuid, boolean, text, text) to authenticated;

-- A records reviewer decides legal documents over an adult without an account, after seeing the original in person.
-- At most 12 months, or less when the documents end sooner.
create or replace function api.decide_access_request(p_request_id uuid, p_approve boolean, p_method text,
  p_note text, p_valid_until date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r patient.access_request%rowtype;
  v_valid_to timestamptz;
  v_link uuid;
begin
  if not private.is_records_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_r from patient.access_request as r where r.id = p_request_id for update;
  if not found or v_r.kind <> 'legal_document' or v_r.patient_id is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if private.reviewer_involved(v_r.patient_id) or v_r.requested_by = auth.uid() then
    raise exception 'REVIEWER_INVOLVED' using errcode = '42501';
  end if;
  if v_r.status <> 'pending' then
    if (v_r.status = 'approved') = p_approve then
      return;
    end if;
    raise exception 'ALREADY_DECIDED' using errcode = '22023';
  end if;
  if char_length(coalesce(trim(p_note), '')) not between 3 and 500 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  if p_approve then
    if p_method is distinct from 'document_seen_in_person' then
      raise exception 'METHOD_REQUIRED' using errcode = '22023';
    end if;
    if not private.known_adult(v_r.patient_id) then
      raise exception 'AGE_RULES_MISSING' using errcode = '22023';
    end if;
    if exists (select 1 from patient.patient as pa join identity.person as pe on pe.id = pa.person_id
               where pa.id = v_r.patient_id and pe.user_account_id is not null) then
      raise exception 'HAS_ACCOUNT' using errcode = '22023'; -- an adult with an account approves for themselves
    end if;
    v_valid_to := least(now() + interval '12 months', coalesce(p_valid_until::timestamptz, now() + interval '12 months'));
    if v_valid_to <= now() then
      raise exception 'DURATION_INVALID' using errcode = '22023';
    end if;
    v_link := private.grant_requested_access(v_r, p_method, v_valid_to);
  end if;
  update patient.access_request set status = case when p_approve then 'approved' else 'declined' end,
    link_id = v_link, decided_by = auth.uid(), decided_at = now(), decision_note = trim(p_note)
  where id = p_request_id;
  perform private.log_event(case when p_approve then 'grant' else 'end' end, 'patient', 'access_request', p_request_id,
    v_r.patient_id, p_reason => case when p_approve then 'legal authority verified' else 'legal authority refused' end,
    p_actor_role => 'records_reviewer');
  if p_approve then
    perform private.notify(v_r.requested_by, 'caregiver_decided', 'patient.related_person', v_link, current_date);
  end if;
end;
$$;
revoke execute on function api.decide_access_request(uuid, boolean, text, text, date) from public, anon;
grant execute on function api.decide_access_request(uuid, boolean, text, text, date) to authenticated;

-- A records reviewer ends a guardian or legal-document link early (proof withdrawn or found false). Audited.
create or replace function api.revoke_caregiver_link(p_link_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rp patient.related_person%rowtype;
  v_requester uuid;
begin
  if not private.is_records_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_rp from patient.related_person as rp where rp.id = p_link_id for update;
  if not found or v_rp.request_kind not in ('guardian', 'legal_document') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if private.reviewer_involved(v_rp.patient_id) then
    raise exception 'REVIEWER_INVOLVED' using errcode = '42501';
  end if;
  if v_rp.verification_status = 'revoked' then
    return;
  end if;
  if v_rp.verification_status <> 'verified' then
    raise exception 'NOT_ACTIVE' using errcode = '22023';
  end if;
  if char_length(coalesce(trim(p_reason), '')) not between 3 and 500 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  update patient.related_person set verification_status = 'revoked', revoked_at = now(), revoked_by = auth.uid(),
    revocation_reason = trim(p_reason)
  where id = p_link_id;
  perform private.log_event('revoke', 'patient', 'related_person', p_link_id, v_rp.patient_id,
    p_reason => 'ended by a records reviewer', p_actor_role => 'records_reviewer');
  select pe.user_account_id into v_requester from identity.person as pe where pe.id = v_rp.person_id;
  if v_requester is not null then
    perform private.notify(v_requester, 'caregiver_decided', 'patient.related_person', p_link_id, current_date);
  end if;
end;
$$;
revoke execute on function api.revoke_caregiver_link(uuid, text) from public, anon;
grant execute on function api.revoke_caregiver_link(uuid, text) to authenticated;

-- The caller's caregiver links and requests, both ways. A requester never learns whether a request to an adult
-- matched anyone: pending requests show only their date. Names appear for a child they registered or a record they
-- may now read.
create or replace function api.my_care_links()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_person uuid := identity.current_person_id();
begin
  if auth.uid() is null or v_person is null then
    return jsonb_build_object('as_caregiver', '[]'::jsonb, 'requests', '[]'::jsonb, 'about_me', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'as_caregiver', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rp.id, 'patient_id', case when private.is_caregiver_of(rp.patient_id, 'view_record') then rp.patient_id end,
        'kind', rp.request_kind, 'relationship', rp.relationship, 'status', rp.verification_status,
        'effective', rp.verification_status = 'verified' and (rp.valid_to is null or rp.valid_to > now())
          and private.caregiver_link_effective(rp.id),
        'can_consent', coalesce(private.consent_authority(rp.patient_id, rp.id) = 'caregiver', false),
        'valid_to', rp.valid_to, 'scopes', rp.authority_scope, 'requested_at', rp.created_at,
        'name', case when (rp.request_kind = 'guardian' and rp.created_by = auth.uid())
                       or private.is_caregiver_of(rp.patient_id, 'view_record')
                     then pe.given_names || ' ' || pe.family_name end) order by rp.created_at desc)
      from patient.related_person as rp
      join patient.patient as pa on pa.id = rp.patient_id
      join identity.person as pe on pe.id = pa.person_id
      where rp.person_id = v_person and pa.status = 'active'), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'requested_at', r.created_at) order by r.created_at desc)
      from patient.access_request as r
      where r.requester_person_id = v_person and (r.status = 'pending' or r.status = 'declined')), '[]'::jsonb),
    'about_me', coalesce((
      select jsonb_agg(x.item order by x.at desc) from (
        select jsonb_build_object(
          'id', r.id, 'type', 'request', 'kind', r.kind, 'relationship', r.relationship, 'scopes', r.scopes,
          'requested_at', r.created_at, 'caregiver', cg.given_names || ' ' || cg.family_name) as item, r.created_at as at
        from patient.access_request as r
        join patient.patient as pa on pa.id = r.patient_id
        join identity.person as cg on cg.id = r.requester_person_id
        where pa.person_id = v_person and pa.status = 'active' and r.status = 'pending' and r.kind = 'adult_approval'
        union all
        select jsonb_build_object(
          'id', rp.id, 'type', 'link', 'kind', rp.request_kind, 'relationship', rp.relationship,
          'scopes', rp.authority_scope, 'valid_to', rp.valid_to,
          'caregiver', cg.given_names || ' ' || cg.family_name), rp.created_at
        from patient.related_person as rp
        join patient.patient as pa on pa.id = rp.patient_id
        join identity.person as cg on cg.id = rp.person_id
        where pa.person_id = v_person and pa.status = 'active' and rp.verification_status = 'verified'
          and (rp.valid_to is null or rp.valid_to > now()) and private.caregiver_link_effective(rp.id)
      ) as x), '[]'::jsonb));
end;
$$;
revoke execute on function api.my_care_links() from public, anon;
grant execute on function api.my_care_links() to authenticated;

-- ── 8. Consent checks ───────────────────────────────────────────────────────────────────────────

create or replace function private.has_active_consent(p_patient_id uuid, p_purpose text,
  p_organization_id uuid default null, p_practitioner_role_id uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from patient.consent as c
    where c.patient_id = p_patient_id and c.purpose = p_purpose and c.status = 'active'
      and c.period_start <= now() and (c.period_end is null or c.period_end > now())
      and (c.recipient_organization_id is null or c.recipient_organization_id = p_organization_id)
      and (c.recipient_practitioner_role_id is null or c.recipient_practitioner_role_id = p_practitioner_role_id)
      and c.recipient_related_person_id is null
  );
$$;
-- Only definer functions call it: no client may ask about any patient's consents.
revoke execute on function private.has_active_consent(uuid, text, uuid, uuid) from public, anon, authenticated;

-- Caregivers: a verified link that is still effective (see private.caregiver_link_effective).
create or replace function private.is_caregiver_of(p_patient_id uuid, p_scope text default 'view_record')
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.caller_active() then
    return false;
  end if;
  return exists (
    select 1
    from patient.related_person as rp
    join identity.person as pe on pe.id = rp.person_id
    join patient.patient as pa on pa.id = rp.patient_id
    where rp.patient_id = p_patient_id
      and pa.status = 'active'
      and pe.user_account_id = auth.uid()
      and rp.verification_status = 'verified'
      and rp.valid_from <= now()
      and (rp.valid_to is null or rp.valid_to > now())
      and p_scope = any (rp.authority_scope)
      and private.caregiver_link_effective(rp.id)
  );
end;
$$;

-- Clinicians: as in 0018, plus the patient's active care consent for that organization. Without it only a
-- break-glass relationship opens the record (audited, 2 hours), so a missing consent never delays emergency care.
create or replace function private.has_care_relationship(p_patient_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not identity.aal2() then
    return false;
  end if;
  return exists (
    select 1
    from clinical.care_relationship as cr
    join patient.patient as pa on pa.id = cr.patient_id
    join provider.practitioner_role as r on r.id = cr.practitioner_role_id
    join provider.organization as o on o.id = r.organization_id
    join provider.practitioner as pr on pr.id = r.practitioner_id
    join identity.person as pe on pe.id = pr.person_id
    where cr.patient_id = p_patient_id
      and pa.status = 'active'
      and pe.user_account_id = auth.uid()
      and cr.status = 'active' and cr.valid_from <= now() and cr.valid_to > now()
      and r.status = 'active' and r.valid_from <= now() and (r.valid_to is null or r.valid_to > now())
      and o.status = 'active' and o.verification_status = 'verified'
      and private.can_practise(pr.id)
      and identity.has_role('clinician', r.organization_id)
      and (cr.basis = 'break_glass'
           or private.has_active_consent(cr.patient_id, 'platform_care', r.organization_id, cr.practitioner_role_id))
  );
end;
$$;

-- Consent authority (0014) also needs an effective caregiver link: a guardian link of a child who became an adult,
-- or an adult's approval that was withdrawn, no longer lets anyone consent for them.
create or replace function private.consent_authority(p_patient_id uuid, p_grantor_related_person_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.caller_active() then
    return null;
  end if;
  if p_grantor_related_person_id is not null then
    if exists (
      select 1
      from patient.related_person as rp
      join identity.person as pe on pe.id = rp.person_id
      join patient.patient as pa on pa.id = rp.patient_id
      where rp.id = p_grantor_related_person_id
        and rp.patient_id = p_patient_id
        and pa.status = 'active'
        and pe.user_account_id = auth.uid()
        and rp.verification_status = 'verified'
        and rp.valid_from <= now() and (rp.valid_to is null or rp.valid_to > now())
        and 'give_consent' = any (rp.authority_scope)
        and private.caregiver_link_effective(rp.id)
    ) then
      return 'caregiver';
    end if;
    return null;
  end if;
  if private.is_self_patient(p_patient_id) then
    return 'patient';
  end if;
  if private.is_assigned_chw(p_patient_id) then
    return 'chw';
  end if;
  return null;
end;
$$;
revoke execute on function private.consent_authority(uuid, uuid) from public, anon, authenticated;

-- Starting an encounter: as in 0018, plus the care consent unless the relationship is a break-glass one. Checked
-- last, so every earlier answer is unchanged.
create or replace function api.start_encounter(
  p_patient_id uuid,
  p_practitioner_role_id uuid,
  p_encounter_id uuid,
  p_client_created_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role provider.practitioner_role%rowtype;
  v_id uuid := p_encounter_id;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not identity.aal2() then
    raise exception 'MFA_REQUIRED' using errcode = '42501';
  end if;
  if not private.owns_practitioner_role(p_practitioner_role_id) then
    raise exception 'not your practitioner role' using errcode = '42501';
  end if;
  if p_encounter_id is null then
    raise exception 'a client-generated encounter id is required (OFF-004)' using errcode = '22023';
  end if;
  if exists (
    select 1 from clinical.encounter as e
    where e.id = v_id and e.patient_id = p_patient_id and e.created_by = auth.uid()
      and e.practitioner_role_id = p_practitioner_role_id
  ) then
    return v_id;
  end if;
  perform 1 from provider.practitioner as pr
  join provider.practitioner_role as pl on pl.practitioner_id = pr.id
  where pl.id = p_practitioner_role_id
  for share of pr;
  select * into v_role from provider.practitioner_role as r where r.id = p_practitioner_role_id;
  if v_role.status <> 'active' or v_role.valid_from > now()
     or (v_role.valid_to is not null and v_role.valid_to <= now()) then
    raise exception 'PRACTITIONER_ROLE_INACTIVE' using errcode = '42501';
  end if;
  if not private.can_practise(v_role.practitioner_id) then
    raise exception 'PRACTITIONER_NOT_ACTIVE' using errcode = '42501';
  end if;
  if not private.org_listed(v_role.organization_id)
     or not identity.has_role('clinician', v_role.organization_id) then
    raise exception 'PRACTITIONER_ROLE_INACTIVE' using errcode = '42501';
  end if;
  if not exists (
    select 1 from clinical.care_relationship as cr
    join patient.patient as p on p.id = cr.patient_id
    where cr.patient_id = p_patient_id and cr.practitioner_role_id = p_practitioner_role_id
      and p.status = 'active'
      and cr.status = 'active' and cr.valid_from <= now() and cr.valid_to > now()
  ) then
    raise exception 'NO_CARE_RELATIONSHIP' using errcode = '42501';
  end if;
  if not exists (
    select 1 from clinical.care_relationship as cr
    where cr.patient_id = p_patient_id and cr.practitioner_role_id = p_practitioner_role_id
      and cr.status = 'active' and cr.valid_from <= now() and cr.valid_to > now()
      and (cr.basis = 'break_glass'
           or private.has_active_consent(p_patient_id, 'platform_care', v_role.organization_id, p_practitioner_role_id))
  ) then
    raise exception 'NO_CONSENT' using errcode = '42501';
  end if;

  insert into clinical.encounter (id, patient_id, practitioner_role_id, organization_id, client_created_at)
  values (v_id, p_patient_id, p_practitioner_role_id, v_role.organization_id, p_client_created_at)
  on conflict (id) do nothing;
  if not found then
    if exists (
      select 1 from clinical.encounter as e
      where e.id = v_id and e.patient_id = p_patient_id and e.created_by = auth.uid()
        and e.practitioner_role_id = p_practitioner_role_id
    ) then
      return v_id;
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  perform private.log_event('create', 'clinical', 'encounter', v_id, p_patient_id => p_patient_id,
    p_actor_role => 'clinician');
  return v_id;
end;
$$;
revoke execute on function api.start_encounter(uuid, uuid, uuid, timestamptz) from public, anon;
grant execute on function api.start_encounter(uuid, uuid, uuid, timestamptz) to authenticated;

-- ── 9. Identity corrections ─────────────────────────────────────────────────────────────────────
-- Names, birth date and sex change only after a records reviewer checks the request (0014 audits the change).

create table if not exists patient.identity_correction (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patient.patient (id),
  requested_by uuid not null references identity.user_account (id),
  family_name text check (char_length(family_name) between 1 and 100),
  given_names text check (char_length(given_names) between 1 and 150),
  birth_date date check (birth_date > date '1900-01-01'),
  birth_date_precision text check (birth_date_precision in ('exact', 'year_month', 'year', 'estimated', 'unknown')),
  sex text check (sex in ('female', 'male', 'other', 'unknown')),
  reason text not null check (char_length(reason) between 3 and 500),
  status text not null default 'pending' check (status in ('pending', 'applied', 'rejected')),
  decided_by uuid references identity.user_account (id),
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint identity_correction_something check (
    coalesce(family_name, given_names, birth_date::text, birth_date_precision, sex) is not null),
  constraint identity_correction_decided check ((status = 'pending') = (decided_at is null))
);
create unique index if not exists identity_correction_one_pending
  on patient.identity_correction (patient_id) where status = 'pending';
select private.add_row_triggers('patient.identity_correction', array['status', 'decided_by', 'decided_at',
  'decision_note']);

create or replace function private.may_manage_profile(p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_self_patient(p_patient_id) or private.is_caregiver_of(p_patient_id, 'manage_profile');
$$;
revoke execute on function private.may_manage_profile(uuid) from public, anon;
grant execute on function private.may_manage_profile(uuid) to authenticated, service_role;

create or replace function api.request_identity_correction(
  p_request_id uuid, p_patient_id uuid, p_family_name text, p_given_names text, p_birth_date date,
  p_birth_date_precision text, p_sex text, p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.may_manage_profile(p_patient_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if exists (select 1 from patient.identity_correction as c where c.id = p_request_id) then
    if exists (select 1 from patient.identity_correction as c where c.id = p_request_id
               and c.patient_id = p_patient_id and c.requested_by = auth.uid()) then
      return p_request_id;
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if char_length(coalesce(trim(p_reason), '')) not between 3 and 500 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  if exists (select 1 from patient.identity_correction as c where c.patient_id = p_patient_id
             and c.status = 'pending') then
    raise exception 'CORRECTION_PENDING' using errcode = '22023';
  end if;
  if p_birth_date is not null and (p_birth_date > current_date) then
    raise exception 'BIRTH_DATE_INVALID' using errcode = '22023';
  end if;
  if nullif(trim(p_family_name), '') is null and nullif(trim(p_given_names), '') is null and p_birth_date is null
     and nullif(p_sex, '') is null then
    raise exception 'NOTHING_TO_CHANGE' using errcode = '22023';
  end if;
  if nullif(p_sex, '') is not null and p_sex not in ('female', 'male', 'other', 'unknown') then
    raise exception 'SEX_INVALID' using errcode = '22023';
  end if;
  insert into patient.identity_correction (id, patient_id, requested_by, family_name, given_names, birth_date,
    birth_date_precision, sex, reason)
  values (p_request_id, p_patient_id, auth.uid(), nullif(trim(p_family_name), ''), nullif(trim(p_given_names), ''),
    p_birth_date, case when p_birth_date is not null then coalesce(p_birth_date_precision, 'exact') end,
    nullif(p_sex, ''), trim(p_reason));
  perform private.log_event('create', 'patient', 'identity_correction', p_request_id, p_patient_id,
    p_actor_role => case when private.is_self_patient(p_patient_id) then 'patient' else 'caregiver' end);
  return p_request_id;
end;
$$;
revoke execute on function api.request_identity_correction(uuid, uuid, text, text, date, text, text, text)
  from public, anon;
grant execute on function api.request_identity_correction(uuid, uuid, text, text, date, text, text, text)
  to authenticated;

create or replace function api.decide_identity_correction(p_request_id uuid, p_apply boolean, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c patient.identity_correction%rowtype;
begin
  if not private.is_records_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_c from patient.identity_correction as c where c.id = p_request_id for update;
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if private.reviewer_involved(v_c.patient_id) or v_c.requested_by = auth.uid() then
    raise exception 'REVIEWER_INVOLVED' using errcode = '42501';
  end if;
  if v_c.status <> 'pending' then
    if (v_c.status = 'applied') = p_apply then
      return;
    end if;
    raise exception 'ALREADY_DECIDED' using errcode = '22023';
  end if;
  if char_length(coalesce(trim(p_note), '')) not between 3 and 500 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  if p_apply then
    update identity.person as pe set
      family_name = coalesce(v_c.family_name, pe.family_name),
      given_names = coalesce(v_c.given_names, pe.given_names),
      birth_date = coalesce(v_c.birth_date, pe.birth_date),
      birth_date_precision = coalesce(v_c.birth_date_precision, pe.birth_date_precision),
      sex = coalesce(v_c.sex, pe.sex)
    from patient.patient as pa
    where pa.id = v_c.patient_id and pe.id = pa.person_id;
  end if;
  update patient.identity_correction set status = case when p_apply then 'applied' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = trim(p_note)
  where id = p_request_id;
  perform private.log_event('amend', 'patient', 'identity_correction', p_request_id, v_c.patient_id,
    p_reason => case when p_apply then 'correction applied' else 'correction rejected' end,
    p_actor_role => 'records_reviewer');
  perform private.notify(v_c.requested_by, 'identity_correction_decided', 'patient.identity_correction',
    p_request_id, current_date);
end;
$$;
revoke execute on function api.decide_identity_correction(uuid, boolean, text) from public, anon;
grant execute on function api.decide_identity_correction(uuid, boolean, text) to authenticated;

-- Contact details are changed directly by the patient (or a caregiver allowed to manage the profile), and audited.
create or replace function api.update_contact_details(
  p_patient_id uuid, p_phone text, p_preferred_language text, p_village text, p_district text, p_region text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.may_manage_profile(p_patient_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_phone is not null and p_phone !~ '^\+237[26][0-9]{8}$' then
    raise exception 'PHONE_INVALID' using errcode = '22023';
  end if;
  if p_preferred_language is not null and p_preferred_language not in ('fr', 'en') then
    raise exception 'LANGUAGE_INVALID' using errcode = '22023';
  end if;
  update identity.person as pe set
    phone = p_phone,
    preferred_language = p_preferred_language,
    village_or_quarter = left(nullif(trim(p_village), ''), 150),
    district = left(nullif(trim(p_district), ''), 100),
    region = left(nullif(trim(p_region), ''), 100)
  from patient.patient as pa
  where pa.id = p_patient_id and pe.id = pa.person_id;
  perform private.log_event('amend', 'identity', 'person', null, p_patient_id, p_reason => 'contact details',
    p_actor_role => case when private.is_self_patient(p_patient_id) then 'patient' else 'caregiver' end);
end;
$$;
revoke execute on function api.update_contact_details(uuid, text, text, text, text, text) from public, anon;
grant execute on function api.update_contact_details(uuid, text, text, text, text, text) to authenticated;

-- ── 10. Emergency contacts ──────────────────────────────────────────────────────────────────────
-- Someone to call. Never a caregiver: an emergency contact gets no access to the record.

create table if not exists patient.emergency_contact (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patient.patient (id),
  name text not null check (char_length(name) between 1 and 150),
  phone text not null check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  relationship text check (char_length(relationship) <= 50),
  status text not null default 'active' check (status in ('active', 'ended')),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint emergency_contact_ended check ((status = 'ended') = (ended_at is not null))
);
create index if not exists emergency_contact_patient_idx on patient.emergency_contact (patient_id);
select private.add_row_triggers('patient.emergency_contact', array['status', 'ended_at']);

create or replace function api.add_emergency_contact(p_contact_id uuid, p_patient_id uuid, p_name text, p_phone text,
  p_relationship text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.may_manage_profile(p_patient_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if exists (select 1 from patient.emergency_contact as c where c.id = p_contact_id) then
    if exists (select 1 from patient.emergency_contact as c where c.id = p_contact_id and c.patient_id = p_patient_id
               and c.created_by = auth.uid()) then
      return p_contact_id;
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if char_length(coalesce(trim(p_name), '')) not between 1 and 150 then
    raise exception 'NAME_REQUIRED' using errcode = '22023';
  end if;
  if p_phone is null or p_phone !~ '^\+237[26][0-9]{8}$' then
    raise exception 'PHONE_INVALID' using errcode = '22023';
  end if;
  if (select count(*) from patient.emergency_contact as c where c.patient_id = p_patient_id
      and c.status = 'active') >= 5 then
    raise exception 'TOO_MANY_CONTACTS' using errcode = '22023';
  end if;
  insert into patient.emergency_contact (id, patient_id, name, phone, relationship)
  values (p_contact_id, p_patient_id, trim(p_name), p_phone, left(nullif(trim(p_relationship), ''), 50));
  perform private.log_event('create', 'patient', 'emergency_contact', p_contact_id, p_patient_id);
  return p_contact_id;
end;
$$;
revoke execute on function api.add_emergency_contact(uuid, uuid, text, text, text) from public, anon;
grant execute on function api.add_emergency_contact(uuid, uuid, text, text, text) to authenticated;

create or replace function api.end_emergency_contact(p_contact_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patient uuid;
begin
  select c.patient_id into v_patient from patient.emergency_contact as c where c.id = p_contact_id;
  if v_patient is null or not private.may_manage_profile(v_patient) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update patient.emergency_contact set status = 'ended', ended_at = now()
  where id = p_contact_id and status = 'active';
  perform private.log_event('end', 'patient', 'emergency_contact', p_contact_id, v_patient);
end;
$$;
revoke execute on function api.end_emergency_contact(uuid) from public, anon;
grant execute on function api.end_emergency_contact(uuid) to authenticated;

-- ── 11. Review queue ────────────────────────────────────────────────────────────────────────────
-- Only what each case needs: names, birth year or date, village, the request and its note. Never clinical data,
-- never cases the reviewer is part of. Every opening of the queue is audited.

create or replace function api.records_review_queue()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not private.is_records_reviewer() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform private.log_event('read', 'patient', 'records_review_queue', null, p_actor_role => 'records_reviewer');
  select jsonb_build_object(
    'links', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rp.id, 'kind', rp.request_kind, 'relationship', rp.relationship, 'scopes', rp.authority_scope,
        'note', rp.legal_basis, 'requested_at', rp.created_at,
        'caregiver', cg.family_name || ' ' || cg.given_names,
        'patient', pe.family_name || ' ' || pe.given_names, 'patient_jorapha_id', pa.jorapha_id,
        'birth_date', pe.birth_date, 'birth_date_precision', pe.birth_date_precision) order by rp.created_at)
      from patient.related_person as rp
      join patient.patient as pa on pa.id = rp.patient_id
      join identity.person as pe on pe.id = pa.person_id
      join identity.person as cg on cg.id = rp.person_id
      where rp.verification_status = 'pending' and rp.request_kind in ('guardian', 'legal_document')
        and pa.status = 'active' and not private.reviewer_involved(rp.patient_id)
        and cg.user_account_id is distinct from auth.uid()), '[]'::jsonb),
    'legal', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'relationship', r.relationship, 'scopes', r.scopes, 'note', r.legal_note,
        'requested_at', r.created_at, 'caregiver', cg.family_name || ' ' || cg.given_names,
        'patient', pe.family_name || ' ' || pe.given_names, 'patient_jorapha_id', pa.jorapha_id,
        'birth_date', pe.birth_date, 'birth_date_precision', pe.birth_date_precision) order by r.created_at)
      from patient.access_request as r
      join patient.patient as pa on pa.id = r.patient_id
      join identity.person as pe on pe.id = pa.person_id
      join identity.person as cg on cg.id = r.requester_person_id
      where r.status = 'pending' and r.kind = 'legal_document' and pa.status = 'active'
        and not private.reviewer_involved(r.patient_id) and r.requested_by <> auth.uid()), '[]'::jsonb),
    'active_links', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rp.id, 'kind', rp.request_kind, 'relationship', rp.relationship, 'valid_to', rp.valid_to,
        'caregiver', cg.family_name || ' ' || cg.given_names,
        'patient', pe.family_name || ' ' || pe.given_names, 'patient_jorapha_id', pa.jorapha_id) order by rp.valid_to)
      from patient.related_person as rp
      join patient.patient as pa on pa.id = rp.patient_id
      join identity.person as pe on pe.id = pa.person_id
      join identity.person as cg on cg.id = rp.person_id
      where rp.verification_status = 'verified' and rp.request_kind in ('guardian', 'legal_document')
        and (rp.valid_to is null or rp.valid_to > now()) and pa.status = 'active'
        and not private.reviewer_involved(rp.patient_id)), '[]'::jsonb),
    'corrections', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'patient', pe.family_name || ' ' || pe.given_names, 'patient_jorapha_id', pa.jorapha_id,
        'current', jsonb_build_object('family_name', pe.family_name, 'given_names', pe.given_names,
          'birth_date', pe.birth_date, 'birth_date_precision', pe.birth_date_precision, 'sex', pe.sex),
        'requested', jsonb_strip_nulls(jsonb_build_object('family_name', c.family_name, 'given_names', c.given_names,
          'birth_date', c.birth_date, 'birth_date_precision', c.birth_date_precision, 'sex', c.sex)),
        'reason', c.reason, 'requested_at', c.created_at) order by c.created_at)
      from patient.identity_correction as c
      join patient.patient as pa on pa.id = c.patient_id
      join identity.person as pe on pe.id = pa.person_id
      where c.status = 'pending' and not private.reviewer_involved(c.patient_id)
        and c.requested_by <> auth.uid()), '[]'::jsonb),
    'duplicates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'score', d.score, 'reasons', d.reasons, 'flagged_at', d.created_at,
        'records', jsonb_build_array(
          jsonb_build_object('patient_id', a.id, 'jorapha_id', a.jorapha_id,
            'name', ap.family_name || ' ' || ap.given_names, 'birth_date', ap.birth_date,
            'birth_date_precision', ap.birth_date_precision, 'sex', ap.sex, 'phone_known', ap.phone is not null,
            'village', ap.village_or_quarter, 'channel', a.registration_channel,
            'has_account', ap.user_account_id is not null),
          jsonb_build_object('patient_id', b.id, 'jorapha_id', b.jorapha_id,
            'name', bp.family_name || ' ' || bp.given_names, 'birth_date', bp.birth_date,
            'birth_date_precision', bp.birth_date_precision, 'sex', bp.sex, 'phone_known', bp.phone is not null,
            'village', bp.village_or_quarter, 'channel', b.registration_channel,
            'has_account', bp.user_account_id is not null))) order by d.score desc, d.created_at)
      from patient.duplicate_candidate as d
      join patient.patient as a on a.id = d.patient_id
      join identity.person as ap on ap.id = a.person_id
      join patient.patient as b on b.id = d.candidate_patient_id
      join identity.person as bp on bp.id = b.person_id
      where d.status = 'open' and a.status = 'active' and b.status = 'active'
        and not private.reviewer_involved(a.id) and not private.reviewer_involved(b.id)), '[]'::jsonb),
    'merges', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'reason', m.reason, 'proposed_at', m.created_at, 'mine', m.proposed_by = auth.uid(),
        'source', jsonb_build_object('patient_id', s.id, 'jorapha_id', s.jorapha_id,
          'name', sp.family_name || ' ' || sp.given_names, 'birth_date', sp.birth_date,
          'birth_date_precision', sp.birth_date_precision, 'sex', sp.sex, 'village', sp.village_or_quarter,
          'channel', s.registration_channel, 'has_account', sp.user_account_id is not null),
        'target', jsonb_build_object('patient_id', t.id, 'jorapha_id', t.jorapha_id,
          'name', tp.family_name || ' ' || tp.given_names, 'birth_date', tp.birth_date,
          'birth_date_precision', tp.birth_date_precision, 'sex', tp.sex, 'village', tp.village_or_quarter,
          'channel', t.registration_channel, 'has_account', tp.user_account_id is not null)) order by m.created_at)
      from patient.merge_request as m
      join patient.patient as s on s.id = m.source_patient_id
      join identity.person as sp on sp.id = s.person_id
      join patient.patient as t on t.id = m.target_patient_id
      join identity.person as tp on tp.id = t.person_id
      where m.status = 'proposed'
        and not private.reviewer_involved(s.id) and not private.reviewer_involved(t.id)), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke execute on function api.records_review_queue() from public, anon;
grant execute on function api.records_review_queue() to authenticated;

-- ── 12. Notifications and privileges ────────────────────────────────────────────────────────────

alter table notification.outbox drop constraint if exists outbox_template_code_check;
alter table notification.outbox add constraint outbox_template_code_check check (template_code in (
  'credential_expiring', 'credential_expired', 'verification_decision', 'practitioner_activated',
  'affiliation_requested', 'affiliation_decided', 'affiliation_withdrawn', 'role_ended', 'practitioner_suspended',
  'staff_activated', 'document_quarantined', 'directory_held', 'directory_dropped', 'directory_removal',
  'directory_restored', 'caregiver_requested', 'caregiver_decided', 'identity_correction_decided'));
alter table notification.outbox drop constraint if exists outbox_entity_table_check;
alter table notification.outbox add constraint outbox_entity_table_check check (entity_table in (
  'provider.credential', 'provider.practitioner', 'provider.verification_review', 'provider.affiliation',
  'provider.practitioner_role', 'provider.directory_state', 'provider.directory_removal',
  'patient.related_person', 'patient.identity_correction', 'patient.access_request'));

alter table patient.duplicate_candidate enable row level security;
alter table patient.duplicate_candidate force row level security;
alter table patient.merge_request enable row level security;
alter table patient.merge_request force row level security;
alter table patient.identity_correction enable row level security;
alter table patient.identity_correction force row level security;
alter table patient.emergency_contact enable row level security;
alter table patient.emergency_contact force row level security;

-- Candidates and merges are read only through api.records_review_queue (no client grant). Corrections: the
-- requester and the patient see their own; emergency contacts: those who manage the profile and treating clinicians.
revoke all on patient.duplicate_candidate, patient.merge_request, patient.identity_correction,
  patient.emergency_contact from public, anon, authenticated;
grant select on patient.identity_correction, patient.emergency_contact to authenticated;
grant select, insert, update on patient.duplicate_candidate, patient.merge_request, patient.identity_correction,
  patient.emergency_contact to service_role;

drop policy if exists identity_correction_select on patient.identity_correction;
create policy identity_correction_select on patient.identity_correction
  for select to authenticated
  using (requested_by = (select auth.uid()) or private.is_self_patient(patient_id));

drop policy if exists emergency_contact_select on patient.emergency_contact;
create policy emergency_contact_select on patient.emergency_contact
  for select to authenticated
  using (private.may_manage_profile(patient_id) or private.has_care_relationship(patient_id));
