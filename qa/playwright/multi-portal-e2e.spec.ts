import { expect, test } from '@playwright/test';
import {
  AdminPortalPage,
  assertNoGuardViolations,
  assertZeroHorizontalOverflow,
  attachContextGuards,
  CustomerPortalPage,
  PosPortalPage,
} from './pages/PortalPages';

/**
 * URQR Multi-Portal E2E & Wi-Fi Offline/Reconnect Resilience Suite (M2)
 * Manjunatha S (@Manjunatha-S) | QA Automation Lead
 *
 * Targets:
 * - Admin (admin.neljatech.in / Platform API) -> Customer (order.neljatech.in, 360x800)
 *   -> Kitchen Cooks 1 & 2 -> Manager POS (pos.neljatech.in)
 * - Wi-Fi offline/reconnect resilience on manager-pos & customer-web (Idempotency-Key + Centrifugo resync)
 * - Zero pageerror, zero HTTP 5xx, zero unexpected HTTP 409, zero horizontal overflow at 360x800
 */

const ADMIN_BASE_URL = process.env.ADMIN_BASE_URL || 'skip-ui';
const CUSTOMER_BASE_URL = process.env.CUSTOMER_BASE_URL || process.env.PHASE3_FRONTEND_BASE_URL || 'http://localhost:4174';
const POS_BASE_URL = process.env.POS_BASE_URL || process.env.FRONTEND_BASE_URL || 'http://localhost:4173';
const BACKEND_BASE_URL = process.env.BACKEND_BASE_URL || 'http://127.0.0.1:8080';

const ADMIN_USERNAME = process.env.PLATFORM_ADMIN_USERNAME || 'platform-admin';
const ADMIN_PASSWORD = process.env.PLATFORM_ADMIN_PASSWORD || '';
const MANAGER_USERNAME = process.env.E2E_POS_USERNAME || process.env.E2E_MANAGER_USERNAME || 'pos_manager_1';
const MANAGER_PASSWORD = process.env.E2E_POS_PASSWORD || process.env.E2E_MANAGER_PASSWORD || '';
const COOK_1_USERNAME = process.env.E2E_COOK_USERNAME || 'qa_cook_day13@urqr.test';
const COOK_1_PASSWORD = process.env.E2E_COOK_PASSWORD || '';
const COOK_2_USERNAME = process.env.E2E_COOK2_USERNAME || COOK_1_USERNAME;
const COOK_2_PASSWORD = process.env.E2E_COOK2_PASSWORD || COOK_1_PASSWORD;
const HOTEL_CODE = process.env.PHASE3_HOTEL_CODE || 'a0000000-0000-0000-0000-000000000001';
const TABLE_CODE = process.env.PHASE3_TABLE_CODE || 'T01';
const PROVISION_NEW_HOTEL = process.env.E2E_PROVISION_NEW_HOTEL === 'true';

