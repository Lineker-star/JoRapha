import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { type Browser, expect, type Page, test } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

import {
  DOCUMENTS_BUCKET,
  DOCUMENTS_FUNCTION,
  SEALED_PATH_PREFIX,
} from '../src/lib/credentialing/rules';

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
const FACILITY_ADMIN = 'test.facility.001@jorapha.test';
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
  await expect(page).toHaveURL((url) => url.pathname + url.search === path);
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
  for (const path of ['admin/verification', 'admin/directory', 'facility/staff']) {
    await page.goto(`/fr/${path}`);
    await expect(page).toHaveURL(/\/fr\/sign-in/);
  }
});

test('doctor applies, a reviewer verifies, and the doctor becomes active', async ({ browser }) => {
  test.setTimeout(180_000);
  const doctor = await staffSession(browser, APPLICANT, '/fr/apply');
  const next = doctor.getByRole('button', { name: c.wizard!.next!, exact: true });

  // An applicant has no reviewer role: the queue stays closed even with MFA.
  for (const path of ['verification', 'directory']) {
    await doctor.goto(`/fr/admin/${path}`);
    await expect(doctor).toHaveURL(/\/fr\/no-access$/);
  }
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

  await reviewer.getByRole('button', { name: c.review!.start! }).click();
  await expect(reviewer.getByLabel(c.review!.decision!)).toBeVisible();

  // Every document opens through a link to the sealed copy that lasts exactly 5 minutes.
  const buttons = reviewer.getByRole('button', { name: c.document!.getLink! });
  const links = reviewer.getByRole('link', { name: c.document!.open! });
  await expect(buttons).toHaveCount(2);
  await buttons.nth(0).click();
  await expect(links).toHaveCount(1);
  const href = (await links.first().getAttribute('href')) ?? '';
  expect(new URL(href).pathname.startsWith(SEALED_PATH_PREFIX)).toBe(true);
  expect(lifetime(href)).toBe(300);
  expect((await reviewer.request.get(href)).status()).toBe(200);

  await reviewer.getByLabel(c.review!.decision!).selectOption('approve');
  for (const box of await reviewer.getByRole('checkbox').all()) await box.check();
  await reviewer.getByLabel(c.review!.source!).fill('Test register (synthetic)');
  const expiry = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);
  await reviewer.getByLabel(c.review!.expiresOn!).fill(expiry);
  await reviewer.getByRole('button', { name: c.review!.record! }).click();
  // One document was confirmed but never opened.
  await expect(reviewer.getByText(c.errors!.documentNotOpened!)).toBeVisible();
  await buttons.nth(1).click();
  await expect(links).toHaveCount(2);
  await reviewer.getByRole('button', { name: c.review!.record! }).click();

  // Verified is not active: the doctor still cannot practise, and nobody can activate before the facility answers.
  await expect(reviewer.getByText(c.review!.cannotActivate!)).toBeVisible();
  await doctor.reload();
  await expect(doctor.getByText(c.status!.verified!, { exact: true })).toBeVisible();

  await expect(reviewer.getByRole('button', { name: c.review!.activate! })).toHaveCount(0);

  // The facility confirms that the doctor works there; only then can the reviewer activate.
  const facility = await staffSession(browser, FACILITY_ADMIN, '/fr/facility/staff');
  await facility.getByLabel(c.affiliation!.answer!).selectOption('accept');
  await facility.getByRole('button', { name: c.affiliation!.submit! }).click();
  await expect(facility.getByLabel(c.affiliation!.answer!)).toHaveCount(0);
  await reviewer.reload();
  // Activation is offered only after the profession is verified from the documents.
  await expect(reviewer.getByRole('button', { name: c.review!.activate! })).toHaveCount(0);
  // The label wraps the select, so its name also contains the chosen option: picked by its form name.
  await reviewer.locator('select[name="profession"]').selectOption('test_doctor');
  await reviewer.getByLabel(c.review!.source!).fill('Test register (synthetic)');
  for (const box of await reviewer.locator('input[name="confirmed"]').all()) await box.check();
  await reviewer.getByRole('button', { name: c.profession!.submit! }).click();
  // The documents opened for the approval must be opened again.
  await expect(reviewer.getByText(c.errors!.documentNotOpened!)).toBeVisible();
  for (const button of await buttons.all()) await button.click();
  await expect(links).toHaveCount(2);
  await reviewer.getByRole('button', { name: c.profession!.submit! }).click();
  // Only roles approved for that profession (synthetic here) are offered: no nurse as a doctor.
  const pairs = reviewer.getByLabel(c.review!.professionRole!);
  await expect(pairs.locator('option[value="test_nurse:doctor"]')).toHaveCount(0);
  await expect(pairs.locator('option[value^="test_nurse:"]')).toHaveCount(0);
  await pairs.selectOption('test_doctor:doctor');
  // The activation form's own confirmation: the suspension form also names the applicant.
  await reviewer
    .locator('form')
    .filter({ has: reviewer.getByRole('button', { name: c.review!.activate! }) })
    .getByRole('checkbox', { name: /Applicant Test 001/ })
    .check();

  await reviewer.getByRole('button', { name: c.review!.activate! }).click();
  await expect(reviewer.getByText(c.status!.active!, { exact: true })).toBeVisible();
  await doctor.reload();
  await expect(doctor.getByText(c.status!.active!, { exact: true })).toBeVisible();

  // Wrong-person check: a suspension prepared for one person never carries over to another.
  await reviewer.goto('/fr/admin/verification?id=00000000-0000-4000-8000-0000000000c3');
  await expect(reviewer.getByRole('heading', { name: 'Duplicate A Test' })).toBeVisible();
  await reviewer.locator('textarea[name="reason"]').fill('synthetic reason about A');
  await reviewer.locator('input[name="confirm"]').check();
  await reviewer
    .getByRole('alert')
    .filter({ hasText: 'Dr Test Duplicate B' })
    .getByRole('link')
    .click();
  await expect(reviewer.getByRole('heading', { name: 'Duplicate B Test' })).toBeVisible();
  await expect(reviewer.locator('textarea[name="reason"]')).toHaveValue('');
  await expect(reviewer.locator('input[name="confirm"]')).not.toBeChecked();
});

