import { describe, expect, it, vi } from 'vitest';

import { checkHealth } from './check';

const base = {
  url: 'https://example.supabase.co/',
  publishableKey: 'sb_publishable_test',
  commit: 'abcdef0123456789',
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
      commit: 'abcdef0',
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

  it('shows only a short commit id, and nothing that is not one', async () => {
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(new Response('[]')));
    expect((await checkHealth({ ...base, commit: '<script>', fetchImpl })).commit).toBeNull();
    expect((await checkHealth({ ...base, commit: undefined, fetchImpl })).commit).toBeNull();
  });
});
