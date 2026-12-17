import { z } from 'zod';

/* Booking rules shared by the website and the phone app. The database (0028, 0043, 0050) decides; these only read. */

export const CHANNELS = ['in_person', 'video', 'audio', 'chat'] as const;
export type Channel = (typeof CHANNELS)[number];

export const SPECIALTIES = [
  'general_practice',
  'paediatrics',
  'obstetrics_gynaecology',
  'internal_medicine',
  'surgery',
  'nursing',
  'midwifery',
  'other',
] as const;
export type Specialty = (typeof SPECIALTIES)[number];

const CODES = {
  NOT_ALLOWED: 'notAllowed',
  ROLE_NOT_BOOKABLE: 'roleNotBookable',
  LOCATION_INVALID: 'locationInvalid',
  DATES_INVALID: 'datesInvalid',
  RULE_INVALID: 'ruleInvalid',
  SELF_APPROVAL: 'selfApproval',
  REASON_REQUIRED: 'reasonRequired',
  ALREADY_DECIDED: 'alreadyDecided',
  NOT_PENDING: 'notPending',
  NOT_NOW: 'notNow',
  NOT_STARTED: 'notStarted',
  TOO_LATE_TO_CANCEL: 'tooLateToCancel',
  USE_DECLINE: 'useDecline',
  SELF_BOOKING: 'selfBooking',
  IDEMPOTENCY_KEY_REUSED: 'tryAgain',
  ID_EXISTS: 'tryAgain',
  SLOT_UNAVAILABLE: 'slotUnavailable',
  SLOT_TAKEN: 'slotTaken',
  PATIENT_BUSY: 'patientBusy',
  TOO_LATE: 'tooLate',
  TOO_MANY_REQUESTS: 'tooManyRequests',
  PRICE_CHANGED: 'priceChanged',
  TOO_LATE_TO_MOVE: 'tooLateToMove',
  OTHER_CLINICIAN: 'slotUnavailable',
  ALREADY_ASKED: 'alreadyAsked',
  PAID: 'paidAhead',
} as const;

export type SchedulingError = (typeof CODES)[keyof typeof CODES] | 'invalid' | 'rateLimited';

function isCode(value: string): value is keyof typeof CODES {
  return Object.hasOwn(CODES, value);
}

/** Database error or refusal code -> translation key under scheduling.errors. */
export function schedulingErrorKey(error: { code?: string; message?: string }): SchedulingError {
  if (error.message && isCode(error.message)) return CODES[error.message];
  if (error.code === '42501') return 'notAllowed';
  if (error.code === 'PT429') return 'rateLimited';
  return 'tryAgain';
}

export function refusalKey(code: string): SchedulingError {
  return isCode(code) ? CODES[code] : 'tryAgain';
}

/** What request_appointment answers. */
export const bookingResult = z.object({
  outcome: z.enum(['created', 'refused']),
  appointment_id: z.string().optional(),
  status: z.string().optional(),
  code: z.string().optional(),
});

/** Refusals that may mean the request never arrived: it is sent again with the same ids (OFF-004). */
export const isRetryable = (error: SchedulingError): boolean =>
  error === 'tryAgain' || error === 'rateLimited';

const timestamp = z.iso.datetime({ offset: true });
/** One free time, as api.find_slots and api.reschedule_slots answer. */
export const slotSchema = z.object({
  slot_id: z.guid(),
  starts_at: timestamp,
  ends_at: timestamp,
  channel: z.enum(CHANNELS),
  connectivity: z.enum(['video_call', 'phone_call', 'messages', 'none']),
  practitioner_id: z.guid(),
  practitioner_name: z.string().nullable(),
  organization_name: z.string(),
  location_name: z.string().nullable(),
  price_xaf: z.number().int().nullable(),
  price_source: z.enum(['free_remote', 'facility_approved']).nullable(),
  price_updated_at: timestamp.nullable(),
  specialty_code: z.string().nullable(),
});
export type Slot = z.infer<typeof slotSchema>;
/** Throws on anything else: an unexpected answer must never look like "no free time". */
export const parseSlots = (data: unknown): Slot[] => z.array(slotSchema).parse(data);

const careLinksSchema = z.object({
  as_caregiver: z.array(
    z.object({
      patient_id: z.string().nullable(),
      effective: z.boolean(),
      scopes: z.array(z.string()),
      name: z.string().nullable(),
    }),
  ),
});
/** The people helped, from api.my_care_links. Throws on anything else. */
export const parseHelped = (data: unknown) => careLinksSchema.parse(data).as_caregiver;

