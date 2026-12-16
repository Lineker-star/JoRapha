import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

const fr = JSON.parse(
  readFileSync(new URL('../../../packages/i18n/locales/fr.json', import.meta.url), 'utf8'),
) as { lab: { label: { notAllowed: string; print: string } }; app: { back: string } };

// Step 5.1 laboratory pages. The label page needs a signed-in lab or clinician account (checked by the database).
test('laboratory pages are closed to signed-out visitors', async ({ page }) => {
  for (const path of ['facility/lab', 'facility/lab/settings']) {
    await page.goto(`/fr/${path}`);
    await expect(page).toHaveURL(/\/fr\/sign-in/);
  }
  await page.goto('/fr/lab-label/00000000-0000-4000-8000-000000000000');
  // Refused in words, with nothing to print and no label code. The only button is the way back.
  await expect(page.getByText(fr.lab.label.notAllowed)).toBeVisible();
  await expect(page.getByRole('button', { name: fr.lab.label.print })).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('img')).toHaveCount(0);
  await expect(page.getByRole('button')).toHaveText([fr.app.back]);
});
