import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

// The app frame on a phone. LOCAL stack only: the test number and code of supabase/config.toml.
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

test('a phone shows tabs and a slide-up menu, and the menu opens pages', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/fr/sign-in?tab=staff&next=%2Ffr%2Fpatient');
  await page.getByLabel(tx('auth.signIn.email')).fill('test.patient.003@jorapha.test');
  await page.getByLabel(tx('auth.signIn.password')).fill('JoRapha-Local-Only-2026!');
  await page.getByRole('button', { name: tx('auth.signIn.submit') }).click();
  await expect(page).toHaveURL(/\/fr\/patient$/);

  const tabs = page.getByRole('navigation', { name: tx('nav.label') });
  await expect(tabs.getByRole('link', { name: tx('app.nav.home') })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await tabs.getByRole('button', { name: tx('app.nav.more') }).click();
  const menu = page.getByRole('dialog', { name: tx('app.menu') });
  await expect(menu).toBeVisible();
  await menu.getByRole('link', { name: tx('app.nav.notifications') }).click();
  await expect(page).toHaveURL(/\/fr\/account\/inbox$/);
  await expect(menu).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: tx('inbox.title') })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  // The offline page kept on the phone is asked for without cookies: nothing in it says who is signed in.
  const html = await page.evaluate(async () =>
    (await fetch('/fr/offline', { credentials: 'omit' })).text(),
  );
  expect(html).toMatch(/signedIn[\\"]+:false/);
  expect(await (await page.request.get('/sw.js')).text()).toContain("credentials: 'omit'");

  // The installed app opens here: the person's own area, without asking to sign in again.
  await page.goto('/fr/start');
  await expect(page).toHaveURL(/\/fr\/patient$/);
});

test('signed out: the app entry leads to sign-in, and an unknown address is explained in French', async ({
  page,
}) => {
  await page.goto('/fr/start');
  await expect(page).toHaveURL(/\/fr\/sign-in$/);
  const missing = await page.goto('/fr/nulle-part');
  expect(missing?.status()).toBe(404);
  await expect(page.getByText(tx('common.notFound.title'))).toBeVisible();
});
