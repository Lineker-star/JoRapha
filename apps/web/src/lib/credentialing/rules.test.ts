import { describe, expect, it } from 'vitest';

import {
  credentialsPayload,
  decisionSchema,
  DOCUMENT_URL_SECONDS,
  errorKey,
  evidencePathSchema,
  idsOf,
  likePattern,
  MAX_DOCUMENT_BYTES,
  parseApplication,
  parseProfessionRole,
  parseRenewal,
  uploadRequestSchema,
} from './rules';

const USER = '00000000-0000-4000-8000-000000000061';

function form(overrides: Record<string, string> = {}): FormData {
  const data = new FormData();
  const values = {
    familyName: ' Applicant ',
    givenNames: 'Test',
    displayName: 'Dr Test Applicant',
    phone: '',
    specialty: 'general_practice',
    organizationId: '00000000-0000-4000-8000-0000000000a1',
    'registration.issuer': 'Test Council',
    'registration.number': 'TC-0001',
    'registration.issuedOn': '2020-01-01',
    'registration.expiresOn': '2030-01-01',
    'registration.evidencePath': `${USER}/aaaaaaaa-0000-4000-8000-000000000001.pdf`,
    'qualification0.issuer': 'Test University',
    'qualification0.number': 'MD',
    'qualification0.evidencePath': `${USER}/aaaaaaaa-0000-4000-8000-000000000002.pdf`,
    ...overrides,
  };
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}

describe('registration number', () => {
  it.each([
    ['N° 1234/A', true],
    ['\uff11\uff12\uff13', true],
    ['\u0410123', false],
    ['AB\u222812', false],
    ['1\u25CB23', false],
  ])('%s: accepted = %s', (number, accepted) => {
    expect(parseApplication(form({ 'registration.number': number })) !== null).toBe(accepted);
  });
});

describe('application form', () => {
  it('reads a complete application and builds the database payload', () => {
    const app = parseApplication(form());
    expect(app?.familyName).toBe('Applicant');
    expect(credentialsPayload(app!)).toEqual([
      {
        kind: 'registration',
        issuer: 'Test Council',
        number: 'TC-0001',
        issued_on: '2020-01-01',
        expires_on: '2030-01-01',
        evidence_path: `${USER}/aaaaaaaa-0000-4000-8000-000000000001.pdf`,
      },
      {
        kind: 'qualification',
        issuer: 'Test University',
        number: 'MD',
        issued_on: null,
        expires_on: null,
        evidence_path: `${USER}/aaaaaaaa-0000-4000-8000-000000000002.pdf`,
      },
    ]);
  });

  it.each([
    ['the registration number', { 'registration.number': ' ' }],
    ['the council', { 'registration.issuer': '' }],
    ['the registration document', { 'registration.evidencePath': '' }],
    ['a qualification document', { 'qualification0.evidencePath': '' }],
    ['the facility', { organizationId: '' }],
    ['a known specialty', { specialty: 'astrology' }],
    ['dates in order', { 'registration.expiresOn': '2019-01-01' }],
    ['real dates', { 'registration.issuedOn': '2020-02-31' }],
  ])('needs %s', (_name, overrides) => {
    expect(parseApplication(form(overrides))).toBeNull();
  });
});

describe('documents', () => {
  it('links last 5 minutes', () => {
    expect(DOCUMENT_URL_SECONDS).toBe(300);
  });

  it('accepts PDF, JPEG and PNG up to 10 MB only', () => {
    const ok = (type: string, size: number) =>
      uploadRequestSchema.safeParse({ type, size }).success;
    expect(ok('application/pdf', MAX_DOCUMENT_BYTES)).toBe(true);
    expect(ok('application/pdf', MAX_DOCUMENT_BYTES + 1)).toBe(false);
    expect(ok('image/png', 0)).toBe(false);
    expect(ok('image/svg+xml', 100)).toBe(false);
    expect(ok('text/html', 100)).toBe(false);
  });
});

