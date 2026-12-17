import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

// Step 2.4, against the synthetic facilities in supabase/seed.sql (LOCAL stack only). No account is needed.
const fr = JSON.parse(
  readFileSync(new URL('../../../packages/i18n/locales/fr.json', import.meta.url), 'utf8'),
) as {
  directory: {
    town: string;
    services: { pharmacy: string };
    search: string;
    useLocation: string;
    consent: { title: string; accept: string; refuse: string };
    map: { show: string };
  };
};
const d = fr.directory;

test('a visitor finds facilities by town, filtered by service, without an account', async ({
  page,
}) => {
  await page.goto('/fr/directory');
  await page.getByLabel(d.town).selectOption('bertoua');
  await page.getByRole('button', { name: d.search, exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Test Hospital Bertoua (synthetic)' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Test Health Centre Batouri (synthetic)' }),
  ).toHaveCount(0);

  // The input is hidden behind its label, which is what a person taps.
  await page.getByRole('radio', { name: d.services.pharmacy }).check({ force: true });
  await page.getByRole('button', { name: d.search, exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Test Pharmacy Bertoua (synthetic)' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Test Hospital Bertoua (synthetic)' }),
  ).toHaveCount(0);
});

test('a position is used only after consent, rounded, and never in the URL', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 4.433333, longitude: 14.366666 });
  const sent: string[] = [];
  page.on('request', (request) => {
    sent.push(request.url(), request.postData() ?? '');
  });

  await page.goto('/fr/directory');
  await page.getByRole('button', { name: d.useLocation, exact: true }).click();
  await expect(page.getByRole('heading', { name: d.consent.title })).toBeVisible();
  await page.getByRole('button', { name: d.consent.refuse }).click();
  expect(sent.some((text) => text.includes('14.37'))).toBe(false);

  await page.getByRole('button', { name: d.useLocation, exact: true }).click();
  await page.getByRole('button', { name: d.consent.accept, exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Test Health Centre Batouri (synthetic)' }),
  ).toBeVisible();
  expect(sent.some((text) => text.includes('14.37'))).toBe(true);
  expect(sent.some((text) => text.includes('14.3666'))).toBe(false);
  expect(page.url()).not.toContain('14.');
});

test('a position that arrives after the person left the page is never sent', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        getCurrentPosition: (done: (p: unknown) => void) => {
          (window as unknown as { answer: () => void }).answer = () =>
            done({ coords: { latitude: 4.433333, longitude: 14.366666, accuracy: 500 } });
        },
      },
    });
  });
  const sent: string[] = [];
  page.on('request', (request) => sent.push(request.postData() ?? ''));

  await page.goto('/fr/directory');
  await page.getByRole('button', { name: d.useLocation, exact: true }).click();
  await page.getByRole('button', { name: d.consent.accept, exact: true }).click();
  // In-app navigation: the window (and the pending answer) survives, the search screen does not.
  await page.getByRole('link', { name: 'JoRapha' }).first().click();
  await expect(page).toHaveURL(/\/fr$/);
  await page.evaluate(() => (window as unknown as { answer: () => void }).answer());
  await page.waitForTimeout(1_000);
  expect(sent.some((text) => text.includes('14.37'))).toBe(false);
});

test('a position that arrives after the person chose a town is never sent', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        getCurrentPosition: (done: (p: unknown) => void) => {
          (window as unknown as { answer: () => void }).answer = () =>
            done({ coords: { latitude: 4.433333, longitude: 14.366666, accuracy: 500 } });
        },
      },
    });
  });
  const sent: string[] = [];
  page.on('request', (request) => sent.push(request.postData() ?? ''));

  await page.goto('/fr/directory');
  await page.getByRole('button', { name: d.useLocation, exact: true }).click();
  await page.getByRole('button', { name: d.consent.accept, exact: true }).click();
  await page.getByLabel(d.town).selectOption('bertoua');
  await page.evaluate(() => (window as unknown as { answer: () => void }).answer());
  await page.getByRole('button', { name: d.search, exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Test Hospital Bertoua (synthetic)' }),
  ).toBeVisible();
  expect(sent.some((text) => text.includes('14.37'))).toBe(false);
});

test('the facilities found can be seen on a map, opened on demand', async ({ page }) => {
  await page.goto('/fr/directory');
  await page.getByLabel(d.town).selectOption('bertoua');
  await page.getByRole('button', { name: d.search, exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Test Hospital Bertoua (synthetic)' }),
  ).toBeVisible();
  // The list is the default: no map until the person asks.
  await expect(page.getByTestId('facility-map')).toHaveCount(0);
  await page.getByRole('button', { name: d.map.show }).click();
  await expect(page.getByTestId('facility-map')).toBeVisible();
  await expect(page.getByTestId('map-marker').first()).toBeAttached();
  // No position in the address bar.
  expect(page.url()).not.toMatch(/\d+\.\d{2,}/);
});

test('the chosen service never reaches the page address, even without JavaScript', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/fr/directory');
  await page.getByRole('radio', { name: d.services.pharmacy }).check({ force: true });
  await page.getByLabel(d.town).selectOption('bertoua');
  await page.getByRole('button', { name: d.search, exact: true }).click();
  expect(page.url()).not.toContain('pharmacy');
  await context.close();
});
