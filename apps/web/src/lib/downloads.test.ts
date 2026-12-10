import { describe, expect, it } from 'vitest';

import { androidApkUrl, DEFAULT_ANDROID_APK_URL } from './downloads';

describe('androidApkUrl', () => {
  it('uses the release address by default', () => {
    expect(androidApkUrl(undefined)).toBe(DEFAULT_ANDROID_APK_URL);
  });

  it('accepts another https address and hides the download when empty', () => {
    expect(androidApkUrl(' https://example.test/app.apk ')).toBe('https://example.test/app.apk');
    expect(androidApkUrl('')).toBeNull();
  });

  it('never links to anything but https', () => {
    for (const value of [
      'javascript:alert(1)',
      'http://example.test/a.apk',
      '/local.apk',
      'https://a b',
    ]) {
      expect(androidApkUrl(value)).toBeNull();
    }
  });
});
