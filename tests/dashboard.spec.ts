import { test, expect, Page } from "@playwright/test";

test.describe("Day 10: POS Dashboard", () => {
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

  test("Manager can open dashboard and see its main controls", async ({
    page,
  }) => {
    await loginAsManager(page);
    await page.goto("/pos/dashboard");

    await expect(
      page.getByRole("heading", { name: "Dashboard", exact: true })
    ).toBeVisible();

    await expect(
      page.getByRole("button", { name: /Export Report/ })
    ).toBeVisible();
  });
});
