/**
 * The single configuration point for FHIR (ADR-006, still Open): the release and every system URI live here, so a
 * decision on the release or a national profile changes this file only. Until then there is no production exchange
 * with any outside system; these mappings serve tests, exports reviewed by people, and the integration sandbox.
 */

/** FHIR release targeted until ADR-006 is decided. R4 (4.0.1) is what partner systems most often support today. */
export const FHIR_VERSION = '4.0.1' as const;

/**
 * Our own code systems have no public URL yet, so they are named with URNs: valid URIs that never point at a
 * server we do not run. Swap for the published URLs once ADR-006 names them.
 */
const LOCAL = 'urn:jorapha:code-system:';

/** Internal code system name (content.code_system.system) → FHIR system URI. */
export const CODE_SYSTEM_URI = {
  icd10: 'http://hl7.org/fhir/sid/icd-10',
  'jorapha-eml': `${LOCAL}jorapha-eml`,
  'jorapha-allergen': `${LOCAL}jorapha-allergen`,
  'jorapha-obs': `${LOCAL}jorapha-obs`,
  'jorapha-vaccine': `${LOCAL}jorapha-vaccine`,
  'jorapha-doc': `${LOCAL}jorapha-doc`,
} as const;

export type InternalCodeSystem = keyof typeof CODE_SYSTEM_URI;

/** Rapid-test results (observation.value_result), as a small local code system. */
export const RESULT_SYSTEM_URI = `${LOCAL}test-result` as const;

/** The patient's JoRapha ID (JR-XXXX-XXXX-X), shown on the patient card. */
export const JORAPHA_ID_SYSTEM = 'urn:jorapha:identifier:jorapha-id' as const;

/** Standard FHIR terminology used for statuses and encounter class. */
export const HL7 = {
  conditionClinical: 'http://terminology.hl7.org/CodeSystem/condition-clinical',
  conditionVerification: 'http://terminology.hl7.org/CodeSystem/condition-ver-status',
  allergyClinical: 'http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical',
  allergyVerification: 'http://terminology.hl7.org/CodeSystem/allergyintolerance-verification',
  actCode: 'http://terminology.hl7.org/CodeSystem/v3-ActCode',
  ucum: 'http://unitsofmeasure.org',
} as const;

/** Who recorded an entry: our provider.practitioner_role id, as a logical reference (no PractitionerRole resource yet). */
export const PRACTITIONER_ROLE_ID_SYSTEM = 'urn:jorapha:identifier:practitioner-role' as const;

/** Marks a birth year that was estimated, not known, so a receiver does not treat the age as fact. */
export const BIRTH_DATE_ESTIMATED_EXTENSION = 'urn:jorapha:extension:birth-date-estimated' as const;

/** Bundle tag: the export is a partial record (signed notes are not included yet). */
export const PARTIAL_RECORD_TAG = {
  system: 'urn:jorapha:tag',
  code: 'partial-record',
  display: 'Partial record: clinical notes not included',
} as const;

/** Display of the rapid-test results that are findings; "invalid" is not a finding and is exported as absent data. */
export const RESULT_DISPLAY = { positive: 'Positive', negative: 'Negative' } as const;

export const DATA_ABSENT_REASON =
  'http://terminology.hl7.org/CodeSystem/data-absent-reason' as const;
