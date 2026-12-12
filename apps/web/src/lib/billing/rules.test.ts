import { describe, expect, it } from 'vitest';

import { buildPdf } from './pdf';
import { payable, payErrorKey } from './rules';

describe('billing rules', () => {
  it('maps database codes and hides unknown ones', () => {
    expect(payErrorKey('ALREADY_PAID')).toBe('alreadyPaid');
    expect(payErrorKey('QUOTE_EXPIRED')).toBe('quoteExpired');
    expect(payErrorKey('permission denied for table invoice')).toBe('tryAgain');
    expect(payErrorKey(undefined)).toBe('tryAgain');
  });

  it('offers payment ahead only for priced in-person visits not yet started', () => {
    const now = new Date('2026-12-12T10:00:00Z').getTime();
    const base = {
      channel: 'in_person',
      price_xaf: 5000,
      status: 'confirmed',
      starts_at: '2026-12-13T08:00:00Z',
      hold_expires_at: '2026-12-12T09:00:00Z',
    };
    expect(payable(base, now)).toBe(true);
    expect(payable({ ...base, channel: 'video', price_xaf: 0 }, now)).toBe(false);
    expect(payable({ ...base, price_xaf: null }, now)).toBe(false);
    expect(payable({ ...base, status: 'requested' }, now)).toBe(false); // the hold has lapsed
    expect(payable({ ...base, status: 'cancelled' }, now)).toBe(false);
    expect(payable({ ...base, starts_at: '2026-12-12T09:00:00Z' }, now)).toBe(false);
  });
});

describe('receipt PDF', () => {
  const pdf = buildPdf(
    [
      { text: 'Reçu JR-20261212-000001', bold: true, size: 16 },
      { text: 'Total : 5 075 FCFA (A) \\ x' },
    ],
    'Reçu',
  );
  const text = Array.from(pdf, (b) => String.fromCharCode(b)).join('');

  it('is a PDF with its text, accents in Latin-1 and parentheses escaped', () => {
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('(Reçu JR-20261212-000001) Tj');
    expect(text).toContain('\\(A\\) \\\\ x');
  });

  it('has a cross-reference table pointing at each object', () => {
    const start = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(start, start + 4)).toBe('xref');
    const offsets = [...text.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) =>
      Number(m[1]),
    );
    expect(offsets).toHaveLength(7);
    offsets.forEach((o, i) =>
      expect(text.slice(o, o + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`),
    );
  });
});
