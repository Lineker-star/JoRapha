import 'server-only';

import { headers } from 'next/headers';

/**
 * Public address of this site for links printed on paper (the prescription QR code). The configured
 * NEXT_PUBLIC_SITE_URL wins; without it (local development) the request's own host is used.
 */
export async function publicOrigin(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  if (configured) return configured.replace(/\/$/, '');
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}
