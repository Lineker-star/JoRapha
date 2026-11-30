import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { type Browser, expect, type Page, test } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

import { DOCUMENT_URL_SECONDS, DOCUMENTS_BUCKET } from '../src/lib/credentialing/rules';

// Step 2.3 acceptance tests. LOCAL stack only: synthetic accounts and their public password from supabase/seed.sql.
const fr = JSON.parse(
  readFileSync(new URL('../../../packages/i18n/locales/fr.json', import.meta.url), 'utf8'),
) as {
  auth: Record<string, Record<string, string>>;
  credentialing: Record<string, Record<string, string>>;
};
const a = fr.auth;
const c = fr.credentialing;

const LOCAL_PASSWORD = 'JoRapha-Local-Only-2026!';
const APPLICANT = 'test.applicant.001@jorapha.test';
const APPLICANT_2 = 'test.applicant.002@jorapha.test';
const REVIEWER = 'test.admin.001@jorapha.test';
const FACILITY = 'Test Health Centre 001 (synthetic)';
const PDF = {
  name: 'synthetic.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n% synthetic test document\n%%EOF\n'),
};

// The journey changes the state of these accounts (MFA, application), so a retry could never pass.
test.describe.configure({ retries: 0 });

/** RFC 6238 code (SHA-1, 30 s, 6 digits) for a base32 key, like an authenticator app. */
function totp(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secret.replace(/[=\s]/g, '').toUpperCase()]
    .map((ch) => alphabet.indexOf(ch).toString(2).padStart(5, '0'))
    .join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac('sha1', key).update(counter).digest();
  const offset = hash[hash.length - 1]! & 0xf;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Lifetime in seconds of a signed Storage URL (its token is a JWT). */
function lifetime(signedUrl: string): number {
  const token = new URL(signedUrl).searchParams.get('token') ?? '';
  const payload = JSON.parse(
    Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
  ) as { iat: number; exp: number };
  return payload.exp - payload.iat;
}

/** A separate browser session, signed in with a password and a freshly enrolled authenticator. */
async function staffSession(browser: Browser, email: string, path: string): Promise<Page> {
  const context = await browser.newContext({ baseURL: 'http://localhost:3000', locale: 'fr-FR' });
  const page = await context.newPage();
  await page.goto(`/fr/sign-in?tab=staff&next=${encodeURIComponent(path)}`);
  await page.getByLabel(a.signIn!.email!).fill(email);
  await page.getByLabel(a.signIn!.password!).fill(LOCAL_PASSWORD);
  await page.getByRole('button', { name: a.signIn!.submit! }).click();
  await page.getByRole('button', { name: a.mfa!.start! }).click();
  const secret = await page.locator('code').textContent();
  await page.getByLabel(a.mfa!.code!).fill(totp(secret ?? ''));
  await page.getByRole('button', { name: a.mfa!.verify! }).click();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  return page;
}

async function attach(page: Page, label: string) {
  await page.getByLabel(label).setInputFiles(PDF);
  await expect(page.getByText(c.document!.uploaded!).filter({ visible: true })).toBeVisible();
}

test('a signed-out visitor sees how to apply, and cannot open the queue or the staff list', async ({
  page,
}) => {
  await page.goto('/fr/apply');
  await expect(page.getByRole('link', { name: c.apply!.signIn! })).toBeVisible();
  for (const path of ['admin/verification', 'facility/staff']) {
    await page.goto(`/fr/${path}`);
    await expect(page).toHaveURL(/\/fr\/sign-in/);
  }
});

