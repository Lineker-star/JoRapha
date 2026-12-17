import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

// Step 3.1 booking screens. LOCAL stack only: synthetic accounts and their public password from supabase/seed.sql.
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
// Not used by any other e2e file, so the tests can run in parallel with them.
const PERSON = 'test.caregiver.001@jorapha.test';

test('a signed-out visitor cannot open the booking or approval screens', async ({ page }) => {
  for (const path of [
    'patient/book',
    'patient/appointments',
    'clinician/schedule',
    'clinician/availability',
    'facility/approvals',
    'facility/schedule',
    'facility/follow-ups',
    'clinician/follow-ups',
    'patient/follow-ups',
    'patient/appointments/00000000-0000-4000-8000-000000000001/move',
  ]) {
    await page.goto(`/fr/${path}`);
    await expect(page).toHaveURL(/\/fr\/sign-in/);
  }
});

test('a signed-in person sees the booking page and their appointments, on a phone too', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`/fr/sign-in?tab=staff&next=${encodeURIComponent('/fr/patient/book')}`);
  await page.getByLabel(tx('auth.signIn.email')).fill(PERSON);
  await page.getByLabel(tx('auth.signIn.password')).fill(LOCAL_PASSWORD);
  await page.getByRole('button', { name: tx('auth.signIn.submit') }).click();
  await expect(page).toHaveURL(/\/fr\/patient\/book$/);
  await expect(
    page.getByRole('heading', { level: 1, name: tx('scheduling.book.title') }),
  ).toBeVisible();
  // Either open times or the honest empty state, never a blank page.
  await expect(
    page
      .getByText(tx('scheduling.book.empty'))
      .or(page.getByText(tx('scheduling.book.search.cards.soon')))
      .first(),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  await page
    .getByRole('navigation', { name: tx('nav.label') })
    .getByRole('link', { name: tx('nav.appointments') })
    .click();
  await expect(page).toHaveURL(/\/fr\/patient\/appointments$/);
  await expect(
    page.getByRole('heading', { level: 1, name: tx('scheduling.appointments.title') }),
  ).toBeVisible();
  await expect(page.getByText(tx('scheduling.appointments.none'))).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  // An appointment that is not mine cannot be moved, and the page says so.
  await page.goto('/fr/patient/appointments/00000000-0000-4000-8000-000000000001/move');
  await expect(page.getByText(tx('scheduling.move.notPossible'))).toBeVisible();

  await page.goto('/fr/patient/follow-ups');
  await expect(
    page.getByRole('heading', { level: 1, name: tx('followUp.mine.title') }),
  ).toBeVisible();
  // The read worked: an honest empty list, never the "could not be read" message.
  await expect(page.getByText(tx('followUp.loadFailed'))).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('a person without a clinician role cannot open the clinician schedule', async ({ page }) => {
  await page.goto(`/fr/sign-in?tab=staff&next=${encodeURIComponent('/fr/patient')}`);
  await page.getByLabel(tx('auth.signIn.email')).fill(PERSON);
  await page.getByLabel(tx('auth.signIn.password')).fill(LOCAL_PASSWORD);
  await page.getByRole('button', { name: tx('auth.signIn.submit') }).click();
  await expect(page).toHaveURL(/\/fr\/patient$/);
  await page.goto('/fr/clinician/schedule');
  await expect(page).not.toHaveURL(/\/fr\/clinician\/schedule$/);
});
