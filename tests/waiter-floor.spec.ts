import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import {
  getCookPassword,
  getCookUsername,
  getManagerPassword,
  getManagerUsername,
  getWaiterPassword,
  getWaiterUsername,
} from './helpers/e2eCredentials';

/**
 * URQR Platform — Waiter Floor (Mobile + Tablet), Manager /pos/tables & RBAC E2E
 * Manjunatha S (@Manjunatha-S) | QA Automation Lead
 *
 * Covers (100% Real DB + Centrifugo Realtime, Zero Dummy Data, Zero Fake-Green Skips):
 * - M-W2: Waiter login -> /waiter (360x800 & 820x1180) -> T01 order -> Cook READY -> Waiter Serve -> Bill Due
 * - M-W3: Manager /pos/tables (1280x800) Collect Payment -> Free live + Waiter RBAC route guards
 * - M-W4: Customer QR T01?qr_token=... order -> Manager /pos/tables & Waiter /waiter live Cooking sync
 */

const POS_BASE_URL =
  process.env.E2E_POS_BASE_URL || process.env.FRONTEND_BASE_URL || 'https://pos.neljatech.in';
const CUSTOMER_BASE_URL =
  process.env.PHASE3_FRONTEND_BASE_URL || process.env.CUSTOMER_BASE_URL || 'https://order.neljatech.in';

const HOTEL_CODE = process.env.PHASE3_HOTEL_CODE || 'a0000000-0000-0000-0000-000000000001';
const TABLE_CODE = process.env.PHASE3_TABLE_CODE || 'T01';
const QR_TOKEN = process.env.PHASE3_QR_TOKEN || '8f9056fe-ca1c-4b76-9ec3-793bb69bf2cb';

const WAITER_USERNAME = getWaiterUsername();
const WAITER_PASSWORD = getWaiterPassword();
const COOK_USERNAME = getCookUsername();
const COOK_PASSWORD = getCookPassword();
const MANAGER_USERNAME = getManagerUsername();
const MANAGER_PASSWORD = getManagerPassword();

interface RuntimeGuard {
  consoleErrors: string[];
  pageErrors: string[];
  server500s: string[];
}

function attachRuntimeGuards(page: Page): RuntimeGuard {
  const guard: RuntimeGuard = { consoleErrors: [], pageErrors: [], server500s: [] };

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (text.includes('localhost:9101')) return;
    if (text.includes('net::ERR_NAME_NOT_RESOLVED') || text.includes('net::ERR_FAILED')) return;
    if (text.includes('status of 403')) return;
    guard.consoleErrors.push(text);
  });

  page.on('pageerror', (err) => {
    guard.pageErrors.push(err.message);
  });

  page.on('response', (res) => {
    if (res.status() >= 500) {
      guard.server500s.push(`${res.status()} ${res.url()}`);
    }
  });

  return guard;
}

function assertCleanRuntime(guard: RuntimeGuard, label: string): void {
  expect(guard.pageErrors, `${label}: uncaught pageerror(s)`).toEqual([]);
  expect(guard.server500s, `${label}: HTTP 5xx response(s)`).toEqual([]);
  expect(guard.consoleErrors, `${label}: console error(s)`).toEqual([]);
}

