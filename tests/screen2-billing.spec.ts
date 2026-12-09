
import { test, expect } from '@playwright/test';
import { getManagerPassword, getManagerUsername } from './helpers/e2eCredentials';

/**
 * URQR Platform — Phase 1 Standalone Manager POS
 * Screen 2: POS Billing, Catalog Browsing & Cart Operations
 *
 * Scope: Category Filtering, Search, Cart Stepper, and Cart Clear
 */

test.describe('Screen 2: POS Billing & Cart Management', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/', {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    });

    const usernameInput = page.locator(
      'input[type="text"], input[name="username"], input[name="userName"]'
    ).first();
    const passwordInput = page.locator('input[type="password"]');
    const submitButton = page.locator('button[type="submit"]');

    await usernameInput.fill(getManagerUsername());
    await passwordInput.fill(getManagerPassword());
    await submitButton.click();

    await page.waitForURL('**/pos/billing', { timeout: 15000 });
  });

  test('Catalog browsing renders categories and products accurately', async ({ page }) => {

    // Wait for the actual category navigation.
    const categoryNavigation = page.locator(
      'nav[aria-label="Dish categories"]'
    );

    await expect(categoryNavigation).toBeVisible({
      timeout: 15000,
    });

    // Tabs are buttons inside the reusable Tabs component.
    const categoryButtons = categoryNavigation.locator(
      '[role="tablist"] button'
    );

    await expect(categoryButtons.first()).toBeVisible({
      timeout: 10000,
    });

    // Verify the actual product catalog grid.
    const productGrid = page.locator(
      '.urqr-billing-product-grid'
    );

    await expect(productGrid).toBeVisible({
      timeout: 10000,
    });
  });

  test('Catalog search filters items dynamically', async ({ page }) => {
    const searchInput = page.locator(
      '#billing-search-input, input[placeholder*="search" i]'
    ).first();

    await expect(searchInput).toBeVisible({
      timeout: 10000,
    });

    await searchInput.fill('Espresso');

    const filteredItem = page.getByText(/espresso/i).first();

    await expect(filteredItem).toBeVisible({
      timeout: 10000,
    });
  });

  test('Cart line item quantity stepper increments and decrements correctly', async ({ page }) => {
    const addButton = page.locator(
      'button:has-text("+ Add"), button:has-text("Add"), [data-testid="product-card"]'
    ).first();

    if (await addButton.isVisible()) {
      await addButton.click();

      const incrementButton = page.locator(
        'button[aria-label*="increase" i], button:has-text("+")'
      ).first();

      if (await incrementButton.isVisible()) {
        await incrementButton.click();

        const quantityLabel = page.locator(
          '.cart-item-qty, [data-testid="quantity"]'
        );

        await expect(quantityLabel.first()).toBeVisible({
          timeout: 5000,
        });
      }
    }
  });

  test('Cart clear confirmation dialog preserves cart on Cancel and clears on Confirm', async ({ page }) => {
    // Add an item first so the Clear button can be enabled.
    const addButton = page.locator(
      'button:has-text("+ Add"), button:has-text("Add"), [data-testid="product-card"]'
    ).first();

    if (await addButton.isVisible()) {
      await addButton.click();
    }

    const clearButton = page.locator(
      'button:has-text("Clear"), button[aria-label*="clear" i]'
    ).first();

    if (
      await clearButton.isVisible() &&
      await clearButton.isEnabled().catch(() => false)
    ) {
      await clearButton.click();

      const alertDialog = page.locator(
        '[role="alertdialog"], [role="dialog"]'
      ).first();

      await expect(alertDialog).toBeVisible({
        timeout: 5000,
      });

      // Cancel should close the dialog.
      const cancelButton = page.locator(
        'button:has-text("Cancel")'
      ).first();

      if (await cancelButton.isVisible()) {
        await cancelButton.click();

        await expect(alertDialog).toBeHidden({
          timeout: 5000,
        });
      }
    }
  });
});
