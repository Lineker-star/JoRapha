import { z } from 'zod';

/*
 * Teleconsultation rules shared by the web and the patient app (playbook Step 3.2, migration 0031). The database decides who may
 * join and write; these helpers only choose what to offer and how to start.
 */

export const MESSAGE_MAX = 4000;
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
/** Above this size a file waits for the user's approval on a slow, metered or data-saving connection (OFF-008). */
export const LARGE_FILE_BYTES = 1024 * 1024;
export const ATTACHMENT_TYPES = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
} as const;
export type AttachmentMime = keyof typeof ATTACHMENT_TYPES;

export const SIDES = ['patient', 'caregiver', 'clinician'] as const;
export type Side = (typeof SIDES)[number];

/** What the browser says about the connection (Network Information API; missing on many browsers). */
export interface ConnectionHint {
  effectiveType?: string | undefined;
  saveData?: boolean | undefined;
  downlink?: number | undefined;
  type?: string | undefined;
}

const SLOW = new Set(['slow-2g', '2g', '3g']);

/** Start with audio only when the network looks weak or the user saves data; video can be turned on later. */
export function prefersAudioOnly(connection: ConnectionHint | null | undefined): boolean {
  if (!connection) return false;
  if (connection.saveData) return true;
  if (connection.effectiveType && SLOW.has(connection.effectiveType)) return true;
  return (
    typeof connection.downlink === 'number' && connection.downlink > 0 && connection.downlink < 1
  );
}

/** OFF-008: a large file on a weak, metered or data-saving connection is sent only after the user agrees. */
export function needsSendApproval(
  size: number,
  connection: ConnectionHint | null | undefined,
): boolean {
  if (size <= LARGE_FILE_BYTES || !connection) return false;
  return (
    Boolean(connection.saveData) ||
    connection.type === 'cellular' ||
    (connection.effectiveType !== undefined && SLOW.has(connection.effectiveType))
  );
}

export function attachmentPath(
  appointmentId: string,
  messageId: string,
  mime: AttachmentMime,
): string {
  return `${appointmentId}/${messageId}.${ATTACHMENT_TYPES[mime]}`;
}

export function isAttachmentMime(value: string): value is AttachmentMime {
  return Object.hasOwn(ATTACHMENT_TYPES, value);
}

/** Whole minutes between two instants (never negative). */
export function waitingMinutes(since: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(since).getTime()) / 60_000));
}

/** Remote appointments only. Same rule as the database: 72 hours after the planned end once completed. */
export function threadLinkShown(
  channel: string,
  status: string,
  endsAt: string,
  now: Date,
): boolean {
  if (channel === 'in_person') return false;
  if (status === 'confirmed' || status === 'checked_in' || status === 'in_progress') return true;
  return status === 'completed' && now.getTime() - new Date(endsAt).getTime() < 72 * 3_600_000;
}

/** Video/audio rooms open 15 minutes before the start and close 30 minutes after the end. */
export function callLinkShown(
  channel: string,
  status: string,
  startsAt: string,
  endsAt: string,
  now: Date,
): boolean {
  if (channel !== 'video' && channel !== 'audio') return false;
  if (status !== 'confirmed' && status !== 'checked_in' && status !== 'in_progress') return false;
  const t = now.getTime();
  return (
    t >= new Date(startsAt).getTime() - 15 * 60_000 && t <= new Date(endsAt).getTime() + 30 * 60_000
  );
}

export const CALL_ERRORS = [
  'notAllowed',
  'notNow',
  'wrongChannel',
  'notConfigured',
  'tryAgain',
] as const;
export type CallError = (typeof CALL_ERRORS)[number];

export function callErrorKey(code: string | undefined): CallError {
  switch (code) {
    case 'NOT_ALLOWED':
    case 'UNAUTHENTICATED':
      return 'notAllowed';
    case 'NOT_NOW':
      return 'notNow';
    case 'WRONG_CHANNEL':
      return 'wrongChannel';
    case 'NOT_CONFIGURED':
      return 'notConfigured';
    default:
      return 'tryAgain';
  }
}

export const MESSAGE_ERRORS = [
  'notAllowed',
  'notNow',
  'uploadsClosed',
  'fileMissing',
  'invalid',
  'tryAgain',
] as const;
export type MessageError = (typeof MESSAGE_ERRORS)[number];

export function messageErrorKey(error: { code?: string; message?: string }): MessageError {
  switch (error.message) {
    case 'NOT_ALLOWED':
    case 'ID_EXISTS':
      return 'notAllowed';
    case 'NOT_NOW':
      return 'notNow';
    case 'UPLOADS_CLOSED':
      return 'uploadsClosed';
    case 'FILE_MISSING':
      return 'fileMissing';
    case 'INVALID':
      return 'invalid';
    default:
      return error.code === '42501' ? 'notAllowed' : 'tryAgain';
  }
}

export const callTokenSchema = z.object({
  token: z.string().min(20),
  url: z.string().startsWith('wss://'),
  room: z.string(),
  channel: z.enum(['video', 'audio']),
  side: z.enum(SIDES),
  expiresAt: z.string(),
});
export type CallToken = z.infer<typeof callTokenSchema>;

export const messageSchema = z.object({
  id: z.guid(),
  sender_side: z.enum(SIDES),
  mine: z.boolean(),
  body: z.string().nullable(),
  sender_name: z.string().nullable(),
  relationship: z.string().nullable(),
  attachment: z
    .object({ path: z.string(), name: z.string(), mime: z.string(), size: z.number() })
    .nullable(),
  created_at: z.string(),
});
export type ThreadMessage = z.infer<typeof messageSchema>;

const personSchema = z.object({
  family_name: z.string().nullable(),
  given_names: z.string().nullable(),
  birth_date: z.string().nullable(),
  birth_date_precision: z.string().nullable(),
  sex: z.string().nullable(),
  jorapha_id: z.string().nullable(),
});

export const threadSchema = z.object({
  patient: personSchema,
  side: z.enum(SIDES),
  channel: z.enum(['in_person', 'video', 'audio', 'chat']),
  status: z.string(),
  starts_at: z.string(),
  ends_at: z.string(),
  can_send: z.boolean(),
  uploads_open: z.boolean(),
  clinician: z.string().nullable(),
  organization: z.string().nullable(),
  organization_phone: z.string().nullable(),
  messages: z.array(messageSchema),
});
export type Thread = z.infer<typeof threadSchema>;

export const queueEntrySchema = z.object({
  appointment_id: z.guid(),
  channel: z.enum(['in_person', 'video', 'audio', 'chat']),
  status: z.enum(['confirmed', 'checked_in', 'in_progress']),
  starts_at: z.string(),
  ends_at: z.string(),
  encounter_id: z.guid().nullable(),
  waiting_since: z.string().nullable(),
  patient_joined_at: z.string().nullable(),
  clinician_joined_at: z.string().nullable(),
  patient: personSchema,
});
export type QueueEntry = z.infer<typeof queueEntrySchema>;
export const queueSchema = z.object({ as_of: z.string(), queue: z.array(queueEntrySchema) });
