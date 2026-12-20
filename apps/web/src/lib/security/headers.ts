/**
 * Security headers for every response (next.config.ts). Plain module: it runs in the Next.js config, not in the app.
 *
 * The Content-Security-Policy is sent in report-only mode first: browsers log what it would block, in the developer
 * console only. It has no report address, because violation reports carry page addresses and must not go to a third
 * party. It is enforced once the pages have been checked (sign-in captcha, map, video calls, uploads, downloads).
 */
export interface HeaderOptions {
  /** NEXT_PUBLIC_SUPABASE_URL, for data, files and live updates. */
  supabaseUrl?: string | undefined;
  /** `next dev` needs eval for fast refresh; production never gets it. */
  dev?: boolean;
}

const TURNSTILE = 'https://challenges.cloudflare.com';
const MAP_TILES = 'https://tile.openstreetmap.org';

function origins(url: string | undefined): { https: string[]; wss: string[] } {
  if (!url) return { https: [], wss: [] };
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return { https: [], wss: [] };
    return { https: [u.origin], wss: [`${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}`] };
  } catch {
    return { https: [], wss: [] };
  }
}

export function contentSecurityPolicy({ supabaseUrl, dev = false }: HeaderOptions): string {
  const supabase = origins(supabaseUrl);
  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    // Next.js inlines small scripts; removing 'unsafe-inline' needs nonces (a later step).
    ['script-src', ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : []), TURNSTILE]],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'data:', 'blob:', MAP_TILES, ...supabase.https]],
    ['font-src', ["'self'"]],
    // Video calls: the LiveKit address comes with the call token, so any secure socket is allowed.
    ['connect-src', ["'self'", ...supabase.https, ...supabase.wss, 'wss:', MAP_TILES, TURNSTILE]],
    ['media-src', ["'self'", 'blob:', ...supabase.https]],
    // The map draws in workers made from blob: addresses.
    ['worker-src', ["'self'", 'blob:']],
    ['frame-src', [TURNSTILE]],
    ['manifest-src', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['object-src', ["'none'"]],
    ['form-action', ["'self'"]],
  ];
  return directives.map(([name, values]) => `${name} ${values.join(' ')}`).join('; ');
}

export function securityHeaders(options: HeaderOptions): { key: string; value: string }[] {
  return [
    { key: 'Content-Security-Policy-Report-Only', value: contentSecurityPolicy(options) },
    // HTTPS only for two years, subdomains included (threat model W5). Not in development (http://localhost). No
    // "preload": joining the browsers' built-in list is a lasting decision for the owner's domain.
    ...(options.dev
      ? []
      : [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]),
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    // Camera and microphone for video calls, location for "near me" and facility positions; nothing else.
    {
      key: 'Permissions-Policy',
      value:
        'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), serial=(), bluetooth=(), browsing-topics=()',
    },
  ];
}
