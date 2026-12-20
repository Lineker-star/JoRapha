import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

// @ts-expect-error -- the Edge Function file is Deno code outside this package; it has no imports, so Vitest runs it.
import * as edge from '../../../supabase/functions/sync-ingest/appVersion.ts';

import { APP_VERSION_HEADER, appVersionHeader, interpretResponse } from './protocol';

const { isBelow, readAppVersion } = edge as {
  isBelow: (v: [number, number, number], minimum: unknown) => boolean;
  readAppVersion: (h: string | null) => { app: string; version: number[] } | null;
};

describe('minimum app version on uploads (playbook 13.2)', () => {
  it('sends the app and its version, and nothing when the version is unknown', () => {
    expect(appVersionHeader('chw', '1.2.3')).toEqual({ [APP_VERSION_HEADER]: 'chw@1.2.3' });
    expect(appVersionHeader('patient', undefined)).toEqual({});
  });

  it('uses the same header name as the Edge Function', () => {
    const source = readFileSync(
      new URL('../../../supabase/functions/sync-ingest/appVersion.ts', import.meta.url),
      'utf8',
    );
    expect(source).toContain(`APP_VERSION_HEADER = '${APP_VERSION_HEADER}'`);
  });

  it('reads what the apps send, and refuses nothing it cannot read', () => {
    expect(readAppVersion('patient@1.4.0')).toEqual({ app: 'patient', version: [1, 4, 0] });
    expect(readAppVersion('chw@2.0.1-preview.3')).toEqual({ app: 'chw', version: [2, 0, 1] });
    expect(readAppVersion(null)).toBeNull();
    expect(readAppVersion('web@1.0.0')).toBeNull();
    expect(readAppVersion('chw@1.0')).toBeNull();
  });

  it('refuses only a version that is lower than a readable minimum', () => {
    expect(isBelow([1, 2, 3], '1.3.0')).toBe(true);
    expect(isBelow([1, 2, 3], '1.2.3')).toBe(false);
    expect(isBelow([1, 10, 0], '1.9.9')).toBe(false);
    expect(isBelow([0, 9, 9], '0.0.0')).toBe(false);
    expect(isBelow([1, 0, 0], null)).toBe(false);
    expect(isBelow([1, 0, 0], 'soon')).toBe(false);
  });

  it('keeps the queue when the server asks for an update', () => {
    expect(interpretResponse(426, { error: 'UPDATE_REQUIRED' })).toEqual({ kind: 'retry' });
  });
});
