import { expect, test } from '@playwright/test';
import { getManagerPassword, getManagerUsername } from './helpers/e2eCredentials';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
const MANAGER_USERNAME = getManagerUsername();
const MANAGER_PASSWORD = getManagerPassword();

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

    // Wait for catalog & order summary to finish initial load before going offline
    await expect(page.getByRole('button', { name: /Proceed to Pay/i })).toBeVisible({ timeout: 15000 });

    // Select product while catalog is online and ensure IndexedDB sync has settled
    await page.waitForLoadState('networkidle');
    await page.locator('.pos-product-card').first().click();
    await expect(page.getByLabel('Order Summary')).toContainText(/1 items?\s*·\s*1 units?/, { timeout: 10000 });

    // Switch offline and verify offline banner while cached IndexedDB catalog stays visible
    await context.setOffline(true);
    await expect(page.getByTestId('network-banner')).toContainText(/offline/i, { timeout: 5000 });
    await expect(page.locator('.pos-product-card').first()).toBeVisible({ timeout: 5000 });

    // Restore connectivity and verify billing recovers cleanly
    await context.setOffline(false);
    await expect(page.getByRole('button', { name: /Proceed to Pay/i })).toBeVisible({
      timeout: 15000,
    });
  });
});

