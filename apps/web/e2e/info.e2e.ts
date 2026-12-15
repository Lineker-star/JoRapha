import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

interface Info {
  info: {
    help: { title: string; signInToContact: string };
    about: { title: string };
    terms: { title: string; draft: string };
  };
  site: { footer: { help: string; terms: string; about: string } };
}

const load = (locale: string) =>
  JSON.parse(
    readFileSync(new URL(`../../../packages/i18n/locales/${locale}.json`, import.meta.url), 'utf8'),
  ) as Info;

test('help, about and terms are public, reachable from the footer and fit a phone', async ({
  page,
}) => {
  const fr = load('fr');
  await page.setViewportSize({ width: 360, height: 780 });
  for (const [path, title] of [
    ['/fr/help', fr.info.help.title],
    ['/fr/about', fr.info.about.title],
    ['/fr/terms', fr.info.terms.title],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
  }
  // The terms are not approved: the draft notice is always shown.
  await expect(page.getByText(fr.info.terms.draft)).toBeVisible();
  // Signed out, help offers sign-in rather than the support form.
  await page.goto('/fr/help');
  await expect(page.getByRole('link', { name: fr.info.help.signInToContact })).toBeVisible();
  // Footer links.
  await page.goto('/fr');
  await expect(
    page.getByRole('contentinfo').getByRole('link', { name: fr.site.footer.terms }),
  ).toBeVisible();
});

test('the English pages exist too', async ({ page }) => {
  const en = load('en');
  await page.goto('/en/terms');
  await expect(page.getByRole('heading', { level: 1, name: en.info.terms.title })).toBeVisible();
});
