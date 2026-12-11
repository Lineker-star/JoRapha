import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

// Step 3.3 chart screens. LOCAL stack only: synthetic accounts and their public password from supabase/seed.sql.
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
// Read-only here, so sharing this account with the booking tests is safe.
const PERSON = 'test.caregiver.001@jorapha.test';
const SOME_ENCOUNTER = '00000000-0000-4000-8000-000000000000';

test('a signed-out visitor cannot open a consultation or a health record', async ({ page }) => {
  for (const path of [
    'clinician/consultations',
    `clinician/consultations/${SOME_ENCOUNTER}`,
    'patient/health',
  ]) {
    await page.goto(`/fr/${path}`);
    await expect(page).toHaveURL(/\/fr\/sign-in/);
  }
});

test('a patient-side account sees their health record and cannot open a consultation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`/fr/sign-in?tab=staff&next=${encodeURIComponent('/fr/patient/health')}`);
  await page.getByLabel(tx('auth.signIn.email')).fill(PERSON);
  await page.getByLabel(tx('auth.signIn.password')).fill(LOCAL_PASSWORD);
  await page.getByRole('button', { name: tx('auth.signIn.submit') }).click();
  await expect(page).toHaveURL(/\/fr\/patient\/health/);
  await expect(
    page.getByRole('heading', { level: 1, name: tx('clinical.health.title') }),
  ).toBeVisible();
  // Their own chart (allergies first) or the honest "no record yet", never a blank page.
  await expect(
    page
      .getByTestId('allergies')
      .or(page.getByText(tx('clinical.health.noRecord')))
      .or(page.getByText(tx('clinical.health.notAllowed'))),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  // Denied: the clinician area is closed to this account.
  await page.goto(`/fr/clinician/consultations/${SOME_ENCOUNTER}`);
  await expect(page).toHaveURL(/\/fr\/no-access/);
});