describe('document names', () => {
  const name = 'aaaaaaaa-0000-4000-8000-000000000001.pdf';

  it('accepts the name the database reserves', () => {
    const path = `${USER}/${crypto.randomUUID()}.png`;
    expect(evidencePathSchema.safeParse(path).success).toBe(true);
  });

  // storage-js puts the path in the URL unencoded, so these could send the reviewer's token somewhere else.
  it.each([
    `${USER}/../${name}`,
    `${USER}/%2e%2e/${USER}/${name}`,
    `${USER}/%2e%2e/%2e%2e/%2e%2e/%2e%2e/%2e%2e/%2e%2e/auth/v1/logout`,
    `${USER}/nested/${name}`,
    `${USER}/${name}?download`,
    `${USER}/${name}#x`,
    `${USER}/${name}\n`,
    `${USER}/registration.pdf`,
    name,
  ])('refuses %s', (path) => {
    expect(evidencePathSchema.safeParse(path).success).toBe(false);
  });
});

describe('review decisions', () => {
  const ok = (value: object) => decisionSchema.safeParse(value).success;

  it('an approval records the official source and the expiry date', () => {
    const approve = { decision: 'approve', source: 'Register', expiresOn: '2030-01-01', notes: '' };
    expect(ok(approve)).toBe(true);
    expect(ok({ ...approve, source: '' })).toBe(false);
    expect(ok({ ...approve, expiresOn: '' })).toBe(false);
  });

  it('a refusal or an information request needs a reason', () => {
    expect(ok({ decision: 'reject', notes: 'Not on the register' })).toBe(true);
    expect(ok({ decision: 'reject', notes: ' ' })).toBe(false);
    expect(ok({ decision: 'request_info', notes: '' })).toBe(false);
    expect(ok({ decision: 'activate', notes: 'anything' })).toBe(false);
  });
});

describe('renewal and confirmations', () => {
  it('reads a renewal and needs its document', () => {
    const renewal = new FormData();
    renewal.set('renewal.issuer', 'Test Council');
    renewal.set('renewal.number', 'TC-0001');
    expect(parseRenewal(renewal)).toBeNull();
    renewal.set('renewal.evidencePath', `${USER}/aaaaaaaa-0000-4000-8000-000000000003.pdf`);
    expect(parseRenewal(renewal)?.number).toBe('TC-0001');
  });

  it('keeps only valid confirmed ids', () => {
    const data = new FormData();
    data.append('confirmed', USER);
    data.append('confirmed', 'not-an-id');
    expect(idsOf(data, 'confirmed')).toEqual([USER]);
    expect(idsOf(data, 'match')).toEqual([]);
  });
});

describe('approved profession and role', () => {
  it('reads only "profession:role" with a known role', () => {
    expect(parseProfessionRole('test_nurse:nurse')).toEqual({
      profession: 'test_nurse',
      role: 'nurse',
    });
    for (const value of [
      null,
      '',
      'nurse',
      ':nurse',
      'test_nurse:surgeon',
      'a:nurse',
      'x_y:nurse:z',
    ]) {
      expect(parseProfessionRole(value), String(value)).toBeNull();
    }
  });
});

describe('helpers', () => {
  it('searches literally for LIKE wildcards', () => {
    expect(likePattern('50%_\\x')).toBe('%50\\%\\_\\\\x%');
  });

  it('never shows raw database errors', () => {
    expect(errorKey({ code: '42501', message: 'MFA_REQUIRED' })).toBe('mfaRequired');
    expect(errorKey({ code: '42501', message: 'PRACTITIONER_NOT_ACTIVE' })).toBe(
      'practitionerNotActive',
    );
    expect(errorKey({ code: '22023', message: 'STALE_FILE' })).toBe('staleFile');
    expect(errorKey({ code: '22023', message: 'DOCUMENT_CHANGED' })).toBe('documentChanged');
    expect(errorKey({ code: '42501', message: 'not allowed' })).toBe('notAllowed');
    expect(errorKey({ code: 'XX000', message: 'secret detail' })).toBe('tryAgain');
  });
});
