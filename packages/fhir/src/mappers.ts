import {
  BIRTH_DATE_ESTIMATED_EXTENSION,
  CODE_SYSTEM_URI,
  DATA_ABSENT_REASON,
  HL7,
  JORAPHA_ID_SYSTEM,
  PRACTITIONER_ROLE_ID_SYSTEM,
  RESULT_DISPLAY,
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
 * References between exported resources use `urn:uuid:<id>`, the fullUrl of each Bundle entry, so a receiver
 * resolves them inside the Bundle and never against its own server.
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
  /** provider.practitioner_role id of who made the amendment. */
  authorRoleId: string;
}

export interface PersonRow {
  id: string;
  given_names: string;
  family_name: string;
  other_names?: string | null;
  sex: 'female' | 'male' | 'other' | 'unknown';
  birth_date: string | null;
  birth_date_precision: 'exact' | 'year_month' | 'year' | 'estimated' | 'unknown';
}

export interface PatientRow extends RowBase {
  person_id: string;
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
  /** Who recorded it (provider.practitioner_role). */
  recorded_by_role_id: string;
  note?: string | null;
}

export interface ObservationRow extends EntryRow {
  /** Who produced the value; the clinician's role stays the recorder in every case. */
  source: 'clinician' | 'patient_reported' | 'device';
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

/** A resource in the same Bundle. */
export function ref(type: string, id: string): Reference {
  return { reference: `urn:uuid:${id}`, type };
}

/** The practitioner role who recorded or amended an entry, by identifier (not exported as a resource). */
export function roleRef(roleId: string): Reference {
  return {
    type: 'PractitionerRole',
    identifier: { system: PRACTITIONER_ROLE_ID_SYSTEM, value: roleId },
  };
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

/** Free-text note plus, for an amended entry, who amended it, why, and what replaced it. */
function notes(
  row: EntryRow,
  amended: Amended | undefined,
  extra?: string,
): { note?: Annotation[] } {
  const list: Annotation[] = [];
  if (extra) list.push({ text: extra });
  if (row.note) list.push({ text: row.note });
  if (amended) {
    const by = amended.replacementId ? ` Replaced by urn:uuid:${amended.replacementId}.` : '';
    list.push({
      text: `Amended (${amended.kind}) by PractitionerRole ${amended.authorRoleId}: ${amended.reason}.${by}`,
    });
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
    // An estimated year is flagged, so a receiver does not treat the age as known.
    ...(born && person.birth_date_precision === 'estimated'
      ? { _birthDate: { extension: [{ url: BIRTH_DATE_ESTIMATED_EXTENSION, valueBoolean: true }] } }
      : {}),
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

/**
 * A measured value, a rapid-test finding (positive or negative, with its display), or, for an invalid rapid test,
 * no value and a data-absent reason: an invalid test is not a finding and must not read as one.
 */
function observationValue(
  row: ObservationRow,
): Pick<Observation, 'valueQuantity' | 'valueCodeableConcept' | 'dataAbsentReason'> {
  if (row.value_quantity !== null) {
    return {
      valueQuantity: { value: row.value_quantity, ...(row.unit ? { unit: row.unit } : {}) },
    };
  }
  if (row.value_result === 'invalid') {
    return {
      dataAbsentReason: {
        coding: [{ system: DATA_ABSENT_REASON, code: 'error', display: 'Error' }],
        text: 'Invalid test: no valid result',
      },
    };
  }
  if (row.value_result) {
    const display = RESULT_DISPLAY[row.value_result];
    return {
      valueCodeableConcept: {
        coding: [{ system: RESULT_SYSTEM_URI, code: row.value_result, display }],
        text: display,
      },
    };
  }
  return {};
}

/**
 * Who performed the observation follows its source: the clinician, the patient (patient-reported), or nobody for a
 * device reading. A value the patient reported or a device produced is never credited to the clinician.
 */
function observationSource(row: ObservationRow): Pick<Observation, 'performer'> {
  if (row.source === 'clinician') return { performer: [roleRef(row.recorded_by_role_id)] };
  if (row.source === 'patient_reported') return { performer: [ref('Patient', row.patient_id)] };
  return {};
}

function sourceNote(row: ObservationRow): string | undefined {
  if (row.source === 'patient_reported') {
    return `Reported by the patient; recorded by PractitionerRole ${row.recorded_by_role_id}.`;
  }
  if (row.source === 'device') {
    return `Measured by a device; recorded by PractitionerRole ${row.recorded_by_role_id}.`;
  }
  return undefined;
}

export function toObservation(
  row: ObservationRow,
  display: DisplayLookup = noDisplay,
  amended?: Amended,
): Observation {
  return {
    resourceType: 'Observation',
    id: row.id,
    meta: meta(row),
    status: amended ? 'entered-in-error' : 'final',
    code: concept('jorapha-obs', row.code, display),
    subject: ref('Patient', row.patient_id),
    encounter: ref('Encounter', row.encounter_id),
    effectiveDateTime: row.effective_time,
    ...observationSource(row),
    ...observationValue(row),
    ...notes(row, amended, sourceNote(row)),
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
    // An amended condition has no clinical status (con-5): it must never appear on an active problem list.
    ...(amended ? {} : { clinicalStatus: hl7(HL7.conditionClinical, row.clinical_status) }),
    verificationStatus: hl7(
      HL7.conditionVerification,
      amended ? 'entered-in-error' : row.verification_status,
    ),
    code: concept('icd10', row.code, display),
    subject: ref('Patient', row.patient_id),
    encounter: ref('Encounter', row.encounter_id),
    ...(row.onset_date ? { onsetDateTime: row.onset_date } : {}),
    recordedDate: row.effective_time,
    recorder: roleRef(row.recorded_by_role_id),
    ...notes(row, amended),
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
    // An amended allergy has no clinical status (ait-2): it must never appear on an active allergy list.
    ...(amended ? {} : { clinicalStatus: hl7(HL7.allergyClinical, row.clinical_status) }),
    verificationStatus: hl7(
      HL7.allergyVerification,
      amended ? 'entered-in-error' : row.verification_status,
    ),
    // A code from the essential-medicines list is a medication allergy.
    ...(row.code_system === 'jorapha-eml' ? { category: ['medication' as const] } : {}),
    criticality: row.criticality === 'unable_to_assess' ? 'unable-to-assess' : row.criticality,
    code: concept(row.code_system, row.code, display),
    patient: ref('Patient', row.patient_id),
    encounter: ref('Encounter', row.encounter_id),
    recordedDate: row.effective_time,
    recorder: roleRef(row.recorded_by_role_id),
    ...(row.reaction ? { reaction: [{ manifestation: [{ text: row.reaction }] }] } : {}),
    ...notes(row, amended),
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
    informationSource: roleRef(row.recorded_by_role_id),
    ...(row.dosage_text ? { dosage: [{ text: row.dosage_text }] } : {}),
    ...notes(row, amended),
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
    performer: [{ actor: roleRef(row.recorded_by_role_id) }],
    ...(row.lot_number ? { lotNumber: row.lot_number } : {}),
    ...(row.dose_number ? { protocolApplied: [{ doseNumberPositiveInt: row.dose_number }] } : {}),
    ...notes(row, amended),
  };
}

/**
 * The document's metadata only: no URL, no storage path. Whoever exports the bytes does it separately, through the
 * same access checks as the app. A corrected document is "superseded"; its replacement says what it replaces.
 * R4 DocumentReference has no note: an amendment's reason travels in the description.
 */
export function toDocumentReference(
  row: DocumentRow,
  display: DisplayLookup = noDisplay,
  amended?: Amended,
  replaces?: string,
): DocumentReference {
  const why = amended
    ? ` [Amended (${amended.kind}) by PractitionerRole ${amended.authorRoleId}: ${amended.reason}]`
    : '';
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
    author: [roleRef(row.recorded_by_role_id)],
    description: `${row.title}${why}`,
    content: [{ attachment: { contentType: row.content_type, title: row.title } }],
    context: { encounter: [ref('Encounter', row.encounter_id)] },
  };
}
