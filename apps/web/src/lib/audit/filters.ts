import 'server-only';

import { cookies } from 'next/headers';

import { type AuditFilters, readFilters } from './review';

/** The cookie that keeps the filters of a review: sent only to this site, unreadable by scripts, gone in 30 minutes. */
export const FILTER_COOKIE = 'jr_audit_filters';
export const FILTER_COOKIE_SECONDS = 30 * 60;

export async function readFilterCookie(): Promise<AuditFilters> {
  const raw = (await cookies()).get(FILTER_COOKIE)?.value;
  if (!raw) return readFilters({});
  try {
    const value: unknown = JSON.parse(raw);
    return readFilters(typeof value === 'object' && value !== null ? { ...value } : {});
  } catch {
    return readFilters({});
  }
}
