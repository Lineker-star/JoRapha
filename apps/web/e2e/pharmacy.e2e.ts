import { expect, test } from '@playwright/test';

// Step 5.2 pharmacy page: only signed-in pharmacy staff (checked by the database) can use it.
test('the pharmacy page is closed to signed-out visitors', async ({ page }) => {
  await page.goto('/fr/facility/pharmacy');
  await expect(page).toHaveURL(/\/fr\/sign-in/);
});
