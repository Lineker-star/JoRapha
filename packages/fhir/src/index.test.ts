import { describe, expect, it } from 'vitest';

import {
  CODE_SYSTEM_URI,
  FHIR_VERSION,
  PACKAGE_NAME,
  WrongPatientError,
  birthDate,
  toAllergyIntolerance,
  toCondition,
  toDocumentReference,
  toEncounter,
  toImmunization,
  toMedicationStatement,
  toObservation,
  toPatient,
  toPatientBundle,
  type PersonRow,
} from './index';

// Synthetic data only.
const P = '11111111-1111-4111-8111-111111111111';
const OTHER = '99999999-9999-4999-8999-999999999999';
const E = '22222222-2222-4222-8222-222222222222';
const base = { row_version: 2, updated_at: '2026-12-01T10:00:00Z' };
const entry = {
  ...base,
  patient_id: P,
  encounter_id: E,
  effective_time: '2026-12-01T09:30:00Z',
  note: null,
};
const person: PersonRow = {
  given_names: 'Awa Marie',
  family_name: 'Test',
  other_names: null,
  sex: 'female',
  birth_date: '1990-04-15',
  birth_date_precision: 'exact',
};
const patient = { ...base, id: P, status: 'active', jorapha_id: 'JR-ABCD-EFGH-2' };
const display = (_s: string, code: string) => (code === 'A09' ? 'Diarrhoea' : undefined);

