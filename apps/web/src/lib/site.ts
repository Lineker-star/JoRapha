import 'server-only';

import { headers } from 'next/headers';

/**
 * Public address of this site for links printed on paper (the prescription QR code). In production it must be
 * configured (NEXT_PUBLIC_SITE_URL): request headers are only trusted in local development, so a forged Host or
 * X-Forwarded-Host can never end up printed in a QR code (same rule as the e-mail links in lib/auth/actions.ts).
 */
export async function publicOrigin(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  if (configured) return configured.replace(/\/$/, '');
  if (process.env.NODE_ENV === 'production') {
    throw new Error('NEXT_PUBLIC_SITE_URL must be set in production');
  }
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}
