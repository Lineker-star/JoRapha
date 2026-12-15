import { z } from 'zod';

export const AUDIT_ACTIONS = [
  'create',
  'read',
  'amend',
  'end',
  'export',
  'login',
  'grant',
  'revoke',
  'break_glass',
  'denied',
] as const;
export const OUTCOMES = ['success', 'denied', 'error'] as const;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ROLE = /^[a-z_]{2,50}$/;
const JORAPHA = /^JR-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]$/;

/**
 * The filters of a review. They are kept in a short-lived cookie, never in the page address: a JoRapha ID in an
 * address would reach request logs and browser history. Anything unreadable is left out rather than guessed.
 */
export interface AuditFilters {
  from: string | null;
  to: string | null;
  action: (typeof AUDIT_ACTIONS)[number] | null;
  outcome: (typeof OUTCOMES)[number] | null;
  role: string | null;
  patient: string | null;
}

/** Where a page of the review starts: after the last event of the previous page. */
export interface AuditCursor {
  before: string | null;
  beforeId: string | null;
}

const one = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** A typed JoRapha ID, upper-cased, or null when none was typed. `false` when what was typed is not one. */
export function readPatient(value: unknown): string | null | false {
  const typed = one(value).toUpperCase();
  if (!typed) return null;
  return JORAPHA.test(typed) ? typed : false;
}

export function readFilters(params: Record<string, unknown>): AuditFilters {
  const action = z.enum(AUDIT_ACTIONS).safeParse(one(params.action));
  const outcome = z.enum(OUTCOMES).safeParse(one(params.outcome));
  return {
    from: DAY.test(one(params.from)) ? one(params.from) : null,
    to: DAY.test(one(params.to)) ? one(params.to) : null,
    action: action.success ? action.data : null,
    outcome: outcome.success ? outcome.data : null,
    role: ROLE.test(one(params.role)) ? one(params.role) : null,
    patient: readPatient(params.patient) || null,
  };
}

export function readCursor(params: Record<string, string | string[] | undefined>): AuditCursor {
  const before = z.iso.datetime({ offset: true }).safeParse(one(params.before));
  return {
    before: before.success ? before.data : null,
    beforeId:
      before.success && z.guid().safeParse(one(params.beforeId)).success
        ? one(params.beforeId)
        : null,
  };
}

/** Days typed in the form are Cameroon days (UTC+1 all year); "to" includes its whole day. */
export function periodOf(filters: AuditFilters): { from: string | null; to: string | null } {
  const to = filters.to ? new Date(Date.parse(`${filters.to}T00:00:00+01:00`) + 86_400_000) : null;
  const from = filters.from ? new Date(`${filters.from}T00:00:00+01:00`) : null;
  return { from: from?.toISOString() ?? null, to: to?.toISOString() ?? null };
}

/** The address of a page of the review: the newest events, or those after the last one shown. */
export function reviewHref(after?: { occurred_at: string; id: string }): string {
  if (!after) return '/admin/audit';
  return `/admin/audit?${new URLSearchParams({ before: after.occurred_at, beforeId: after.id }).toString()}`;
}

const event = z.object({
  id: z.guid(),
  occurred_at: z.string(),
  has_actor: z.boolean(),
  actor_name: z.string().nullable(),
  actor_role: z.string().nullable(),
  action: z.enum(AUDIT_ACTIONS),
  entity: z.string(),
  entity_id: z.string().nullable(),
  patient: z.string().nullable(),
  purpose: z.string().nullable(),
  outcome: z.enum(OUTCOMES),
  reason: z.string().nullable(),
  reason_typed: z.boolean(),
});
export type AuditEvent = z.infer<typeof event>;

export const reviewSchema = z.object({
  from: z.string(),
  to: z.string(),
  events: z.array(event),
  more: z.boolean(),
  patient_status: z.string().nullable(),
  summary: z.object({
    total: z.number(),
    denied: z.number(),
    errors: z.number(),
    break_glass: z.number(),
    by_action: z.record(z.string(), z.number()),
    roles: z.array(z.string()),
  }),
});
export type AuditReview = z.infer<typeof reviewSchema>;

export type ReviewError = 'invalid' | 'unknownPatient' | 'unavailable';
export function reviewErrorKey(error: { message?: string }): ReviewError {
  if (error.message === 'INVALID') return 'invalid';
  if (error.message === 'UNKNOWN_PATIENT') return 'unknownPatient';
  return 'unavailable';
}

/** The cookie that keeps the filters of a review (lib/audit/filters.ts); cleared on sign-out. */
export const FILTER_COOKIE = 'jr_audit_filters';
