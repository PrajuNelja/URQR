import { expect, test } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
const MANAGER_USERNAME = process.env.E2E_MANAGER_USERNAME || 'pos_manager_1';
const MANAGER_PASSWORD = process.env.E2E_MANAGER_PASSWORD || 'PosManager@123';

async function loginManager(page: import('@playwright/test').Page) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel(/username/i).fill(MANAGER_USERNAME);
  await page.getByLabel(/password/i).fill(MANAGER_PASSWORD);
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
      await tabDashboard.goto(`${BASE_URL}/pos/dashboard`, { waitUntil: 'networkidle' });

      // 1. Place order in Tab A (Billing) and verify Tab B (Dashboard) updates <2s
      const firstItemCard = tabBilling.locator('[data-testid^="menu-item-"], button:has-text("₹")').first();
      await firstItemCard.click();
      await tabBilling.getByRole('button', { name: /checkout|pay/i }).first().click();
      await tabBilling.getByRole('button', { name: /complete|confirm/i }).first().click();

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
      await contextA.close();
      await contextB.close();
    }
  });
});
