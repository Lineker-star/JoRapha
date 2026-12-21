/**
 * The small part of FHIR R4 that we produce. Hand-written on purpose (no dependency): only the fields we fill.
 * Optional fields are left out rather than set to undefined, so the JSON stays clean.
 */

export interface Coding {
  system: string;
  code: string;
  display?: string;
}

export interface CodeableConcept {
  coding: Coding[];
  text?: string;
}

export interface Reference {
  reference: string;
}

export interface Annotation {
  text: string;
}

export interface Quantity {
  value: number;
  unit?: string;
}

export interface Meta {
  versionId: string;
  lastUpdated: string;
}

interface Base<T extends string> {
  resourceType: T;
  id: string;
  meta: Meta;
}

export interface Patient extends Base<'Patient'> {
  identifier?: { system: string; value: string }[];
  active: boolean;
  name: { family: string; given?: string[] }[];
  gender: 'male' | 'female' | 'other' | 'unknown';
  birthDate?: string;
  deceasedDateTime?: string;
}

export interface Encounter extends Base<'Encounter'> {
  status: 'in-progress' | 'finished' | 'entered-in-error';
  class: Coding;
  subject: Reference;
  period: { start: string; end?: string };
}

export interface Observation extends Base<'Observation'> {
  status: 'final' | 'entered-in-error';
  code: CodeableConcept;
  subject: Reference;
  encounter: Reference;
  effectiveDateTime: string;
  valueQuantity?: Quantity;
  valueCodeableConcept?: CodeableConcept;
  note?: Annotation[];
}

export interface Condition extends Base<'Condition'> {
  clinicalStatus: CodeableConcept;
  verificationStatus: CodeableConcept;
  code: CodeableConcept;
  subject: Reference;
  encounter: Reference;
  onsetDateTime?: string;
  recordedDate: string;
  note?: Annotation[];
}

export interface AllergyIntolerance extends Base<'AllergyIntolerance'> {
  clinicalStatus: CodeableConcept;
  verificationStatus: CodeableConcept;
  criticality: 'low' | 'high' | 'unable-to-assess';
  code: CodeableConcept;
  patient: Reference;
  encounter: Reference;
  recordedDate: string;
  /** Free-text reaction: manifestation as text only (FHIR forbids empty arrays, and reactions are not coded yet). */
  reaction?: { manifestation: { text: string }[] }[];
  note?: Annotation[];
}

export interface MedicationStatement extends Base<'MedicationStatement'> {
  status: 'active' | 'completed' | 'stopped' | 'intended' | 'entered-in-error';
  medicationCodeableConcept: CodeableConcept;
  subject: Reference;
  context: Reference;
  effectivePeriod?: { start?: string; end?: string };
  dateAsserted: string;
  dosage?: { text: string }[];
  note?: Annotation[];
}

export interface Immunization extends Base<'Immunization'> {
  status: 'completed' | 'not-done' | 'entered-in-error';
  vaccineCode: CodeableConcept;
  patient: Reference;
  encounter: Reference;
  occurrenceDateTime: string;
  recorded: string;
  lotNumber?: string;
  protocolApplied?: { doseNumberPositiveInt: number }[];
  note?: Annotation[];
}

export interface DocumentReference extends Base<'DocumentReference'> {
  status: 'current' | 'superseded' | 'entered-in-error';
  relatesTo?: { code: 'replaces'; target: Reference }[];
  type: CodeableConcept;
  subject: Reference;
  date: string;
  description: string;
  content: { attachment: { contentType: string; title: string } }[];
  context: { encounter: Reference[] };
}

export type Resource =
  | Patient
  | Encounter
  | Observation
  | Condition
  | AllergyIntolerance
  | MedicationStatement
  | Immunization
  | DocumentReference;

export interface Bundle {
  resourceType: 'Bundle';
  type: 'collection';
  timestamp: string;
  entry: { fullUrl: string; resource: Resource }[];
}
