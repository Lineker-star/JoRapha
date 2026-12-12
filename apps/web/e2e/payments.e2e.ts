import { expect, test } from '@playwright/test';

// Step 5.4 payments: the facility and admin pages need a signed-in admin, and a receipt is never served to a
// signed-out visitor (the database checks the reader).
test('the payment pages are closed to signed-out visitors', async ({ page }) => {
  await page.goto('/fr/facility/payments');
  await expect(page).toHaveURL(/\/fr\/sign-in/);
  await page.goto('/en/admin/billing');
  await expect(page).toHaveURL(/\/en\/sign-in/);
});

test('a receipt is not served without a session', async ({ request }) => {
  const response = await request.get('/fr/receipt/00000000-0000-4000-8000-000000000001');
  expect(response.status()).toBe(404);
  expect(response.headers()['content-type'] ?? '').not.toContain('application/pdf');
});
