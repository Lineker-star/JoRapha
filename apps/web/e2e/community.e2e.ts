import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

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

// Step 4.3 supervisor and admin pages. LOCAL stack only: synthetic accounts and their public password (seed.sql).
const LOCAL_PASSWORD = 'JoRapha-Local-Only-2026!';
// Read-only here, so sharing this account with the other tests is safe.
const PERSON = 'test.caregiver.001@jorapha.test';

test('community health pages are closed to signed-out visitors', async ({ page }) => {
  for (const path of ['facility/community', 'facility/community/visits', 'admin/visit-content']) {
    await page.goto(`/fr/${path}`);
    await expect(page).toHaveURL(/\/fr\/sign-in/);
  }
});

test('a patient cannot open the supervisor or admin pages', async ({ page }) => {
  await page.goto(`/fr/sign-in?tab=staff&next=${encodeURIComponent('/fr/patient')}`);
  await page.getByLabel(tx('auth.signIn.email')).fill(PERSON);
  await page.getByLabel(tx('auth.signIn.password')).fill(LOCAL_PASSWORD);
  await page.getByRole('button', { name: tx('auth.signIn.submit') }).click();
  await expect(page).toHaveURL(/\/fr\/patient/);
  for (const path of ['facility/community/visits', 'admin/visit-content']) {
    await page.goto(`/fr/${path}`);
    await expect(page).toHaveURL(/\/fr\/no-access/);
  }
});
