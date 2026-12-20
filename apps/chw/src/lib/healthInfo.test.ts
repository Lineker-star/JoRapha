import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HEALTH_INFO_ROW, parseSavedHealthInfo, refreshHealthInfo } from './healthInfo';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { schema: () => ({ rpc }) } }));

const list = {
  checked_at: '2026-12-20T08:00:00Z',
  packs: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      code: 'malaria',
      locale: 'fr',
      version: 2,
      published_at: '2026-12-01T00:00:00Z',
      expires_at: '2027-06-01T00:00:00Z',
      complete: true,
      items: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          code: 'malaria-net',
          kind: 'text',
          version: 1,
          title: 'Moustiquaire',
          body: 'Dormir sous une moustiquaire imprégnée.',
          path: null,
          mime_type: null,
          byte_size: null,
          duration_seconds: null,
          sha256: null,
          approved_on: '2026-11-30',
          expires_at: '2027-06-01T00:00:00Z',
        },
      ],
    },
  ],
};

function fakeDb() {
  const calls: { sql: string; params: unknown[] }[] = [];
  return {
    calls,
    execute: vi.fn(async (sql: string, params: unknown[] = []) => void calls.push({ sql, params })),
  };
}

beforeEach(() => rpc.mockReset());

describe('parseSavedHealthInfo', () => {
  it('reads a saved list', () => {
    expect(parseSavedHealthInfo(JSON.stringify(list))?.packs).toHaveLength(1);
  });
  it('shows nothing from a missing, broken or invalid copy', () => {
    expect(parseSavedHealthInfo(null)).toBeNull();
    expect(parseSavedHealthInfo('{not json')).toBeNull();
    expect(parseSavedHealthInfo(JSON.stringify({ packs: [] }))).toBeNull();
  });
});

describe('refreshHealthInfo', () => {
  it('replaces the saved copy with the whole list from the server', async () => {
    rpc.mockResolvedValue({ data: list, error: null });
    const db = fakeDb();
    expect(await refreshHealthInfo(db)).toBe(true);
    expect(rpc).toHaveBeenCalledWith('content_packs');
    expect(db.calls).toHaveLength(2);
    expect(db.calls[1]?.sql).toContain('UPDATE reference_cache');
    expect(db.calls[1]?.params[2]).toBe(HEALTH_INFO_ROW);
    expect(JSON.parse(String(db.calls[1]?.params[0]))).toEqual(list);
  });
  it('keeps the previous copy when the server fails or answers something invalid', async () => {
    const db = fakeDb();
    rpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    expect(await refreshHealthInfo(db)).toBe(false);
    rpc.mockResolvedValue({ data: { checked_at: 'x', packs: [{ id: 'bad' }] }, error: null });
    expect(await refreshHealthInfo(db)).toBe(false);
    expect(db.execute).not.toHaveBeenCalled();
  });
});
