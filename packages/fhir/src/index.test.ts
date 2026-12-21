import { describe, expect, it } from 'vitest';

import {
  BIRTH_DATE_ESTIMATED_EXTENSION,
  CODE_SYSTEM_URI,
  FHIR_VERSION,
  MissingEncounterError,
  MissingReplacementError,
  PACKAGE_NAME,
  PARTIAL_RECORD_TAG,
  PRACTITIONER_ROLE_ID_SYSTEM,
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
  type AmendmentRow,
  type PersonRow,
} from './index';

// Synthetic data only.
const P = '11111111-1111-4111-8111-111111111111';
const OTHER = '99999999-9999-4999-8999-999999999999';
const E = '22222222-2222-4222-8222-222222222222';
const PERSON = '33333333-3333-4333-8333-333333333333';
const ROLE = '44444444-4444-4444-8444-444444444444';
const base = { row_version: 2, updated_at: '2026-12-01T10:00:00Z' };
const entry = {
  ...base,
  patient_id: P,
  encounter_id: E,
  effective_time: '2026-12-01T09:30:00Z',
  recorded_by_role_id: ROLE,
  note: null,
};
const person: PersonRow = {
  id: PERSON,
  given_names: 'Awa Marie',
  family_name: 'Test',
  other_names: null,
  sex: 'female',
  birth_date: '1990-04-15',
  birth_date_precision: 'exact',
};
const patient = {
  ...base,
  id: P,
  person_id: PERSON,
  status: 'active',
  jorapha_id: 'JR-ABCD-EFGH-2',
};
const encounter = {
  ...base,
  id: E,
  patient_id: P,
  status: 'finished' as const,
  started_at: '2026-12-01T09:00:00Z',
  ended_at: null,
};
const cond = {
  ...entry,
  id: 'c1',
  code: 'A09',
  clinical_status: 'active' as const,
  verification_status: 'confirmed' as const,
  onset_date: null,
};
const allergy = {
  ...entry,
  id: 'a1',
  code: 'amoxicillin',
  code_system: 'jorapha-eml' as const,
  criticality: 'unable_to_assess' as const,
  clinical_status: 'active' as const,
  verification_status: 'confirmed' as const,
  reaction: 'rash',
};
const obs = {
  ...entry,
  id: 'o1',
  code: 'temp',
  value_result: null,
  source: 'clinician' as const,
};
const amendment = (over: Partial<AmendmentRow>): AmendmentRow => ({
  id: 'am1',
  patient_id: P,
  entity_table: 'condition',
  target_id: 'c1',
  replacement_id: null,
  kind: 'entered_in_error',
  reason: 'wrong chart',
  author_role_id: ROLE,
  ...over,
});
const display = (_s: string, code: string) => (code === 'A09' ? 'Diarrhoea' : undefined);
const erroneous = { kind: 'entered_in_error' as const, reason: 'wrong chart', authorRoleId: ROLE };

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
    expect(r._birthDate).toBeUndefined();
    expect(birthDate({ ...person, birth_date_precision: 'year_month' })).toBe('1990-04');
    expect(birthDate({ ...person, birth_date_precision: 'unknown' })).toBeUndefined();
    expect(toPatient({ ...patient, status: 'merged' }, person).active).toBe(false);
    expect('identifier' in toPatient({ ...patient, jorapha_id: null }, person)).toBe(false);
  });

  it('flags an estimated birth year so it is not read as known', () => {
    const r = toPatient(patient, { ...person, birth_date_precision: 'estimated' });
    expect(r.birthDate).toBe('1990');
    expect(r._birthDate?.extension).toEqual([
      { url: BIRTH_DATE_ESTIMATED_EXTENSION, valueBoolean: true },
    ]);
  });

  it('maps an encounter, its status and class, with in-bundle references', () => {
    expect(toEncounter({ ...encounter, status: 'in_progress' })).toMatchObject({
      status: 'in-progress',
      class: { code: 'AMB' },
      subject: { reference: `urn:uuid:${P}`, type: 'Patient' },
      period: { start: encounter.started_at },
    });
    expect(toEncounter({ ...encounter, status: 'entered_in_error' }, true)).toMatchObject({
      status: 'entered-in-error',
      class: { code: 'VR' },
    });
  });

  it('maps measured and rapid-test observations; an invalid test is absent data, not a finding', () => {
    expect(toObservation({ ...obs, value_quantity: 38.5, unit: '°C' })).toMatchObject({
      status: 'final',
      valueQuantity: { value: 38.5, unit: '°C' },
      code: { coding: [{ system: CODE_SYSTEM_URI['jorapha-obs'], code: 'temp' }] },
      performer: [{ identifier: { system: PRACTITIONER_ROLE_ID_SYSTEM, value: ROLE } }],
    });
    const pos = toObservation({
      ...obs,
      value_quantity: null,
      value_result: 'positive',
      unit: null,
    });
    expect(pos.valueCodeableConcept).toMatchObject({
      coding: [{ code: 'positive', display: 'Positive' }],
      text: 'Positive',
    });
    const bad = toObservation({
      ...obs,
      value_quantity: null,
      value_result: 'invalid',
      unit: null,
    });
    expect(bad.valueCodeableConcept).toBeUndefined();
    expect(bad.valueQuantity).toBeUndefined();
    expect(bad.dataAbsentReason?.coding[0]?.code).toBe('error');
  });

  it('never credits a patient-reported or device value to the clinician', () => {
    const value = { ...obs, value_quantity: 37, unit: '°C' };
    const told = toObservation({ ...value, source: 'patient_reported' });
    expect(told.performer).toEqual([{ reference: `urn:uuid:${P}`, type: 'Patient' }]);
    expect(told.note?.[0]?.text).toContain('Reported by the patient');
    const device = toObservation({ ...value, source: 'device' });
    expect(device.performer).toBeUndefined();
    expect(device.note?.[0]?.text).toContain('Measured by a device');
  });

  it('maps condition, allergy, medication and immunization statuses, with who recorded them', () => {
    const c = toCondition({ ...cond, verification_status: 'provisional' }, display);
    expect(c.code.coding[0]).toEqual({
      system: CODE_SYSTEM_URI.icd10,
      code: 'A09',
      display: 'Diarrhoea',
    });
    expect(c.clinicalStatus?.coding[0]?.code).toBe('active');
    expect(c.verificationStatus.coding[0]?.code).toBe('provisional');
    expect(c.recorder.identifier?.value).toBe(ROLE);

    const a = toAllergyIntolerance(allergy);
    expect(a.criticality).toBe('unable-to-assess');
    expect(a.category).toEqual(['medication']);
    expect(a.code.coding[0]?.system).toBe(CODE_SYSTEM_URI['jorapha-eml']);
    expect(a.reaction?.[0]?.manifestation[0]?.text).toBe('rash');
    expect(
      toAllergyIntolerance({ ...allergy, code_system: 'jorapha-allergen' }).category,
    ).toBeUndefined();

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
      informationSource: { type: 'PractitionerRole' },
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

  it('never exports an amended entry as current, and keeps who amended it and why', () => {
    const fixed = toObservation({ ...obs, value_quantity: 39, unit: '°C' }, undefined, {
      kind: 'correction',
      replacementId: 'o2',
      reason: 'wrong unit',
      authorRoleId: ROLE,
    });
    expect(fixed.status).toBe('entered-in-error');
    expect(fixed.note?.at(-1)?.text).toContain('urn:uuid:o2');
    expect(fixed.note?.at(-1)?.text).toContain(ROLE);

    // No clinical status at all, so no system can list it as active (con-5, ait-2).
    const c = toCondition(cond, undefined, erroneous);
    expect(c.clinicalStatus).toBeUndefined();
    expect(c.verificationStatus.coding[0]?.code).toBe('entered-in-error');
    const a = toAllergyIntolerance(allergy, undefined, erroneous);
    expect(a.clinicalStatus).toBeUndefined();
    expect(a.verificationStatus.coding[0]?.code).toBe('entered-in-error');
  });

  it('builds a tagged partial bundle that applies amendments and links document replacements', () => {
    const doc = { ...entry, code: 'lab-report', title: 'R', content_type: 'image/png' as const };
    const b = toPatientBundle(
      {
        patient,
        person,
        encounters: [encounter],
        conditions: [cond],
        documents: [
          { ...doc, id: 'd1' },
          { ...doc, id: 'd2' },
        ],
        amendments: [
          amendment({}),
          amendment({
            id: 'am2',
            entity_table: 'document_reference',
            target_id: 'd1',
            replacement_id: 'd2',
            kind: 'correction',
            reason: 'clearer scan',
          }),
        ],
      },
      undefined,
      new Date('2026-12-21T00:00:00Z'),
    );
    expect(b).toMatchObject({
      resourceType: 'Bundle',
      type: 'collection',
      meta: { tag: [PARTIAL_RECORD_TAG] },
    });
    expect(b.entry).toHaveLength(5);
    for (const e of b.entry) expect(e.fullUrl).toBe(`urn:uuid:${e.resource.id}`);
    const byId = new Map(b.entry.map((e) => [e.resource.id, e.resource]));
    expect(byId.get('c1')).toMatchObject({
      verificationStatus: { coding: [{ code: 'entered-in-error' }] },
    });
    expect(byId.get('c1')).not.toHaveProperty('clinicalStatus');
    expect(byId.get('d1')).toMatchObject({ status: 'superseded' });
    expect(byId.get('d2')).toMatchObject({
      status: 'current',
      relatesTo: [{ code: 'replaces', target: { reference: 'urn:uuid:d1' } }],
    });
  });

  describe('wrong-patient protection (denied cases)', () => {
    const imm = {
      ...entry,
      id: 'i9',
      code: 'bcg',
      status: 'completed' as const,
      occurrence_date: '2026-01-01',
      dose_number: null,
      lot_number: null,
    };

    it('refuses a clinical row of another patient', () => {
      expect(() =>
        toPatientBundle({
          patient,
          person,
          encounters: [encounter],
          immunizations: [{ ...imm, patient_id: OTHER }],
          amendments: [],
        }),
      ).toThrow(WrongPatientError);
    });

    it("refuses another person's name and birth date", () => {
      expect(() =>
        toPatientBundle({ patient, person: { ...person, id: OTHER }, amendments: [] }),
      ).toThrow(WrongPatientError);
    });

    it('refuses an amendment of another patient', () => {
      expect(() =>
        toPatientBundle({ patient, person, amendments: [amendment({ patient_id: OTHER })] }),
      ).toThrow(WrongPatientError);
    });

    it('refuses an encounter of another patient, and an entry whose encounter is not in the record', () => {
      expect(() =>
        toPatientBundle({
          patient,
          person,
          encounters: [{ ...encounter, patient_id: OTHER }],
          amendments: [],
        }),
      ).toThrow(WrongPatientError);
      expect(() =>
        toPatientBundle({ patient, person, immunizations: [imm], amendments: [] }),
      ).toThrow(MissingEncounterError);
    });

    it('refuses a correction whose replacement is not in the record', () => {
      expect(() =>
        toPatientBundle({
          patient,
          person,
          encounters: [encounter],
          allergies: [allergy],
          amendments: [
            amendment({
              entity_table: 'allergy_intolerance',
              target_id: 'a1',
              replacement_id: 'a2',
              kind: 'correction',
            }),
          ],
        }),
      ).toThrow(MissingReplacementError);
    });

    it('names only the table and row in the error, never a name or a clinical value', () => {
      expect(() =>
        toPatientBundle({
          patient,
          person,
          encounters: [encounter],
          immunizations: [{ ...imm, patient_id: OTHER }],
          amendments: [],
        }),
      ).toThrow('immunization i9 belongs to another patient');
    });
  });
});
