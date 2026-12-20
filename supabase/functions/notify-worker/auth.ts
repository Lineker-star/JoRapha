// Who may run notify-worker: only the scheduler, which sends the service-role key as a bearer token. Web APIs only
// (no Deno globals), so the unit tests in packages/sync can load it.

import { safeEqual } from '../_shared/signature.ts';

/**
 * null when the caller may run the worker; otherwise the HTTP status to answer: 500 when the function's own key is
 * missing or too short (misconfigured, never treated as "anyone"), 401 for any other bearer.
 */
export function schedulerAuth(authorization: string | null, serviceKey: string): 401 | 500 | null {
  if (serviceKey.length < 20) return 500;
  return safeEqual(authorization ?? '', `Bearer ${serviceKey}`) ? null : 401;
}
