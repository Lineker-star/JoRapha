import { createHmac, randomBytes } from 'node:crypto';

import { afterEach, describe, expect, it, vi } from 'vitest';

// Edge Function files are Deno code outside this package. They are loaded through a variable path so tsc does not
// type-check them here (they read Deno.env inside functions, which the tests stub); at import they use Web APIs only.
const FUNCTIONS = new URL('../../../supabase/functions', import.meta.url).href;
const payments: unknown = await import(/* @vite-ignore */ `${FUNCTIONS}/_shared/payments.ts`);
const livekit: unknown = await import(/* @vite-ignore */ `${FUNCTIONS}/livekit-token/token.ts`);

// Threat model E5 (forged payment webhook) and E9 (LiveKit token scope): the unit tests listed as missing.

const { verifySigned, signedHeaders, sandboxAdapter } = payments as {
  verifySigned: (secret: string, headers: Headers, rawBody: string) => Promise<boolean>;
  signedHeaders: (secret: string, body: string) => Promise<Record<string, string>>;
  sandboxAdapter: () => {
    verifyWebhook: (headers: Headers, rawBody: string) => Promise<Record<string, unknown> | null>;
  };
};

interface RoomGrant {
  room: string;
  identity: string;
  channel: 'video' | 'audio';
  expiresAt: number;
}
const { claimsFor, signToken } = livekit as {
  claimsFor: (grant: RoomGrant, apiKey: string, now: number) => Record<string, unknown>;
  signToken: (grant: RoomGrant, apiKey: string, apiSecret: string, now: number) => Promise<string>;
};

// Fresh random keys for each run: nothing secret-looking is written in the code.
const SECRET = randomBytes(32).toString('hex');
const LIVEKIT_SECRET = randomBytes(32).toString('hex');
const BODY = JSON.stringify({
  event_id: 'evt_1',
  reference: 'ref_1',
  kind: 'payment',
  status: 'succeeded',
});

function sign(secret: string, stamp: string, body: string): string {
  return createHmac('sha256', secret).update(`${stamp}.${body}`).digest('hex');
}

describe('payment webhook signature (verifySigned)', () => {
  afterEach(() => vi.useRealTimers());

  it('accepts what signedHeaders produced', async () => {
    const headers = new Headers(await signedHeaders(SECRET, BODY));
    expect(await verifySigned(SECRET, headers, BODY)).toBe(true);
  });

  it('refuses a wrong secret', async () => {
    const headers = new Headers(await signedHeaders('another-secret', BODY));
    expect(await verifySigned(SECRET, headers, BODY)).toBe(false);
  });

  it('refuses a body changed by one byte', async () => {
    const headers = new Headers(await signedHeaders(SECRET, BODY));
    const changed = BODY.replace('succeeded', 'succeedee');
    expect(changed).toHaveLength(BODY.length);
    expect(await verifySigned(SECRET, headers, changed)).toBe(false);
  });

  it('refuses a correctly signed timestamp 6 minutes old, or 6 minutes ahead', async () => {
    const now = Math.floor(Date.now() / 1000);
    for (const stamp of [String(now - 360), String(now + 360)]) {
      const headers = new Headers({
        'x-jorapha-timestamp': stamp,
        'x-jorapha-signature': sign(SECRET, stamp, BODY),
      });
      expect(await verifySigned(SECRET, headers, BODY)).toBe(false);
    }
  });

  it('accepts a timestamp 4 minutes old', async () => {
    const stamp = String(Math.floor(Date.now() / 1000) - 240);
    const headers = new Headers({
      'x-jorapha-timestamp': stamp,
      'x-jorapha-signature': sign(SECRET, stamp, BODY),
    });
    expect(await verifySigned(SECRET, headers, BODY)).toBe(true);
  });

  it('refuses missing or malformed headers', async () => {
    const stamp = String(Math.floor(Date.now() / 1000));
    const good = sign(SECRET, stamp, BODY);
    const cases: Record<string, string>[] = [
      {},
      { 'x-jorapha-timestamp': stamp },
      { 'x-jorapha-signature': good },
      { 'x-jorapha-timestamp': `${stamp}.5`, 'x-jorapha-signature': good },
      { 'x-jorapha-timestamp': 'abc', 'x-jorapha-signature': good },
      { 'x-jorapha-timestamp': stamp, 'x-jorapha-signature': good.slice(0, -1) },
      { 'x-jorapha-timestamp': stamp, 'x-jorapha-signature': '' },
    ];
    for (const h of cases) expect(await verifySigned(SECRET, new Headers(h), BODY)).toBe(false);
  });
});

