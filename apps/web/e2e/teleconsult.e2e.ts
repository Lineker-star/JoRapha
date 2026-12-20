import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

// Step 3.2 teleconsultation. LOCAL stack only: synthetic accounts and their public password (seed.sql).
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
const SOME_APPOINTMENT = '00000000-0000-4000-8000-000000000000';

test('call, messages and the waiting room are closed to signed-out visitors', async ({ page }) => {
  for (const path of [
    'clinician/queue',
    `clinician/schedule/${SOME_APPOINTMENT}/call`,
    `patient/appointments/${SOME_APPOINTMENT}/messages`,
    `patient/appointments/${SOME_APPOINTMENT}/call`,
  ]) {
    await page.goto(`/fr/${path}`);
    await expect(page).toHaveURL(/\/fr\/sign-in/);
  }
});

test('a third person can open neither the call nor the messages of an appointment', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`/fr/sign-in?tab=staff&next=${encodeURIComponent('/fr/patient/appointments')}`);
  await page.getByLabel(tx('auth.signIn.email')).fill(PERSON);
  await page.getByLabel(tx('auth.signIn.password')).fill(LOCAL_PASSWORD);
  await page.getByRole('button', { name: tx('auth.signIn.submit') }).click();
  await expect(page).toHaveURL(/\/fr\/patient\/appointments/);

  await page.goto(`/fr/patient/appointments/${SOME_APPOINTMENT}/call`);
  await expect(page.getByText(tx('teleconsult.load.notAllowed'))).toBeVisible();
  await expect(page.getByRole('button', { name: tx('teleconsult.call.join') })).toHaveCount(0);

  await page.goto(`/fr/patient/appointments/${SOME_APPOINTMENT}/messages`);
  await expect(page.getByText(tx('teleconsult.load.notAllowed'))).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(360);

  await page.goto('/fr/clinician/queue');
  await expect(page).toHaveURL(/\/fr\/no-access/);
});

// Safety case 5.1: the "not an emergency service" notice is on every message and call page, also when the thread
// cannot be opened, before anything can be written. It is the approved notice once clinical governance signs it
// (packages/i18n/content/emergency-notice.json), and the platform's fixed sentence until then.
const approved = JSON.parse(
  readFileSync(
    new URL('../../../packages/i18n/content/emergency-notice.json', import.meta.url),
    'utf8',
  ),
) as Record<string, string | null>;
const NOTICE =
  approved.version && approved.approvedBy && approved.approvedOn && approved.fr
    ? approved.fr
    : tx('teleconsult.banner.notEmergency');

test('the not-an-emergency notice is shown on messages and calls (safety case 5.1)', async ({
  page,
}) => {
  await page.goto(`/fr/sign-in?tab=staff&next=${encodeURIComponent('/fr/patient/appointments')}`);
  await page.getByLabel(tx('auth.signIn.email')).fill(PERSON);
  await page.getByLabel(tx('auth.signIn.password')).fill(LOCAL_PASSWORD);
  await page.getByRole('button', { name: tx('auth.signIn.submit') }).click();
  await expect(page).toHaveURL(/\/fr\/patient\/appointments/);

  for (const path of ['messages', 'call']) {
    await page.goto(`/fr/patient/appointments/${SOME_APPOINTMENT}/${path}`);
    await expect(page.getByRole('note').filter({ hasText: NOTICE })).toBeVisible();
  }
});
