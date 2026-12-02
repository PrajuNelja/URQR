import { test, expect } from "@playwright/test";

/**
 * Day 9 Playwright E2E Skeleton — Menu Management (`/pos/menu`)
 *
 * Skipped until Day 9 `/pos/menu` route, Category CRUD, and Item CRUD
 * components are wired. Remove `.skip` on Day 9 to run against live stack.
 */
test.describe.skip("Day 9: Menu Management CRUD & Billing Sync (/pos/menu)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded", timeout: 15000 });

    await page
      .locator('input[type="text"], input[name="username"], input[name="userName"]')
      .first()
      .fill(process.env.E2E_POS_USERNAME || "pos_manager_1");

    await page
      .locator('input[type="password"]')
      .fill(process.env.E2E_POS_PASSWORD || "Manager@123");

    await page.locator('button[type="submit"]').click();
    await page.waitForURL("**/pos/billing", { timeout: 15000 });

    await page.getByRole("link", { name: /menu/i }).click();
    await page.waitForURL("**/pos/menu", { timeout: 15000 });
  });

  test("Manager creates and renames a menu category", async ({ page }) => {
    await expect(page.getByRole("heading", { name: /menu management/i })).toBeVisible();
    // TODO(Day 9): trigger Add Category, submit name, assert category row appears, rename & verify.
  });

  test("Manager creates a menu item and toggles availability", async ({ page }) => {
    // TODO(Day 9): select category, open ItemForm, submit INR price + GST%, toggle OUT OF STOCK & reload.
    await expect(page).toHaveURL(/\/pos\/menu/);
  });

  test("New or toggled item reflects immediately on /pos/billing", async ({ page }) => {
    // TODO(Day 9): add/toggle item on /pos/menu, navigate via PosSidebar to /pos/billing, assert catalog state.
    await page.getByRole("link", { name: /billing/i }).click();
    await expect(page).toHaveURL(/\/pos\/billing/);
  });
});