describe('sandbox adapter webhook', () => {
  const env = new Map<string, string>();
  const g = globalThis as { Deno?: unknown };
  afterEach(() => {
    env.clear();
    delete g.Deno;
  });
  const adapter = () => {
    g.Deno = { env: { get: (k: string) => env.get(k) } };
    return sandboxAdapter();
  };
  const signedFor = (secret: string) => {
    const stamp = String(Math.floor(Date.now() / 1000));
    return new Headers({
      'x-jorapha-timestamp': stamp,
      'x-jorapha-signature': sign(secret, stamp, BODY),
    });
  };

  it('refuses every webhook while its secret is missing or shorter than 32 characters', async () => {
    // An empty secret would let anyone compute a valid signature.
    expect(await adapter().verifyWebhook(signedFor(''), BODY)).toBeNull();
    env.set('PAYMENTS_SANDBOX_WEBHOOK_SECRET', 'short-secret');
    expect(await adapter().verifyWebhook(signedFor('short-secret'), BODY)).toBeNull();
  });

  it('accepts a webhook signed with the configured secret and refuses a forged one', async () => {
    const secret = 'x'.repeat(40);
    env.set('PAYMENTS_SANDBOX_WEBHOOK_SECRET', secret);
    const event = await adapter().verifyWebhook(signedFor(secret), BODY);
    expect(event).toMatchObject({ eventId: 'evt_1', providerRef: 'ref_1', status: 'succeeded' });
    expect(await adapter().verifyWebhook(signedFor('y'.repeat(40)), BODY)).toBeNull();
  });
});

describe('LiveKit token scope (claimsFor, signToken)', () => {
  const now = 1_800_000_000;
  const grant = (channel: 'video' | 'audio'): RoomGrant => ({
    room: 'room-abc',
    identity: 'id-123',
    channel,
    expiresAt: now + 3600,
  });
  const video = (c: Record<string, unknown>) => c.video as Record<string, unknown>;

  it('never grants recording, administration, room creation or listing, ingress, data or metadata', () => {
    for (const channel of ['video', 'audio'] as const) {
      const v = video(claimsFor(grant(channel), 'key', now));
      for (const flag of [
        'roomRecord',
        'roomAdmin',
        'roomCreate',
        'roomList',
        'ingressAdmin',
        'canPublishData',
        'canUpdateOwnMetadata',
      ]) {
        expect(v[flag], `${channel}: ${flag}`).toBe(false);
      }
      expect(v.room).toBe('room-abc');
      expect(v.roomJoin).toBe(true);
    }
  });

  it('lets an audio appointment publish the microphone only; video adds the camera, never the screen', () => {
    expect(video(claimsFor(grant('audio'), 'key', now)).canPublishSources).toEqual(['microphone']);
    expect(video(claimsFor(grant('video'), 'key', now)).canPublishSources).toEqual([
      'microphone',
      'camera',
    ]);
  });

  it('carries the expiry it was given and starts at most 10 s early', () => {
    const c = claimsFor(grant('video'), 'key', now);
    expect(c.exp).toBe(now + 3600);
    expect(c.nbf).toBe(now - 10);
    expect(c.sub).toBe('id-123');
    expect(c.iss).toBe('key');
  });

  it('signs an HS256 JWT that verifies with the secret and carries the same claims', async () => {
    const token = await signToken(grant('audio'), 'key', LIVEKIT_SECRET, now);
    const [header, payload, signature] = token.split('.');
    const expected = createHmac('sha256', LIVEKIT_SECRET)
      .update(`${header}.${payload}`)
      .digest('base64url');
    expect(signature).toBe(expected);
    const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    expect(decode(header!)).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(video(decode(payload!)).canPublishSources).toEqual(['microphone']);
    expect(video(decode(payload!)).roomRecord).toBe(false);
  });
});
