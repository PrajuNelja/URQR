import { test, expect } from "@playwright/test";
import { getManagerPassword, getManagerUsername } from "./helpers/e2eCredentials";

test.describe("POS UPI and CARD checkout", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/", {
      waitUntil: "domcontentloaded",
      timeout: 15000,
    });

    await page.locator(
      'input[type="text"], input[name="username"], input[name="userName"]'
    ).first().fill(
      getManagerUsername()
    );

    await page.locator('input[type="password"]').fill(
      getManagerPassword()
    );

    await page.locator('button[type="submit"]').click();

    await page.waitForURL("**/pos/billing", {
      timeout: 15000,
    });
  });

  for (const payment of [
    { method: "UPI", apiMethod: "UPI", receiptMethod: "UPI" },
    { method: "Card", apiMethod: "CARD", receiptMethod: "CARD" },
  ]) {
    test(`${payment.method} payment completes and displays receipt`, async ({
      page,
    }) => {
      // Add the first available product.
      page.on("console", msg => console.log("[BROWSER]", msg.type(), msg.text()));
      page.on("pageerror", error => console.log("[PAGE ERROR]", error.message));

      const addButton = page.getByRole("button", {
        name: /^\+\s*Add$/i,
      }).first();

      await expect(addButton).toBeVisible({ timeout: 15000 });
      await addButton.click();

      await expect(
        page.getByRole("button", { name: /In order/i }).first()
      ).toBeVisible();

      // Open checkout.
      await page.locator("#billing-select-payment").click();

      // Select UPI or Card.
      const paymentOption = page.getByRole("radio", {
        name: new RegExp(`^${payment.method}$`, "i"),
      });

      await expect(paymentOption).toBeVisible();
      await paymentOption.click();

      // Capture the actual order request.
      const orderRequestPromise = page.waitForRequest(
        (request) =>
          request.method() === "POST" &&
          new URL(request.url()).pathname.endsWith("/orders")
      );

      await page.getByRole("button", {
        name: "Confirm & Print Receipt",
      }).click();

      const orderRequest = await orderRequestPromise;
      const payload = orderRequest.postDataJSON();

      expect(payload.payments).toBeDefined();
      expect(payload.payments[0].method).toBe(payment.apiMethod);

      // Verify payment confirmation.
      await page.waitForTimeout(1500);
      console.log("CHECKOUT STATUS:", await page.locator("[role=status]").allInnerTexts());
      console.log("CHECKOUT ALERT:", await page.locator("[role=alert]").allInnerTexts());

      await expect(
        page.getByText(
          payment.method === "UPI" ? "UPI Confirmed" : "Card Confirmed"
        )
      ).toBeVisible({ timeout: 15000 });

      // Open and verify the confirmed receipt.
      await page.getByRole("button", {
        name: "View Receipt",
      }).click();

      const receipt = page.getByRole("dialog", {
        name: "Order receipt",
      });

      await expect(receipt).toBeVisible({ timeout: 15000 });
      await expect(receipt).toContainText(
        new RegExp(`Payment(?:\\s*Mode)?:?\\s*${payment.receiptMethod}`, "i")
      );
    });
  }
});