/** The Cameroon calendar day (UTC+1 all year) of an instant, as YYYY-MM-DD, whatever the device is set to. */
export const cameroonDate = (at: number): string =>
  new Date(at + 3_600_000).toISOString().slice(0, 10);

/** Lower case, without accents, so "Bétaré" matches "betare". */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

interface Named {
  practitioner_name: string | null;
  organization_name: string;
  location_name: string | null;
}

/**
 * Whether a slot's clinician, facility or place matches every word typed, ignoring case and accents. Runs in the
 * browser only. Fewer than 2 characters match everything.
 */
export function matchesName(slot: Named, query: string): boolean {
  const words = fold(query.trim().slice(0, 80)).split(/\s+/).filter(Boolean);
  if (words.join('').length < 2) return true;
  const text = fold(
    [slot.practitioner_name, slot.organization_name, slot.location_name].filter(Boolean).join(' '),
  );
  return words.every((w) => text.includes(w));
}

/**
 * The specialties found among the loaded free times, in the order of the approved list (credentialing). Codes the
 * web does not know are left out rather than shown raw, and so is "other", which tells a patient nothing. Like the name search, the chosen specialty stays in the
 * browser: it can hint at the patient's health (for example obstetrics), so it never goes into the page address.
 */
export function specialtiesOf(slots: { specialty_code: string | null }[]): Specialty[] {
  const found = new Set(slots.map((s) => s.specialty_code));
  return SPECIALTIES.filter((code) => code !== 'other' && found.has(code));
}

/** Whether a free time matches the chosen specialty; no choice matches everything. */
export function matchesSpecialty(
  slot: { specialty_code: string | null },
  specialty: Specialty | null,
): boolean {
  return specialty === null || slot.specialty_code === specialty;
}

// No \p{L}: older phone engines do not know it.
const isLetter = (c: string | undefined) => c !== undefined && c.toLowerCase() !== c.toUpperCase();

/** Up to two initials, without a title: "Dr Test Mballa" gives TM. Empty when there is no name. */
export function initials(name: string | null): string {
  const words = (name ?? '')
    .split(/[\s-]+/)
    .filter((w) => isLetter(w[0]) && !/^(dr|pr|prof|mme|mr|m|mlle|mrs|ms)\.?$/i.test(w));
  const [first, last] = [words[0], words.length > 1 ? words[words.length - 1] : undefined];
  return [first, last].map((w) => (w ? [...w][0]!.toUpperCase() : '')).join('');
}

/** One clinician among the free times, for the "by clinician" view. */
export interface ClinicianCard {
  id: string;
  name: string | null;
  /** Declared specialties found on their times (never verified; see 0050). */
  specialties: Specialty[];
  facilities: string[];
  channels: Channel[];
  /** Start of their soonest free time. */
  next: string;
  /** Their first free times, to choose directly. */
  soon: { slot_id: string; starts_at: string; channel: Channel; organization_name: string }[];
  count: number;
}

type ByClinician = {
  slot_id: string;
  practitioner_id: string;
  practitioner_name: string | null;
  organization_name: string;
  channel: Channel;
  starts_at: string;
  specialty_code: string | null;
};

/**
 * The clinicians who have free times among these, soonest first. Only what the times already say: no price here,
 * as a price is shown only with its source and date (RULE-08), on the time itself.
 */
export function cliniciansOf(slots: ByClinician[]): ClinicianCard[] {
  const by = new Map<string, ByClinician[]>();
  for (const s of slots) by.set(s.practitioner_id, [...(by.get(s.practitioner_id) ?? []), s]);
  return [...by.entries()]
    .map(([id, own]) => ({
      id,
      name: own.find((s) => s.practitioner_name)?.practitioner_name ?? null,
      specialties: specialtiesOf(own),
      facilities: [...new Set(own.map((s) => s.organization_name))].sort((a, b) =>
        a.localeCompare(b),
      ),
      channels: CHANNELS.filter((c) => own.some((s) => s.channel === c)),
      next: own.map((s) => s.starts_at).reduce((a, b) => (b < a ? b : a)),
      soon: [...own]
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
        .slice(0, 3)
        .map(({ slot_id, starts_at, channel, organization_name }) => ({
          slot_id,
          starts_at,
          channel,
          organization_name,
        })),
      count: own.length,
    }))
    .sort((a, b) => a.next.localeCompare(b.next) || a.id.localeCompare(b.id));
}
