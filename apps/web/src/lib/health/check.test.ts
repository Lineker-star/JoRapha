import { describe, expect, it, vi } from 'vitest';

import { checkHealth, type Health, sharedHealth } from './check';

const base = {
  url: 'https://example.supabase.co/',
  publishableKey: 'sb_publishable_test',
};

function clock(...times: number[]): () => number {
  let i = 0;
  return () => times[Math.min(i++, times.length - 1)] ?? 0;
}

describe('health check (playbook 13.3)', () => {
  it('is ok when the database answers through the public RPC', async () => {
    const fetchImpl = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response('[]', { status: 200 })),
    );
    const health = await checkHealth({ ...base, fetchImpl, now: clock(1000, 1042, 1042) });
    expect(health).toEqual({
      status: 'ok',
      database: 'ok',
      database_ms: 42,
      checked_at: new Date(1042).toISOString(),
    });
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe('https://example.supabase.co/rest/v1/rpc/app_version_policy');
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>)['accept-profile']).toBe('api');
  });

  it('is down when the database answers with an error, does not answer, or is not configured', async () => {
    const failing = vi.fn<typeof fetch>(() => Promise.resolve(new Response('', { status: 503 })));
    expect((await checkHealth({ ...base, fetchImpl: failing })).status).toBe('down');
    const offline = vi.fn<typeof fetch>(() => Promise.reject(new TypeError('fetch failed')));
    const down = await checkHealth({ ...base, fetchImpl: offline });
    expect(down).toMatchObject({ status: 'down', database: 'down', database_ms: null });
    const unused = vi.fn<typeof fetch>();
    expect((await checkHealth({ ...base, url: undefined, fetchImpl: unused })).status).toBe('down');
    expect(unused).not.toHaveBeenCalled();
  });

  it('shares one probe between callers for 15 s', async () => {
    let t = 0;
    const result: Health = {
      status: 'ok',
      database: 'ok',
      database_ms: 5,
      checked_at: new Date(0).toISOString(),
    };
    const check = vi.fn(() => Promise.resolve(result));
    const get = sharedHealth(check, { now: () => t });
    await Promise.all([get(), get(), get()]);
    t = 14_999;
    await get();
    expect(check).toHaveBeenCalledTimes(1);
    t = 15_000;
    await get();
    expect(check).toHaveBeenCalledTimes(2);
  });
});
