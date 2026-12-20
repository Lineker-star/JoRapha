import { expect, test, type APIRequestContext } from '@playwright/test';

// Threat model W6: a Server Action posted from another site must be refused before Next.js even looks the action
// up. Same fake action id twice: from a foreign Origin, then from our own. The foreign call is refused (error status)
// and answers differently from the same-origin call (action not found), which proves the Origin check ran first.
// No real action is called, so nothing is sent or written.

const FAKE_ACTION = '0'.repeat(40);

async function postAction(request: APIRequestContext, baseURL: string, origin: string) {
  return request.post(`${baseURL}/fr/sign-in`, {
    headers: {
      'Next-Action': FAKE_ACTION,
      Origin: origin,
      'Content-Type': 'text/plain;charset=UTF-8',
    },
    data: '[]',
    maxRedirects: 0,
    failOnStatusCode: false,
  });
}

test('a Server Action from a foreign Origin is refused before the action lookup', async ({
  request,
  baseURL,
}) => {
  const base = baseURL ?? 'http://localhost:3000';
  const foreign = await postAction(request, base, 'https://attacker.example');
  const same = await postAction(request, base, new URL(base).origin);

  expect(foreign.status()).toBeGreaterThanOrEqual(400);
  expect(same.status()).toBeGreaterThanOrEqual(400);
  expect(foreign.status()).not.toBe(same.status());
  // Never a page or a redirect for the foreign call.
  expect(foreign.headers()['location']).toBeUndefined();
  expect(await foreign.text()).not.toContain('<html');
});
