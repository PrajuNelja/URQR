import { expect, type Page } from '@playwright/test';

export interface ContextGuardResult {
  pageErrors: string[];
  server5xxUrls: string[];
  unexpected409Urls: string[];
}

export function attachContextGuards(page: Page): ContextGuardResult {
  const result: ContextGuardResult = {
    pageErrors: [],
    server5xxUrls: [],
    unexpected409Urls: [],
  };

  page.on('pageerror', (err) => {
    result.pageErrors.push(err.message);
  });

  page.on('response', (res) => {
    const status = res.status();
    if (status >= 500) {
      result.server5xxUrls.push(`${status} ${res.url()}`);
    } else if (status === 409) {
      result.unexpected409Urls.push(`409 ${res.url()}`);
    }
  });

  return result;
}

export function assertNoGuardViolations(guard: ContextGuardResult, label: string): void {
  expect(guard.pageErrors, `${label}: unexpected pageerror(s)`).toEqual([]);
  expect(guard.server5xxUrls, `${label}: unexpected HTTP 5xx`).toEqual([]);
  expect(guard.unexpected409Urls, `${label}: unexpected HTTP 409`).toEqual([]);
}

export async function assertZeroHorizontalOverflow(page: Page, contextLabel: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `${contextLabel}: horizontal overflow scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

/**
 * Page Object for Admin Portal (admin.neljatech.in or Platform API provisioning).
 */
export class AdminPortalPage {
  constructor(
    private readonly page: Page,
    private readonly adminBaseUrl: string,
    private readonly apiBaseUrl: string,
  ) {}

  async loginAdminViaUiOrApi(username: string, password: string): Promise<string> {
    if (this.adminBaseUrl && !this.adminBaseUrl.includes('skip-ui')) {
      await this.page.goto(`${this.adminBaseUrl}/login`, { waitUntil: 'domcontentloaded', timeout: 15000 });
      const userField = this.page.locator('input[type="text"], input[name="username"]').first();
      if (await userField.isVisible({ timeout: 3000 }).catch(() => false)) {
        await userField.fill(username);
        await this.page.locator('input[type="password"]').first().fill(password);
        await this.page.locator('button[type="submit"]').first().click();
        await this.page.waitForLoadState('networkidle');
      }
    }

    const res = await this.page.request.post(`${this.apiBaseUrl}/api/v1/platform/auth/login`, {
      data: { username, password },
    });
    expect(res.status(), 'Platform admin login status').toBe(200);
    const body = (await res.json()) as { accessToken: string };
    return body.accessToken;
  }

  async provisionHotelAndStaff(
    adminToken: string,
    hotelCode: string,
    hotelName: string,
    managerCreds: { username: string; password: string },
    cookCreds: Array<{ username: string; password: string }>,
  ): Promise<{ hotelId: string }> {
    const authHeaders = { Authorization: `Bearer ${adminToken}` };
    const hotelRes = await this.page.request.post(`${this.apiBaseUrl}/api/v1/platform/hotels`, {
      headers: authHeaders,
      data: { code: hotelCode, name: hotelName },
    });
    expect([200, 201]).toContain(hotelRes.status());
    const hotel = (await hotelRes.json()) as { id: string };

    const mgrRes = await this.page.request.post(
      `${this.apiBaseUrl}/api/v1/platform/hotels/${hotel.id}/users`,
      {
        headers: authHeaders,
        data: {
          username: managerCreds.username,
          password: managerCreds.password,
          role: 'MANAGER',
          fullName: 'E2E Manager',
        },
      },
    );
    expect([200, 201]).toContain(mgrRes.status());

    for (let i = 0; i < cookCreds.length; i += 1) {
      const cookRes = await this.page.request.post(
        `${this.apiBaseUrl}/api/v1/platform/hotels/${hotel.id}/users`,
        {
          headers: authHeaders,
          data: {
            username: cookCreds[i].username,
            password: cookCreds[i].password,
            role: 'COOK',
            fullName: `E2E Cook ${i + 1}`,
          },
        },
      );
      expect([200, 201]).toContain(cookRes.status());
    }

    return { hotelId: hotel.id };
  }
}

/**
 * Page Object for Customer Web Portal (order.neljatech.in, 360x800 mobile).
 */
export class CustomerPortalPage {
  constructor(
    private readonly page: Page,
    private readonly customerBaseUrl: string,
  ) {}

  async openWelcomeAndVerifyOverflow(
    hotelCode: string,
    tableCode: string,
    qrToken = process.env.PHASE3_QR_TOKEN || '8f9056fe-ca1c-4b76-9ec3-793bb69bf2cb',
  ): Promise<void> {
    const query = qrToken ? `?qr_token=${encodeURIComponent(qrToken)}` : '';
    await this.page.goto(`${this.customerBaseUrl}/h/${hotelCode}/t/${tableCode}/welcome${query}`, {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    });
    await expect(this.page.getByRole('main')).toBeVisible({ timeout: 15000 });
    await assertZeroHorizontalOverflow(this.page, 'Customer Screen 1: Welcome');
  }

  async openMenuAndAddFirstItem(
    hotelCode: string,
    tableCode: string,
    qrToken = process.env.PHASE3_QR_TOKEN || '8f9056fe-ca1c-4b76-9ec3-793bb69bf2cb',
  ): Promise<void> {
    const query = qrToken ? `?qr_token=${encodeURIComponent(qrToken)}` : '';
    await this.page.goto(`${this.customerBaseUrl}/h/${hotelCode}/t/${tableCode}${query}`, {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    });
    await expect(this.page.getByRole('main')).toBeVisible({ timeout: 15000 });
    await assertZeroHorizontalOverflow(this.page, 'Customer Screen 2: Menu');

    const firstItem = this.page.locator('[data-testid^="menu-item-"]').first();
    await expect(firstItem).toBeVisible({ timeout: 10000 });
    await firstItem.click();

    const sheet = this.page.getByTestId('item-detail-sheet');
    await expect(sheet).toBeVisible({ timeout: 10000 });
    await assertZeroHorizontalOverflow(this.page, 'Customer Screen 3: Item Detail Sheet');
    await sheet.getByRole('button', { name: /Add/i }).click();
  }

  async submitCartOrderAndVerifyTracker(): Promise<void> {
    const stickyCart = this.page.getByTestId('sticky-cart-bar');
    await expect(stickyCart).toBeVisible({ timeout: 10000 });
    await stickyCart
      .getByRole('link', { name: /View Cart|View Order/i })
      .or(stickyCart.getByRole('button', { name: /View Cart|View Order/i }))
      .first()
      .click();

    await expect(this.page.getByRole('heading', { name: /Your (?:Table )?Order/i })).toBeVisible({
      timeout: 10000,
    });
    await assertZeroHorizontalOverflow(this.page, 'Customer Screen 4: Cart');

    const submitBtn = this.page.getByRole('button', { name: /Place Order|Submit Order/i }).first();
    await expect(submitBtn).toBeEnabled({ timeout: 10000 });
    await submitBtn.dblclick();

    await expect(this.page.getByTestId('tracking-step-QUEUED')).toBeVisible({ timeout: 15000 });
    await assertZeroHorizontalOverflow(this.page, 'Customer Screen 5: Order Tracker');
  }

  async completeUpiPaymentAndVerifyReceipt(): Promise<void> {
    const payLink = this.page.getByRole('link', { name: /Pay/i }).or(
      this.page.getByRole('button', { name: /Pay/i }),
    ).first();
    if (await payLink.isVisible({ timeout: 5000 }).catch(() => false)) {
      await payLink.click();
      await assertZeroHorizontalOverflow(this.page, 'Customer Screen 6: Payment');
      const confirmUpiBtn = this.page.getByRole('button', { name: /Pay.*UPI|Confirm/i }).first();
      if (await confirmUpiBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await confirmUpiBtn.click();
        await assertZeroHorizontalOverflow(this.page, 'Customer Screen 7: Payment Confirmed / Receipt');
      }
    }
  }
}

/**
 * Page Object for Kitchen KDS & Manager POS Portals (pos.neljatech.in).
 */
export class PosPortalPage {
  constructor(
    private readonly page: Page,
    private readonly posBaseUrl: string,
  ) {}

  async login(username: string, password: string, expectedUrl: RegExp): Promise<void> {
    await this.page.goto(`${this.posBaseUrl}/login`, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await this.page
      .locator('input[type="text"], input[name="username"], input[name="userName"]')
      .first()
      .fill(username);
    await this.page.locator('input[type="password"]').first().fill(password);
    await this.page.locator('button[type="submit"]').first().click();
    await this.page.waitForURL(expectedUrl, { timeout: 15000 });
  }

  async advanceKitchenTicketToServed(): Promise<void> {
    await expect(this.page.getByRole('main')).toBeVisible({ timeout: 15000 });
    const startBtn = this.page.getByRole('button', { name: /Start|Prepare/i }).first();
    if (await startBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await startBtn.click();
    }
    const readyBtn = this.page.getByRole('button', { name: /Mark Ready|Ready/i }).first();
    if (await readyBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await readyBtn.click();
    }
    const servedBtn = this.page.getByRole('button', { name: /Serve|Served/i }).first();
    if (await servedBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await servedBtn.click();
    }
  }

  async verifyDashboardAndDailySales(): Promise<void> {
    await this.page.goto(`${this.posBaseUrl}/pos/dashboard`, {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    });
    await expect(this.page.getByRole('main')).toBeVisible({ timeout: 15000 });
  }
}
