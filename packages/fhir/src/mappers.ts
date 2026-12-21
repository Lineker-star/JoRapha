import {
  CODE_SYSTEM_URI,
  HL7,
  JORAPHA_ID_SYSTEM,
  RESULT_SYSTEM_URI,
  type InternalCodeSystem,
} from './config';
import type {
  AllergyIntolerance,
  Annotation,
  CodeableConcept,
  Condition,
  DocumentReference,
  Encounter,
  Immunization,
  MedicationStatement,
  Meta,
  Observation,
  Patient,
  Reference,
} from './types';

/*
 * Internal rows → FHIR R4 resources. Inputs mirror the database columns (snake_case) of patient.patient,
 * identity.person, clinical.encounter and the clinical entry tables of migration 0029. Pure functions: no I/O.
 */

/** Columns every clinical row has. */
interface RowBase {
  id: string;
  row_version: number;
  updated_at: string;
}

/** Display text for a code, from content.code_system in the reader's language; the code alone when unknown. */
export type DisplayLookup = (system: InternalCodeSystem, code: string) => string | undefined;

/**
 * How an amendment (clinical.amendment) changed an entry: corrected (a replacement row exists) or entered in error.
 * An amended entry is never exported as current (RULE-04).
 */
export interface Amended {
  kind: 'correction' | 'entered_in_error';
  /** The replacement row, for a correction. */
  replacementId?: string | null;
  reason: string;
}

export interface PersonRow {
  given_names: string;
  family_name: string;
  other_names?: string | null;
  sex: 'female' | 'male' | 'other' | 'unknown';
  birth_date: string | null;
  birth_date_precision: 'exact' | 'year_month' | 'year' | 'estimated' | 'unknown';
}

export interface PatientRow extends RowBase {
  status: string;
  jorapha_id?: string | null;
  deceased_at?: string | null;
}

export interface EncounterRow extends RowBase {
  patient_id: string;
  status: 'in_progress' | 'finished' | 'entered_in_error';
  started_at: string;
  ended_at: string | null;
}

interface EntryRow extends RowBase {
  patient_id: string;
  encounter_id: string;
  code: string;
  effective_time: string;
  note?: string | null;
}

export interface ObservationRow extends EntryRow {
  value_quantity: number | null;
  value_result: 'positive' | 'negative' | 'invalid' | null;
  unit: string | null;
}

export interface ConditionRow extends EntryRow {
  clinical_status: 'active' | 'resolved' | 'inactive';
  verification_status: 'provisional' | 'confirmed';
  onset_date: string | null;
}

export interface AllergyRow extends EntryRow {
  code_system: 'jorapha-allergen' | 'jorapha-eml';
  criticality: 'low' | 'high' | 'unable_to_assess';
  clinical_status: 'active' | 'inactive' | 'resolved';
  verification_status: 'unconfirmed' | 'confirmed';
  reaction: string | null;
}

export interface MedicationStatementRow extends EntryRow {
  status: 'active' | 'completed' | 'stopped' | 'intended';
  dosage_text: string | null;
  effective_start: string | null;
  effective_end: string | null;
}

export interface ImmunizationRow extends EntryRow {
  status: 'completed' | 'not_done';
  occurrence_date: string;
  dose_number: number | null;
  lot_number: string | null;
}

/** storage_path is deliberately absent: the private storage path never leaves the platform. */
export interface DocumentRow extends EntryRow {
  title: string;
  content_type: 'application/pdf' | 'image/jpeg' | 'image/png';
}

const noDisplay: DisplayLookup = () => undefined;

function meta(row: RowBase): Meta {
  return { versionId: String(row.row_version), lastUpdated: row.updated_at };
}

function ref(type: string, id: string): Reference {
  return { reference: `${type}/${id}` };
}

export function concept(
  system: InternalCodeSystem,
  code: string,
  display: DisplayLookup = noDisplay,
): CodeableConcept {
  const text = display(system, code);
  return {
    coding: [{ system: CODE_SYSTEM_URI[system], code, ...(text ? { display: text } : {}) }],
  };
}