test.describe('M2: Multi-Portal End-to-End & Offline Resilience', () => {
  test('Full multi-portal loop: Admin/Seed -> Customer 360x800 UPI -> Cook 1 & 2 Serve -> Manager Receipt & Daily Sales', async ({
    browser,
  }) => {
    const adminContext = await browser.newContext();
    const customerContext = await browser.newContext({
      viewport: { width: 360, height: 800 },
      isMobile: true,
      hasTouch: true,
    });
    const cook1Context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const cook2Context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const managerContext = await browser.newContext({ viewport: { width: 1920, height: 1080 } });

    const adminPage = await adminContext.newPage();
    const customerPage = await customerContext.newPage();
    const cook1Page = await cook1Context.newPage();
    const cook2Page = await cook2Context.newPage();
    const managerPage = await managerContext.newPage();

    const guards = [
      { label: 'Admin', guard: attachContextGuards(adminPage) },
      { label: 'Customer', guard: attachContextGuards(customerPage) },
      { label: 'Cook1', guard: attachContextGuards(cook1Page) },
      { label: 'Cook2', guard: attachContextGuards(cook2Page) },
      { label: 'Manager', guard: attachContextGuards(managerPage) },
    ];

    try {
      let activeHotelCode = HOTEL_CODE;
      let activeTableCode = TABLE_CODE;
      let activeMgrUser = MANAGER_USERNAME;
      let activeMgrPass = MANAGER_PASSWORD;
      let activeCook1User = COOK_1_USERNAME;
      let activeCook1Pass = COOK_1_PASSWORD;
      let activeCook2User = COOK_2_USERNAME;
      let activeCook2Pass = COOK_2_PASSWORD;

      if (PROVISION_NEW_HOTEL) {
        const ts = Date.now();
        const adminPortal = new AdminPortalPage(adminPage, ADMIN_BASE_URL, BACKEND_BASE_URL);
        const adminToken = await adminPortal.loginAdminViaUiOrApi(ADMIN_USERNAME, ADMIN_PASSWORD);
        activeHotelCode = `E2E${ts}`;
        activeMgrUser = `mgr_${ts}`;
        activeMgrPass = MANAGER_PASSWORD;
        activeCook1User = `cook1_${ts}`;
        activeCook1Pass = COOK_1_PASSWORD;
        activeCook2User = `cook2_${ts}`;
        activeCook2Pass = COOK_2_PASSWORD;

        const { hotelId } = await adminPortal.provisionHotelAndStaff(
          adminToken,
          activeHotelCode,
          `URQR E2E Hotel ${ts}`,
          { username: activeMgrUser, password: activeMgrPass },
          [
            { username: activeCook1User, password: activeCook1Pass },
            { username: activeCook2User, password: activeCook2Pass },
          ],
        );
        activeHotelCode = hotelId;
        activeTableCode = 'T01';
      }

      // 1. Customer (360x800): Welcome -> Menu -> Item Sheet -> Cart -> Order Tracker -> UPI Payment
      const customerPortal = new CustomerPortalPage(customerPage, CUSTOMER_BASE_URL);
      await customerPortal.openWelcomeAndVerifyOverflow(activeHotelCode, activeTableCode);
      await customerPortal.openMenuAndAddFirstItem(activeHotelCode, activeTableCode);
      await customerPortal.submitCartOrderAndVerifyTracker();
      await customerPortal.completeUpiPaymentAndVerifyReceipt();

      // 2. Cook 1 & Cook 2 serve station tickets
      const cook1Portal = new PosPortalPage(cook1Page, POS_BASE_URL);
      await cook1Portal.login(activeCook1User, activeCook1Pass, /\/kitchen/);
      await cook1Portal.advanceKitchenTicketToServed();

      const cook2Portal = new PosPortalPage(cook2Page, POS_BASE_URL);
      await cook2Portal.login(activeCook2User, activeCook2Pass, /\/kitchen/);
      await cook2Portal.advanceKitchenTicketToServed();

      // 3. Manager verifies Dashboard & Daily Sales
      const managerPortal = new PosPortalPage(managerPage, POS_BASE_URL);
      await managerPortal.login(activeMgrUser, activeMgrPass, /\/pos\/billing/);
      await managerPortal.verifyDashboardAndDailySales();

      for (const { label, guard } of guards) {
        assertNoGuardViolations(guard, label);
      }
    } finally {
      await Promise.allSettled([
        adminContext.close(),
        customerContext.close(),
        cook1Context.close(),
        cook2Context.close(),
        managerContext.close(),
      ]);
    }
  });

  test('Wi-Fi offline/reconnect resilience on manager-pos & customer-web (zero duplicate orders, Centrifugo resync)', async ({
    browser,
  }) => {
    const posContext = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const custContext = await browser.newContext({
      viewport: { width: 360, height: 800 },
      isMobile: true,
      hasTouch: true,
    });
    const posPage = await posContext.newPage();
    const custPage = await custContext.newPage();
    const posGuard = attachContextGuards(posPage);
    const custGuard = attachContextGuards(custPage);

    let customerOrderPosts = 0;
    custPage.on('request', (req) => {
      if (req.method() === 'POST' && req.url().includes('/api/v1/public/') && req.url().includes('/orders')) {
        customerOrderPosts += 1;
      }
    });

    try {
      // 1. Manager POS offline -> reconnect resilience
      const posPortal = new PosPortalPage(posPage, POS_BASE_URL);
      await posPortal.login(MANAGER_USERNAME, MANAGER_PASSWORD, /\/pos\/billing/);
      await expect(posPage.getByRole('button', { name: /Proceed to Pay/i })).toBeVisible({ timeout: 15000 });

      await posContext.setOffline(true);
      await expect(posPage.getByTestId('network-banner')).toContainText(/offline/i, { timeout: 5000 });
      await posContext.setOffline(false);
      await expect(posPage.getByRole('button', { name: /Proceed to Pay/i })).toBeVisible({ timeout: 15000 });

      // 2. Customer Web (360x800) offline -> reconnect + double-tap idempotency
      const customerPortal = new CustomerPortalPage(custPage, CUSTOMER_BASE_URL);
      await customerPortal.openMenuAndAddFirstItem(HOTEL_CODE, TABLE_CODE);

      await custContext.setOffline(true);
      await expect(
        custPage.getByRole('status').or(custPage.getByRole('alert')).filter({ hasText: /offline/i }).first(),
      ).toBeVisible({ timeout: 10000 });
      await custContext.setOffline(false);

      await customerPortal.submitCartOrderAndVerifyTracker();
      expect(customerOrderPosts, 'Double-tap submit must issue exactly 1 POST /orders').toBe(1);
      await assertZeroHorizontalOverflow(custPage, 'Customer Reconnect Tracker');

      assertNoGuardViolations(posGuard, 'POS Resilience');
      assertNoGuardViolations(custGuard, 'Customer Resilience');
    } finally {
      await Promise.allSettled([posContext.close(), custContext.close()]);
    }
  });
});
