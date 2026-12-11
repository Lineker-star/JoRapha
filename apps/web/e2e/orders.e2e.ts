import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

// Step 3.4 prescriptions and referrals. LOCAL stack only: synthetic accounts and their public password (seed.sql).
type Tree = { [key: string]: string | Tree };
const fr = JSON.parse(
  readFileSync(new URL('../../../packages/i18n/locales/fr.json', import.meta.url), 'utf8'),
) as Record<string, Tree>;
const tx = (path: string): string => {
  let node: string | Tree | undefined = fr;
  for (const part of path.split('.')) node = typeof node === 'object' ? node[part] : undefined;
  if (typeof node !== 'string') throw new Error(`missing string ${path}`);
  return node;
};

const LOCAL_PASSWORD = 'JoRapha-Local-Only-2026!';
// Read-only here, so sharing this account with the other tests is safe.
const PERSON = 'test.caregiver.001@jorapha.test';
const SOME_PRESCRIPTION = '00000000-0000-4000-8000-000000000000';

test('referral and prescription pages are closed to signed-out visitors', async ({ page }) => {
  for (const path of [
    'clinician/referrals',
    'facility/referrals',
    `prescriptions/${SOME_PRESCRIPTION}`,
  ]) {
    await page.goto(`/fr/${path}`);
    await expect(page).toHaveURL(/\/fr\/sign-in/);
  }
});

test('anyone can check a prescription code, and an unknown code says only "not found"', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/fr/verify/ABCDEFGHJKMN');
  await expect(
    page.getByRole('heading', { level: 1, name: tx('clinical.orders.verify.title') }),
  ).toBeVisible();
  await expect(page.getByText(tx('clinical.orders.verify.notFound'))).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  // Typed from paper, with spaces and lower case.
  await page.goto('/fr/verify');
  await page.getByLabel(tx('clinical.orders.verify.codeLabel')).fill('abcd efgh jkmn');
  await page.getByRole('button', { name: tx('clinical.orders.verify.check') }).click();
  await expect(page.getByText(tx('clinical.orders.verify.notFound'))).toBeVisible();
  await expect(
    page.getByRole('status').filter({ hasText: tx('clinical.orders.verify.notFound') }),
  ).toContainText('ABCD-EFGH-JKMN');
});

test('a patient-side account cannot print someone else’s prescription or open the referral inboxes', async ({
  page,
}) => {
  await page.goto(`/fr/sign-in?tab=staff&next=${encodeURIComponent('/fr/patient/health')}`);
  await page.getByLabel(tx('auth.signIn.email')).fill(PERSON);
  await page.getByLabel(tx('auth.signIn.password')).fill(LOCAL_PASSWORD);
  await page.getByRole('button', { name: tx('auth.signIn.submit') }).click();
  await expect(page).toHaveURL(/\/fr\/patient\/health/);

  await page.goto(`/fr/prescriptions/${SOME_PRESCRIPTION}`);
  await expect(page.getByText(tx('clinical.orders.print.notAllowed'))).toBeVisible();

  await page.goto('/fr/clinician/referrals');
  await expect(page).toHaveURL(/\/fr\/no-access/);
});
