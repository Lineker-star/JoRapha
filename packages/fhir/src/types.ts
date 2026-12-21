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

/**
 * Either a link to a resource in the same Bundle (`urn:uuid:<id>`, matching its fullUrl) or a logical reference by
 * identifier for things we do not export as resources (the practitioner role who recorded an entry).
 */
export interface Reference {
  reference?: string;
  type?: string;
  identifier?: { system: string; value: string };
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

export interface Extension {
  url: string;
  valueBoolean: boolean;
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
  _birthDate?: { extension: Extension[] };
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
  /** Absent for a device reading (R4 Observation.performer cannot be a device). */
  performer?: Reference[];
  valueQuantity?: Quantity;
  valueCodeableConcept?: CodeableConcept;
  dataAbsentReason?: CodeableConcept;
  note?: Annotation[];
}

export interface Condition extends Base<'Condition'> {
  /** Absent when entered in error (FHIR invariant con-5). */
  clinicalStatus?: CodeableConcept;
  verificationStatus: CodeableConcept;
  code: CodeableConcept;
  subject: Reference;
  encounter: Reference;
  onsetDateTime?: string;
  recordedDate: string;
  recorder: Reference;
  note?: Annotation[];
}

export interface AllergyIntolerance extends Base<'AllergyIntolerance'> {
  /** Absent when entered in error (FHIR invariant ait-2). */
  clinicalStatus?: CodeableConcept;
  verificationStatus: CodeableConcept;
  category?: 'medication'[];
  criticality: 'low' | 'high' | 'unable-to-assess';
  code: CodeableConcept;
  patient: Reference;
  encounter: Reference;
  recordedDate: string;
  recorder: Reference;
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
  informationSource: Reference;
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
  performer: { actor: Reference }[];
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
  author: Reference[];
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
  meta: { tag: Coding[] };
  type: 'collection';
  timestamp: string;
  entry: { fullUrl: string; resource: Resource }[];
}
