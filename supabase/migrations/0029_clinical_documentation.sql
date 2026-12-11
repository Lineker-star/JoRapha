-- Step 3.3 — Encounter documentation and the longitudinal record (PRD-ID-005, RULE-04).
--
-- * content.code_system: governed code sets (a starter ICD-10 subset, a local essential-medicines list, allergens,
--   observations, vaccines, document types). Every row is marked as a DRAFT for clinical governance: nothing here is
--   approved for real care (docs/governance/decisions-needed.md).
-- * clinical.identity_check: the clinician confirms who the patient is before anything is recorded in an encounter.
-- * Six FHIR-aligned entry tables (observation, condition, allergy_intolerance, medication_statement, immunization,
--   document_reference). All are append-only: a correction is a NEW row plus a clinical.amendment row (author, reason,
--   link); "entered in error" is an amendment without a replacement. The current record is every row that no
--   amendment targets.
-- * clinical.note: draft -> signed. A signed note never changes (trigger, even for the table owner); an amendment is a
--   new signed note linked to it.
-- * api.patient_chart: one audited read for the clinician chart and the patient's own view.
-- Writes come from clinicians only (CHW and patient-reported entries arrive with Phase 4), with a client-generated id
-- that makes every write idempotent (OFF-004).

-- ── Governed code sets ─────────────────────────────────────────────────────────────────────────────
grant usage on schema content to authenticated, service_role;