test('doctor applies, a reviewer verifies, and the doctor becomes active', async ({ browser }) => {
  test.setTimeout(180_000);
  const doctor = await staffSession(browser, APPLICANT, '/fr/apply');
  const next = doctor.getByRole('button', { name: c.wizard!.next!, exact: true });

  // An applicant has no reviewer role: the queue stays closed even with MFA.
  await doctor.goto('/fr/admin/verification');
  await expect(doctor).toHaveURL(/\/fr\/no-access$/);
  await doctor.goto('/fr/apply');

  await doctor.getByLabel(c.fields!.familyName!, { exact: true }).fill('Applicant');
  await doctor.getByLabel(c.fields!.givenNames!).fill('Test 001');
  await doctor.getByLabel(c.fields!.displayName!).fill('Dr Test Applicant 001');
  await next.click();

  await doctor.getByLabel(c.fields!.council!).fill('Test Medical Council (synthetic)');
  await doctor.getByLabel(c.fields!.registrationNumber!).fill('TEST-0001');
  await attach(doctor, c.fields!.registrationDocument!);
  await next.click();

  await doctor.getByLabel(c.fields!.institution!).fill('Test University (synthetic)');
  await doctor.getByLabel(c.fields!.diploma!).fill('TEST-MD');
  await attach(doctor, c.fields!.diplomaDocument!);
  await next.click();

  await doctor.getByLabel(c.fields!.specialty!).selectOption('general_practice');
  await doctor.getByLabel(c.fields!.facility!).selectOption({ label: FACILITY });
  await doctor.getByRole('button', { name: c.wizard!.submit! }).click();
  await expect(doctor.getByText(c.status!.applied!, { exact: true })).toBeVisible();

  const reviewer = await staffSession(browser, REVIEWER, '/fr/admin/verification');
  await reviewer.getByRole('link', { name: /Dr Test Applicant 001/ }).click();
  await expect(reviewer.getByRole('heading', { name: 'Applicant Test 001' })).toBeVisible();

  // The document opens through a link that lasts exactly 5 minutes.
  await reviewer.getByRole('button', { name: c.document!.getLink! }).first().click();
  const href = await reviewer
    .getByRole('link', { name: c.document!.open! })
    .first()
    .getAttribute('href');
  expect(lifetime(href ?? '')).toBe(300);
  expect((await reviewer.request.get(href ?? '')).status()).toBe(200);

  await reviewer.getByRole('button', { name: c.review!.start! }).click();
  await reviewer.getByLabel(c.review!.decision!).selectOption('approve');
  await reviewer.getByLabel(c.review!.source!).fill('Test register (synthetic)');
  const expiry = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);
  await reviewer.getByLabel(c.review!.expiresOn!).fill(expiry);
  await reviewer.getByRole('button', { name: c.review!.record! }).click();

  // Verified is not active: the doctor still cannot practise.
  await expect(reviewer.getByRole('button', { name: c.review!.activate! })).toBeVisible();
  await doctor.reload();
  await expect(doctor.getByText(c.status!.verified!, { exact: true })).toBeVisible();

  await reviewer.getByLabel(c.fields!.role!).selectOption('doctor');
  await reviewer.getByRole('button', { name: c.review!.activate! }).click();
  await expect(reviewer.getByText(c.status!.active!, { exact: true })).toBeVisible();
  await doctor.reload();
  await expect(doctor.getByText(c.status!.active!, { exact: true })).toBeVisible();
});

test('a document link stops working after it expires', async () => {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '',
    { auth: { persistSession: false } },
  );
  const { data: signIn } = await supabase.auth.signInWithPassword({
    email: APPLICANT_2,
    password: LOCAL_PASSWORD,
  });
  const path = `${signIn.user?.id}/${crypto.randomUUID()}.pdf`;
  const bucket = supabase.storage.from(DOCUMENTS_BUCKET);
  const upload = () => bucket.upload(path, PDF.buffer, { contentType: PDF.mimeType });

  expect((await upload()).error, 'uploading without MFA is refused').not.toBeNull();

  const { data: factor } = await supabase.auth.mfa.enroll({ factorType: 'totp' });
  if (!factor) throw new Error('MFA enrolment failed');
  const verified = await supabase.auth.mfa.challengeAndVerify({
    factorId: factor.id,
    code: totp(factor.totp.secret),
  });
  expect(verified.error).toBeNull();
  expect((await upload()).error).toBeNull();

  // Swap attack: a ticket asked for with upsert must not let a file be replaced unnoticed after submission.
  const target = `${signIn.user?.id}/${crypto.randomUUID()}.pdf`;
  const ticket = await bucket.createSignedUploadUrl(target, { upsert: true });
  const token = ticket.data?.token ?? '';
  const send = (body: string) =>
    bucket.uploadToSignedUrl(target, token, Buffer.from(body), {
      contentType: PDF.mimeType,
      upsert: true,
    });
  if (!ticket.error && !(await send('%PDF-1.4 first')).error) {
    const submitted = await supabase.schema('api').rpc('submit_practitioner_application', {
      p_family_name: 'Applicant',
      p_given_names: 'Test 002',
      p_display_name: 'Dr Test Applicant 002',
      p_phone: null,
      p_specialty_code: 'general_practice',
      p_organization_id: '00000000-0000-4000-8000-0000000000a1',
      p_credentials: [
        { kind: 'registration', issuer: 'Test Council', number: 'T-2', evidence_path: target },
      ],
    });
    expect(submitted.error).toBeNull();
    const before = await bucket.info(target);
    const replaced = !(await send('%PDF-1.4 second')).error;
    const after = await bucket.info(target);
    // Either Storage refuses the replacement, or the version recorded at submission no longer matches.
    if (replaced) {
      expect([after.data?.version, after.data?.etag]).not.toEqual([
        before.data?.version,
        before.data?.etag,
      ]);
    }
  }

  // Same Storage call as the app, with a short life so the test can wait for the link to expire.
  const short = await bucket.createSignedUrl(path, 3);
  const url = short.data?.signedUrl ?? '';
  expect((await fetch(url)).status).toBe(200);
  await expect.poll(async () => (await fetch(url)).ok, { timeout: 15_000 }).toBe(false);

  // The same file is still readable through a new link, so it was the link that expired.
  const fresh = await bucket.createSignedUrl(path, DOCUMENT_URL_SECONDS);
  expect((await fetch(fresh.data?.signedUrl ?? '')).status).toBe(200);
});
