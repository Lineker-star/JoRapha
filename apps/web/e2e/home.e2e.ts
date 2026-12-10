import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import { DEFAULT_ANDROID_APK_URL } from '../src/lib/downloads';

const fr = JSON.parse(
  readFileSync(new URL('../../../packages/i18n/locales/fr.json', import.meta.url), 'utf8'),
) as { home: { download: { button: string } } };

test('the landing page offers the Android test build, on a phone-sized screen too', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/fr');
  const download = page.getByRole('link', { name: fr.home.download.button });
  await expect(download).toBeVisible();
  await expect(download).toHaveAttribute('href', DEFAULT_ANDROID_APK_URL);
  // No horizontal scroll at 360 px.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
