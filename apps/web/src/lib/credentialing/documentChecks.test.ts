import { describe, expect, it } from 'vitest';

import {
  detectType,
  isEvidencePath,
  isNotFound,
  MAX_BYTES,
  maySkipScan,
} from '../../../../../supabase/functions/credential-documents/checks';

// Pure checks of the credential-documents Edge Function.
const pdf = new TextEncoder().encode('%PDF-1.4 synthetic');
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

describe('file type', () => {
  it('is read from the content', () => {
    expect(detectType(pdf, 'x.pdf')).toBe('application/pdf');
    expect(detectType(png, 'x.png')).toBe('image/png');
    expect(detectType(jpg, 'x.jpg')).toBe('image/jpeg');
  });

  it('refuses other content, whatever the name says', () => {
    expect(detectType(new TextEncoder().encode('<html><script>'), 'x.pdf')).toBeNull();
    expect(detectType(new TextEncoder().encode('MZ executable'), 'x.jpg')).toBeNull();
    expect(detectType(png, 'x.pdf')).toBeNull();
  });

  it('refuses empty and oversized files', () => {
    expect(detectType(new Uint8Array(), 'x.pdf')).toBeNull();
    const big = new Uint8Array(MAX_BYTES + 1);
    big.set(pdf);
    expect(detectType(big, 'x.pdf')).toBeNull();
  });
});

describe('malware scan', () => {
  it('can be skipped only on a local stack that asks for it', () => {
    expect(maySkipScan('http://kong:8000', 'true')).toBe(true);
    expect(maySkipScan('http://kong:8000', undefined)).toBe(false);
    expect(maySkipScan('http://kong:8000', 'env(ALLOW_UNSCANNED_DOCUMENTS)')).toBe(false);
  });

  it('can never be skipped on a hosted project', () => {
    expect(maySkipScan('https://example.supabase.co', 'true')).toBe(false);
    expect(maySkipScan('http://health.example.org', 'true')).toBe(false);
    expect(maySkipScan('http://kong.example.org', 'true')).toBe(false);
    expect(maySkipScan('not a url', 'true')).toBe(false);
  });
});

describe('storage errors', () => {
  it('only a confirmed "not found" means the document is missing', () => {
    expect(isNotFound({ status: 404, code: 'NoSuchKey', message: 'missing' })).toBe(true);
    expect(isNotFound({ status: 404 })).toBe(false);
    expect(isNotFound({ message: 'getaddrinfo ENOTFOUND kong' })).toBe(false);
    expect(isNotFound({ status: 404, message: 'Tenant or user not found' })).toBe(false);
    expect(isNotFound({ status: 400, statusCode: '404', message: 'Object not found' })).toBe(true);
    expect(isNotFound({ status: 503, message: 'upstream timeout' })).toBe(false);
    expect(isNotFound({ status: 404, message: 'Bucket not found' })).toBe(false);
    expect(isNotFound(null)).toBe(false);
  });
});

describe('object name', () => {
  const user = '00000000-0000-4000-8000-000000000061';

  it('accepts only <user>/<uuid>.<ext>', () => {
    expect(isEvidencePath(`${user}/aaaaaaaa-0000-4000-8000-000000000001.pdf`)).toBe(true);
    expect(isEvidencePath(`${user}/%2e%2e/auth/v1/logout`)).toBe(false);
    expect(isEvidencePath(null)).toBe(false);
  });
});
