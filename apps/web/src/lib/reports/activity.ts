import { z } from 'zod';

/** The lines of the activity report, in the order the database returns them (0047). */
export const LINE_KEYS = [
  'appointments_completed',
  'appointments_remote',
  'appointments_no_show',
  'appointments_cancelled',
  'referrals_sent',
  'referrals_received',
  'lab_results_released',
  'dispenses',
  'chw_visits',
  'chw_visits_danger',
] as const;
export type LineKey = (typeof LINE_KEYS)[number];

/** Counts from 1 to 4 are never shown (small-number suppression, 0047). */
export const THRESHOLD = 5;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const one = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** The months asked for in the address (YYYY-MM), as the first day of each month; anything else is left out. */
export function readPeriod(params: Record<string, string | string[] | undefined>): {
  from: string | null;
  to: string | null;
} {
  const from = one(params.from);
  const to = one(params.to);
  return {
    from: MONTH.test(from) ? `${from}-01` : null,
    to: MONTH.test(to) ? `${to}-01` : null,
  };
}

/** A facility chosen in the address, or null (the platform, or the admin's first facility). */
export function readFacility(params: Record<string, string | string[] | undefined>): string | null {
  const id = z.guid().safeParse(one(params.org));
  return id.success ? id.data : null;
}

const line = z.object({
  key: z.enum(LINE_KEYS),
  counts: z.array(z.number().int().nonnegative().nullable()),
  total: z.number().int().nonnegative(),
  at_least: z.boolean(),
});
export type ReportLine = z.infer<typeof line>;

export const reportSchema = z.object({
  organization: z.object({ id: z.guid(), name: z.string() }).nullable(),
  from: z.string().regex(MONTH),
  to: z.string().regex(MONTH),
  months: z.array(z.string().regex(MONTH)),
  partial_month: z.string().regex(MONTH).nullable(),
  threshold: z.number(),
  generated_at: z.string(),
  lines: z.array(line),
  facilities: z.array(z.object({ id: z.guid(), name: z.string() })).nullable(),
});
export type ActivityReport = z.infer<typeof reportSchema>;

/** How a count is shown: a number, "fewer than 5", or "at least" (a total with a hidden month). */
export type Cell =
  { kind: 'count'; value: number } | { kind: 'hidden' } | { kind: 'atLeast'; value: number };
export function cellOf(value: number | null, atLeast = false): Cell {
  if (value === null) return { kind: 'hidden' };
  return atLeast ? { kind: 'atLeast', value } : { kind: 'count', value };
}

/** Width of a month's bar, 0–100, against the largest shown month of the line. Hidden months get no bar. */
export function barWidth(counts: (number | null)[], i: number): number {
  const max = Math.max(0, ...counts.map((c) => c ?? 0));
  const c = counts[i] ?? 0;
  return max === 0 ? 0 : Math.round((c / max) * 100);
}

export type ReportError = 'invalid' | 'unknownFacility' | 'unavailable';
export function reportErrorKey(error: { message?: string }): ReportError {
  if (error.message === 'INVALID') return 'invalid';
  if (error.message === 'UNKNOWN_FACILITY') return 'unknownFacility';
  return 'unavailable';
}
