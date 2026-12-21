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
import type { Bundle, Resource } from './types';

/** One row of clinical.amendment. */
export interface AmendmentRow {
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
  amendments?: AmendmentRow[];
}

export class WrongPatientError extends Error {
  constructor(table: string, id: string) {
    super(`${table} ${id} belongs to another patient`);
    this.name = 'WrongPatientError';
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
  const check = <T extends { id: string; patient_id: string }>(table: string, rows?: T[]): T[] => {
    for (const r of rows ?? []) if (r.patient_id !== pid) throw new WrongPatientError(table, r.id);
    return rows ?? [];
  };
  const amended = new Map<string, Amended>();
  const replaces = new Map<string, string>();
  for (const a of record.amendments ?? []) {
    amended.set(`${a.entity_table}:${a.target_id}`, {
      kind: a.kind,
      replacementId: a.replacement_id,
      reason: a.reason,
    });
    if (a.replacement_id) replaces.set(`${a.entity_table}:${a.replacement_id}`, a.target_id);
  }
  const of = (table: AmendmentRow['entity_table'], id: string) => amended.get(`${table}:${id}`);

  const resources: Resource[] = [
    toPatient(record.patient, record.person),
    ...check('encounter', record.encounters).map((e) =>
      toEncounter(e, record.remoteEncounterIds?.has(e.id) ?? false),
    ),
    ...check('observation', record.observations).map((r) =>
      toObservation(r, display, of('observation', r.id)),
    ),
    ...check('condition', record.conditions).map((r) =>
      toCondition(r, display, of('condition', r.id)),
    ),
    ...check('allergy_intolerance', record.allergies).map((r) =>
      toAllergyIntolerance(r, display, of('allergy_intolerance', r.id)),
    ),
    ...check('medication_statement', record.medications).map((r) =>
      toMedicationStatement(r, display, of('medication_statement', r.id)),
    ),
    ...check('immunization', record.immunizations).map((r) =>
      toImmunization(r, display, of('immunization', r.id)),
    ),
    ...check('document_reference', record.documents).map((r) =>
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
    type: 'collection',
    timestamp: now.toISOString(),
    entry: resources.map((resource) => ({
      fullUrl: `urn:uuid:${resource.id}`,
      resource,
    })),
  };
}
