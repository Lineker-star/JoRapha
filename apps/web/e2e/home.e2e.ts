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

test('the site is installable: manifest, icons, service worker and offline page', async ({
  page,
  request,
}) => {
  const manifest = await request.get('/manifest.webmanifest');
  expect(manifest.ok()).toBe(true);
  const body = (await manifest.json()) as { display: string; icons: { src: string }[] };
  expect(body.display).toBe('standalone');
  for (const icon of body.icons) expect((await request.get(icon.src)).ok()).toBe(true);
  const worker = await request.get('/sw.js');
  expect(worker.ok()).toBe(true);
  // The service worker never caches pages or Supabase answers (personal data).
  expect(await worker.text()).not.toContain('supabase.co');
  await page.goto('/fr/offline');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('every page is sent with the security headers', async ({ request }) => {
  for (const path of ['/fr', '/en/sign-in', '/fr/directory']) {
    const headers = (await request.get(path)).headers();
    expect(headers['x-frame-options'], path).toBe('DENY');
    expect(headers['x-content-type-options'], path).toBe('nosniff');
    expect(headers['referrer-policy'], path).toBe('strict-origin-when-cross-origin');
    expect(headers['permissions-policy'], path).toContain('camera=(self)');
    // Report-only for now; never eval in a production build.
    const csp = headers['content-security-policy-report-only'] ?? '';
    expect(csp, path).toContain("frame-ancestors 'none'");
    expect(csp, path).not.toContain('unsafe-eval');
  }
});
