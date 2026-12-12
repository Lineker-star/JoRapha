import type { ContentLocale } from '@jorapha/domain';

export type ContentError =
  | 'notAllowed'
  | 'ownContent'
  | 'superseded'
  | 'notApproved'
  | 'fileMissing'
  | 'policyNotApproved'
  | 'ownApproval'
  | 'clinicalHold'
  | 'bitrate'
  | 'invalid'
  | 'tryAgain';

const CODES: Record<string, ContentError> = {
  NOT_ALLOWED: 'notAllowed',
  OWN_CONTENT: 'ownContent',
  SUPERSEDED: 'superseded',
  NOT_FOUND: 'superseded',
  ASSET_NOT_APPROVED: 'notApproved',
  FILE_MISSING: 'fileMissing',
  POLICY_NOT_APPROVED: 'policyNotApproved',
  OWN_APPROVAL: 'ownApproval',
  CLINICAL_HOLD: 'clinicalHold',
  INVALID: 'invalid',
};

export function contentErrorKey(code: string | undefined): ContentError {
  return (code && CODES[code]) || 'tryAgain';
}

export interface AssetRow {
  id: string;
  code: string;
  kind: 'text' | 'audio' | 'video';
  locale: ContentLocale;
  version: number;
  title: string;
  body: string | null;
  status: 'draft' | 'approved' | 'retired';
  path: string | null;
  byte_size: number | null;
  duration_seconds: number | null;
  expires_at: string | null;
  approval_reference: string | null;
  sha256: string | null;
  withdrawal_reason: string | null;
  /** The live version that approving this draft would replace. */
  replaces: number | null;
  /** The last withdrawal of the same code, in any language, since this version was approved. */
  withdrawal: { locale: ContentLocale; version: number; reason: string } | null;
  /** Another language of the code got a newer version after this one was approved. */
  correction: { locale: ContentLocale; version: number } | null;
  mine: boolean;
}

export interface PackRow {
  id: string;
  code: string;
  locale: ContentLocale;
  version: number;
  expires_at: string;
  total: number;
  live: number;
}

/** File types the bucket accepts, with the extension used in the storage path. */
export const MEDIA_TYPES: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
};

/** Same limits as the database (0041): 48 kbit/s audio, 500 kbit/s video, with a margin for the header. */
export function lowBitrate(kind: 'audio' | 'video', bytes: number, seconds: number): boolean {
  return bytes * 8 <= seconds * (kind === 'audio' ? 50400 : 525000) + 80000;
}
