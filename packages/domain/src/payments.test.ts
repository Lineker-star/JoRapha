import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { feeXaf, paymentDisplay, quoteLines } from './payments';

describe('payment quotes (0040)', () => {
  it('rounds a percentage fee up to the next franc', () => {
    expect(feeXaf(5000, { percentBp: 150, fixedXaf: 0 })).toBe(75);
    expect(feeXaf(1001, { percentBp: 150, fixedXaf: 0 })).toBe(16);
    expect(feeXaf(0, { percentBp: 150, fixedXaf: 25 })).toBe(25);
  });

  it('refuses amounts that are not whole XAF', () => {
    expect(() => feeXaf(10.5, { percentBp: 0, fixedXaf: 0 })).toThrow(RangeError);
  });

  it('keeps the three lines separate and sums them', () => {
    expect(
      quoteLines(5000, { percentBp: 0, fixedXaf: 0 }, { percentBp: 150, fixedXaf: 0 }),
    ).toEqual({ serviceXaf: 5000, platformFeeXaf: 0, providerFeeXaf: 75, totalXaf: 5075 });
    expect(
      quoteLines(5000, { percentBp: 200, fixedXaf: 0 }, { percentBp: 150, fixedXaf: 0 }),
    ).toEqual({ serviceXaf: 5000, platformFeeXaf: 100, providerFeeXaf: 77, totalXaf: 5177 });
  });

  it('matches the SQL rule (platform fee on the price, provider fee on price plus platform fee)', () => {
    const sql = readFileSync(
      fileURLToPath(
        new URL('../../../supabase/migrations/0040_billing_payments.sql', import.meta.url),
      ),
      'utf8',
    );
    expect(sql).toContain("v_platform := private.fee_xaf('platform', v_a.price_xaf);");
    expect(sql).toContain(
      "v_provider_fee := private.fee_xaf('provider:' || v_provider, v_a.price_xaf + v_platform);",
    );
    expect(sql).toContain('ceil(p_amount::numeric * f.percent_bp / 10000)');
  });

  it('shows paid only when the server says so', () => {
    expect(paymentDisplay('issued', 'pending')).toBe('pending');
    expect(paymentDisplay('issued', 'created')).toBe('pending');
    expect(paymentDisplay('paid', 'succeeded')).toBe('paid');
    expect(paymentDisplay('issued', 'succeeded')).toBe('none');
    expect(paymentDisplay('issued', 'submitting')).toBe('pending');
    expect(paymentDisplay('issued', 'failed')).toBe('failed');
    expect(paymentDisplay('issued', 'expired')).toBe('unconfirmed');
    expect(paymentDisplay('paid', 'succeeded', true)).toBe('refundDue');
    expect(paymentDisplay('paid', 'succeeded', true, true)).toBe('refundPending');
    expect(paymentDisplay('refunded', 'succeeded')).toBe('refunded');
    expect(paymentDisplay(null, null)).toBe('none');
  });
});
