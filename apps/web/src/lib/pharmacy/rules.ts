import { z } from 'zod';

/* Pharmacy screens (Step 5.2, migration 0038). Stock is never shown bare: always with its age and source (RULE-08). */

export const ROUTING_STATUSES = [
  'sent',
  'validated',
  'queried',
  'declined',
  'withdrawn',
  'dispensing',
  'completed',
] as const;
export type RoutingStatus = (typeof ROUTING_STATUSES)[number];

const person = z.object({
  family_name: z.string().nullable(),
  given_names: z.string().nullable(),
  birth_date: z.string().nullable(),
  birth_date_precision: z.string().nullable(),
  sex: z.string().nullable(),
  jorapha_id: z.string().nullable(),
});

export const queueItemSchema = z.object({
  routing_id: z.guid(),
  status: z.enum(ROUTING_STATUSES),
  note: z.string().nullable(),
  sent_at: z.string(),
  prescription: z.object({
    id: z.guid(),
    verification_code: z.string(),
    code: z.string(),
    medicine: z.object({ display_fr: z.string(), display_en: z.string() }).nullable(),
    dose: z.string(),
    route: z.string(),
    frequency: z.string(),
    duration_days: z.number(),
    quantity: z.number(),
    quantity_unit: z.string(),
    instructions: z.string().nullable(),
    issued_on: z.string(),
    valid: z.boolean(),
    prescriber: z.string().nullable(),
    // Since 0053: prescribed despite a recorded allergy.
    allergy_override: z.boolean().optional(),
  }),
  dispensed: z.number(),
  patient: person,
});
export type QueueItem = z.infer<typeof queueItemSchema>;
export const queueSchema = z.object({ as_of: z.string(), items: z.array(queueItemSchema) });

export const routingItemSchema = z.object({
  routing_id: z.guid(),
  prescription_id: z.guid(),
  status: z.enum(ROUTING_STATUSES),
  note: z.string().nullable(),
  pharmacy: z.string(),
  pharmacy_phone: z.string().nullable(),
  sent_at: z.string(),
  decided_at: z.string().nullable(),
  dispensed: z.number(),
});
export type RoutingItem = z.infer<typeof routingItemSchema>;

export const stockItemSchema = z.object({
  pharmacy_id: z.guid(),
  pharmacy: z.string(),
  phone: z.string().nullable(),
  item_code: z.string(),
  medicine: z.object({ display_fr: z.string(), display_en: z.string() }).nullable(),
  band: z.enum(['available', 'low', 'out']),
  price_xaf: z.number().nullable(),
  source: z.enum(['pharmacy', 'partner_feed']),
  observed_at: z.string(),
  age_hours: z.number(),
  stale: z.boolean(),
});
export type StockItem = z.infer<typeof stockItemSchema>;
export const stockSchema = z.object({
  freshness_hours: z.number().optional(),
  items: z.array(stockItemSchema),
});

/**
 * The words for a stock line: never a bare "in stock". Fresh → band with its age and source; stale → "call to confirm"
 * (with the last known band and age kept visible).
 */
export function stockMessage(item: Pick<StockItem, 'band' | 'age_hours' | 'stale' | 'source'>): {
  key: 'fresh' | 'stale';
  band: 'available' | 'low' | 'out';
  age: { unit: 'minutes' | 'hours' | 'days'; count: number };
} {
  const hours = Math.max(0, item.age_hours);
  const age =
    hours < 1
      ? { unit: 'minutes' as const, count: 0 }
      : hours < 48
        ? { unit: 'hours' as const, count: hours }
        : { unit: 'days' as const, count: Math.floor(hours / 24) };
  return { key: item.stale ? 'stale' : 'fresh', band: item.band, age };
}

export function remaining(item: Pick<QueueItem, 'dispensed' | 'prescription'>): number {
  return Math.max(0, item.prescription.quantity - item.dispensed);
}

export const PHARMACY_ERRORS = [
  'notAllowed',
  'notNow',
  'noteRequired',
  'alreadySent',
  'alreadyDispensed',
  'notValidated',
  'exceeds',
  'notValid',
  'unavailable',
  'invalid',
  'tryAgain',
] as const;
export type PharmacyError = (typeof PHARMACY_ERRORS)[number];

export function pharmacyErrorKey(error: { code?: string; message?: string }): PharmacyError {
  const map: Record<string, PharmacyError> = {
    NOT_NOW: 'notNow',
    NOTE_REQUIRED: 'noteRequired',
    ALREADY_SENT: 'alreadySent',
    ALREADY_DISPENSED: 'alreadyDispensed',
    NOT_VALIDATED: 'notValidated',
    EXCEEDS_PRESCRIPTION: 'exceeds',
    PRESCRIPTION_NOT_VALID: 'notValid',
    PHARMACY_UNAVAILABLE: 'unavailable',
    INVALID: 'invalid',
    ID_EXISTS: 'invalid',
    NOT_ALLOWED: 'notAllowed',
  };
  return map[error.message ?? ''] ?? (error.code === '42501' ? 'notAllowed' : 'tryAgain');
}
