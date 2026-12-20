import { describe, expect, it } from 'vitest';

import { healthInfoCopyId, parseHealthInfo, shownPacks, tooOldToShow } from './healthInfo';

const now = Date.parse('2026-12-20T10:00:00Z');
const item = (n: number, expires = '2027-06-01T00:00:00Z') => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  code: `item-${n}`,
  kind: 'text' as const,
  version: 1,
  title: `Title ${n}`,
  body: `Body ${n}`,
  path: null,
  mime_type: null,
  byte_size: null,
  duration_seconds: null,
  sha256: null,
  approved_on: '2026-12-01',
  expires_at: expires,
});
const pack = (n: number, locale: string, items: unknown[], expires = '2027-06-01T00:00:00Z') => ({
  id: `00000000-0000-4000-9000-00000000000${n}`,
  code: 'basics',
  locale,
  version: 2,
  published_at: '2026-12-01T00:00:00Z',
  expires_at: expires,
  complete: true,
  items,
});
const answer = (checked: string) => ({
  checked_at: checked,
  packs: [
    pack(1, 'fr', [item(1)]),
    pack(2, 'en', [item(2), item(3, '2026-12-19T00:00:00Z')]),
    pack(3, 'ff', [item(4)], '2026-12-01T00:00:00Z'),
  ],
});

describe('health information in the phone app', () => {
  it('reads only a valid list', () => {
    expect(parseHealthInfo(answer('2026-12-20T09:00:00Z'))?.packs).toHaveLength(3);
    expect(parseHealthInfo({ packs: 'no' })).toBeNull();
    expect(parseHealthInfo(null)).toBeNull();
    // A recording without its checksum is not valid: it could never be checked.
    const bad = answer('2026-12-20T09:00:00Z');
    bad.packs[0]!.items = [{ ...item(1), kind: 'audio', body: null, path: 'a.mp3' }];
    expect(parseHealthInfo(bad)).toBeNull();
  });

  it('shows nothing expired, the app language first', () => {
    const info = parseHealthInfo(answer('2026-12-20T09:00:00Z'))!;
    const shown = shownPacks(info, now, 'en');
    expect(shown.map((p) => p.pack.locale)).toEqual(['en', 'fr']); // ff pack expired
    expect(shown[0]!.items.map((i) => i.code)).toEqual(['item-2']); // item-3 expired
  });

  it('shows nothing from a list older than 30 days or dated in the future', () => {
    const old = parseHealthInfo(answer('2026-11-01T00:00:00Z'))!;
    expect(shownPacks(old, now, 'fr')).toEqual([]);
    expect(tooOldToShow(old, now)).toBe(true);
    const future = parseHealthInfo(answer('2026-12-21T00:00:00Z'))!;
    expect(shownPacks(future, now, 'fr')).toEqual([]);
    expect(tooOldToShow(parseHealthInfo(answer('2026-12-19T00:00:00Z'))!, now)).toBe(false);
  });

  it('keeps the copy under its own name for the account', () => {
    expect(healthInfoCopyId('u1')).toBe('u1#health-info');
  });
});
