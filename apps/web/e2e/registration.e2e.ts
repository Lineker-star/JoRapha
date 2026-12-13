import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { type Browser, expect, type Locator, type Page, test } from '@playwright/test';

// Step 2.2 acceptance tests. LOCAL stack only: synthetic accounts, their public password and the SYNTHETIC
// registration rules from supabase/seed.sql.
type Tree = { [key: string]: string | Tree };
const fr = JSON.parse(
  readFileSync(new URL('../../../packages/i18n/locales/fr.json', import.meta.url), 'utf8'),
) as Record<string, Tree>;
const tx = (path: string, values: Record<string, string> = {}): string => {
  let node: string | Tree | undefined = fr;
  for (const part of path.split('.')) node = typeof node === 'object' ? node[part] : undefined;
  if (typeof node !== 'string') throw new Error(`missing string ${path}`);
  return node.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');
};

const LOCAL_PASSWORD = 'JoRapha-Local-Only-2026!';
const CAREGIVER = 'test.patient.001@jorapha.test';
const ADULT = 'test.patient.002@jorapha.test';
const LOOKALIKE = 'test.patient.003@jorapha.test';
const REVIEWER = 'test.reviewer.001@jorapha.test';

// The journey changes these accounts (registration, MFA, links), so a retry could never pass.
test.describe.configure({ mode: 'serial', retries: 0 });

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

const secrets = new Map<string, string>();
const lastWindow = new Map<string, number>();

async function session(browser: Browser, email: string, path: string, mfa = false): Promise<Page> {
  const context = await browser.newContext({ baseURL: 'http://localhost:3000', locale: 'fr-FR' });
  const page = await context.newPage();
  await page.goto(`/fr/sign-in?tab=staff&next=${encodeURIComponent(path)}`);
  await page.getByLabel(tx('auth.signIn.email')).fill(email);
  await page.getByLabel(tx('auth.signIn.password')).fill(LOCAL_PASSWORD);
  await page.getByRole('button', { name: tx('auth.signIn.submit') }).click();
  if (mfa) {
    const start = page.getByRole('button', { name: tx('auth.mfa.start') });
    const code = page.getByLabel(tx('auth.mfa.code'));
    await expect(start.or(code)).toBeVisible();
    if (await start.isVisible()) {
      await start.click();
      secrets.set(email, (await page.locator('code').textContent()) ?? '');
    }
    // A code is accepted once: wait for the next 30-second window after the last one used.
    const used = lastWindow.get(email);
    while (used !== undefined && Math.floor(Date.now() / 30_000) <= used)
      await page.waitForTimeout(1_000);
    lastWindow.set(email, Math.floor(Date.now() / 30_000));
    await code.fill(totp(secrets.get(email) ?? ''));
    await page.getByRole('button', { name: tx('auth.mfa.verify') }).click();
  }
  await expect(page).toHaveURL((url) => url.pathname + url.search === path);
  return page;
}

/** The form whose submit button has this label. */
const form = (page: Page, submit: string): Locator =>
  page.locator('form').filter({ has: page.getByRole('button', { name: submit, exact: true }) });

async function register(
  page: Page,
  person: { family: string; given: string; birth: string; sex: string; village: string },
) {
  const f = form(page, tx('registration.register.submit'));
  await f.getByLabel(tx('registration.fields.familyName'), { exact: true }).fill(person.family);
  await f.getByLabel(tx('registration.fields.givenNames'), { exact: true }).fill(person.given);
  await f.getByLabel(tx('registration.fields.birthDate'), { exact: true }).fill(person.birth);
  await f.locator('select[name="birthPrecision"]').selectOption('exact');
  await f.locator('select[name="sex"]').selectOption(person.sex);
  await f.getByLabel(tx('registration.fields.village'), { exact: true }).fill(person.village);
  await f.locator('input[name="noticeAccepted"]').check();
  await f.getByRole('button', { name: tx('registration.register.submit') }).click();
  await expect(page.getByTestId('jorapha-id')).toBeVisible();
}

const ESSOMBA = {
  family: 'Essomba',
  given: 'Claire',
  birth: '1992-03-05',
  sex: 'female',
  village: 'Bertoua',
};
let adultId = '';
let adultJoraphaId = '';

