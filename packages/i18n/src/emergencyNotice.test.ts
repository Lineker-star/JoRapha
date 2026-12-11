import { describe, expect, it } from 'vitest';

import { approvedNotice } from './emergencyNotice';

interface ReleaseCheck {
  isProductionRelease(env: Record<string, string | undefined>): boolean;
  missingNoticeFields(content: unknown, nowMs?: number): string[];
}
const script = new URL('../../../scripts/release-content.mjs', import.meta.url).href;
const { isProductionRelease, missingNoticeFields } = (await import(script)) as ReleaseCheck;

// Placeholder words, not a real notice.
const complete = {
  version: '1',
  approvedBy: 'TEST',
  approvedOn: '2026-12-01',
  fr: 'TEST FR',
  en: 'TEST EN',
};

describe('emergency notice', () => {
  it('is shown, exactly as written, when the approval is complete', () => {
    expect(approvedNotice(complete)).toEqual({ fr: 'TEST FR', en: 'TEST EN' });
    expect(missingNoticeFields(complete, Date.parse('2026-12-01T08:00:00Z'))).toEqual([]);
  });

  it.each<[string, unknown]>([
    ...Object.keys(complete).flatMap((field): [string, unknown][] => [
      [`${field} missing`, { ...complete, [field]: null }],
      [`${field} blank`, { ...complete, [field]: '  ' }],
    ]),
    ['a date in another format', { ...complete, approvedOn: '1 December 2026' }],
    ['an impossible date', { ...complete, approvedOn: '2026-02-30' }],
    ['an impossible month', { ...complete, approvedOn: '2026-99-99' }],
    ['nothing', null],
  ])('is never shown, and blocks production, with %s', (_name, content) => {
    expect(approvedNotice(content)).toBeNull();
    expect(missingNoticeFields(content)).not.toEqual([]);
  });
});

describe('release check', () => {
  it('refuses a future approval date, which never hides the notice in the app', () => {
    const now = Date.parse('2026-11-01T08:00:00Z');
    expect(missingNoticeFields(complete, now)).toEqual(['approvedOn']);
    expect(approvedNotice(complete)).not.toBeNull();
  });

  it.each([
    [{ VERCEL_ENV: 'production' }],
    [{ EAS_BUILD_PROFILE: 'production' }],
    [{ EAS_BUILD_PROFILE: 'store' }],
    [{ JORAPHA_RELEASE: 'production' }],
    [{ JORAPHA_RELEASE: 'prod ' }],
  ])('applies to %j', (env) => {
    expect(isProductionRelease(env)).toBe(true);
  });

  const dev = 'https://okniddsbpzjflpdgtyax.supabase.co';
  const other = 'https://bqrcsazvrsyzspzpfgrb.supabase.co';

  it.each([
    [{ VERCEL_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: other }],
    [
      {
        VERCEL_ENV: 'production',
        NEXT_PUBLIC_SUPABASE_URL: 'https://okniddsbpzjflpdgtyax.evil.example',
      },
    ],
    [{ VERCEL_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: dev, EXPO_PUBLIC_SUPABASE_URL: other }],
    [{ VERCEL_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: dev, JORAPHA_RELEASE: 'production' }],
    [{ EAS_BUILD_PROFILE: 'production', EXPO_PUBLIC_SUPABASE_URL: 'not a url' }],
  ])('still applies to a real release: %j', (env) => {
    expect(isProductionRelease(env)).toBe(true);
  });

  it.each([
    [{ VERCEL_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: dev }],
    [{ VERCEL_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: ` ${dev}/ ` }],
    [{ EAS_BUILD_PROFILE: 'production', EXPO_PUBLIC_SUPABASE_URL: dev }],
  ])('does not stop a test deployment on the dev project: %j', (env) => {
    expect(isProductionRelease(env)).toBe(false);
  });

  it.each([[{}], [{ VERCEL_ENV: 'preview' }], [{ EAS_BUILD_PROFILE: 'preview' }]])(
    'does not apply to %j',
    (env) => {
      expect(isProductionRelease(env)).toBe(false);
    },
  );
});
