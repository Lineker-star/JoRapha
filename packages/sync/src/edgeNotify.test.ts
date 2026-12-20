import { createHmac, randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

// Threat model E7 (forged delivery callback) and E8 (anyone triggers notify-worker): the checks those functions run
// before anything else, loaded from the function sources through a variable path (tsc does not check Deno code here).
const FUNCTIONS = new URL('../../../supabase/functions', import.meta.url).href;
const signature = (await import(/* @vite-ignore */ `${FUNCTIONS}/_shared/signature.ts`)) as {
  verifySigned: (secret: string, headers: Headers, rawBody: string) => Promise<boolean>;
};
const auth = (await import(/* @vite-ignore */ `${FUNCTIONS}/notify-worker/auth.ts`)) as {
  schedulerAuth: (authorization: string | null, serviceKey: string) => 401 | 500 | null;
};

const SECRET = randomBytes(32).toString('hex');
const BODY = JSON.stringify({ provider: 'mock', provider_ref: 'ref_1', status: 'delivered' });
const now = () => Math.floor(Date.now() / 1000);
const headersFor = (secret: string, stamp: number, body: string) =>
  new Headers({
    'x-jorapha-timestamp': String(stamp),
    'x-jorapha-signature': createHmac('sha256', secret).update(`${stamp}.${body}`).digest('hex'),
  });

describe('notify-callback signature (E7)', () => {
  it('accepts a callback signed with the secret within 5 minutes', async () => {
    expect(await signature.verifySigned(SECRET, headersFor(SECRET, now(), BODY), BODY)).toBe(true);
  });

  it('refuses another secret, a changed status, an old or future timestamp, and no headers', async () => {
    const other = randomBytes(32).toString('hex');
    expect(await signature.verifySigned(SECRET, headersFor(other, now(), BODY), BODY)).toBe(false);
    const changed = BODY.replace('delivered', 'failed');
    expect(await signature.verifySigned(SECRET, headersFor(SECRET, now(), BODY), changed)).toBe(
      false,
    );
    expect(await signature.verifySigned(SECRET, headersFor(SECRET, now() - 301, BODY), BODY)).toBe(
      false,
    );
    expect(await signature.verifySigned(SECRET, headersFor(SECRET, now() + 301, BODY), BODY)).toBe(
      false,
    );
    expect(await signature.verifySigned(SECRET, new Headers(), BODY)).toBe(false);
  });

  it('accepts an upper-case signature (hex is compared lower-case)', async () => {
    const h = headersFor(SECRET, now(), BODY);
    h.set('x-jorapha-signature', h.get('x-jorapha-signature')!.toUpperCase());
    expect(await signature.verifySigned(SECRET, h, BODY)).toBe(true);
  });
});

describe('notify-worker caller (E8)', () => {
  const key = randomBytes(32).toString('hex');

  it('lets the scheduler run it with the service-role bearer', () => {
    expect(auth.schedulerAuth(`Bearer ${key}`, key)).toBeNull();
  });

  it('answers 401 to a wrong, missing, unprefixed or anon bearer', () => {
    for (const header of [
      `Bearer ${randomBytes(32).toString('hex')}`,
      null,
      '',
      key,
      `bearer ${key}`,
      `Bearer ${key} `,
    ]) {
      expect(auth.schedulerAuth(header, key), String(header)).toBe(401);
    }
  });

  it('answers 500 and never runs when its own key is missing or too short', () => {
    expect(auth.schedulerAuth('Bearer ', '')).toBe(500);
    expect(auth.schedulerAuth('Bearer short', 'short')).toBe(500);
  });
});
