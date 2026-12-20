import { describe, expect, it } from 'vitest';

import {
  canEnterResults,
  flagTone,
  labErrorKey,
  labSteps,
  parseResultRows,
  statusTone,
} from './rules';

describe('lab rules', () => {
  it('offers only the next steps', () => {
    expect(labSteps('requested')).toEqual(['received', 'rejected']);
    expect(labSteps('received')).toEqual(['processing', 'rejected']);
    expect(labSteps('released')).toEqual([]);
    expect(canEnterResults('processing')).toBe(true);
    expect(canEnterResults('released')).toBe(false);
  });

  it('colours statuses and flags', () => {
    expect(statusTone('released')).toBe('brand');
    expect(statusTone('rejected')).toBe('danger');
    expect(flagTone('critical')).toBe('danger');
    expect(flagTone(null)).toBe('neutral');
  });

  it('maps refusals to message keys', () => {
    expect(labErrorKey({ message: 'FOUR_EYES' })).toBe('fourEyes');
    expect(labErrorKey({ message: 'REASON_REQUIRED' })).toBe('reasonRequired');
    expect(labErrorKey({ code: '22023', message: 'SPECIMEN_FIXED' })).toBe('specimenFixed');
    expect(labErrorKey({ code: '42501', message: 'x' })).toBe('notAllowed');
    expect(labErrorKey({ message: 'boom' })).toBe('tryAgain');
  });

  it('keeps complete result rows only', () => {
    expect(
      parseResultRows([
        {
          code: 'hb',
          label: 'Hemoglobin',
          value: '9.1',
          unit: 'g/dL',
          range: '12-16',
          flag: 'low',
        },
        { code: '', label: '', value: '', unit: '', range: '', flag: '' },
        { code: 'WBC', label: 'White cells', value: '7', unit: '', range: '', flag: 'bogus' },
      ]),
    ).toEqual([
      {
        code: 'HB',
        label: 'Hemoglobin',
        value: '9.1',
        unit: 'g/dL',
        reference_range: '12-16',
        flag: 'low',
      },
      { code: 'WBC', label: 'White cells', value: '7' },
    ]);
  });
});
