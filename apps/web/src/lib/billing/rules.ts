/** Billing helpers for the web (Step 5.4). The database (migration 0040) decides; these only map and format. */

export type PayError =
  | 'notAllowed'
  | 'nothingToPay'
  | 'notPayable'
  | 'alreadyPaid'
  | 'quoteExpired'
  | 'inProgress'
  | 'phone'
  | 'invalid'
  | 'amountTooHigh'
  | 'notRefundable'
  | 'refundRefused'
  | 'unavailable'
  | 'tryAgain';

const CODES: Record<string, PayError> = {
  NOT_ALLOWED: 'notAllowed',
  NOTHING_TO_PAY: 'nothingToPay',
  NOT_PAYABLE: 'notPayable',
  ALREADY_PAID: 'alreadyPaid',
  QUOTE_EXPIRED: 'quoteExpired',
  PAYMENT_IN_PROGRESS: 'inProgress',
  INVALID: 'invalid',
  AMOUNT_TOO_HIGH: 'amountTooHigh',
  NOT_REFUNDABLE: 'notRefundable',
  PAYMENTS_OFF: 'unavailable',
};

/** A database or Edge Function error code to a translated message key; unknown codes become "try again". */
export function payErrorKey(code: string | undefined | null): PayError {
  return (code && CODES[code]) || 'tryAgain';
}

export interface Quote {
  quote_id: string;
  appointment_id: string;
  provider: string;
  service_xaf: number;
  platform_fee_xaf: number;
  provider_fee_xaf: number;
  total_xaf: number;
  price_source: string;
  price_updated_at: string;
  fees_updated_at: string;
  quoted_at: string;
  expires_at: string;
}

export interface PaymentRow {
  invoice_id: string;
  number: string;
  appointment_id: string;
  service_xaf: number;
  platform_fee_xaf: number;
  provider_fee_xaf: number;
  total_xaf: number;
  status: 'issued' | 'paid' | 'partially_refunded' | 'refunded' | 'void';
  paid_at: string | null;
  created_at: string;
  payment_status: 'created' | 'submitting' | 'pending' | 'succeeded' | 'failed' | 'expired' | null;
  refunded_xaf: number;
  refund_pending_xaf: number;
  appointment_status: string;
}

/** Can this appointment be paid ahead in the app? (Only in person, with a price, before it starts.) */
export function payable(
  a: {
    channel: string;
    price_xaf: number | null;
    status: string;
    starts_at: string;
    hold_expires_at: string;
  },
  now: number,
): boolean {
  return (
    a.channel === 'in_person' &&
    (a.price_xaf ?? 0) > 0 &&
    (a.status === 'confirmed' ||
      (a.status === 'requested' && new Date(a.hold_expires_at).getTime() > now)) &&
    new Date(a.starts_at).getTime() > now
  );
}
