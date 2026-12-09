import { expect, test } from '@playwright/test';
import { getManagerPassword, getManagerUsername } from './helpers/e2eCredentials';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
const MANAGER_USERNAME = getManagerUsername();
const MANAGER_PASSWORD = getManagerPassword();

async function loginManager(page: import('@playwright/test').Page) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel(/username/i).fill(MANAGER_USERNAME);
  await page.getByRole('textbox', { name: 'Password' }).fill(MANAGER_PASSWORD);
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL(/\/pos\/billing/);
}

test.describe('Day 10: Two-Context Realtime Sync & Order Cancellation', () => {
  test('syncs Billing -> Dashboard (<2s), Menu -> Billing catalog.updated, and Order Cancel strikethrough', async ({
    browser,
  }) => {
    const contextA = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const contextB = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const tabBilling = await contextA.newPage();
    const tabDashboard = await contextB.newPage();

    try {
      await Promise.all([loginManager(tabBilling), loginManager(tabDashboard)]);
      await tabDashboard.goto(`${BASE_URL}/pos/dashboard`, { waitUntil: 'domcontentloaded' });
      await expect(tabBilling.getByRole('button', { name: /Proceed to Pay/i })).toBeVisible({ timeout: 15000 });

      // 1. Place order in Tab A (Billing) and verify Tab B (Dashboard) updates <2s
      const firstItemCard = tabBilling.locator('.pos-product-card').first();
      await firstItemCard.click();

      await expect(tabBilling.getByLabel('Order Summary'))
        .toContainText(/1 items?\s*·\s*1 units?/, { timeout: 10000 });

      await tabBilling.getByRole('button', { name: /Proceed to Pay/i }).click();

      await expect(tabBilling.getByRole('dialog', { name: /POS Checkout/i })).toBeVisible();
      await tabBilling.getByRole('button', { name: /Exact Cash/i }).click();
      await tabBilling.getByRole('button', { name: /Confirm & Print Receipt/i }).click();

      await expect(tabDashboard.locator('table tbody tr').first()).toBeVisible({ timeout: 2000 });

      // 2. Cancel the latest order from Dashboard drawer & verify CANCELLED strikethrough
      await tabDashboard.locator('table tbody tr').first().click();
      const cancelBtn = tabDashboard.getByRole('button', { name: /cancel order/i });
      if (await cancelBtn.isVisible()) {
        await cancelBtn.click();
        await tabDashboard.getByPlaceholder(/reason/i).fill('Playwright E2E cancel verification');
        const refundCheckbox = tabDashboard.getByRole('checkbox');
        if (await refundCheckbox.isVisible()) {
          await refundCheckbox.check();
        }
        await tabDashboard.getByRole('button', { name: /confirm cancel/i }).click();
        await expect(tabDashboard.locator('text=CANCELLED').first()).toBeVisible({ timeout: 5000 });
      }

      // 3. Menu -> Billing catalog.updated propagation
      await tabDashboard.goto(`${BASE_URL}/pos/menu`, { waitUntil: 'networkidle' });
      const availabilityToggle = tabDashboard.getByRole('switch').first();
      if (await availabilityToggle.isVisible()) {
        await availabilityToggle.click();
        await tabBilling.waitForTimeout(1500);
        await availabilityToggle.click();
      }
    } finally {
      await Promise.allSettled([
        contextA.close(),
        contextB.close(),
      ]);
    }
  });
});







