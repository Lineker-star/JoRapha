import { describe, expect, it } from 'vitest';

import {
  asPrescriptionStatus,
  asRoute,
  formatVerificationCode,
  isVerificationCode,
  normaliseVerificationCode,
  referralTone,
  stepsFor,
  verifySchema,
} from './rules';
import { qrPath } from './qr';

describe('referral steps', () => {
  it('lets the referrer send or withdraw a draft, withdraw a sent one, and close a finished one', () => {
    expect(stepsFor('draft', 'referrer')).toEqual(['send', 'cancel']);
    expect(stepsFor('sent', 'referrer')).toEqual(['cancel']);
    expect(stepsFor('declined', 'referrer')).toEqual(['close']);
    expect(stepsFor('outcome_recorded', 'referrer')).toEqual(['close']);
    expect(stepsFor('accepted', 'referrer')).toEqual([]);
  });

  it('lets the receiving facility move the referral forward, never backward', () => {
    expect(stepsFor('draft', 'receiver')).toEqual([]);
    expect(stepsFor('sent', 'receiver')).toEqual(['accept', 'decline']);
    expect(stepsFor('accepted', 'receiver')).toEqual(['book']);
    expect(stepsFor('appointment_booked', 'receiver')).toEqual(['attend']);
    expect(stepsFor('closed', 'receiver')).toEqual([]);
  });

  it('offers the outcome only to a clinician of the receiving facility', () => {
    expect(stepsFor('attended', 'receiver', false)).toEqual([]);
    expect(stepsFor('attended', 'receiver', true)).toEqual(['outcome']);
  });

  it('lets only a clinician decline an urgent or emergency referral', () => {
    expect(stepsFor('sent', 'receiver', false, 'routine')).toEqual(['accept', 'decline']);
    expect(stepsFor('sent', 'receiver', false, 'emergency')).toEqual(['accept']);
    expect(stepsFor('sent', 'receiver', true, 'urgent')).toEqual(['accept', 'decline']);
  });

  it('colours waiting amber, refused red and finished neutral', () => {
    expect(referralTone('sent')).toBe('warning');
    expect(referralTone('declined')).toBe('danger');
    expect(referralTone('closed')).toBe('neutral');
  });
});

describe('verification codes', () => {
  it('accepts 12 characters without 0, 1, I or O', () => {
    expect(isVerificationCode('ABCDEFGHJKMN')).toBe(true);
    expect(isVerificationCode('ABCDEFGHJKM0')).toBe(false);
    expect(isVerificationCode('abcdefghjkmn')).toBe(false);
    expect(isVerificationCode('ABCDEFGHJKM')).toBe(false);
  });

  it('reads what a pharmacist types from paper', () => {
    expect(normaliseVerificationCode(' abcd-efgh jkmn ')).toBe('ABCDEFGHJKMN');
  });

  it('prints in groups of four', () => {
    expect(formatVerificationCode('ABCDEFGHJKMN')).toBe('ABCD-EFGH-JKMN');
  });

  it('parses only the public answer: validity, prescriber, date, medicine and quantity', () => {
    expect(verifySchema.parse({ found: false })).toEqual({ found: false });
    const ok = verifySchema.parse({
      found: true,
      valid: true,
      status: 'active',
      prescriber: 'Dr Test',
      issued_on: '2026-12-01',
      medicine: { display_fr: 'Paracétamol', display_en: 'Paracetamol' },
      quantity: 12,
      quantity_unit: 'tablets',
      patient: 'must not survive parsing',
    });
    expect(ok).not.toHaveProperty('patient');
  });
});

describe('safe labels', () => {
  it('maps unknown database values to a safe label', () => {
    expect(asRoute('oral')).toBe('oral');
    expect(asRoute('by magic')).toBe('other');
    expect(asPrescriptionStatus('expired')).toBe('expired');
    expect(asPrescriptionStatus('something new')).toBe('cancelled');
  });
});

describe('QR code', () => {
  it('draws a square code that contains only dark modules as path segments', () => {
    const { size, d } = qrPath('https://jo-rapha.vercel.app/fr/verify/ABCDEFGHJKMN');
    expect(size).toBeGreaterThanOrEqual(21);
    expect((size - 17) % 4).toBe(0);
    expect(d).toMatch(/^(M\d+ \d+h1v1h-1z)+$/);
  });
});
