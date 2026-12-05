
import { test, expect, Page } from "@playwright/test";

test.describe("Day 9: POS Menu Category CRUD", () => {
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
    await page.waitForURL("**/pos/billing", { timeout: 15000 });
  }

  test("Manager can create a category and see it in the category list", async ({
    page,
  }) => {
    await loginAsManager(page);
    await page.goto("/pos/menu");

    await expect(
      page.getByRole("button", { name: "Add Category" })
    ).toBeVisible();

    const categoryName = `QA Category ${Date.now()}`;

    await page.getByRole("button", { name: "Add Category" }).click();

    await expect(
      page.getByRole("dialog")
    ).toBeVisible();

    await page.locator("#input-new-category").fill(categoryName);

    await page.getByRole("button", { name: "Save Category" }).click();

    await expect(
      page.getByRole("tab", { name: new RegExp(categoryName) })
    ).toBeVisible();

    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("Category rename is pending frontend implementation", async () => {
    test.fixme(
      true,
      "MenuManagementPage currently has no category rename UI or handler."
    );
  });
});