function hl7(system: string, code: string): CodeableConcept {
  return { coding: [{ system, code }] };
}

/** Free-text note plus, for an amended entry, why and what replaced it. */
function notes(row: EntryRow, type: string, amended: Amended | undefined): { note?: Annotation[] } {
  const list: Annotation[] = [];
  if (row.note) list.push({ text: row.note });
  if (amended) {
    const by = amended.replacementId ? ` Replaced by ${type}/${amended.replacementId}.` : '';
    list.push({ text: `Amended (${amended.kind}): ${amended.reason}.${by}` });
  }
  return list.length ? { note: list } : {};
}

/** A date with the precision we know; FHIR allows YYYY, YYYY-MM and YYYY-MM-DD. */
export function birthDate(person: PersonRow): string | undefined {
  const d = person.birth_date;
  if (!d) return undefined;
  switch (person.birth_date_precision) {
    case 'exact':
      return d.slice(0, 10);
    case 'year_month':
      return d.slice(0, 7);
    case 'year':
    case 'estimated':
      return d.slice(0, 4);
    case 'unknown':
      return undefined;
  }
}

export function toPatient(patient: PatientRow, person: PersonRow): Patient {
  const given = [person.given_names, person.other_names ?? '']
    .flatMap((n) => n.split(/\s+/))
    .filter(Boolean);
  const born = birthDate(person);
  return {
    resourceType: 'Patient',
    id: patient.id,
    meta: meta(patient),
    ...(patient.jorapha_id
      ? { identifier: [{ system: JORAPHA_ID_SYSTEM, value: patient.jorapha_id }] }
      : {}),
    active: patient.status === 'active',
    name: [{ family: person.family_name, ...(given.length ? { given } : {}) }],
    gender: person.sex,
    ...(born ? { birthDate: born } : {}),
    ...(patient.deceased_at ? { deceasedDateTime: patient.deceased_at } : {}),
  };
}

const ENCOUNTER_STATUS = {
  in_progress: 'in-progress',
  finished: 'finished',
  entered_in_error: 'entered-in-error',
} as const;

/** Encounter class: AMB (at a facility) unless told it was a teleconsultation (VR). */
export function toEncounter(row: EncounterRow, remote = false): Encounter {
  return {
    resourceType: 'Encounter',
    id: row.id,
    meta: meta(row),
    status: ENCOUNTER_STATUS[row.status],
    class: remote
      ? { system: HL7.actCode, code: 'VR', display: 'virtual' }
      : { system: HL7.actCode, code: 'AMB', display: 'ambulatory' },
    subject: ref('Patient', row.patient_id),
    period: { start: row.started_at, ...(row.ended_at ? { end: row.ended_at } : {}) },
  };
}

export function toObservation(
  row: ObservationRow,
  display: DisplayLookup = noDisplay,
  amended?: Amended,
): Observation {
  const value =
    row.value_quantity !== null
      ? { valueQuantity: { value: row.value_quantity, ...(row.unit ? { unit: row.unit } : {}) } }
      : row.value_result !== null
        ? {
            valueCodeableConcept: {
              coding: [{ system: RESULT_SYSTEM_URI, code: row.value_result }],
            },
          }
        : {};
  return {
    resourceType: 'Observation',
    id: row.id,
    meta: meta(row),
    status: amended ? 'entered-in-error' : 'final',
    code: concept('jorapha-obs', row.code, display),
    subject: ref('Patient', row.patient_id),
    encounter: ref('Encounter', row.encounter_id),
    effectiveDateTime: row.effective_time,
    ...value,
    ...notes(row, 'Observation', amended),
  };
}

export function toCondition(
  row: ConditionRow,
  display: DisplayLookup = noDisplay,
  amended?: Amended,
): Condition {
  return {
    resourceType: 'Condition',
    id: row.id,
    meta: meta(row),
    clinicalStatus: hl7(HL7.conditionClinical, row.clinical_status),
    verificationStatus: hl7(
      HL7.conditionVerification,
      amended ? 'entered-in-error' : row.verification_status,
    ),
    code: concept('icd10', row.code, display),
    subject: ref('Patient', row.patient_id),
    encounter: ref('Encounter', row.encounter_id),
    ...(row.onset_date ? { onsetDateTime: row.onset_date } : {}),
    recordedDate: row.effective_time,
    ...notes(row, 'Condition', amended),
  };
}

