import { describe, expect, it } from 'vitest';

import {
  type ContentPack,
  contentPackSchema,
  matchesChecksum,
  needsUpdate,
  packBytes,
  packsToDelete,
  usableItems,
} from './contentPack';

const sha = 'ab'.repeat(32);
const item = {
  id: '00000000-0000-4000-8000-000000000002',
  code: 'tap-audio',
  kind: 'audio',
  version: 1,
  title: 'TAP',
  body: null,
  path: 'x.mp3',
  mime_type: 'audio/mpeg',
  byte_size: 300000,
  duration_seconds: 60,
  sha256: sha,
  approved_on: '2026-12-01T00:00:00Z',
  expires_at: '2027-01-01T00:00:00Z',
};
const pack: ContentPack = contentPackSchema.parse({
  id: '00000000-0000-4000-8000-000000000001',
  code: 'tap-pack',
  locale: 'gba',
  version: 2,
  published_at: '2026-12-01T00:00:00Z',
  expires_at: '2027-01-01T00:00:00Z',
  complete: true,
  items: [item],
});

describe('offline content packs (OFF-009)', () => {
  it('shows nothing after the pack or the item expires, also without a connection', () => {
    expect(
      usableItems(pack, '2026-12-20T00:00:00Z', Date.parse('2026-12-31T00:00:00Z')),
    ).toHaveLength(1);
    expect(
      usableItems(pack, '2026-12-20T00:00:00Z', Date.parse('2027-01-01T00:00:00Z')),
    ).toHaveLength(0);
    const early = { ...pack, items: [{ ...pack.items[0]!, expires_at: '2026-12-10T00:00:00Z' }] };
    expect(
      usableItems(early, '2026-12-12T00:00:00Z', Date.parse('2026-12-12T00:00:00Z')),
    ).toHaveLength(0);
    expect(
      usableItems({ ...pack, expires_at: 'not a date' }, '1970-01-01T00:00:00Z', 0),
    ).toHaveLength(0);
  });

  it('drops withdrawn packs and shows nothing from a list that was not checked for a month', () => {
    expect(packsToDelete([pack], [])).toEqual([pack]);
    expect(packsToDelete([pack], [{ ...pack, version: 3 }])).toEqual([]);
    const now = Date.parse('2026-12-31T00:00:00Z');
    expect(usableItems(pack, '2026-11-15T00:00:00Z', now)).toHaveLength(0);
    expect(usableItems(pack, '2027-06-01T00:00:00Z', now)).toHaveLength(0);
    expect(usableItems(pack, 'unknown', now)).toHaveLength(0);
  });

  it('refuses a recording without a checksum, an unknown language and a damaged file', () => {
    expect(
      contentPackSchema.safeParse({ ...pack, items: [{ ...item, sha256: null }] }).success,
    ).toBe(false);
    expect(contentPackSchema.safeParse({ ...pack, locale: 'de' }).success).toBe(false);
    expect(matchesChecksum(pack.items[0]!, sha.toUpperCase())).toBe(true);
    expect(matchesChecksum(pack.items[0]!, 'cd'.repeat(32))).toBe(false);
  });

  it('knows the download size and when a saved copy is out of date', () => {
    expect(packBytes(pack)).toBe(300000);
    expect(needsUpdate(null, pack)).toBe(true);
    expect(needsUpdate(pack, pack)).toBe(false);
    // Withdrawn item: same pack, fewer items.
    expect(needsUpdate(pack, { ...pack, items: [] })).toBe(true);
  });
});
