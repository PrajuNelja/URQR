import { expect, test, type Page } from '@playwright/test';

/**
 * URQR Platform — Phase 2 Kitchen Display System (KDS)
 * Manjunatha S (@Manjunatha-S) | Playwright E2E, Lighthouse & Prod Gate Lead
 *
 * Covers:
 * - Unauthenticated /kitchen redirect to /login?redirect=%2Fkitchen
 * - COOK login redirect to /kitchen and 3-column KDS board load
 * - COOK route isolation (/pos/billing, /pos/dashboard, /pos/menu -> /kitchen)
 * - MANAGER access to /kitchen
 * - Zero horizontal overflow on 1366x768 & 1920x1080 and zero console/500 errors
 */

const COOK_USERNAME = process.env.E2E_COOK_USERNAME || 'qa_cook_day13@urqr.test';
const COOK_PASSWORD = process.env.E2E_COOK_PASSWORD || 'QaCookDay13!2026';
const MANAGER_USERNAME = process.env.E2E_MANAGER_USERNAME || 'pos_manager_1';
const MANAGER_PASSWORD = process.env.E2E_MANAGER_PASSWORD || 'Manager@123';
const USE_MOCK_API = process.env.E2E_MOCK_API === 'true';

function createMockJwt(role: 'COOK' | 'MANAGER', username: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: username,
      uid: `e2e-${role.toLowerCase()}`,
      username,
      role,
      roles: [role],
      hotel_id: 'HTLGRA0001',
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ).toString('base64url');
  return `${header}.${payload}.e2e-signature`;
}

async function setupOptionalMockApi(page: Page): Promise<void> {
  if (!USE_MOCK_API) return;

  await page.route('**/api/v1/auth/login', async (route) => {
    const body = route.request().postDataJSON() as { username?: string } | null;
    const uname = body?.username ?? '';
    const role: 'COOK' | 'MANAGER' = uname.toLowerCase().includes('cook') ? 'COOK' : 'MANAGER';
    const token = createMockJwt(role, uname || role.toLowerCase());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        accessToken: token,
        refreshToken: `refresh-${role.toLowerCase()}`,
        role,
        username: uname,
      }),
    });
  });

  await page.route('**/api/v1/kitchen/orders**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([]),
    });
  });

  await page.route('**/api/v1/realtime/token**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ token: 'e2e-mock-centrifugo-token', channel: 'hotel:HTLGRA0001:kitchen' }),
    });
  });
}

function attachRuntimeErrorGuards(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const server500s: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore expected local printer-bridge WS refusal when urqr-bridge (:9101) is not running
      if (text.includes('localhost:9101')) return;
      // Ignore offline/sandbox external CDN font resolution & aborted navigation resource fetches
      if (text.includes('net::ERR_NAME_NOT_RESOLVED') || text.includes('net::ERR_FAILED')) return;
      // Ignore expected RBAC 403 from non-kitchen PosLayout background hooks when logged in as COOK
      if (text.includes('status of 403')) return;
      // Ignore expected WebSocket/Centrifugo disconnect noise when running mock-only without :8000
      if (USE_MOCK_API && (text.includes('WebSocket') || text.includes('8000'))) return;
      consoleErrors.push(text);
    }
  });

  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  page.on('response', (res) => {
    if (res.status() >= 500) {
      server500s.push(`${res.status()} ${res.url()}`);
    }
    if (res.url().includes('/api/v1/kitchen') && res.status() >= 400) {
      server500s.push(`Kitchen API ${res.status()} ${res.url()}`);
    }
  });

  return {
    assertZeroErrors() {
      expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
      expect(pageErrors, `Unexpected page errors: ${pageErrors.join(' | ')}`).toEqual([]);
      expect(server500s, `Unexpected HTTP 5xx responses: ${server500s.join(' | ')}`).toEqual([]);
    },
  };
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`,
  ).toBeLessThanOrEqual(metrics.clientWidth);
}

async function assertKitchenBoardVisible(page: Page): Promise<void> {
  await expect(page.getByTestId('kitchen-board-page')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('kitchen-column-queued')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('kitchen-column-preparing')).toBeVisible({ timeout: 10000 });
  await expect(page.getByTestId('kitchen-column-ready')).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole('heading', { name: 'Queued' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Preparing' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Served' })).toBeVisible();
}

async function loginAs(
  page: Page,
  username: string,
  password: string,
  expectedUrlPattern: RegExp,
): Promise<void> {
  await page.goto('/login', { waitUntil: 'domcontentloaded', timeout: 15000 });
  const usernameInput = page
    .locator('input[type="text"], input[name="username"], input[name="userName"]')
    .first();
  const passwordInput = page.locator('input[type="password"]').first();
  const submitButton = page.locator('button[type="submit"]').first();

  await expect(usernameInput).toBeVisible({ timeout: 10000 });
  await usernameInput.fill(username);
  await passwordInput.fill(password);
  await submitButton.click();

  await page.waitForURL(expectedUrlPattern, { waitUntil: 'domcontentloaded', timeout: 25000 });
}

test.describe('Phase 2: Kitchen KDS E2E, COOK Route Isolation & Viewport Overflow', () => {
  test('Unauthenticated /kitchen redirects to /login with redirect query', async ({ page }) => {
    const guards = attachRuntimeErrorGuards(page);
    await setupOptionalMockApi(page);

    await page.goto('/kitchen', { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForURL(/\/login/, { timeout: 10000 });

    expect(page.url()).toContain('/login');
    expect(page.url()).toContain('redirect=%2Fkitchen');
    await assertNoHorizontalOverflow(page);
    guards.assertZeroErrors();
  });

  test('COOK login redirects to /kitchen and renders 3-column KDS board with zero horizontal overflow', async ({
    page,
  }) => {
    const guards = attachRuntimeErrorGuards(page);
    await setupOptionalMockApi(page);

    await loginAs(page, COOK_USERNAME, COOK_PASSWORD, /\/kitchen/);
    expect(new URL(page.url()).pathname).toBe('/kitchen');

    await assertKitchenBoardVisible(page);
    await assertNoHorizontalOverflow(page);
    guards.assertZeroErrors();
  });

  test('COOK route isolation redirects /pos/billing, /pos/dashboard, and /pos/menu back to /kitchen', async ({
    page,
  }) => {
    const guards = attachRuntimeErrorGuards(page);
    await setupOptionalMockApi(page);

    await loginAs(page, COOK_USERNAME, COOK_PASSWORD, /\/kitchen/);
    await assertKitchenBoardVisible(page);

    for (const restrictedPath of ['/pos/billing', '/pos/dashboard', '/pos/menu']) {
      await page.goto(restrictedPath, { waitUntil: 'domcontentloaded', timeout: 15000 });
      await page.waitForURL(/\/kitchen/, { timeout: 10000 });
      expect(new URL(page.url()).pathname).toBe('/kitchen');
      await assertKitchenBoardVisible(page);
      await assertNoHorizontalOverflow(page);
    }

    guards.assertZeroErrors();
  });

  test('MANAGER can access /kitchen with zero horizontal overflow and zero console/500 errors', async ({
    page,
  }) => {
    const guards = attachRuntimeErrorGuards(page);
    await setupOptionalMockApi(page);

    await loginAs(page, MANAGER_USERNAME, MANAGER_PASSWORD, /\/pos\/billing/);
    await page.goto('/kitchen', { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForURL(/\/kitchen/, { timeout: 10000 });

    await assertKitchenBoardVisible(page);
    await assertNoHorizontalOverflow(page);
    guards.assertZeroErrors();
  });
});