export function toAllergyIntolerance(
  row: AllergyRow,
  display: DisplayLookup = noDisplay,
  amended?: Amended,
): AllergyIntolerance {
  return {
    resourceType: 'AllergyIntolerance',
    id: row.id,
    meta: meta(row),
    clinicalStatus: hl7(HL7.allergyClinical, row.clinical_status),
    verificationStatus: hl7(
      HL7.allergyVerification,
      amended ? 'entered-in-error' : row.verification_status,
    ),
    criticality: row.criticality === 'unable_to_assess' ? 'unable-to-assess' : row.criticality,
    code: concept(row.code_system, row.code, display),
    patient: ref('Patient', row.patient_id),
    encounter: ref('Encounter', row.encounter_id),
    recordedDate: row.effective_time,
    ...(row.reaction ? { reaction: [{ manifestation: [{ text: row.reaction }] }] } : {}),
    ...notes(row, 'AllergyIntolerance', amended),
  };
}

export function toMedicationStatement(
  row: MedicationStatementRow,
  display: DisplayLookup = noDisplay,
  amended?: Amended,
): MedicationStatement {
  const period = {
    ...(row.effective_start ? { start: row.effective_start } : {}),
    ...(row.effective_end ? { end: row.effective_end } : {}),
  };
  return {
    resourceType: 'MedicationStatement',
    id: row.id,
    meta: meta(row),
    status: amended ? 'entered-in-error' : row.status,
    medicationCodeableConcept: concept('jorapha-eml', row.code, display),
    subject: ref('Patient', row.patient_id),
    context: ref('Encounter', row.encounter_id),
    ...(Object.keys(period).length ? { effectivePeriod: period } : {}),
    dateAsserted: row.effective_time,
    ...(row.dosage_text ? { dosage: [{ text: row.dosage_text }] } : {}),
    ...notes(row, 'MedicationStatement', amended),
  };
}

export function toImmunization(
  row: ImmunizationRow,
  display: DisplayLookup = noDisplay,
  amended?: Amended,
): Immunization {
  return {
    resourceType: 'Immunization',
    id: row.id,
    meta: meta(row),
    status: amended ? 'entered-in-error' : row.status === 'not_done' ? 'not-done' : 'completed',
    vaccineCode: concept('jorapha-vaccine', row.code, display),
    patient: ref('Patient', row.patient_id),
    encounter: ref('Encounter', row.encounter_id),
    occurrenceDateTime: row.occurrence_date,
    recorded: row.effective_time,
    ...(row.lot_number ? { lotNumber: row.lot_number } : {}),
    ...(row.dose_number ? { protocolApplied: [{ doseNumberPositiveInt: row.dose_number }] } : {}),
    ...notes(row, 'Immunization', amended),
  };
}

/**
 * The document's metadata only: no URL, no storage path. Whoever exports the bytes does it separately, through the
 * same access checks as the app. A corrected document is "superseded"; its replacement says what it replaces.
 */
export function toDocumentReference(
  row: DocumentRow,
  display: DisplayLookup = noDisplay,
  amended?: Amended,
  replaces?: string,
): DocumentReference {
  return {
    resourceType: 'DocumentReference',
    id: row.id,
    meta: meta(row),
    status: !amended
      ? 'current'
      : amended.kind === 'correction'
        ? 'superseded'
        : 'entered-in-error',
    ...(replaces
      ? { relatesTo: [{ code: 'replaces', target: ref('DocumentReference', replaces) }] }
      : {}),
    type: concept('jorapha-doc', row.code, display),
    subject: ref('Patient', row.patient_id),
    date: row.effective_time,
    description: row.title,
    content: [{ attachment: { contentType: row.content_type, title: row.title } }],
    context: { encounter: [ref('Encounter', row.encounter_id)] },
  };
}
