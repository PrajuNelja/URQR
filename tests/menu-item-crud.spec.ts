import { test, expect, Page } from "@playwright/test";
import { getManagerPassword, getManagerUsername } from "./helpers/e2eCredentials";

test.describe("Day 9: POS Menu Item CRUD", () => {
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

  test("Manager can create a menu item and toggle its availability", async ({
    page,
  }) => {
    await loginAsManager(page);
    await page.goto("/pos/menu");

    const itemName = `QA Item ${Date.now()}`;

    await page.getByRole("button", { name: "Add Item" }).click();

    await expect(page.getByRole("dialog")).toBeVisible();

    await page.getByRole("textbox", { name: "Item Name" }).fill(itemName);

    await page.getByRole("combobox", { name: "Category" }).selectOption({ label: "Starters" });

    await page.getByRole("textbox", { name: /Price/ }).fill("199");

    await page.getByRole("button", { name: "Save Item" }).click();

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText(itemName, { exact: true })).toBeVisible();

    const availabilityToggle = page.getByRole("switch", {
      name: `Toggle availability for ${itemName}`,
    });

    await expect(availabilityToggle).toBeVisible();

    const initialState = await availabilityToggle.getAttribute("aria-checked");
    expect(["true", "false"]).toContain(initialState);

    const changedState = initialState === "true" ? "false" : "true";

    await availabilityToggle.click();
    await expect(availabilityToggle).toHaveAttribute(
      "aria-checked",
      changedState
    );

    await availabilityToggle.click();
    await expect(availabilityToggle).toHaveAttribute(
      "aria-checked",
      initialState!
    );
  });
});




