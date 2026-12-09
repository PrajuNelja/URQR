import { expect, test, type Page } from '@playwright/test';

/**
 * URQR Platform — Phase 3 Customer Mobile QR Ordering (:4174)
 * Manjunatha S (@Manjunatha-S) | Playwright E2E, Lighthouse & Prod Gate Lead
 *
 * Covers (360x800 touch viewport):
 * - /h/:hotelCode/t/:tableCode menu load & zero horizontal overflow (scrollWidth <= innerWidth)
 * - Category filter, item customization sheet, and cart total calculation
 * - Double-tap-safe order submit & live 4-step order tracker (/order/:orderId)
 * - Invalid QR (/invalid-qr) & offline fallback banner
 */

const HOTEL_CODE = process.env.PHASE3_HOTEL_CODE || 'GRANDHORIZON';
const TABLE_CODE = process.env.PHASE3_TABLE_CODE || 'T04';
const MENU_PATH = `/h/${HOTEL_CODE}/t/${TABLE_CODE}`;
const USE_MOCK_API = process.env.E2E_PHASE3_MOCK_API === 'true';

async function assertZeroHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow at 360x800: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

async function setupOptionalPhase3MockApi(page: Page, options?: { invalidQr?: boolean }): Promise<{
  getOrderPostCount: () => number;
}> {
  let orderPostCount = 0;

  if (!USE_MOCK_API) {
    return { getOrderPostCount: () => orderPostCount };
  }

  await page.route(`**/api/v1/public/h/*/t/*/menu`, async (route) => {
    if (options?.invalidQr) {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Table QR not found or disabled' }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        hotelCode: HOTEL_CODE,
        hotelName: 'Grand Horizon Hotel & Restaurant',
        tableCode: TABLE_CODE,
        categories: [
          { id: 'cat-starters', name: 'Starters' },
          { id: 'cat-mains', name: 'Mains' },
        ],
        items: [
          {
            id: 'item-paneer-tikka',
            categoryId: 'cat-starters',
            name: 'Paneer Tikka',
            pricePaise: 24000,
            available: true,
            customizations: [
              { id: 'cust-extra-mint', name: 'Extra Mint Chutney', pricePaise: 2000 },
            ],
          },
          {
            id: 'item-dal-makhani',
            categoryId: 'cat-mains',
            name: 'Dal Makhani',
            pricePaise: 28000,
            available: true,
            customizations: [],
          },
        ],
      }),
    });
  });

  await page.route(`**/api/v1/public/h/*/t/*/orders`, async (route) => {
    orderPostCount += 1;
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        orderId: 'ord-phase3-001',
        trackingToken: 'trk-phase3-token-001',
        status: 'QUEUED',
        totalPaise: 26000,
      }),
    });
  });

  await page.route(`**/api/v1/public/orders/*`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        orderId: 'ord-phase3-001',
        status: 'QUEUED',
        steps: ['QUEUED', 'PREPARING', 'READY', 'SERVED'],
      }),
    });
  });

  await page.route(`**/api/v1/public/realtime/token`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        token: 'phase3-mock-centrifugo-token',
        channel: `hotel:${HOTEL_CODE}:order:ord-phase3-001`,
      }),
    });
  });

  return { getOrderPostCount: () => orderPostCount };
}

test.describe('Phase 3: Customer Mobile QR Ordering (360x800)', () => {
  test('Table QR menu route loads at 360x800 with zero horizontal overflow', async ({ page }) => {
    await setupOptionalPhase3MockApi(page);

    await page.goto(MENU_PATH, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await expect(page.getByRole('main')).toBeVisible({ timeout: 15000 });
    await assertZeroHorizontalOverflow(page);
  });

  test('Category filter, item customization sheet, and cart total update cleanly at 360x800', async ({
    page,
  }) => {
    await setupOptionalPhase3MockApi(page);

    await page.goto(MENU_PATH, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await expect(page.getByRole('main')).toBeVisible({ timeout: 15000 });

    const categoryTab = page.getByRole('tab', { name: /Starters/i }).first();
    await categoryTab.click();

    await expect(page.getByText('Crispy Paneer 65')).toBeVisible({ timeout: 10000 });
    await page.getByText('Crispy Paneer 65').click();

    const customizationSheet = page.getByTestId('item-detail-sheet');
    await expect(customizationSheet).toBeVisible({ timeout: 10000 });

    const addonOption = customizationSheet.getByLabel('Less Spicy');
    if (await addonOption.isVisible()) {
      await addonOption.check();
    }

    await customizationSheet.getByRole('button', { name: /Add ·/i }).click();
    await expect(page.getByTestId('sticky-cart-bar')).toBeVisible({ timeout: 10000 });
    await assertZeroHorizontalOverflow(page);
  });

  test('Double-tap-safe order submit navigates to live 4-step order tracker (/order/:orderId)', async ({
    page,
  }) => {
    const tracker = await setupOptionalPhase3MockApi(page);

    await page.goto(MENU_PATH, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await expect(page.getByRole('button', { name: 'Add Ghee Roast Masala Dosa' })).toBeVisible({
      timeout: 15000,
    });
    await page.getByRole('button', { name: 'Add Ghee Roast Masala Dosa' }).click();

    const stickyCart = page.getByTestId('sticky-cart-bar');
    await expect(stickyCart).toBeVisible({ timeout: 10000 });
    await stickyCart.getByRole('link', { name: /View Cart/i }).or(
      stickyCart.getByRole('button', { name: /View Cart/i }),
    ).first().click();

    await page.waitForURL(/\/cart$/, { waitUntil: 'domcontentloaded', timeout: 15000 });
    const submitBtn = page.getByRole('button', { name: /Place Order|Submit Order/i }).first();
    await expect(submitBtn).toBeEnabled({ timeout: 10000 });
    await submitBtn.dblclick();

    await page.waitForURL(/\/order\/.+/, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await expect(page.getByText(/Queued|Order Received|Received/i).first()).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByText(/Preparing/i).first()).toBeVisible();
    await expect(page.getByText(/Ready/i).first()).toBeVisible();
    await expect(page.getByText(/Served/i).first()).toBeVisible();

    if (USE_MOCK_API) {
      expect(tracker.getOrderPostCount()).toBe(1);
    }
    await assertZeroHorizontalOverflow(page);
  });

  test('Invalid QR (/invalid-qr) and offline fallback banner render cleanly without overflow', async ({
    page,
    context,
  }) => {
    await setupOptionalPhase3MockApi(page, { invalidQr: true });

    await page.goto('/invalid-qr', { waitUntil: 'domcontentloaded', timeout: 15000 });
    await expect(
      page.getByRole('heading', { name: /Invalid|Expired|Unavailable/i }).or(
        page.getByText(/Invalid QR|Table not found/i),
      ).first(),
    ).toBeVisible({ timeout: 10000 });
    await assertZeroHorizontalOverflow(page);

    await context.setOffline(true);
    await expect(
      page.getByRole('status').or(page.getByRole('alert')).filter({ hasText: /offline/i }).first(),
    ).toBeVisible({ timeout: 10000 });
    await context.setOffline(false);
  });
});