test('a patient registers, and a near-identical record is flagged for a reviewer', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const adult = await session(browser, ADULT, '/fr/patient');
  await expect(adult.getByText(tx('registration.synthetic'))).toBeVisible();
  await register(adult, ESSOMBA);
  const idText = (await adult.getByTestId('jorapha-id').textContent()) ?? '';
  adultJoraphaId = /JR-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]/.exec(idText)?.[0] ?? '';
  adultId = (await adult.getByTestId('jorapha-id').getAttribute('data-patient-id')) ?? '';
  expect(adultJoraphaId).not.toBe('');
  await adult.goto('/fr/patient/family');
  // Step 1.3: the patient sees who used their record, starting with their own registration.
  await expect(
    adult.getByTestId('access-history').getByText(tx('history.you')).first(),
  ).toBeVisible();

  // The same person registers again from another account; they are told nothing about it.
  const lookalike = await session(browser, LOOKALIKE, '/fr/patient');
  await register(lookalike, { ...ESSOMBA, family: 'ESSOMBA', village: 'bertoua' });

  const reviewer = await session(browser, REVIEWER, '/fr/admin/records', true);
  await expect(reviewer.getByTestId('duplicate').filter({ hasText: adultJoraphaId })).toBeVisible();
});

test("a caregiver sees their child's record once a reviewer checked the proof", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const caregiver = await session(browser, CAREGIVER, '/fr/patient');
  await register(caregiver, {
    family: 'Ngono',
    given: 'Paul',
    birth: '1985-07-01',
    sex: 'male',
    village: 'Batouri',
  });
  await caregiver.goto('/fr/patient/family');
  await caregiver.getByText(tx('registration.caregiver.addChild')).click();
  const child = form(caregiver, tx('registration.caregiver.submitChild'));
  await child.getByLabel(tx('registration.fields.familyName'), { exact: true }).fill('Ngono');
  await child.getByLabel(tx('registration.fields.givenNames'), { exact: true }).fill('Lucie');
  await child.getByLabel(tx('registration.fields.birthDate'), { exact: true }).fill('2021-06-01');
  await child.locator('select[name="sex"]').selectOption('female');
  await child.getByRole('button', { name: tx('registration.caregiver.submitChild') }).click();
  await expect(
    caregiver.getByText(tx('registration.caregiver.pendingChild', { name: 'Lucie Ngono' })),
  ).toBeVisible();
  // Nothing opens before the review.
  await expect(
    caregiver.getByRole('link', { name: tx('registration.caregiver.open') }),
  ).toHaveCount(0);

  const reviewer = await session(browser, REVIEWER, '/fr/admin/records', true);
  const link = reviewer
    .locator('article')
    .filter({ hasText: 'Ngono Lucie' })
    .filter({ has: reviewer.locator('input[name="seen"]') });
  await link.getByLabel(tx('records.links.seen')).check();
  await link.getByLabel(tx('records.links.note')).fill('Synthetic birth certificate seen');
  await link.getByRole('button', { name: tx('records.links.approve') }).click();
  await expect(link).toHaveCount(0);

  await caregiver.reload();
  await caregiver.getByRole('link', { name: tx('registration.caregiver.open') }).click();
  await expect(caregiver.getByTestId('record-name')).toHaveText('Lucie Ngono');
});

test('a caregiver cannot see an adult relative without authority, and withdrawn consent blocks them again', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const caregiver = await session(browser, CAREGIVER, '/fr/patient');
  await caregiver.goto(`/fr/patient/records/${adultId}`);
  await expect(caregiver.getByTestId('record-unavailable')).toBeVisible();

  await caregiver.goto('/fr/patient/family');
  await caregiver.getByText(tx('registration.caregiver.askAdult')).click();
  const ask = form(caregiver, tx('registration.caregiver.submitAdult'));
  await ask.getByLabel(tx('registration.caregiver.joraphaId')).fill(adultJoraphaId);
  await ask.getByLabel(tx('registration.caregiver.familyName')).fill('Essomba');
  await ask.getByRole('button', { name: tx('registration.caregiver.submitAdult') }).click();
  await expect(caregiver.getByText(tx('registration.caregiver.sent'))).toBeVisible();
  // A request is not authority.
  await caregiver.goto(`/fr/patient/records/${adultId}`);
  await expect(caregiver.getByTestId('record-unavailable')).toBeVisible();

  const adult = await session(browser, ADULT, '/fr/patient/family');
  await form(adult, tx('registration.access.approve'))
    .getByRole('button', { name: tx('registration.access.approve') })
    .click();
  await expect(adult.getByRole('button', { name: tx('registration.access.end') })).toBeVisible();

  await caregiver.goto(`/fr/patient/records/${adultId}`);
  await expect(caregiver.getByTestId('record-name')).toHaveText('Claire Essomba');

  // The adult withdraws: the caregiver is blocked at once.
  await adult.getByRole('button', { name: tx('registration.access.end') }).click();
  await expect(adult.getByText(tx('registration.access.none'))).toBeVisible();
  await caregiver.goto(`/fr/patient/records/${adultId}`);
  await expect(caregiver.getByTestId('record-unavailable')).toBeVisible();
});
