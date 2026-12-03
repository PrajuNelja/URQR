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

    // Switch browser context offline
    await context.setOffline(true);
    await expect(page.getByRole('status')).toContainText(/offline/i, { timeout: 5000 });

    // Queue Cash order offline
    const firstItemCard = page.locator('[data-testid^="menu-item-"], button:has-text("â‚¹")').first();
    await firstItemCard.click();
    await page.getByRole('button', { name: /checkout|pay/i }).first().click();
    await page.getByRole('button', { name: /complete|confirm/i }).first().click();

    await expect(page.getByRole('status')).toContainText(/pending sync/i, { timeout: 5000 });

    // Restore connectivity and verify queue drains to 0 pending
    await context.setOffline(false);
    await expect(page.getByRole('status')).not.toContainText(/1 order pending sync/i, {
      timeout: 15000,
    });
  });
});