create table if not exists content.code_system (
  id uuid primary key default gen_random_uuid(),
  system text not null check (system in (
    'icd10', 'jorapha-eml', 'jorapha-allergen', 'jorapha-obs', 'jorapha-vaccine', 'jorapha-doc')),
  code text not null check (char_length(code) between 1 and 40),
  display_fr text not null check (char_length(display_fr) between 1 and 200),
  display_en text not null check (char_length(display_en) between 1 and 200),
  -- Observations only: what kind of value they take, and its unit.
  value_type text check (value_type in ('quantity', 'result')),
  unit text check (char_length(unit) <= 20),
  min_value numeric,
  max_value numeric,
  status text not null default 'active' check (status in ('active', 'retired')),
  governance_ref text not null check (char_length(governance_ref) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint code_system_unique unique (system, code),
  constraint code_system_obs check ((system = 'jorapha-obs') = (value_type is not null))
);
comment on table content.code_system is
  'Governed code sets. Rows marked DRAFT are a starter list for the synthetic pilot, not approved for real care.';
select private.add_row_triggers('content.code_system', array['status', 'display_fr', 'display_en', 'governance_ref']);
alter table content.code_system enable row level security;
alter table content.code_system force row level security;
revoke all on content.code_system from public, anon, authenticated;
-- Reference data, no personal data: every signed-in user may read it.
grant select on content.code_system to authenticated, service_role;
drop policy if exists code_system_select on content.code_system;
create policy code_system_select on content.code_system for select to authenticated using (true);

insert into content.code_system (system, code, display_fr, display_en, value_type, unit, min_value, max_value,
  governance_ref)
select s, c, fr, en, vt, u, mn, mx, 'DRAFT starter list (0029) - needs clinical governance approval'
from (values
  -- ICD-10 (WHO) starter subset for common pilot conditions.
  ('icd10', 'A09', 'Diarrhée et gastro-entérite d''origine infectieuse présumée', 'Diarrhoea and gastroenteritis of presumed infectious origin', null, null, null::numeric, null::numeric),
  ('icd10', 'B50.9', 'Paludisme à Plasmodium falciparum, sans précision', 'Plasmodium falciparum malaria, unspecified', null, null, null, null),
  ('icd10', 'B54', 'Paludisme, sans précision', 'Unspecified malaria', null, null, null, null),
  ('icd10', 'A01.0', 'Fièvre typhoïde', 'Typhoid fever', null, null, null, null),
  ('icd10', 'A06.9', 'Amibiase, sans précision', 'Amoebiasis, unspecified', null, null, null, null),
  ('icd10', 'A15.0', 'Tuberculose pulmonaire confirmée', 'Tuberculosis of lung, confirmed', null, null, null, null),
  ('icd10', 'A90', 'Dengue', 'Dengue fever', null, null, null, null),
  ('icd10', 'B20', 'Maladie due au VIH', 'HIV disease', null, null, null, null),
  ('icd10', 'B65.9', 'Schistosomiase, sans précision', 'Schistosomiasis, unspecified', null, null, null, null),
  ('icd10', 'B77.9', 'Ascaridiase, sans précision', 'Ascariasis, unspecified', null, null, null, null),
  ('icd10', 'D64.9', 'Anémie, sans précision', 'Anaemia, unspecified', null, null, null, null),
  ('icd10', 'E10.9', 'Diabète de type 1 sans complication', 'Type 1 diabetes mellitus without complications', null, null, null, null),
  ('icd10', 'E11.9', 'Diabète de type 2 sans complication', 'Type 2 diabetes mellitus without complications', null, null, null, null),
  ('icd10', 'E43', 'Malnutrition protéino-énergétique grave', 'Severe protein-energy malnutrition', null, null, null, null),
  ('icd10', 'E44.0', 'Malnutrition protéino-énergétique modérée', 'Moderate protein-energy malnutrition', null, null, null, null),
  ('icd10', 'F32.9', 'Épisode dépressif, sans précision', 'Depressive episode, unspecified', null, null, null, null),
  ('icd10', 'G40.9', 'Épilepsie, sans précision', 'Epilepsy, unspecified', null, null, null, null),
  ('icd10', 'H10.9', 'Conjonctivite, sans précision', 'Conjunctivitis, unspecified', null, null, null, null),
  ('icd10', 'I10', 'Hypertension essentielle', 'Essential hypertension', null, null, null, null),
  ('icd10', 'J06.9', 'Infection aiguë des voies respiratoires supérieures', 'Acute upper respiratory infection', null, null, null, null),
  ('icd10', 'J18.9', 'Pneumopathie, sans précision', 'Pneumonia, unspecified', null, null, null, null),
  ('icd10', 'J45.9', 'Asthme, sans précision', 'Asthma, unspecified', null, null, null, null),
  ('icd10', 'K29.7', 'Gastrite, sans précision', 'Gastritis, unspecified', null, null, null, null),
  ('icd10', 'L30.9', 'Dermite, sans précision', 'Dermatitis, unspecified', null, null, null, null),
  ('icd10', 'N39.0', 'Infection des voies urinaires', 'Urinary tract infection', null, null, null, null),
  ('icd10', 'O14.9', 'Prééclampsie, sans précision', 'Pre-eclampsia, unspecified', null, null, null, null),
  ('icd10', 'R50.9', 'Fièvre, sans précision', 'Fever, unspecified', null, null, null, null),
  ('icd10', 'R51', 'Céphalée', 'Headache', null, null, null, null),
  ('icd10', 'T14.9', 'Lésion traumatique, sans précision', 'Injury, unspecified', null, null, null, null),
  ('icd10', 'Z34.9', 'Surveillance d''une grossesse normale', 'Supervision of normal pregnancy', null, null, null, null),
  -- Local essential-medicines list (modelled on the WHO EML; strengths as dispensed).
  ('jorapha-eml', 'paracetamol-500-tab', 'Paracétamol 500 mg, comprimé', 'Paracetamol 500 mg tablet', null, null, null, null),
  ('jorapha-eml', 'ibuprofen-400-tab', 'Ibuprofène 400 mg, comprimé', 'Ibuprofen 400 mg tablet', null, null, null, null),
  ('jorapha-eml', 'amoxicillin-500-cap', 'Amoxicilline 500 mg, gélule', 'Amoxicillin 500 mg capsule', null, null, null, null),
  ('jorapha-eml', 'amoxicillin-250-susp', 'Amoxicilline 250 mg/5 ml, suspension', 'Amoxicillin 250 mg/5 ml suspension', null, null, null, null),
  ('jorapha-eml', 'cotrimoxazole-480-tab', 'Cotrimoxazole 400/80 mg, comprimé', 'Co-trimoxazole 400/80 mg tablet', null, null, null, null),
  ('jorapha-eml', 'metronidazole-250-tab', 'Métronidazole 250 mg, comprimé', 'Metronidazole 250 mg tablet', null, null, null, null),
  ('jorapha-eml', 'ciprofloxacin-500-tab', 'Ciprofloxacine 500 mg, comprimé', 'Ciprofloxacin 500 mg tablet', null, null, null, null),
  ('jorapha-eml', 'doxycycline-100-tab', 'Doxycycline 100 mg, comprimé', 'Doxycycline 100 mg tablet', null, null, null, null),
  ('jorapha-eml', 'ceftriaxone-1g-inj', 'Ceftriaxone 1 g, injection', 'Ceftriaxone 1 g injection', null, null, null, null),
  ('jorapha-eml', 'artemether-lumefantrine-20-120-tab', 'Artéméther/luméfantrine 20/120 mg, comprimé', 'Artemether/lumefantrine 20/120 mg tablet', null, null, null, null),
  ('jorapha-eml', 'artesunate-60-inj', 'Artésunate 60 mg, injection', 'Artesunate 60 mg injection', null, null, null, null),
  ('jorapha-eml', 'ors-sachet', 'Sels de réhydratation orale, sachet', 'Oral rehydration salts sachet', null, null, null, null),
  ('jorapha-eml', 'zinc-20-tab', 'Zinc 20 mg, comprimé dispersible', 'Zinc 20 mg dispersible tablet', null, null, null, null),
  ('jorapha-eml', 'ferrous-folic-tab', 'Fer + acide folique, comprimé', 'Ferrous salt + folic acid tablet', null, null, null, null),
  ('jorapha-eml', 'mebendazole-500-tab', 'Mébendazole 500 mg, comprimé', 'Mebendazole 500 mg tablet', null, null, null, null),
  ('jorapha-eml', 'metformin-500-tab', 'Metformine 500 mg, comprimé', 'Metformin 500 mg tablet', null, null, null, null),
  ('jorapha-eml', 'amlodipine-5-tab', 'Amlodipine 5 mg, comprimé', 'Amlodipine 5 mg tablet', null, null, null, null),
  ('jorapha-eml', 'hydrochlorothiazide-25-tab', 'Hydrochlorothiazide 25 mg, comprimé', 'Hydrochlorothiazide 25 mg tablet', null, null, null, null),
  ('jorapha-eml', 'salbutamol-100-inh', 'Salbutamol 100 µg/dose, inhalateur', 'Salbutamol 100 micrograms/dose inhaler', null, null, null, null),
  ('jorapha-eml', 'omeprazole-20-cap', 'Oméprazole 20 mg, gélule', 'Omeprazole 20 mg capsule', null, null, null, null),
  ('jorapha-eml', 'oxytocin-10iu-inj', 'Ocytocine 10 UI, injection', 'Oxytocin 10 IU injection', null, null, null, null),
  ('jorapha-eml', 'magnesium-sulfate-inj', 'Sulfate de magnésium 50 %, injection', 'Magnesium sulfate 50% injection', null, null, null, null),
  ('jorapha-eml', 'vitamin-a-200000-cap', 'Vitamine A 200 000 UI, capsule', 'Vitamin A 200,000 IU capsule', null, null, null, null),
  -- Allergens (substance classes and common foods).
  ('jorapha-allergen', 'penicillins', 'Pénicillines', 'Penicillins', null, null, null, null),
  ('jorapha-allergen', 'cephalosporins', 'Céphalosporines', 'Cephalosporins', null, null, null, null),
  ('jorapha-allergen', 'sulfonamides', 'Sulfamides (dont cotrimoxazole)', 'Sulfonamides (including co-trimoxazole)', null, null, null, null),
  ('jorapha-allergen', 'nsaids', 'Anti-inflammatoires non stéroïdiens', 'NSAIDs', null, null, null, null),
  ('jorapha-allergen', 'aspirin', 'Aspirine', 'Aspirin', null, null, null, null),
  ('jorapha-allergen', 'quinine', 'Quinine', 'Quinine', null, null, null, null),
  ('jorapha-allergen', 'artemisinins', 'Dérivés de l''artémisinine', 'Artemisinin derivatives', null, null, null, null),
  ('jorapha-allergen', 'iodine-contrast', 'Produits de contraste iodés', 'Iodinated contrast media', null, null, null, null),
  ('jorapha-allergen', 'latex', 'Latex', 'Latex', null, null, null, null),
  ('jorapha-allergen', 'peanut', 'Arachide', 'Peanut', null, null, null, null),
  ('jorapha-allergen', 'egg', 'Œuf', 'Egg', null, null, null, null),
  ('jorapha-allergen', 'shellfish', 'Fruits de mer', 'Shellfish', null, null, null, null),
  ('jorapha-allergen', 'insect-sting', 'Piqûre d''insecte', 'Insect sting', null, null, null, null),
  ('jorapha-allergen', 'other-drug', 'Autre médicament (préciser)', 'Other medicine (specify)', null, null, null, null),
  ('jorapha-allergen', 'other', 'Autre (préciser)', 'Other (specify)', null, null, null, null),
  -- Observations: vital signs and point-of-care tests.
  ('jorapha-obs', 'temperature', 'Température', 'Temperature', 'quantity', '°C', 30, 45),
  ('jorapha-obs', 'systolic-bp', 'Pression artérielle systolique', 'Systolic blood pressure', 'quantity', 'mmHg', 40, 300),
  ('jorapha-obs', 'diastolic-bp', 'Pression artérielle diastolique', 'Diastolic blood pressure', 'quantity', 'mmHg', 20, 200),
  ('jorapha-obs', 'pulse', 'Pouls', 'Pulse rate', 'quantity', '/min', 20, 250),
  ('jorapha-obs', 'respiratory-rate', 'Fréquence respiratoire', 'Respiratory rate', 'quantity', '/min', 4, 120),
  ('jorapha-obs', 'spo2', 'Saturation en oxygène', 'Oxygen saturation', 'quantity', '%', 50, 100),
  ('jorapha-obs', 'weight', 'Poids', 'Body weight', 'quantity', 'kg', 0.3, 350),
  ('jorapha-obs', 'height', 'Taille', 'Body height', 'quantity', 'cm', 20, 250),
  ('jorapha-obs', 'muac', 'Périmètre brachial', 'Mid-upper arm circumference', 'quantity', 'mm', 50, 500),
  ('jorapha-obs', 'blood-glucose', 'Glycémie', 'Blood glucose', 'quantity', 'mmol/L', 0.5, 50),
  ('jorapha-obs', 'malaria-rdt', 'Test de diagnostic rapide du paludisme', 'Malaria rapid diagnostic test', 'result', null, null, null),
  ('jorapha-obs', 'hiv-rdt', 'Test rapide VIH', 'HIV rapid test', 'result', null, null, null),
  ('jorapha-obs', 'pregnancy-test', 'Test de grossesse', 'Pregnancy test', 'result', null, null, null),
  -- Vaccines (Cameroon EPI schedule names).
  ('jorapha-vaccine', 'bcg', 'BCG', 'BCG', null, null, null, null),
  ('jorapha-vaccine', 'hepb-birth', 'Hépatite B (naissance)', 'Hepatitis B (birth dose)', null, null, null, null),
  ('jorapha-vaccine', 'opv', 'Polio oral (VPO)', 'Oral polio (OPV)', null, null, null, null),
  ('jorapha-vaccine', 'ipv', 'Polio injectable (VPI)', 'Inactivated polio (IPV)', null, null, null, null),
  ('jorapha-vaccine', 'penta', 'Pentavalent (DTC-HepB-Hib)', 'Pentavalent (DTP-HepB-Hib)', null, null, null, null),
  ('jorapha-vaccine', 'pcv13', 'Pneumocoque (PCV13)', 'Pneumococcal (PCV13)', null, null, null, null),
  ('jorapha-vaccine', 'rota', 'Rotavirus', 'Rotavirus', null, null, null, null),
  ('jorapha-vaccine', 'malaria', 'Paludisme (RTS,S ou R21)', 'Malaria (RTS,S or R21)', null, null, null, null),
  ('jorapha-vaccine', 'mr', 'Rougeole-rubéole (RR)', 'Measles-rubella (MR)', null, null, null, null),
  ('jorapha-vaccine', 'yf', 'Fièvre jaune', 'Yellow fever', null, null, null, null),
  ('jorapha-vaccine', 'td', 'Tétanos-diphtérie (Td)', 'Tetanus-diphtheria (Td)', null, null, null, null),
  ('jorapha-vaccine', 'hpv', 'Papillomavirus (HPV)', 'Human papillomavirus (HPV)', null, null, null, null),
  ('jorapha-vaccine', 'covid19', 'COVID-19', 'COVID-19', null, null, null, null),
  -- Document types.
  ('jorapha-doc', 'lab-report', 'Résultat de laboratoire', 'Laboratory report', null, null, null, null),
  ('jorapha-doc', 'imaging-report', 'Compte rendu d''imagerie', 'Imaging report', null, null, null, null),
  ('jorapha-doc', 'referral-letter', 'Lettre de référence', 'Referral letter', null, null, null, null),
  ('jorapha-doc', 'discharge-summary', 'Résumé de sortie', 'Discharge summary', null, null, null, null),
  ('jorapha-doc', 'other', 'Autre document', 'Other document', null, null, null, null)
) as v(s, c, fr, en, vt, u, mn, mx)
on conflict (system, code) do nothing;

-- Codes offered in the forms (active only), searched by code or display name.
create or replace function api.code_options(p_system text, p_query text default null, p_limit integer default 50)
returns table (code text, display_fr text, display_en text, value_type text, unit text, min_value numeric,
  max_value numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select c.code, c.display_fr, c.display_en, c.value_type, c.unit, c.min_value, c.max_value
  from content.code_system as c
  where auth.uid() is not null and c.system = p_system and c.status = 'active'
    and (p_query is null or length(trim(p_query)) = 0
         or c.code ilike '%' || replace(replace(trim(p_query), '%', ''), '_', '') || '%'
         or c.display_fr ilike '%' || replace(replace(trim(p_query), '%', ''), '_', '') || '%'
         or c.display_en ilike '%' || replace(replace(trim(p_query), '%', ''), '_', '') || '%')
  order by c.code
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;
revoke execute on function api.code_options(text, text, integer) from public, anon;
grant execute on function api.code_options(text, text, integer) to authenticated;

-- ── Identity confirmation before documenting (wrong-patient protection) ──────────────────────────
create table if not exists clinical.identity_check (
  id uuid primary key default gen_random_uuid(),
  encounter_id uuid not null unique references clinical.encounter (id),
  patient_id uuid not null references patient.patient (id),
  method text not null check (method in (
    'photo_id', 'jorapha_id_and_birth_date', 'known_to_clinician', 'caregiver_confirmed', 'video_visual')),
  checked_by_role_id uuid not null references provider.practitioner_role (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1
);
select private.add_row_triggers('clinical.identity_check', '{}');

-- ── Clinical entries (append-only) ─────────────────────────────────────────────────────────────────
create table if not exists clinical.observation (
  id uuid primary key,
  patient_id uuid not null references patient.patient (id),
  encounter_id uuid not null references clinical.encounter (id),
  code_system text not null default 'jorapha-obs' check (code_system = 'jorapha-obs'),
  code text not null,
  value_quantity numeric,
  value_result text check (value_result in ('positive', 'negative', 'invalid')),
  unit text check (char_length(unit) <= 20),
  effective_time timestamptz not null default now(),
  source text not null default 'clinician' check (source in ('clinician', 'patient_reported', 'device')),
  status text not null default 'final' check (status = 'final'),
  note text check (char_length(note) <= 1000),
  recorded_by_role_id uuid not null references provider.practitioner_role (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint observation_code_fk foreign key (code_system, code) references content.code_system (system, code),
  constraint observation_one_value check ((value_quantity is null) <> (value_result is null))
);

create table if not exists clinical.condition (
  id uuid primary key,
  patient_id uuid not null references patient.patient (id),
  encounter_id uuid not null references clinical.encounter (id),
  code_system text not null default 'icd10' check (code_system = 'icd10'),
  code text not null,
  clinical_status text not null default 'active' check (clinical_status in ('active', 'resolved', 'inactive')),
  verification_status text not null default 'confirmed' check (verification_status in ('provisional', 'confirmed')),
  onset_date date,
  effective_time timestamptz not null default now(),
  note text check (char_length(note) <= 1000),
  recorded_by_role_id uuid not null references provider.practitioner_role (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint condition_code_fk foreign key (code_system, code) references content.code_system (system, code)
);

create table if not exists clinical.allergy_intolerance (
  id uuid primary key,
  patient_id uuid not null references patient.patient (id),
  encounter_id uuid not null references clinical.encounter (id),
  code_system text not null check (code_system in ('jorapha-allergen', 'jorapha-eml')),
  code text not null,
  criticality text not null default 'unable_to_assess' check (criticality in ('low', 'high', 'unable_to_assess')),
  clinical_status text not null default 'active' check (clinical_status in ('active', 'inactive', 'resolved')),
  verification_status text not null default 'unconfirmed' check (verification_status in ('unconfirmed', 'confirmed')),
  reaction text check (char_length(reaction) <= 500),
  effective_time timestamptz not null default now(),
  note text check (char_length(note) <= 1000),
  recorded_by_role_id uuid not null references provider.practitioner_role (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint allergy_code_fk foreign key (code_system, code) references content.code_system (system, code)
);

create table if not exists clinical.medication_statement (
  id uuid primary key,
  patient_id uuid not null references patient.patient (id),
  encounter_id uuid not null references clinical.encounter (id),
  code_system text not null default 'jorapha-eml' check (code_system = 'jorapha-eml'),
  code text not null,
  status text not null default 'active' check (status in ('active', 'completed', 'stopped', 'intended')),
  dosage_text text check (char_length(dosage_text) <= 500),
  effective_start date,
  effective_end date,
  effective_time timestamptz not null default now(),
  note text check (char_length(note) <= 1000),
  recorded_by_role_id uuid not null references provider.practitioner_role (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint medication_code_fk foreign key (code_system, code) references content.code_system (system, code),
  constraint medication_dates check (effective_end is null or effective_start is null or effective_end >= effective_start)
);

create table if not exists clinical.immunization (
  id uuid primary key,
  patient_id uuid not null references patient.patient (id),
  encounter_id uuid not null references clinical.encounter (id),
  code_system text not null default 'jorapha-vaccine' check (code_system = 'jorapha-vaccine'),
  code text not null,
  status text not null default 'completed' check (status in ('completed', 'not_done')),
  occurrence_date date not null,
  dose_number integer check (dose_number between 1 and 10),
  lot_number text check (char_length(lot_number) <= 40),
  effective_time timestamptz not null default now(),
  note text check (char_length(note) <= 1000),
  recorded_by_role_id uuid not null references provider.practitioner_role (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint immunization_code_fk foreign key (code_system, code) references content.code_system (system, code)
);

create table if not exists clinical.document_reference (
  id uuid primary key,
  patient_id uuid not null references patient.patient (id),
  encounter_id uuid not null references clinical.encounter (id),
  code_system text not null default 'jorapha-doc' check (code_system = 'jorapha-doc'),
  code text not null,
  title text not null check (char_length(title) between 1 and 200),
  storage_path text not null unique check (char_length(storage_path) <= 200),
  content_type text not null check (content_type in ('application/pdf', 'image/jpeg', 'image/png')),
  status text not null default 'current' check (status = 'current'),
  effective_time timestamptz not null default now(),
  note text check (char_length(note) <= 1000),
  recorded_by_role_id uuid not null references provider.practitioner_role (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint document_code_fk foreign key (code_system, code) references content.code_system (system, code)
);

-- Notes: the only clinical rows that change, and only while they are drafts of their author.
create table if not exists clinical.note (
  id uuid primary key,
  patient_id uuid not null references patient.patient (id),
  encounter_id uuid not null references clinical.encounter (id),
  author_role_id uuid not null references provider.practitioner_role (id),
  status text not null default 'draft' check (status in ('draft', 'signed')),
  body text not null check (char_length(body) between 1 and 20000),
  signed_at timestamptz,
  amends_id uuid references clinical.note (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint note_signed_at check ((status = 'signed') = (signed_at is not null)),
  constraint note_amendment_signed check (amends_id is null or status = 'signed')
);

-- Corrections and "entered in error" for every entry type, notes included. One amendment per target, so the
-- current version of an entry is never ambiguous.
create table if not exists clinical.amendment (
  id uuid primary key,
  patient_id uuid not null references patient.patient (id),
  encounter_id uuid not null references clinical.encounter (id),
  entity_table text not null check (entity_table in (
    'observation', 'condition', 'allergy_intolerance', 'medication_statement', 'immunization', 'document_reference',
    'note')),
  target_id uuid not null,
  replacement_id uuid,
  kind text not null check (kind in ('correction', 'entered_in_error')),
  reason text not null check (char_length(trim(reason)) between 5 and 500),
  author_role_id uuid not null references provider.practitioner_role (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references identity.user_account (id),
  client_created_at timestamptz,
  row_version integer not null default 1,
  constraint amendment_one_per_target unique (entity_table, target_id),
  constraint amendment_kind check ((kind = 'correction') = (replacement_id is not null)),
  constraint amendment_not_self check (replacement_id is distinct from target_id)
);

do $do$
declare
  t text;
begin
  foreach t in array array['observation', 'condition', 'allergy_intolerance', 'medication_statement', 'immunization',
                           'document_reference', 'amendment']
  loop
    perform private.add_row_triggers(('clinical.' || t)::regclass, '{}');
    execute format('create index if not exists %I on clinical.%I (patient_id)', t || '_patient_idx', t);
  end loop;
end;
$do$;
create index if not exists amendment_target_idx on clinical.amendment (target_id);
create index if not exists note_patient_idx on clinical.note (patient_id);
create index if not exists note_encounter_idx on clinical.note (encounter_id);
create unique index if not exists note_one_amendment on clinical.note (amends_id) where amends_id is not null;
select private.add_row_triggers('clinical.note', array['status', 'body', 'signed_at']);

-- A signed note never changes, whoever asks (RULE-04). Runs after the stamp and the generic guard (a_, b_).
create or replace function private.guard_signed_note()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'signed' then
    raise exception 'SIGNED_NOTE_IMMUTABLE' using errcode = '42501',
      hint = 'Create an amendment: api.amend_note (RULE-04).';
  end if;
  if new.status = 'signed' and new.signed_at is null then
    new.signed_at := now();
  end if;
  return new;
end;
$$;
create or replace trigger c_guard_signed_note before update on clinical.note
  for each row execute function private.guard_signed_note();

-- Observation values must fit the code: a quantity in its plausible range, or a test result.
create or replace function private.check_observation_value()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_code content.code_system%rowtype;
begin
  select * into v_code from content.code_system as c where c.system = new.code_system and c.code = new.code;
  if v_code.status is distinct from 'active' then
    raise exception 'CODE_INVALID' using errcode = '22023';
  end if;
  if v_code.value_type = 'quantity' then
    if new.value_quantity is null or new.value_quantity < v_code.min_value or new.value_quantity > v_code.max_value then
      raise exception 'VALUE_OUT_OF_RANGE' using errcode = '22023';
    end if;
    new.unit := v_code.unit;
  elsif new.value_result is null then
    raise exception 'VALUE_INVALID' using errcode = '22023';
  end if;
  return new;
end;
$$;
create or replace trigger c_check_value before insert on clinical.observation
  for each row execute function private.check_observation_value();

-- Access. Reads: whoever may read the patient's clinical record (patient, caregiver with view_record, clinician with
-- a consented care relationship). Writes: only through the api functions below. Drafts: only their author.
do $do$
declare
  t text;
begin
  foreach t in array array['identity_check', 'observation', 'condition', 'allergy_intolerance', 'medication_statement',
                           'immunization', 'document_reference', 'amendment', 'note']
  loop
    execute format('alter table clinical.%I enable row level security', t);
    execute format('alter table clinical.%I force row level security', t);
    execute format('revoke all on clinical.%I from public, anon, authenticated', t);
    execute format('grant select on clinical.%I to authenticated, service_role', t);
    execute format('drop policy if exists %I on clinical.%I', t || '_select', t);
    if t = 'note' then
      execute $p$
        create policy note_select on clinical.note for select to authenticated
        using ((status = 'signed' and private.can_read_clinical(patient_id))
               or (status = 'draft' and private.owns_practitioner_role(author_role_id)
                   and private.has_care_relationship(patient_id)))$p$;
    else
      execute format(
        'create policy %I on clinical.%I for select to authenticated using (private.can_read_clinical(patient_id))',
        t || '_select', t);
    end if;
  end loop;
end;
$do$;

-- ── Write helpers ──────────────────────────────────────────────────────────────────────────────────
/*
 * The encounter a clinician may document in: their own (they hold its practitioner role), in progress or finished
 * less than 24 hours ago (late notes), for a patient they still have a consented care relationship with, with
 * two-step sign-in, while they may practise, and after the patient's identity was confirmed for it.
 */
create or replace function private.documenting_encounter(p_encounter_id uuid, p_need_identity boolean default true)
returns clinical.encounter
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_e clinical.encounter;
begin
  if auth.uid() is null or not private.caller_active() or not identity.aal2() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_e from clinical.encounter as e where e.id = p_encounter_id;
  if v_e.id is null or not private.owns_practitioner_role(v_e.practitioner_role_id)
     or not private.has_care_relationship(v_e.patient_id) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if not private.role_bookable(v_e.practitioner_role_id) then
    raise exception 'ROLE_NOT_BOOKABLE' using errcode = '42501';
  end if;
  if not (v_e.status = 'in_progress' or (v_e.status = 'finished' and v_e.ended_at > now() - interval '24 hours')) then
    raise exception 'ENCOUNTER_CLOSED' using errcode = '22023';
  end if;
  if p_need_identity and not exists (select 1 from clinical.identity_check as i where i.encounter_id = v_e.id) then
    raise exception 'IDENTITY_NOT_CONFIRMED' using errcode = '22023';
  end if;
  return v_e;
end;
$$;
revoke execute on function private.documenting_encounter(uuid, boolean) from public, anon;
grant execute on function private.documenting_encounter(uuid, boolean) to authenticated;

create or replace function private.clinical_table(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'observation' then 'observation'
    when 'condition' then 'condition'
    when 'allergy' then 'allergy_intolerance'
    when 'medication' then 'medication_statement'
    when 'immunization' then 'immunization'
    when 'document' then 'document_reference'
    when 'note' then 'note'
  end;
$$;

-- The patient and current state of an entry of any kind (null patient when it does not exist).
create or replace function private.clinical_entry(p_table text, p_id uuid, out patient_id uuid, out created_by uuid,
  out amended boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  execute format('select patient_id, created_by from clinical.%I where id = $1', p_table)
    into patient_id, created_by using p_id;
  amended := exists (select 1 from clinical.amendment as a where a.entity_table = p_table and a.target_id = p_id);
end;
$$;

revoke execute on function private.clinical_entry(text, uuid) from public, anon, authenticated;

-- Storage path of a clinical document: <patient_id>/<document_id>.<pdf|jpg|png>.
create or replace function private.clinical_document_patient(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$'
    then split_part(p_name, '/', 1)::uuid end;
$$;
revoke execute on function private.clinical_document_patient(text) from public, anon;
grant execute on function private.clinical_document_patient(text) to authenticated;

-- Upload of a clinical document: only by the clinician of an encounter in progress for that patient, after the
-- identity check (the same conditions as any other entry).
create or replace function private.can_upload_clinical_document(p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_patient_id is not null and identity.aal2() and private.caller_active()
    and private.has_care_relationship(p_patient_id)
    and exists (
      select 1 from clinical.encounter as e
      join clinical.identity_check as i on i.encounter_id = e.id
      where e.patient_id = p_patient_id and e.status = 'in_progress'
        and private.owns_practitioner_role(e.practitioner_role_id) and private.role_bookable(e.practitioner_role_id));
$$;
revoke execute on function private.can_upload_clinical_document(uuid) from public, anon;
grant execute on function private.can_upload_clinical_document(uuid) to authenticated;

-- ── Write API ──────────────────────────────────────────────────────────────────────────────────────
create or replace function api.confirm_patient_identity(p_encounter_id uuid, p_method text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e clinical.encounter := private.documenting_encounter(p_encounter_id, false);
begin
  if p_method is null or p_method not in (
      'photo_id', 'jorapha_id_and_birth_date', 'known_to_clinician', 'caregiver_confirmed', 'video_visual') then
    raise exception 'METHOD_INVALID' using errcode = '22023';
  end if;
  insert into clinical.identity_check (encounter_id, patient_id, method, checked_by_role_id)
  values (v_e.id, v_e.patient_id, p_method, v_e.practitioner_role_id)
  on conflict (encounter_id) do nothing;
  perform private.log_event('create', 'clinical', 'identity_check', v_e.id, v_e.patient_id,
    p_reason => p_method, p_actor_role => 'clinician', p_purpose_of_use => 'care');
end;
$$;
revoke execute on function api.confirm_patient_identity(uuid, text) from public, anon;
grant execute on function api.confirm_patient_identity(uuid, text) to authenticated;

/*
 * Records one entry. p_kind: observation | condition | allergy | medication | immunization | document.
 * p_data (jsonb) holds the fields of that kind; codes must be active codes of the right system. The id is created by
 * the device: sending the same id again returns it without a second row (OFF-004). p_amends_id + p_reason: the new
 * entry corrects an earlier one of the same kind and patient (RULE-04).
 */
create or replace function api.record_clinical_entry(
  p_kind text,
  p_id uuid,
  p_encounter_id uuid,
  p_data jsonb,
  p_amends_id uuid default null,
  p_reason text default null,
  p_client_created_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table text := private.clinical_table(p_kind);
  v_e clinical.encounter;
  v_existing record;
  v_target record;
  v_code text := nullif(trim(p_data ->> 'code'), '');
  v_note text := nullif(trim(p_data ->> 'note'), '');
begin
  if v_table is null or v_table = 'note' then
    raise exception 'KIND_INVALID' using errcode = '22023';
  end if;
  if p_id is null or p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  v_e := private.documenting_encounter(p_encounter_id);
  -- Receipt of a write that already arrived.
  select * into v_existing from private.clinical_entry(v_table, p_id);
  if v_existing.patient_id is not null then
    if v_existing.patient_id = v_e.patient_id and v_existing.created_by = auth.uid() then
      return p_id;
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if v_code is null then
    raise exception 'CODE_INVALID' using errcode = '22023';
  end if;
  if p_amends_id is not null then
    if char_length(coalesce(trim(p_reason), '')) < 5 then
      raise exception 'REASON_REQUIRED' using errcode = '22023';
    end if;
    select * into v_target from private.clinical_entry(v_table, p_amends_id);
    if v_target.patient_id is distinct from v_e.patient_id then
      raise exception 'NOT_ALLOWED' using errcode = '42501';
    end if;
    if v_target.amended then
      raise exception 'ALREADY_AMENDED' using errcode = '22023';
    end if;
  end if;

  begin
    case p_kind
      when 'observation' then
        insert into clinical.observation (id, patient_id, encounter_id, code, value_quantity, value_result,
          effective_time, note, recorded_by_role_id, client_created_at)
        values (p_id, v_e.patient_id, v_e.id, v_code, (p_data ->> 'value_quantity')::numeric,
          nullif(p_data ->> 'value_result', ''), coalesce((p_data ->> 'effective_time')::timestamptz, now()),
          v_note, v_e.practitioner_role_id, p_client_created_at);
      when 'condition' then
        insert into clinical.condition (id, patient_id, encounter_id, code, clinical_status, verification_status,
          onset_date, note, recorded_by_role_id, client_created_at)
        values (p_id, v_e.patient_id, v_e.id, v_code, coalesce(p_data ->> 'clinical_status', 'active'),
          coalesce(p_data ->> 'verification_status', 'confirmed'), (p_data ->> 'onset_date')::date, v_note,
          v_e.practitioner_role_id, p_client_created_at);
      when 'allergy' then
        insert into clinical.allergy_intolerance (id, patient_id, encounter_id, code_system, code, criticality,
          clinical_status, verification_status, reaction, note, recorded_by_role_id, client_created_at)
        values (p_id, v_e.patient_id, v_e.id, coalesce(p_data ->> 'code_system', 'jorapha-allergen'), v_code,
          coalesce(p_data ->> 'criticality', 'unable_to_assess'), coalesce(p_data ->> 'clinical_status', 'active'),
          coalesce(p_data ->> 'verification_status', 'unconfirmed'), nullif(trim(p_data ->> 'reaction'), ''), v_note,
          v_e.practitioner_role_id, p_client_created_at);
      when 'medication' then
        insert into clinical.medication_statement (id, patient_id, encounter_id, code, status, dosage_text,
          effective_start, effective_end, note, recorded_by_role_id, client_created_at)
        values (p_id, v_e.patient_id, v_e.id, v_code, coalesce(p_data ->> 'status', 'active'),
          nullif(trim(p_data ->> 'dosage_text'), ''), (p_data ->> 'effective_start')::date,
          (p_data ->> 'effective_end')::date, v_note, v_e.practitioner_role_id, p_client_created_at);
      when 'immunization' then
        insert into clinical.immunization (id, patient_id, encounter_id, code, status, occurrence_date, dose_number,
          lot_number, note, recorded_by_role_id, client_created_at)
        values (p_id, v_e.patient_id, v_e.id, v_code, coalesce(p_data ->> 'status', 'completed'),
          coalesce((p_data ->> 'occurrence_date')::date, current_date), (p_data ->> 'dose_number')::integer,
          nullif(trim(p_data ->> 'lot_number'), ''), v_note, v_e.practitioner_role_id, p_client_created_at);
      when 'document' then
        if private.clinical_document_patient(p_data ->> 'storage_path') is distinct from v_e.patient_id
           or split_part(split_part(p_data ->> 'storage_path', '/', 2), '.', 1) <> p_id::text then
          raise exception 'PATH_INVALID' using errcode = '22023';
        end if;
        if to_regclass('storage.objects') is not null and not exists (
            select 1 from storage.objects as o
            where o.bucket_id = 'clinical-documents' and o.name = p_data ->> 'storage_path') then
          raise exception 'FILE_MISSING' using errcode = '22023';
        end if;
        insert into clinical.document_reference (id, patient_id, encounter_id, code, title, storage_path,
          content_type, note, recorded_by_role_id, client_created_at)
        values (p_id, v_e.patient_id, v_e.id, v_code, trim(p_data ->> 'title'), p_data ->> 'storage_path',
          p_data ->> 'content_type', v_note, v_e.practitioner_role_id, p_client_created_at);
    end case;
  exception
    when foreign_key_violation then
      raise exception 'CODE_INVALID' using errcode = '22023';
    when check_violation or not_null_violation or invalid_text_representation or datetime_field_overflow
         or invalid_datetime_format or numeric_value_out_of_range then
      raise exception 'INVALID' using errcode = '22023';
  end;

  if p_amends_id is not null then
    insert into clinical.amendment (id, patient_id, encounter_id, entity_table, target_id, replacement_id, kind,
      reason, author_role_id)
    values (gen_random_uuid(), v_e.patient_id, v_e.id, v_table, p_amends_id, p_id, 'correction', trim(p_reason),
      v_e.practitioner_role_id);
    perform private.log_event('amend', 'clinical', v_table, p_amends_id, v_e.patient_id,
      p_reason => 'correction', p_actor_role => 'clinician', p_purpose_of_use => 'care');
  end if;
  perform private.log_event('create', 'clinical', v_table, p_id, v_e.patient_id,
    p_actor_role => 'clinician', p_purpose_of_use => 'care');
  return p_id;
end;
$$;
revoke execute on function api.record_clinical_entry(text, uuid, uuid, jsonb, uuid, text, timestamptz)
  from public, anon;
grant execute on function api.record_clinical_entry(text, uuid, uuid, jsonb, uuid, text, timestamptz)
  to authenticated;

-- An entry (or a signed note) recorded by mistake: kept, but marked "entered in error" with a reason.
create or replace function api.mark_entered_in_error(p_kind text, p_target_id uuid, p_encounter_id uuid,
  p_reason text, p_amendment_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table text := private.clinical_table(p_kind);
  v_e clinical.encounter;
  v_target record;
begin
  if v_table is null then
    raise exception 'KIND_INVALID' using errcode = '22023';
  end if;
  v_e := private.documenting_encounter(p_encounter_id);
  if char_length(coalesce(trim(p_reason), '')) < 5 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  select * into v_target from private.clinical_entry(v_table, p_target_id);
  if v_target.patient_id is distinct from v_e.patient_id then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_table = 'note' and not exists (select 1 from clinical.note as n where n.id = p_target_id and n.status = 'signed') then
    raise exception 'NOT_SIGNED' using errcode = '22023';
  end if;
  if p_amendment_id is not null and exists (select 1 from clinical.amendment as a where a.id = p_amendment_id
      and a.target_id = p_target_id and a.created_by = auth.uid()) then
    return; -- receipt: sent again after a lost answer (OFF-004)
  end if;
  if v_target.amended then
    raise exception 'ALREADY_AMENDED' using errcode = '22023';
  end if;
  insert into clinical.amendment (id, patient_id, encounter_id, entity_table, target_id, kind, reason, author_role_id)
  values (coalesce(p_amendment_id, gen_random_uuid()), v_e.patient_id, v_e.id, v_table, p_target_id, 'entered_in_error', trim(p_reason),
    v_e.practitioner_role_id);
  perform private.log_event('amend', 'clinical', v_table, p_target_id, v_e.patient_id,
    p_reason => 'entered_in_error', p_actor_role => 'clinician', p_purpose_of_use => 'care');
end;
$$;
revoke execute on function api.mark_entered_in_error(text, uuid, uuid, text, uuid) from public, anon;
grant execute on function api.mark_entered_in_error(text, uuid, uuid, text, uuid) to authenticated;

-- Notes: create or update one's own draft (the id comes from the device), then sign it.
create or replace function api.save_note_draft(p_note_id uuid, p_encounter_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e clinical.encounter := private.documenting_encounter(p_encounter_id);
  v_n clinical.note;
begin
  if p_note_id is null or char_length(coalesce(trim(p_body), '')) = 0 or char_length(p_body) > 20000 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  select * into v_n from clinical.note as n where n.id = p_note_id for update;
  if v_n.id is null then
    insert into clinical.note (id, patient_id, encounter_id, author_role_id, body)
    values (p_note_id, v_e.patient_id, v_e.id, v_e.practitioner_role_id, p_body);
    perform private.log_event('create', 'clinical', 'note', p_note_id, v_e.patient_id,
      p_actor_role => 'clinician', p_purpose_of_use => 'care');
  elsif v_n.encounter_id <> v_e.id or v_n.created_by is distinct from auth.uid() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  elsif v_n.status = 'signed' and v_n.body = p_body then
    return p_note_id; -- receipt: "save and sign" sent again after a lost answer (OFF-004)
  elsif v_n.status = 'signed' then
    raise exception 'SIGNED_NOTE_IMMUTABLE' using errcode = '42501';
  elsif v_n.body is distinct from p_body then
    update clinical.note set body = p_body where id = p_note_id;
  end if;
  return p_note_id;
end;
$$;
revoke execute on function api.save_note_draft(uuid, uuid, text) from public, anon;
grant execute on function api.save_note_draft(uuid, uuid, text) to authenticated;

create or replace function api.sign_note(p_note_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n clinical.note;
  v_e clinical.encounter;
begin
  select * into v_n from clinical.note as n where n.id = p_note_id for update;
  if v_n.id is null then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  v_e := private.documenting_encounter(v_n.encounter_id);
  if v_n.created_by is distinct from auth.uid() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_n.status = 'signed' then
    return v_n.signed_at; -- receipt
  end if;
  update clinical.note set status = 'signed', signed_at = now() where id = p_note_id;
  perform private.log_event('amend', 'clinical', 'note', p_note_id, v_n.patient_id, p_reason => 'signed',
    p_actor_role => 'clinician', p_purpose_of_use => 'care');
  return (select n.signed_at from clinical.note as n where n.id = p_note_id);
end;
$$;
revoke execute on function api.sign_note(uuid) from public, anon;
grant execute on function api.sign_note(uuid) to authenticated;

-- Amendment of a signed note: a new signed note linked to it, with author and reason (RULE-04).
create or replace function api.amend_note(p_new_note_id uuid, p_target_note_id uuid, p_encounter_id uuid,
  p_body text, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e clinical.encounter := private.documenting_encounter(p_encounter_id);
  v_target clinical.note;
begin
  if exists (select 1 from clinical.note as n where n.id = p_new_note_id) then
    if exists (select 1 from clinical.note as n where n.id = p_new_note_id and n.amends_id = p_target_note_id
               and n.created_by = auth.uid()) then
      return p_new_note_id; -- receipt
    end if;
    raise exception 'ID_EXISTS' using errcode = '23505';
  end if;
  if char_length(coalesce(trim(p_reason), '')) < 5 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  if p_new_note_id is null or char_length(coalesce(trim(p_body), '')) = 0 or char_length(p_body) > 20000 then
    raise exception 'INVALID' using errcode = '22023';
  end if;
  select * into v_target from clinical.note as n where n.id = p_target_note_id;
  if v_target.id is null or v_target.patient_id <> v_e.patient_id then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_target.status <> 'signed' then
    raise exception 'NOT_SIGNED' using errcode = '22023';
  end if;
  if exists (select 1 from clinical.amendment as a where a.entity_table = 'note' and a.target_id = p_target_note_id) then
    raise exception 'ALREADY_AMENDED' using errcode = '22023';
  end if;
  insert into clinical.note (id, patient_id, encounter_id, author_role_id, status, body, signed_at, amends_id)
  values (p_new_note_id, v_e.patient_id, v_e.id, v_e.practitioner_role_id, 'signed', p_body, now(), p_target_note_id);
  insert into clinical.amendment (id, patient_id, encounter_id, entity_table, target_id, replacement_id, kind, reason,
    author_role_id)
  values (gen_random_uuid(), v_e.patient_id, v_e.id, 'note', p_target_note_id, p_new_note_id, 'correction',
    trim(p_reason), v_e.practitioner_role_id);
  perform private.log_event('amend', 'clinical', 'note', p_target_note_id, v_e.patient_id, p_reason => 'correction',
    p_actor_role => 'clinician', p_purpose_of_use => 'care');
  return p_new_note_id;
end;
$$;
revoke execute on function api.amend_note(uuid, uuid, uuid, text, text) from public, anon;
grant execute on function api.amend_note(uuid, uuid, uuid, text, text) to authenticated;

-- An encounter started outside an appointment (Step 2.3 start_encounter) is ended by its clinician.
create or replace function api.finish_encounter(p_encounter_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e clinical.encounter := private.documenting_encounter(p_encounter_id, false);
begin
  if v_e.status = 'in_progress' then
    update clinical.encounter set status = 'finished', ended_at = now() where id = v_e.id;
    perform private.log_event('end', 'clinical', 'encounter', v_e.id, v_e.patient_id, p_actor_role => 'clinician',
      p_purpose_of_use => 'care');
  end if;
end;
$$;
revoke execute on function api.finish_encounter(uuid) from public, anon;
grant execute on function api.finish_encounter(uuid) to authenticated;

-- ── Chart (one audited read) ───────────────────────────────────────────────────────────────────────
create or replace function private.code_json(p_system text, p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('code', p_code, 'display_fr', c.display_fr, 'display_en', c.display_en)
  from content.code_system as c where c.system = p_system and c.code = p_code;
$$;

revoke execute on function private.code_json(text, text) from public, anon, authenticated;

create or replace function private.role_display(p_role_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select pr.display_name from provider.practitioner_role as r
  join provider.practitioner as pr on pr.id = r.practitioner_id where r.id = p_role_id;
$$;

revoke execute on function private.role_display(uuid) from public, anon, authenticated;

-- What an amendment changed, for the correction history: the code and value of an entry, or the text of a note
-- (RULE-04: a corrected or removed entry stays visible as history). Called only inside api.patient_chart.
create or replace function private.amendment_target(p_table text, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  if p_table = 'note' then
    select jsonb_build_object('body', n.body, 'signed_at', n.signed_at) into v from clinical.note as n where n.id = p_id;
  elsif p_table = 'observation' then
    select jsonb_build_object('code', private.code_json(o.code_system, o.code), 'value_quantity', o.value_quantity,
      'unit', o.unit, 'value_result', o.value_result, 'at', o.effective_time)
      into v from clinical.observation as o where o.id = p_id;
  elsif p_table in ('condition', 'allergy_intolerance', 'medication_statement', 'immunization', 'document_reference') then
    execute format('select jsonb_build_object(''code'', private.code_json(t.code_system, t.code)) from clinical.%I as t '
      'where t.id = $1', p_table) into v using p_id;
  end if;
  return v;
end;
$$;
revoke execute on function private.amendment_target(text, uuid) from public, anon, authenticated;

/*
 * The patient's chart. Caller: the patient (purpose own_record), a caregiver with view_record (caregiver), or a
 * clinician with a consented care relationship (care, or emergency during break-glass). Every read is logged; a
 * refused read is logged without confirming the record exists and answered {"error":"not_allowed"} (0026).
 * Current entries only (no amendment targets them); the amendment history is returned separately. Draft notes are
 * shown to their author only; patients and caregivers get signed notes.
 */
create or replace function api.patient_chart(p_patient_id uuid, p_purpose text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_result jsonb;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_purpose is null or p_purpose not in ('care', 'emergency', 'own_record', 'caregiver') then
    raise exception 'PURPOSE_REQUIRED' using errcode = '22023';
  end if;
  v_role := case
    when private.is_self_patient(p_patient_id) then 'patient'
    when private.is_caregiver_of(p_patient_id, 'view_record') then 'caregiver'
    when private.has_care_relationship(p_patient_id) then 'clinician'
  end;
  if v_role is null then
    perform private.log_event('read', 'clinical', 'patient_chart', null, p_outcome => 'denied',
      p_purpose_of_use => p_purpose);
    return jsonb_build_object('error', 'not_allowed');
  end if;
  if v_role = 'patient' then
    p_purpose := 'own_record';
  elsif v_role = 'caregiver' then
    p_purpose := 'caregiver';
  elsif p_purpose = 'emergency' and not exists (
    select 1 from clinical.care_relationship as cr
    join provider.practitioner_role as r on r.id = cr.practitioner_role_id
    where cr.patient_id = p_patient_id and private.owns_practitioner_role(r.id) and cr.basis = 'break_glass'
      and cr.status = 'active' and cr.valid_from <= now() and cr.valid_to > now()) then
    raise exception 'PURPOSE_REQUIRED' using errcode = '22023';
  elsif p_purpose not in ('care', 'emergency') then
    raise exception 'PURPOSE_REQUIRED' using errcode = '22023';
  end if;

  select jsonb_build_object(
    'viewer', v_role,
    'patient', jsonb_build_object('patient_id', pa.id, 'jorapha_id', pa.jorapha_id, 'family_name', pe.family_name,
      'given_names', pe.given_names, 'birth_date', pe.birth_date, 'birth_date_precision', pe.birth_date_precision,
      'sex', pe.sex),
    'allergies', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'code', private.code_json(a.code_system, a.code),
        'criticality', a.criticality, 'clinical_status', a.clinical_status,
        'verification_status', a.verification_status, 'reaction', a.reaction, 'note', a.note,
        'recorded_at', a.created_at, 'recorded_by', private.role_display(a.recorded_by_role_id))
        order by (a.criticality = 'high') desc, a.created_at desc)
      from clinical.allergy_intolerance as a
      where a.patient_id = pa.id and a.clinical_status = 'active'
        and not exists (select 1 from clinical.amendment as m where m.entity_table = 'allergy_intolerance'
                        and m.target_id = a.id)), '[]'::jsonb),
    'conditions', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'code', private.code_json(c.code_system, c.code),
        'clinical_status', c.clinical_status, 'verification_status', c.verification_status,
        'onset_date', c.onset_date, 'note', c.note, 'recorded_at', c.created_at,
        'recorded_by', private.role_display(c.recorded_by_role_id)) order by c.created_at desc)
      from clinical.condition as c
      where c.patient_id = pa.id
        and not exists (select 1 from clinical.amendment as m where m.entity_table = 'condition' and m.target_id = c.id)),
      '[]'::jsonb),
    'medications', coalesce((select jsonb_agg(jsonb_build_object('id', m2.id, 'code', private.code_json(m2.code_system, m2.code),
        'status', m2.status, 'dosage_text', m2.dosage_text, 'effective_start', m2.effective_start,
        'effective_end', m2.effective_end, 'note', m2.note, 'recorded_at', m2.created_at,
        'recorded_by', private.role_display(m2.recorded_by_role_id)) order by m2.created_at desc)
      from clinical.medication_statement as m2
      where m2.patient_id = pa.id
        and not exists (select 1 from clinical.amendment as m where m.entity_table = 'medication_statement'
                        and m.target_id = m2.id)), '[]'::jsonb),
    'observations', coalesce((select jsonb_agg(o.j order by o.at desc) from (
        select jsonb_build_object('id', ob.id, 'code', private.code_json(ob.code_system, ob.code),
          'value_quantity', ob.value_quantity, 'value_result', ob.value_result, 'unit', ob.unit,
          'effective_time', ob.effective_time, 'source', ob.source, 'note', ob.note,
          'recorded_by', private.role_display(ob.recorded_by_role_id)) as j, ob.effective_time as at
        from clinical.observation as ob
        where ob.patient_id = pa.id
          and not exists (select 1 from clinical.amendment as m where m.entity_table = 'observation'
                          and m.target_id = ob.id)
        order by ob.effective_time desc limit 100) as o), '[]'::jsonb),
    'immunizations', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'code', private.code_json(i.code_system, i.code),
        'status', i.status, 'occurrence_date', i.occurrence_date, 'dose_number', i.dose_number,
        'lot_number', i.lot_number, 'note', i.note, 'recorded_by', private.role_display(i.recorded_by_role_id))
        order by i.occurrence_date desc)
      from clinical.immunization as i
      where i.patient_id = pa.id
        and not exists (select 1 from clinical.amendment as m where m.entity_table = 'immunization' and m.target_id = i.id)),
      '[]'::jsonb),
    'documents', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'code', private.code_json(d.code_system, d.code),
        'title', d.title, 'storage_path', d.storage_path, 'content_type', d.content_type, 'note', d.note,
        'recorded_at', d.created_at, 'recorded_by', private.role_display(d.recorded_by_role_id))
        order by d.created_at desc)
      from clinical.document_reference as d
      where d.patient_id = pa.id
        and not exists (select 1 from clinical.amendment as m where m.entity_table = 'document_reference'
                        and m.target_id = d.id)), '[]'::jsonb),
    'encounters', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'status', e.status,
        'started_at', e.started_at, 'ended_at', e.ended_at,
        'clinician', private.role_display(e.practitioner_role_id),
        'organization', (select o.name from provider.organization as o where o.id = e.organization_id),
        'identity_method', (select ic.method from clinical.identity_check as ic where ic.encounter_id = e.id),
        'notes', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'status', n.status, 'body', n.body,
            'signed_at', n.signed_at, 'amends_id', n.amends_id, 'author', private.role_display(n.author_role_id),
            'entered_in_error', exists (select 1 from clinical.amendment as m where m.entity_table = 'note'
                                        and m.target_id = n.id and m.kind = 'entered_in_error'),
            'amended_by', (select m.replacement_id from clinical.amendment as m where m.entity_table = 'note'
                           and m.target_id = n.id))
            order by n.created_at)
          from clinical.note as n
          where n.encounter_id = e.id
            and (n.status = 'signed' or (v_role = 'clinician' and n.created_by = auth.uid()))), '[]'::jsonb))
        order by e.started_at desc)
      from clinical.encounter as e where e.patient_id = pa.id), '[]'::jsonb),
    'amendments', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'entity_table', m.entity_table,
        'target_id', m.target_id, 'replacement_id', m.replacement_id, 'kind', m.kind, 'reason', m.reason,
        'author', private.role_display(m.author_role_id), 'at', m.created_at,
        'target', private.amendment_target(m.entity_table, m.target_id)) order by m.created_at desc)
      from clinical.amendment as m where m.patient_id = pa.id), '[]'::jsonb)
  )
  into v_result
  from patient.patient as pa join identity.person as pe on pe.id = pa.person_id
  where pa.id = p_patient_id;
  perform private.log_event('read', 'clinical', 'patient_chart', p_patient_id, p_patient_id,
    p_actor_role => v_role, p_purpose_of_use => p_purpose);
  return v_result;
