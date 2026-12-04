import { expect, test } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
const MANAGER_USERNAME = process.env.E2E_MANAGER_USERNAME || 'pos_manager_1';
const MANAGER_PASSWORD = process.env.E2E_MANAGER_PASSWORD || 'PosManager@123';

test.describe('Day 10: Offline Mode Queue & Auto-Drain E2E', () => {
  test('queues offline Cash order in IndexedDB and drains cleanly when online', async ({
    context,
    page,
  }) => {
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
    await page.getByLabel(/username/i).fill(MANAGER_USERNAME);
    await page.getByRole('textbox', { name: 'Password' }).fill(MANAGER_PASSWORD);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(/\/pos\/billing/);

    // Select product while catalog is online
    await page.locator('.pos-product-card').first().click();
    await expect(page.getByLabel('Order Summary')).toContainText(/1 items?\s*·\s*1 units?/);

    // Switch offline and complete Cash checkout
    await context.setOffline(true);
    await expect(page.getByTestId('network-banner')).toContainText(/offline/i, { timeout: 5000 });

    await page.getByRole('button', { name: /Proceed to Pay/i }).click();
    await expect(page.getByRole('dialog', { name: /POS Checkout/i })).toBeVisible();
    await page.getByRole('button', { name: /Exact Cash/i }).click();
    await page.getByRole('button', { name: /Confirm & Print Receipt/i }).click();

    await expect(page.getByRole('status').filter({ hasText: /pending sync/i }).first()).toBeVisible({ timeout: 5000 });

    // Restore connectivity and verify queue drains to 0 pending
    await context.setOffline(false);
    await expect(page.locator('body')).not.toContainText(/1 order pending sync/i, {
      timeout: 15000,
    });
  });
});

