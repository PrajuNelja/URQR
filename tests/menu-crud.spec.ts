import { test, expect, Page } from "@playwright/test";

/**
 * Day 9 - POS Menu CRUD E2E skeleton
 * Scope:
 * 1. Create category
 * 2. Create menu item
 * 3. Toggle item availability
 *
 * BLOCKED: /pos/menu is not yet registered in AppRouter.tsx.
 * Remove test.fixme() after the menu UI and route are implemented.
 */

test.describe("Day 9: POS Menu CRUD", () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  async function loginAsManager(page: Page) {
    await page.goto("/", {
      waitUntil: "domcontentloaded",
      timeout: 15000,
    });

    await page.locator(
      'input[type="text"], input[name="username"], input[name="userName"]'
    ).first().fill(process.env.E2E_POS_USERNAME || "pos_manager_1");

    await page.locator('input[type="password"]').fill(
      process.env.E2E_POS_PASSWORD || "Manager@123"
    );

    await page.locator('button[type="submit"]').click();

    await page.waitForURL("**/pos/billing", { timeout: 10000 });
  }

  test("Create a menu category", async ({ page }) => {
    test.fixme(true, "Waiting for /pos/menu category UI implementation");

    await loginAsManager(page);
    await page.goto("/pos/menu");

    // TODO Day 9:
    // 1. Open category creation form.
    // 2. Fill category name.
    // 3. Submit category.
    // 4. Assert category appears in the category list.
  });

  test("Create a menu item", async ({ page }) => {
    test.fixme(true, "Waiting for /pos/menu item creation UI implementation");

    await loginAsManager(page);
    await page.goto("/pos/menu");

    // TODO Day 9:
    // 1. Open item creation form.
    // 2. Fill item name, price and category.
    // 3. Submit item.
    // 4. Assert item appears in the menu list.
  });

  test("Toggle menu item availability", async ({ page }) => {
    test.fixme(true, "Waiting for /pos/menu availability UI implementation");

    await loginAsManager(page);
    await page.goto("/pos/menu");

    // TODO Day 9:
    // 1. Locate a created menu item.
    // 2. Record its current availability.
    // 3. Toggle availability.
    // 4. Assert availability changed.
  });
});