test('uploads are checked and sealed, and a document link stops working after it expires', async () => {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '',
    { auth: { persistSession: false } },
  );
  const { data: signIn } = await supabase.auth.signInWithPassword({
    email: APPLICANT_2,
    password: LOCAL_PASSWORD,
  });
  const unreserved = () => `${signIn.user?.id}/${crypto.randomUUID()}.pdf`;
  const newPath = async () => {
    const reserved = await supabase
      .schema('api')
      .rpc('reserve_evidence_upload', { p_extension: 'pdf' });
    expect(reserved.error).toBeNull();
    return String(reserved.data);
  };
  const bucket = supabase.storage.from(DOCUMENTS_BUCKET);
  const sealedBucket = supabase.storage.from('credential-evidence');
  const seal = (path: string) =>
    supabase.functions.invoke(DOCUMENTS_FUNCTION, { body: { action: 'seal', path } });
  const upload = (path: string, body: Buffer) =>
    bucket.upload(path, body, { contentType: PDF.mimeType });

  expect((await upload(unreserved(), PDF.buffer)).error, 'uploading needs MFA').not.toBeNull();
  const early = await supabase.schema('api').rpc('reserve_evidence_upload', { p_extension: 'pdf' });
  expect(early.error?.message).toBe('MFA_REQUIRED');
  const { data: factor } = await supabase.auth.mfa.enroll({ factorType: 'totp' });
  if (!factor) throw new Error('MFA enrolment failed');
  const verified = await supabase.auth.mfa.challengeAndVerify({
    factorId: factor.id,
    code: totp(factor.totp.secret),
  });
  expect(verified.error).toBeNull();
  expect(
    (await upload(unreserved(), PDF.buffer)).error,
    'a name the server did not reserve is refused',
  ).not.toBeNull();
  const path = await newPath();
  expect((await upload(path, PDF.buffer)).error).toBeNull();

  // Storage refuses a link once its time is up (the app's own links are checked at 300 s in the journey above).
  const short = await bucket.createSignedUrl(path, 3);
  const url = short.data?.signedUrl ?? '';
  expect((await fetch(url)).status).toBe(200);
  await expect.poll(async () => (await fetch(url)).ok, { timeout: 15_000 }).toBe(false);
  const fresh = await bucket.createSignedUrl(path, 60);
  expect((await fetch(fresh.data?.signedUrl ?? '')).status, 'the file itself is still there').toBe(
    200,
  );

  // Content decides: HTML named .pdf and declared as a PDF is refused.
  const fake = await newPath();
  expect((await upload(fake, Buffer.from('<html>not a pdf</html>'))).error).toBeNull();
  expect((await seal(fake)).error).not.toBeNull();
  // Nobody seals someone else's path.
  expect((await seal(`${crypto.randomUUID()}/${crypto.randomUUID()}.pdf`)).error).not.toBeNull();

  expect((await seal(path)).error).toBeNull();
  const evidence = () =>
    supabase.schema('provider').from('evidence_file').select('sha256').eq('path', path).single();
  const before = (await evidence()).data?.sha256;
  expect(before).toMatch(/^[0-9a-f]{64}$/);

  // Swap attempt: a new upload under the same name, sealed again, never changes the sealed version.
  await upload(path, Buffer.from('%PDF-1.4 another document'));
  await seal(path);
  expect((await evidence()).data?.sha256).toBe(before);

  // The applicant can neither read nor write the sealed bucket.
  expect((await sealedBucket.download(path)).error).not.toBeNull();
  expect((await sealedBucket.createSignedUrl(path, 60)).error).not.toBeNull();
  expect((await sealedBucket.upload(await newPath(), PDF.buffer)).error).not.toBeNull();
});