end;
$$;
revoke execute on function api.patient_chart(uuid, text) from public, anon;
grant execute on function api.patient_chart(uuid, text) to authenticated;

-- Superseded and "entered in error" entries, readable for the amendment history (same access as the chart).
create or replace function api.clinical_entry_history(p_kind text, p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_table text := private.clinical_table(p_kind);
  v_entry record;
  v_row jsonb;
begin
  if v_table is null or auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_entry from private.clinical_entry(v_table, p_id);
  if v_entry.patient_id is null or not private.can_read_clinical(v_entry.patient_id) then
    perform private.log_event('read', 'clinical', v_table, null, p_outcome => 'denied');
    return jsonb_build_object('error', 'not_allowed');
  end if;
  execute format('select to_jsonb(t) - ''created_by'' from clinical.%I as t where t.id = $1', v_table)
    into v_row using p_id;
  if v_table = 'note' and v_row ->> 'status' <> 'signed' and (v_entry.created_by is distinct from auth.uid()) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  perform private.log_event('read', 'clinical', v_table, p_id, v_entry.patient_id, p_purpose_of_use => 'history');
  return v_row;
end;
$$;
revoke execute on function api.clinical_entry_history(text, uuid) from public, anon;
grant execute on function api.clinical_entry_history(text, uuid) to authenticated;

/*
 * The encounter a clinician opens on the consultation screen: its patient, state and whether it can still be
 * documented. Only the clinician who holds the encounter's role, with a consented care relationship. A refusal is
 * logged without confirming that the encounter exists.
 */
create or replace function api.encounter_context(p_encounter_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_e clinical.encounter;
begin
  if auth.uid() is null or not private.caller_active() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_e from clinical.encounter as e where e.id = p_encounter_id;
  -- The encounter's own clinician without two-step sign-in is told so (nothing about the patient is returned).
  if v_e.id is not null and private.owns_practitioner_role(v_e.practitioner_role_id) and not identity.aal2() then
    return jsonb_build_object('error', 'mfa_required');
  end if;
  if v_e.id is null or not private.owns_practitioner_role(v_e.practitioner_role_id)
     or not private.has_care_relationship(v_e.patient_id) then
    perform private.log_event('read', 'clinical', 'encounter', null, p_outcome => 'denied', p_purpose_of_use => 'care');
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return jsonb_build_object(
    'encounter_id', v_e.id,
    'patient_id', v_e.patient_id,
    'status', v_e.status,
    'started_at', v_e.started_at,
    'ended_at', v_e.ended_at,
    'identity_method', (select ic.method from clinical.identity_check as ic where ic.encounter_id = v_e.id),
    'open', v_e.status = 'in_progress' or (v_e.status = 'finished' and v_e.ended_at > now() - interval '24 hours'),
    'mfa', identity.aal2()
  );
end;
$$;
revoke execute on function api.encounter_context(uuid) from public, anon;
grant execute on function api.encounter_context(uuid) to authenticated;

-- ── Private storage for clinical documents ─────────────────────────────────────────────────────────
do $do$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'storage schema not present: clinical-documents bucket not created';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('clinical-documents', 'clinical-documents', false, 10485760,
          array['application/pdf', 'image/jpeg', 'image/png'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
  -- Upload: a clinician with a consented care relationship (MFA), into <patient_id>/<document_id>.<ext>.
  execute 'drop policy if exists clinical_documents_insert on storage.objects';
  execute $p$
    create policy clinical_documents_insert on storage.objects for insert to authenticated
    with check (
      bucket_id = 'clinical-documents'
      and private.can_upload_clinical_document(private.clinical_document_patient(name))
    )$p$;
  -- Read: whoever may read the patient's clinical record, and only files recorded as a document (an upload never
  -- recorded stays unreadable). No update or delete policy (append-only).
  execute 'drop policy if exists clinical_documents_select on storage.objects';
  execute $p$
    create policy clinical_documents_select on storage.objects for select to authenticated
    using (
      bucket_id = 'clinical-documents'
      and private.clinical_document_patient(name) is not null
      and private.can_read_clinical(private.clinical_document_patient(name))
      and exists (select 1 from clinical.document_reference as d where d.storage_path = name)
    )$p$;
end;
$do$;
