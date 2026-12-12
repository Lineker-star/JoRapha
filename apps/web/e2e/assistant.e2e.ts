import { expect, test } from '@playwright/test';

// Step 6.1 AI assistant: the screens need a signed-in person; the assistant itself is off by default.
for (const path of ['/fr/patient/assistant', '/fr/admin/assistant', '/fr/clinician/assistant']) {
  test(`${path} is closed to signed-out visitors`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/fr\/sign-in/);
  });
}
