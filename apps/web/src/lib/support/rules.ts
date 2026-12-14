import type { Messages } from '@jorapha/i18n';
import { z } from 'zod';

import type { BadgeTone } from '@/components/ui/Card';

export const CATEGORIES = [
  'account',
  'appointment',
  'payment',
  'record',
  'facility',
  'privacy',
  'technical',
  'care',
  'complaint',
  'other',
] as const;
export const REQUEST_STATUSES = ['open', 'waiting', 'closed'] as const;
export const INCIDENT_KINDS = [
  'clinical_safety',
  'privacy',
  'security',
  'outage',
  'other',
] as const;
export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;
export const INCIDENT_STATUSES = ['open', 'investigating', 'resolved'] as const;

export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export type Severity = (typeof SEVERITIES)[number];

const request = z.object({
  id: z.string(),
  number: z.number(),
  category: z.enum(CATEGORIES),
  subject: z.string().nullable(),
  status: z.enum(REQUEST_STATUSES),
  created_at: z.string(),
  last_message_at: z.string(),
  requester_name: z.string().nullish(),
  assigned_name: z.string().nullish(),
  assigned_to_me: z.boolean().nullish(),
  assigned: z.boolean().optional(),
  admins_only: z.boolean().optional(),
  waiting_since: z.string().optional(),
  unanswered: z.number().optional(),
});
export type SupportRequest = z.infer<typeof request>;
export const requestsSchema = z.array(request);

export const threadSchema = z.object({
  mine: z.boolean(),
  request,
  messages: z.array(
    z.object({
      id: z.string(),
      from_staff: z.boolean(),
      internal: z.boolean(),
      hidden: z.boolean(),
      body: z.string().nullable(),
      created_at: z.string(),
      author_name: z.string().nullish(),
    }),
  ),
});
export type SupportThread = z.infer<typeof threadSchema>;

export const queueSchema = z.object({
  as_of: z.string(),
  counts: z.object({ open: z.number(), waiting: z.number(), closed: z.number() }),
  requests: requestsSchema,
});

export const overviewSchema = z.object({ to_answer: z.number(), serious_incidents: z.number() });

const incident = z.object({
  id: z.string(),
  number: z.number(),
  kind: z.enum(INCIDENT_KINDS),
  severity: z.enum(SEVERITIES),
  title: z.string(),
  status: z.enum(INCIDENT_STATUSES),
  noticed_at: z.string(),
  resolved_at: z.string().nullable(),
  created_at: z.string(),
  request_id: z.string().nullable(),
  entries: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(INCIDENT_KINDS),
      status: z.enum(INCIDENT_STATUSES),
      severity: z.enum(SEVERITIES),
      body: z.string(),
      created_at: z.string(),
      author_name: z.string().nullable(),
    }),
  ),
});
export const incidentsSchema = z.object({ more: z.boolean(), incidents: z.array(incident) });

/** For the person, an open request waits for the team; for the team, it waits for an answer. */
export const requestTone = (status: RequestStatus, staff: boolean): BadgeTone =>
  status === 'closed' ? 'neutral' : (status === 'open') === staff ? 'warning' : 'brand';

export const severityTone = (severity: Severity): BadgeTone =>
  severity === 'critical' ? 'danger' : severity === 'high' ? 'warning' : 'neutral';

/** What may follow: work that has started never goes back to "not started". */
export const nextStatuses = (status: (typeof INCIDENT_STATUSES)[number]) =>
  INCIDENT_STATUSES.filter((s) => s !== 'open' || status === 'open');

export type SupportError = keyof Messages['support']['errors'];
const CODES: Readonly<Record<string, SupportError>> = {
  NOT_ALLOWED: 'notAllowed',
  INVALID: 'invalid',
  TOO_MANY: 'tooMany',
  ANSWER_FIRST: 'answerFirst',
  NO_ADMIN: 'noAdmin',
  ID_EXISTS: 'alreadySent',
};
export function supportErrorKey(error: { code?: string; message?: string }): SupportError {
  const known =
    error.message && Object.hasOwn(CODES, error.message) ? CODES[error.message] : undefined;
  return known ?? (error.code === '42501' ? 'notAllowed' : 'tryAgain');
}

/** "2026-12-14T09:30" typed in a form is Cameroon time (UTC+1 all year). */
export const fromDouala = (local: string) => new Date(`${local}:00+01:00`);
