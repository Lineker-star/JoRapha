import { readFileSync } from 'node:fs';

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

// Accessibility (playbook 14.1, "axe + user sessions"): every page here must have no serious or critical WCAG 2.1
// A/AA violation found by axe. axe finds about a third of real problems; sessions with low-literacy users and small
// phones remain the real test.
const fr = JSON.parse(
  readFileSync(new URL('../../../packages/i18n/locales/fr.json', import.meta.url), 'utf8'),
) as { auth: { signIn: Record<string, string> } };

const LOCAL_PASSWORD = 'JoRapha-Local-Only-2026!'; // supabase/seed.sql, local stack only
// Read-only here; other journeys change test.patient.00x (registration.e2e.ts).
const PERSON = 'test.caregiver.001@jorapha.test';

async function expectNoSeriousViolations(page: Page, where: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
  expect(serious, `${where}\n${serious.join('\n')}`).toEqual([]);
}

const PUBLIC_PAGES = [
  '/fr',
  '/en',
  '/fr/sign-in',
  '/fr/sign-up',
  '/fr/directory',
  '/fr/about',
  '/fr/help',
  '/fr/privacy',
  '/fr/apply',
  '/en/sign-in',
];

for (const path of PUBLIC_PAGES) {
  test(`no serious accessibility problem on ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await expectNoSeriousViolations(page, path);
  });
}

test('no serious accessibility problem on a phone-sized screen (home, sign-in)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  for (const path of ['/fr', '/fr/sign-in']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await expectNoSeriousViolations(page, `${path} at 360 px`);
  }
});

test('no serious accessibility problem on the signed-in patient home', async ({ page }) => {
  await page.goto(`/fr/sign-in?tab=staff&next=${encodeURIComponent('/fr/patient')}`);
  await page.getByLabel(fr.auth.signIn.email!).fill(PERSON);
  await page.getByLabel(fr.auth.signIn.password!).fill(LOCAL_PASSWORD);
  await page.getByRole('button', { name: fr.auth.signIn.submit! }).click();
  await expect(page).toHaveURL(/\/fr\/patient$/);
  await page.waitForLoadState('networkidle');
  await expectNoSeriousViolations(page, '/fr/patient (signed in)');
});
