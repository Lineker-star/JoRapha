import { expect, test } from '@playwright/test';

// Step 5.5 health content: adding, reviewing and reading all need a signed-in person (the database checks the role).
for (const path of ['/fr/admin/content', '/fr/clinician/content', '/fr/patient/content']) {
  test(`${path} is closed to signed-out visitors`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/fr\/sign-in/);
  });
}
