// Signed provider callbacks (payments and notifications): HMAC-SHA256 over `<timestamp>.<body>`, sent in
// x-jorapha-timestamp (unix seconds) and x-jorapha-signature (hex). Refused when the timestamp is more than 5 minutes
// off, the signature is missing or wrong, or the headers are malformed. Web APIs only (no Deno globals), so the unit
// tests in packages/sync can load it.

export async function hmacHex(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time comparison of two strings of the same length. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const MAX_SKEW_SECONDS = 300;

/** Signs `<timestamp>.<body>`; the receiver refuses anything older than 5 minutes. */
export async function signedHeaders(secret: string, body: string): Promise<Record<string, string>> {
  const stamp = Math.floor(Date.now() / 1000).toString();
  return {
    'content-type': 'application/json',
    'x-jorapha-timestamp': stamp,
    'x-jorapha-signature': await hmacHex(secret, `${stamp}.${body}`),
  };
}

export async function verifySigned(
  secret: string,
  headers: Headers,
  rawBody: string,
): Promise<boolean> {
  const stamp = headers.get('x-jorapha-timestamp') ?? '';
  const signature = (headers.get('x-jorapha-signature') ?? '').toLowerCase();
  if (!/^\d{9,11}$/.test(stamp)) return false;
  if (!(Math.abs(Date.now() / 1000 - Number(stamp)) <= MAX_SKEW_SECONDS)) return false;
  return safeEqual(signature, await hmacHex(secret, `${stamp}.${rawBody}`));
}
