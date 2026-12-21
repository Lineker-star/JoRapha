import {
  toAllergyIntolerance,
  toCondition,
  toDocumentReference,
  toEncounter,
  toImmunization,
  toMedicationStatement,
  toObservation,
  toPatient,
  type AllergyRow,
  type Amended,
  type ConditionRow,
  type DisplayLookup,
  type DocumentRow,
  type EncounterRow,
  type ImmunizationRow,
  type MedicationStatementRow,
  type ObservationRow,
  type PatientRow,
  type PersonRow,
} from './mappers';
import { PARTIAL_RECORD_TAG } from './config';
import type { Bundle, Resource } from './types';

/** One row of clinical.amendment. */
export interface AmendmentRow {
  id: string;
  patient_id: string;
  entity_table:
    | 'observation'
    | 'condition'
    | 'allergy_intolerance'
    | 'medication_statement'
    | 'immunization'
    | 'document_reference'
    | 'note';
  target_id: string;
  replacement_id: string | null;
  kind: 'correction' | 'entered_in_error';
  reason: string;
  author_role_id: string;
}

/** Everything one patient's record export holds. Rows come from reads the caller is already allowed to make. */
export interface PatientRecord {
  patient: PatientRow;
  person: PersonRow;
  encounters?: EncounterRow[];
  /** Encounter ids that were teleconsultations (class VR); the rest are AMB. */
  remoteEncounterIds?: ReadonlySet<string>;
  observations?: ObservationRow[];
  conditions?: ConditionRow[];
  allergies?: AllergyRow[];
  medications?: MedicationStatementRow[];
  immunizations?: ImmunizationRow[];
  documents?: DocumentRow[];
  /** Required (empty when none): leaving amendments out would export corrected entries as current (RULE-04). */
  amendments: AmendmentRow[];
}

export class WrongPatientError extends Error {
  constructor(table: string, id: string) {
    super(`${table} ${id} belongs to another patient`);
    this.name = 'WrongPatientError';
  }
}

/** An entry points at an encounter that is not among this patient's encounters passed in. */
export class MissingEncounterError extends Error {
  constructor(table: string, id: string) {
    super(`${table} ${id} points at an encounter outside this record`);
    this.name = 'MissingEncounterError';
  }
}

/** A correction whose replacement row is not in the record: exporting it would lose the corrected entry. */
export class MissingReplacementError extends Error {
  constructor(table: string, amendmentId: string) {
    super(`${table} correction ${amendmentId} has no replacement in this record`);
    this.name = 'MissingReplacementError';
  }
}

/**
 * A FHIR "collection" Bundle of one patient's record. Refuses rows of another patient (wrong-patient protection), and
 * applies amendments so a corrected or erroneous entry is never exported as current (RULE-04). Notes are not
 * exported: their FHIR form (Composition or DocumentReference) waits for the profile decision in ADR-006.
 */
export function toPatientBundle(
  record: PatientRecord,
  display?: DisplayLookup,
  now: Date = new Date(),
): Bundle {
  const pid = record.patient.id;
  // Every input is checked before anything is mapped: the person, every row, every amendment, and every entry's
  // encounter, which must be one of this patient's encounters passed in (no dangling or foreign references).
  if (record.person.id !== record.patient.person_id) {
    throw new WrongPatientError('person', record.person.id);
  }
  const check = <T extends { id: string; patient_id: string }>(table: string, rows?: T[]): T[] => {
    for (const r of rows ?? []) if (r.patient_id !== pid) throw new WrongPatientError(table, r.id);
    return rows ?? [];
  };
  const encounters = check('encounter', record.encounters);
  const encounterIds = new Set(encounters.map((e) => e.id));
  const entries = <T extends { id: string; patient_id: string; encounter_id: string }>(
    table: string,
    rows?: T[],
  ): T[] => {
    const checked = check(table, rows);
    for (const r of checked) {
      if (!encounterIds.has(r.encounter_id)) throw new MissingEncounterError(table, r.id);
    }
    return checked;
  };
  const rows = {
    observation: entries('observation', record.observations),
    condition: entries('condition', record.conditions),
    allergy_intolerance: entries('allergy_intolerance', record.allergies),
    medication_statement: entries('medication_statement', record.medications),
    immunization: entries('immunization', record.immunizations),
    document_reference: entries('document_reference', record.documents),
  };
  const amended = new Map<string, Amended>();
  const replaces = new Map<string, string>();
  for (const a of check('amendment', record.amendments)) {
    // A correction is a linked pair: its replacement must be exported too, or the corrected entry would vanish
    // (for an allergy, the receiver would see none). Notes are not exported, so their amendments are not checked.
    if (a.kind === 'correction' && a.entity_table !== 'note') {
      const table = rows[a.entity_table] as { id: string }[];
      if (!table.some((r) => r.id === a.replacement_id)) {
        throw new MissingReplacementError(a.entity_table, a.id);
      }
    }
    amended.set(`${a.entity_table}:${a.target_id}`, {
      kind: a.kind,
      replacementId: a.replacement_id,
      reason: a.reason,
      authorRoleId: a.author_role_id,
    });
    if (a.replacement_id) replaces.set(`${a.entity_table}:${a.replacement_id}`, a.target_id);
  }
  const of = (table: AmendmentRow['entity_table'], id: string) => amended.get(`${table}:${id}`);

  const resources: Resource[] = [
    toPatient(record.patient, record.person),
    ...encounters.map((e) => toEncounter(e, record.remoteEncounterIds?.has(e.id) ?? false)),
    ...rows.observation.map((r) => toObservation(r, display, of('observation', r.id))),
    ...rows.condition.map((r) => toCondition(r, display, of('condition', r.id))),
    ...rows.allergy_intolerance.map((r) =>
      toAllergyIntolerance(r, display, of('allergy_intolerance', r.id)),
    ),
    ...rows.medication_statement.map((r) =>
      toMedicationStatement(r, display, of('medication_statement', r.id)),
    ),
    ...rows.immunization.map((r) => toImmunization(r, display, of('immunization', r.id))),
    ...rows.document_reference.map((r) =>
      toDocumentReference(
        r,
        display,
        of('document_reference', r.id),
        replaces.get(`document_reference:${r.id}`),
      ),
    ),
  ];

  return {
    resourceType: 'Bundle',
    // Signed notes are not exported yet: the receiver must not take this for the whole record.
    meta: { tag: [{ ...PARTIAL_RECORD_TAG }] },
    type: 'collection',
    timestamp: now.toISOString(),
    entry: resources.map((resource) => ({
      fullUrl: `urn:uuid:${resource.id}`,
      resource,
    })),
  };
}
