/**
 * Payment rules shared by the apps (Step 5.4, PRD-ID-011). The database (migration 0040) is the authority: these
 * mirror it so the screens can explain a quote; they never decide what is charged.
 */

export interface Fee {
  percentBp: number; // basis points: 150 = 1.5 %
  fixedXaf: number;
}

/** A fee on an amount: the percentage rounded up to the next franc, plus the fixed part (whole XAF). */
export function feeXaf(amountXaf: number, fee: Fee): number {
  if (!Number.isInteger(amountXaf) || amountXaf < 0)
    throw new RangeError('amount must be whole XAF');
  return Math.ceil((amountXaf * fee.percentBp) / 10000) + fee.fixedXaf;
}

export interface QuoteLines {
  serviceXaf: number; // paid to the facility
  platformFeeXaf: number;
  providerFeeXaf: number;
  totalXaf: number;
}

/** Service price, then the platform fee on it, then the provider fee on both (RULE-11: each shown on its own). */
export function quoteLines(serviceXaf: number, platform: Fee, provider: Fee): QuoteLines {
  const platformFeeXaf = feeXaf(serviceXaf, platform);
  const providerFeeXaf = feeXaf(serviceXaf + platformFeeXaf, provider);
  return {
    serviceXaf,
    platformFeeXaf,
    providerFeeXaf,
    totalXaf: serviceXaf + platformFeeXaf + providerFeeXaf,
  };
}

export type PaymentStatus =
  'created' | 'submitting' | 'pending' | 'succeeded' | 'failed' | 'expired';
export type InvoiceStatus = 'issued' | 'paid' | 'partially_refunded' | 'refunded' | 'void';

/**
 * What the patient is shown. "paid" only when the server says the invoice is paid (after the provider's webhook),
 * never because the payment was started on this device.
 */
export function paymentDisplay(
  invoice: InvoiceStatus | null,
  payment: PaymentStatus | null,
  appointmentCancelled = false,
  refundPending = false,
):
  | 'none'
  | 'refundDue'
  | 'refundPending'
  | 'unconfirmed'
  | 'pending'
  | 'paid'
  | 'failed'
  | 'refunded'
  | 'partiallyRefunded' {
  if (invoice === 'refunded') return 'refunded';
  if (invoice === 'paid' || invoice === 'partially_refunded') {
    if (refundPending) return 'refundPending';
    if (appointmentCancelled && invoice === 'paid') return 'refundDue';
  }
  if (invoice === 'paid') return 'paid';
  if (invoice === 'partially_refunded') return 'partiallyRefunded';
  if (payment === 'created' || payment === 'submitting' || payment === 'pending') return 'pending';
  // Expired: we never heard back, so money may have moved. Never called "failed".
  if (payment === 'expired') return 'unconfirmed';
  if (payment === 'failed') return 'failed';
  return 'none';
}
