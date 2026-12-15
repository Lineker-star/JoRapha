import { z } from 'zod';

/** Booking times are always shown in Cameroon time, whatever the device clock says (decision in #42). */
export const TIME_ZONE = 'Africa/Douala';

export const CHANNELS = ['in_person', 'video', 'audio', 'chat'] as const;
export type Channel = (typeof CHANNELS)[number];
/** ISO weekdays, 1 = Monday, as stored in scheduling.availability_rule. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export const SLOT_MINUTES = [10, 15, 20, 30, 45, 60, 90, 120] as const;

export type AppointmentStatus =
  | 'requested'
  | 'confirmed'
  | 'declined'
  | 'checked_in'
  | 'in_progress'
  | 'completed'
  | 'no_show'
  | 'cancelled';

export type ReasonCode =
  | 'declined'
  | 'not_answered'
  | 'patient_cancelled'
  | 'clinician_cancelled'
  | 'clinician_unavailable'
  | 'place_unavailable'
  | 'patient_left'
  | 'rescheduled';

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

export const timeInput = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const dateInput = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const noteSchema = z.string().trim().max(500);

/** Today's date in Cameroon, as YYYY-MM-DD. */
export function doualaToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** The Cameroon calendar day of an instant (YYYY-MM-DD), used to group slots and appointments by day. */
export function doualaDay(iso: string): string {
  return doualaToday(new Date(iso));
}

/** Groups rows by their Cameroon day, keeping the order they came in. */
export function groupByDay<T extends { starts_at: string }>(rows: readonly T[]): [string, T[]][] {
  const days = new Map<string, T[]>();
  for (const row of rows) {
    const day = doualaDay(row.starts_at);
    const list = days.get(day);
    if (list) list.push(row);
    else days.set(day, [row]);
  }
  return [...days.entries()];
}

export type ClinicianStep =
  'confirm' | 'decline' | 'checkIn' | 'start' | 'complete' | 'noShow' | 'cancel' | 'patientLeft';

const HOUR = 3_600_000;

/**
 * Which clinician steps the database will accept now (migration 0028), so the screen never offers a step that is
 * bound to fail: check-in from 2 h before the start until the end (in person only), start from 15 min before the
 * start until 1 h after the end (remote visits start straight from "confirmed"), no-show only after the start, and
 * nothing on a request whose hold has run out (the sweep cancels it within 5 minutes).
 */
export function clinicianActions(
  a: {
    status: AppointmentStatus;
    channel: Channel;
    startsAt: string;
    endsAt: string;
    holdExpiresAt?: string;
  },
  now: Date = new Date(),
): ClinicianStep[] {
  const t = now.getTime();
  const start = new Date(a.startsAt).getTime();
  const end = new Date(a.endsAt).getTime();
  const canStart = t >= start - HOUR / 4 && t < end + HOUR;
  switch (a.status) {
    case 'requested':
      return a.holdExpiresAt && new Date(a.holdExpiresAt).getTime() <= t
        ? []
        : ['confirm', 'decline'];
    case 'confirmed': {
      const steps: ClinicianStep[] = [];
      if (a.channel === 'in_person') {
        if (t >= start - 2 * HOUR && t < end) steps.push('checkIn');
      } else if (canStart) steps.push('start');
      steps.push(t >= start ? 'noShow' : 'cancel');
      return steps;
    }
    case 'checked_in':
      return canStart ? ['start', 'patientLeft'] : ['patientLeft'];
    case 'in_progress':
      return ['complete'];
    default:
      return [];
  }
}

/** A request whose hold has run out is shown as "no answer in time" even before the sweep closes it. */
export function holdExpired(
  status: AppointmentStatus,
  holdExpiresAt: string,
  now: Date = new Date(),
): boolean {
  return status === 'requested' && new Date(holdExpiresAt).getTime() <= now.getTime();
}

export function statusTone(
  status: AppointmentStatus,
): 'brand' | 'accent' | 'neutral' | 'warning' | 'danger' {
  switch (status) {
    case 'requested':
      return 'warning';
    case 'confirmed':
    case 'checked_in':
      return 'brand';
    case 'in_progress':
      return 'accent';
    case 'completed':
      return 'neutral';
    default:
      return 'danger';
  }
}

/** One row of my_reschedules / clinician_reschedules: which appointment a request takes the place of. */
export const movesSchema = z.array(
  z.object({
    appointment_id: z.string(),
    replaced_appointment_id: z.string(),
    replaced_starts_at: z.string(),
    replaced_status: z.string(),
  }),
);
export type Move = z.infer<typeof movesSchema>[number];
