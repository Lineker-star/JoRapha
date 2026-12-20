import { describe, expect, it } from 'vitest';

import {
  ageInYears,
  ageIsApproximate,
  ageLabel,
  byConsultationOrder,
  type Chart,
  clinicalErrorKey,
  codeText,
  noteVersions,
} from './rules';

describe('ageInYears', () => {
  const today = new Date('2026-12-11T10:00:00Z');
  it('counts full years for an exact date', () => {
    expect(ageInYears('1990-05-01', 'exact', today)).toBe(36);
    expect(ageInYears('1990-12-12', 'exact', today)).toBe(35);
    expect(ageInYears('1990-12-11', 'exact', today)).toBe(36);
  });
  it('uses the month when only month and year are known', () => {
    expect(ageInYears('1990-12-01', 'year_month', today)).toBe(36);
    expect(ageInYears('1991-01-01', 'year_month', today)).toBe(35);
  });
  it('is approximate for a year or an estimate', () => {
    expect(ageInYears('1990-01-01', 'year', today)).toBe(36);
    expect(ageIsApproximate('year')).toBe(true);
    expect(ageIsApproximate('estimated')).toBe(true);
    expect(ageIsApproximate('exact')).toBe(false);
  });
  it('never invents an age', () => {
    expect(ageInYears(null, 'exact', today)).toBeNull();
    expect(ageInYears('1990-01-01', 'unknown', today)).toBeNull();
    expect(ageInYears('not-a-date', 'exact', today)).toBeNull();
    expect(ageInYears('2030-01-01', 'exact', today)).toBeNull();
  });
});

describe('clinicalErrorKey', () => {
  it('maps database codes to translated messages', () => {
    expect(clinicalErrorKey({ message: 'SIGNED_NOTE_IMMUTABLE' })).toBe('signedNoteImmutable');
    expect(clinicalErrorKey({ message: 'IDENTITY_NOT_CONFIRMED' })).toBe('identityNotConfirmed');
    expect(clinicalErrorKey({ message: 'VALUE_OUT_OF_RANGE' })).toBe('valueOutOfRange');
    expect(clinicalErrorKey({ message: 'ID_EXISTS' })).toBe('tryAgain');
  });
  it('falls back without leaking technical text', () => {
    expect(clinicalErrorKey({ code: '42501', message: 'permission denied for table x' })).toBe(
      'notAllowed',
    );
    expect(clinicalErrorKey({ code: 'PT429' })).toBe('rateLimited');
    expect(clinicalErrorKey({ message: 'constructor' })).toBe('tryAgain');
    expect(clinicalErrorKey({})).toBe('tryAgain');
  });
});

describe('codeText', () => {
  const code = { code: 'B54', display_fr: 'Paludisme', display_en: 'Malaria' };
  it('shows the reader language', () => {
    expect(codeText(code, 'fr')).toBe('Paludisme');
    expect(codeText(code, 'en')).toBe('Malaria');
    expect(codeText(null, 'en')).toBe('');
  });
});

describe('noteVersions', () => {
  type Note = Chart['encounters'][number]['notes'][number];
  const note = (id: string, extra: Partial<Note> = {}): Note => ({
    id,
    status: 'signed',
    body: id,
    signed_at: '2026-12-11T09:00:00Z',
    amends_id: null,
    author: 'Dr A',
    entered_in_error: false,
    amended_by: null,
    ...extra,
  });
  it('shows the latest version with the versions it replaced', () => {
    const list = [
      note('v1', { amended_by: 'v2' }),
      note('v2', { amends_id: 'v1', amended_by: 'v3' }),
      note('v3', { amends_id: 'v2' }),
      note('other'),
    ];
    const result = noteVersions(list);
    expect(result.map((r) => r.note.id)).toEqual(['v3', 'other']);
    expect(result[0]!.history.map((h) => h.id)).toEqual(['v2', 'v1']);
  });
  it('keeps a note marked in error visible (it has no replacement)', () => {
    const result = noteVersions([note('x', { entered_in_error: true })]);
    expect(result).toHaveLength(1);
  });
});

describe('ageLabel', () => {
  const today = new Date('2026-12-11T10:00:00Z');
  it('never shows an infant as 0 years', () => {
    expect(ageLabel('2026-11-20', 'exact', today)).toEqual({
      unit: 'weeks',
      value: 3,
      approximate: false,
    });
    expect(ageLabel('2026-03-15', 'exact', today)).toEqual({
      unit: 'months',
      value: 8,
      approximate: false,
    });
    expect(ageLabel('2025-06-01', 'year_month', today)).toEqual({
      unit: 'months',
      value: 18,
      approximate: true,
    });
  });
  it('uses years from 2 years, approximate when the date is not exact', () => {
    expect(ageLabel('2020-01-01', 'exact', today)).toEqual({
      unit: 'years',
      value: 6,
      approximate: false,
    });
    expect(ageLabel('2026-01-01', 'year', today)).toEqual({
      unit: 'years',
      value: 0,
      approximate: true,
    });
    expect(ageLabel(null, 'exact', today)).toEqual({ unit: 'unknown' });
  });
});

describe('consultation list order', () => {
  it('puts the one in progress first, then the newest, whatever the other statuses', () => {
    const r = (id: string, status: string, starts_at: string) => ({
      appointment_id: id,
      status,
      starts_at,
    });
    const rows = [
      r('a', 'completed', '2026-12-20T08:00:00Z'),
      r('b', 'no_show', '2026-12-20T10:00:00Z'),
      r('c', 'in_progress', '2026-12-20T07:00:00Z'),
      r('d', 'completed', '2026-12-20T09:00:00Z'),
      r('e', 'completed', '2026-12-20T09:00:00Z'),
    ];
    const ids = (list: typeof rows) =>
      [...list].sort(byConsultationOrder).map((x) => x.appointment_id);
    expect(ids(rows)).toEqual(['c', 'b', 'd', 'e', 'a']);
    expect(ids([...rows].reverse())).toEqual(['c', 'b', 'd', 'e', 'a']);
  });
});
