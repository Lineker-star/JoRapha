import { expect, test } from '@playwright/test';

// Step 5.1 laboratory pages. The label page needs a signed-in lab or clinician account (checked by the database).
test('laboratory pages are closed to signed-out visitors', async ({ page }) => {
  for (const path of ['facility/lab', 'facility/lab/settings']) {
    await page.goto(`/fr/${path}`);
    await expect(page).toHaveURL(/\/fr\/sign-in/);
  }
  await page.goto('/fr/lab-label/00000000-0000-4000-8000-000000000000');
  await expect(page.getByRole('button')).toHaveCount(0);
});