async function assertZeroHorizontalOverflow(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `${label}: horizontal overflow scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

async function loginRole(
  page: Page,
  username: string,
  password: string,
  expectedUrl: RegExp,
): Promise<void> {
  expect(password, `Missing password env var for ${username}`).not.toBe('');
  await page.goto(`${POS_BASE_URL}/login`, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.locator('input[name="username"], input[type="text"]').first().fill(username);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(expectedUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
}

async function settleTableToFree(browser: Browser): Promise<void> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const mgr = await ctx.newPage();
  try {
    await loginRole(mgr, MANAGER_USERNAME, MANAGER_PASSWORD, /\/pos\//);
    await mgr.goto(`${POS_BASE_URL}/pos/tables`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    const t01Card = mgr.getByTestId(`pos-table-card-${TABLE_CODE}`);
    await expect(t01Card).toBeVisible({ timeout: 15000 });
    for (let i = 0; i < 5; i++) {
      const cardText = (await t01Card.innerText()).trim();
      if (/\bFree\b/i.test(cardText)) return;
      const collectBtn = t01Card.getByTestId('pos-table-collect-btn');
      if (await collectBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await collectBtn.click();
        const confirmBtn = mgr
          .getByRole('button', { name: /Complete|Settle|Confirm|Record Payment/i })
          .first();
        await expect(confirmBtn).toBeVisible({ timeout: 10000 });
        await confirmBtn.click();
        await mgr.waitForTimeout(1000);
        continue;
      }
      break;
    }
  } finally {
    await ctx.close();
  }
}

test.describe('Waiter Mobile + Tablet Floor & Manager /pos/tables Tracker', () => {
  test.describe.configure({ mode: 'serial' });

  test('M-W2: Waiter floor order -> Cook READY -> Centrifugo Ready badge -> Mark Served -> Bill Due', async ({
    browser,
    page,
  }) => {
    test.setTimeout(180000);
    await settleTableToFree(browser);
    const waiterGuard = attachRuntimeGuards(page);

    await loginRole(page, WAITER_USERNAME, WAITER_PASSWORD, /\/waiter/);
    await assertZeroHorizontalOverflow(page, 'Waiter /waiter initial');

    const tableCard = page.getByTestId(`waiter-table-card-${TABLE_CODE}`);
    await expect(tableCard).toBeVisible({ timeout: 15000 });
    await tableCard.click();

    const viewportWidth = await page.evaluate(() => window.innerWidth);
    if (viewportWidth >= 768) {
      // Tablet 820x1180 keeps split floor grid + side order drawer visible simultaneously
      await expect(tableCard).toBeVisible();
    }

    const takeOrderBtn = page.getByTestId('waiter-take-order-btn');
    await expect(takeOrderBtn).toBeVisible({ timeout: 10000 });
    await takeOrderBtn.click();

    const menuItemBtn = page.locator('[data-testid^="waiter-menu-item-"], [data-testid^="menu-item-"]').first();
    await expect(menuItemBtn).toBeVisible({ timeout: 10000 });
    await menuItemBtn.click();

    const orderResPromise = page.waitForResponse(
      (res) => res.request().method() === 'POST' && new URL(res.url()).pathname.endsWith('/orders'),
      { timeout: 20000 },
    );
    const submitOrderBtn = page.getByTestId('waiter-submit-order-btn');
    await expect(submitOrderBtn).toBeEnabled({ timeout: 10000 });
    await submitOrderBtn.click();

    const orderRes = await orderResPromise;
    expect(orderRes.status()).toBe(201);
    const createdOrder = (await orderRes.json()) as { orderNumber?: string };
    const orderNumber = createdOrder.orderNumber ?? '';
    expect(orderNumber).toMatch(/^ORD-[A-Z]{3}\d{12}$/);

    await expect(tableCard).toContainText(/Cooking/i, { timeout: 15000 });
    await assertZeroHorizontalOverflow(page, 'Waiter /waiter after order');

    // Second browser context: COOK advances order QUEUED -> PREPARING -> READY on /kitchen
    const cookContext: BrowserContext = await browser.newContext({
      viewport: { width: 1366, height: 768 },
    });
    const cookPage = await cookContext.newPage();
    const cookGuard = attachRuntimeGuards(cookPage);

    try {
      await loginRole(cookPage, COOK_USERNAME, COOK_PASSWORD, /\/kitchen/);

      const ticketCard = cookPage
        .locator('[data-testid^="kitchen-ticket-"], article')
        .filter({ hasText: orderNumber })
        .first();
      await expect(ticketCard).toBeVisible({ timeout: 15000 });

      const startBtn = ticketCard.getByRole('button', { name: /Start|Prepar/i }).first();
      await expect(startBtn).toBeVisible({ timeout: 15000 });
      await startBtn.click();

      const readyBtn = ticketCard.getByRole('button', { name: /Mark Ready|Ready/i }).first();
      await expect(readyBtn).toBeVisible({ timeout: 15000 });
      await readyBtn.click();

      // Back on Waiter context (NO reload!): Centrifugo pushes Ready badge live
      await expect(tableCard).toContainText(/Ready/i, { timeout: 15000 });

      await page.getByTestId('waiter-tab-ready').click();
      const markServedBtn = page
        .locator('[data-testid^="waiter-ready-ticket-"], [data-testid^="waiter-ready-card-"], article, li')
        .filter({ hasText: orderNumber })
        .locator('[data-testid^="waiter-ready-serve-item-"]')
        .first();
      await expect(markServedBtn).toBeVisible({ timeout: 10000 });
      await markServedBtn.click();

      await page.getByTestId('waiter-tab-tables').click();
      await expect(tableCard).toContainText(/Bill Due/i, { timeout: 15000 });
      await expect(ticketCard.getByRole('button', { name: /Mark Ready|Ready/i })).toHaveCount(0, {
        timeout: 10000,
      });

      assertCleanRuntime(cookGuard, 'Cook /kitchen');
    } finally {
      await cookContext.close();
    }

    assertCleanRuntime(waiterGuard, 'Waiter /waiter');
  });

  test('M-W3: Manager /pos/tables live settlement resets table to Free + Waiter RBAC guards', async ({
    browser,
    page,
  }) => {
    // 1) Manager Desktop (1280x800) /pos/tables live collection
    const managerContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const managerPage = await managerContext.newPage();
    const managerGuard = attachRuntimeGuards(managerPage);

    try {
      await loginRole(managerPage, MANAGER_USERNAME, MANAGER_PASSWORD, /\/pos\//);
      await managerPage.goto(`${POS_BASE_URL}/pos/tables`, {
        waitUntil: 'domcontentloaded',
        timeout: 20000,
      });

      const tablesGrid = managerPage.getByTestId('pos-tables-grid');
      await expect(tablesGrid).toBeVisible({ timeout: 15000 });
      const t01Card = managerPage.getByTestId(`pos-table-card-${TABLE_CODE}`);
      await expect(t01Card).toContainText(/(Bill Due|Occupied|Cooking|Ready)/i, {
        timeout: 15000,
      });

      const collectBtn = t01Card.getByTestId('pos-table-collect-btn');
      await expect(collectBtn).toBeVisible({ timeout: 10000 });
      await collectBtn.click();

      const confirmSettleBtn = managerPage
        .getByRole('button', { name: /Complete|Settle|Confirm|Record Payment/i })
        .first();
      await expect(confirmSettleBtn).toBeVisible({ timeout: 10000 });
      await confirmSettleBtn.click();

      await expect(t01Card).toContainText(/Free/i, {
        timeout: 15000,
      });
      await assertZeroHorizontalOverflow(managerPage, 'Manager /pos/tables 1280x800');
      assertCleanRuntime(managerGuard, 'Manager /pos/tables');
    } finally {
      await managerContext.close();
    }

    // 2) Waiter RBAC route guards: /pos/dashboard, /pos/menu, /kitchen -> /waiter
    const waiterGuard = attachRuntimeGuards(page);
    await loginRole(page, WAITER_USERNAME, WAITER_PASSWORD, /\/waiter/);

    for (const restrictedRoute of ['/pos/dashboard', '/pos/menu', '/kitchen']) {
      await page.goto(`${POS_BASE_URL}${restrictedRoute}`, {
        waitUntil: 'domcontentloaded',
        timeout: 20000,
      });
      await expect(page).toHaveURL(/\/waiter/, { timeout: 15000 });
    }

    assertCleanRuntime(waiterGuard, 'Waiter RBAC guards');
  });

  test('M-W4: Customer-QR T01 order syncs live to Manager /pos/tables & Waiter /waiter as Cooking', async ({
    browser,
    page,
  }) => {
    const waiterGuard = attachRuntimeGuards(page);
    await loginRole(page, WAITER_USERNAME, WAITER_PASSWORD, /\/waiter/);

    const managerContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const managerPage = await managerContext.newPage();
    const managerGuard = attachRuntimeGuards(managerPage);

    const customerContext = await browser.newContext({
      viewport: { width: 360, height: 800 },
      isMobile: true,
      hasTouch: true,
    });
    const customerPage = await customerContext.newPage();
    const customerGuard = attachRuntimeGuards(customerPage);

    try {
      await loginRole(managerPage, MANAGER_USERNAME, MANAGER_PASSWORD, /\/pos\//);
      await managerPage.goto(`${POS_BASE_URL}/pos/tables`, {
        waitUntil: 'domcontentloaded',
        timeout: 20000,
      });
      const tablesGrid = managerPage.getByTestId('pos-tables-grid');
      await expect(tablesGrid).toBeVisible({ timeout: 15000 });

      await customerPage.goto(
        `${CUSTOMER_BASE_URL}/h/${HOTEL_CODE}/t/${TABLE_CODE}?qr_token=${encodeURIComponent(QR_TOKEN)}`,
        { waitUntil: 'domcontentloaded', timeout: 20000 },
      );
      const firstMenuItem = customerPage.locator('[data-testid^="menu-item-"]').first();
      await expect(firstMenuItem).toBeVisible({ timeout: 15000 });
      await firstMenuItem.click();

      const sheet = customerPage.getByTestId('item-detail-sheet');
      await expect(sheet).toBeVisible({ timeout: 10000 });
      await sheet.getByRole('button', { name: /Add/i }).click();

      await customerPage.getByTestId('sticky-cart-bar').getByRole('link').first().click();
      const placeOrderBtn = customerPage.getByRole('button', { name: /Place Order|Submit Order/i }).first();
      await expect(placeOrderBtn).toBeEnabled({ timeout: 10000 });
      await placeOrderBtn.click();

      await expect(customerPage.getByTestId('tracking-step-QUEUED')).toBeVisible({ timeout: 15000 });

      // Both Waiter /waiter & Manager /pos/tables show T01 as Cooking live without reload
      await expect(page.getByTestId(`waiter-table-card-${TABLE_CODE}`)).toContainText(/Cooking/i, {
        timeout: 15000,
      });
      await expect(tablesGrid).toContainText(new RegExp(`${TABLE_CODE}.*Cooking`, 'i'), {
        timeout: 15000,
      });

      assertCleanRuntime(customerGuard, 'Customer QR T01');
      assertCleanRuntime(managerGuard, 'Manager /pos/tables live sync');
    } finally {
      await customerContext.close();
      await managerContext.close();
    }

    assertCleanRuntime(waiterGuard, 'Waiter /waiter live sync');
  });
});