describe('@jorapha/fhir', () => {
  it('exposes its package name and one release setting', () => {
    expect(PACKAGE_NAME).toBe('@jorapha/fhir');
    expect(FHIR_VERSION).toBe('4.0.1');
    expect(CODE_SYSTEM_URI.icd10).toBe('http://hl7.org/fhir/sid/icd-10');
  });

  it('maps a patient with the JoRapha ID, names split, and the known birth-date precision', () => {
    const r = toPatient(patient, person);
    expect(r).toMatchObject({
      resourceType: 'Patient',
      id: P,
      meta: { versionId: '2', lastUpdated: base.updated_at },
      identifier: [{ value: 'JR-ABCD-EFGH-2' }],
      active: true,
      name: [{ family: 'Test', given: ['Awa', 'Marie'] }],
      gender: 'female',
      birthDate: '1990-04-15',
    });
    expect(birthDate({ ...person, birth_date_precision: 'year_month' })).toBe('1990-04');
    expect(birthDate({ ...person, birth_date_precision: 'estimated' })).toBe('1990');
    expect(birthDate({ ...person, birth_date_precision: 'unknown' })).toBeUndefined();
    expect(toPatient({ ...patient, status: 'merged' }, person).active).toBe(false);
    expect('identifier' in toPatient({ ...patient, jorapha_id: null }, person)).toBe(false);
  });

  it('maps an encounter, its status and class', () => {
    const e = { ...base, id: E, patient_id: P, started_at: '2026-12-01T09:00:00Z', ended_at: null };
    expect(toEncounter({ ...e, status: 'in_progress' })).toMatchObject({
      status: 'in-progress',
      class: { code: 'AMB' },
      subject: { reference: `Patient/${P}` },
      period: { start: e.started_at },
    });
    expect(toEncounter({ ...e, status: 'entered_in_error' }, true)).toMatchObject({
      status: 'entered-in-error',
      class: { code: 'VR' },
    });
  });

  it('maps a measured and a rapid-test observation', () => {
    const o = { ...entry, id: 'o1', code: 'temp', value_result: null };
    expect(toObservation({ ...o, value_quantity: 38.5, unit: '°C' })).toMatchObject({
      status: 'final',
      valueQuantity: { value: 38.5, unit: '°C' },
      code: { coding: [{ system: CODE_SYSTEM_URI['jorapha-obs'], code: 'temp' }] },
    });
    const rdt = toObservation({ ...o, value_quantity: null, value_result: 'positive', unit: null });
    expect(rdt.valueCodeableConcept?.coding[0]?.code).toBe('positive');
    expect(rdt.valueQuantity).toBeUndefined();
  });

  it('maps condition, allergy, medication and immunization statuses to FHIR codes', () => {
    const c = toCondition(
      {
        ...entry,
        id: 'c1',
        code: 'A09',
        clinical_status: 'active',
        verification_status: 'provisional',
        onset_date: null,
      },
      display,
    );
    expect(c.code.coding[0]).toEqual({
      system: CODE_SYSTEM_URI.icd10,
      code: 'A09',
      display: 'Diarrhoea',
    });
    expect(c.verificationStatus.coding[0]?.code).toBe('provisional');

    const a = toAllergyIntolerance({
      ...entry,
      id: 'a1',
      code: 'amoxicillin',
      code_system: 'jorapha-eml',
      criticality: 'unable_to_assess',
      clinical_status: 'active',
      verification_status: 'confirmed',
      reaction: 'rash',
    });
    expect(a.criticality).toBe('unable-to-assess');
    expect(a.code.coding[0]?.system).toBe(CODE_SYSTEM_URI['jorapha-eml']);
    expect(a.reaction?.[0]?.manifestation[0]?.text).toBe('rash');

    const m = toMedicationStatement({
      ...entry,
      id: 'm1',
      code: 'paracetamol-500',
      status: 'active',
      dosage_text: '1 tab x3/day',
      effective_start: '2026-12-01',
      effective_end: null,
    });
    expect(m).toMatchObject({
      status: 'active',
      effectivePeriod: { start: '2026-12-01' },
      dosage: [{ text: '1 tab x3/day' }],
    });

    const i = toImmunization({
      ...entry,
      id: 'i1',
      code: 'penta',
      status: 'not_done',
      occurrence_date: '2026-11-30',
      dose_number: 2,
      lot_number: null,
    });
    expect(i).toMatchObject({
      status: 'not-done',
      protocolApplied: [{ doseNumberPositiveInt: 2 }],
    });
    expect('lotNumber' in i).toBe(false);
  });

  it('never exports the storage path or a URL of a document', () => {
    const row = {
      ...entry,
      id: 'd1',
      code: 'lab-report',
      title: 'Report',
      content_type: 'application/pdf' as const,
      storage_path: 'patients/secret/path.pdf',
    };
    const json = JSON.stringify(toDocumentReference(row));
    expect(json).not.toContain('secret');
    expect(json).not.toContain('"url"');
  });

  it('marks amended entries so none is exported as current', () => {
    const row = {
      ...entry,
      id: 'o1',
      code: 'temp',
      value_quantity: 39,
      value_result: null,
      unit: '°C',
    };
    const fixed = toObservation(row, undefined, {
      kind: 'correction',
      replacementId: 'o2',
      reason: 'wrong unit',
    });
    expect(fixed.status).toBe('entered-in-error');
    expect(fixed.note?.at(-1)?.text).toContain('Observation/o2');
  });

  it('builds a bundle that applies amendments and links document replacements', () => {
    const doc = { ...entry, code: 'lab-report', title: 'R', content_type: 'image/png' as const };
    const cond = {
      ...entry,
      code: 'A09',
      clinical_status: 'active' as const,
      verification_status: 'confirmed' as const,
      onset_date: null,
    };
    const b = toPatientBundle(
      {
        patient,
        person,
        conditions: [{ ...cond, id: 'c1' }],
        documents: [
          { ...doc, id: 'd1' },
          { ...doc, id: 'd2' },
        ],
        amendments: [
          {
            entity_table: 'condition',
            target_id: 'c1',
            replacement_id: null,
            kind: 'entered_in_error',
            reason: 'wrong patient chart',
          },
          {
            entity_table: 'document_reference',
            target_id: 'd1',
            replacement_id: 'd2',
            kind: 'correction',
            reason: 'clearer scan',
          },
        ],
      },
      undefined,
      new Date('2026-12-21T00:00:00Z'),
    );
    expect(b).toMatchObject({ resourceType: 'Bundle', type: 'collection' });
    expect(b.entry).toHaveLength(4);
    const byId = new Map(b.entry.map((e) => [e.resource.id, e.resource]));
    expect(byId.get('c1')).toMatchObject({
      verificationStatus: { coding: [{ code: 'entered-in-error' }] },
    });
    expect(byId.get('d1')).toMatchObject({ status: 'superseded' });
    expect(byId.get('d2')).toMatchObject({
      status: 'current',
      relatesTo: [{ code: 'replaces', target: { reference: 'DocumentReference/d1' } }],
    });
  });

  it('refuses a row of another patient (denied case)', () => {
    expect(() =>
      toPatientBundle({
        patient,
        person,
        immunizations: [
          {
            ...entry,
            patient_id: OTHER,
            id: 'i9',
            code: 'bcg',
            status: 'completed',
            occurrence_date: '2026-01-01',
            dose_number: null,
            lot_number: null,
          },
        ],
      }),
    ).toThrow(WrongPatientError);
  });
});
