
import { test, expect, Page } from "@playwright/test";
import { getManagerPassword, getManagerUsername } from "./helpers/e2eCredentials";

test.describe("Day 9: POS Menu Category CRUD", () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  async function loginAsManager(page: Page) {
    await page.goto("/", {
      waitUntil: "domcontentloaded",
      timeout: 15000,
    });

    await page.locator(
      'input[type="text"], input[name="username"], input[name="userName"]'
    ).first().fill(getManagerUsername());

    await page.locator('input[type="password"]').fill(
      getManagerPassword()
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

  test("Manager can rename an existing category", async ({ page }) => {
    await loginAsManager(page);
    await page.goto("/pos/menu");

    await expect(
      page.getByRole("button", { name: "Add Category" })
    ).toBeVisible();

    const ts = Date.now();
    const initialName = `QA Cat ${ts}`;
    const renamedName = `QA Renamed ${ts}`;

    await page.getByRole("button", { name: "Add Category" }).click();
    await page.locator("#input-new-category").fill(initialName);
    await page.getByRole("button", { name: "Save Category" }).click();

    const createdTab = page.getByRole("tab", { name: new RegExp(initialName) });
    await expect(createdTab).toBeVisible();
    await createdTab.click();

    await page.locator("#edit-active-category-btn").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.locator("#input-new-category").fill(renamedName);
    await page.getByRole("button", { name: "Save Category" }).click();

    await expect(
      page.getByRole("tab", { name: new RegExp(renamedName) })
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
