import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

interface Strings {
  install: { title: string; android: { title: string; button: string }; iphone: { title: string } };
}
const load = (locale: string) =>
  JSON.parse(
    readFileSync(new URL(`../../../packages/i18n/locales/${locale}.json`, import.meta.url), 'utf8'),
  ) as Strings;

test('the install page is public, shows Android and iPhone steps and fits a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  for (const locale of ['fr', 'en']) {
    const s = load(locale);
    await page.goto(`/${locale}/install`);
    await expect(page.getByRole('heading', { level: 1, name: s.install.title })).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 2, name: s.install.android.title }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 2, name: s.install.iphone.title }),
    ).toBeVisible();
    const download = page.getByTestId('install-android-download');
    if (await download.count()) {
      await expect(download).toHaveAttribute('href', /^https:\/\//);
    }
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(360);
  }
});
