
import { test, expect } from '@playwright/test';
import { getManagerPassword, getManagerUsername } from './helpers/e2eCredentials';

/**
 * URQR Platform — Phase 1 Standalone Manager POS
 * Screen 1: Manager Login E2E Spec & Route Guards
 *
 * Scope: Zero-Tenant Validation, Happy Path Login,
 * Client Errors, and Route Guards
 */

test.describe('Screen 1: POS Manager Login & Authentication (Zero-Tenant)', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test('Login form renders strictly username and password without tenant slug field', async ({ page }) => {
    await page.goto('/', {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    });

    const usernameInput = page.locator(
      'input[type="text"], input[name="username"], input[name="userName"]'
    );

    await expect(usernameInput.first()).toBeVisible();

    const passwordInput = page.locator('input[type="password"]');
    await expect(passwordInput).toBeVisible();

    const tenantSlugInput = page.locator(
      'input[name="tenantSlug"], input[placeholder*="tenant" i]'
    );

    await expect(tenantSlugInput).toHaveCount(0);
  });

  test('Submitting empty form triggers client validation feedback', async ({ page }) => {
    await page.goto('/', {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    });

    const submitButton = page.locator('button[type="submit"]');
    await submitButton.click();

    const errorNotification = page.locator(
      '.notification-error, [role="alert"], [role="status"]'
    );

    await expect(errorNotification.first()).toBeVisible();
  });

  test('Submitting short password displays client-side validation error', async ({ page }) => {
    await page.goto('/', {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    });

    const usernameInput = page.locator(
      'input[type="text"], input[name="username"], input[name="userName"]'
    ).first();

    const passwordInput = page.locator('input[type="password"]');
    const submitButton = page.locator('button[type="submit"]');

    await usernameInput.fill('admin');
    await passwordInput.fill('123');
    await submitButton.click();

    const alert = page.locator(
      '[role="alert"], .feedback-error, .notification-error'
    );

    await expect(alert.first()).toBeVisible();
  });

  

  test('Happy path login transitions to /pos/billing', async ({ page }) => {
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

    await page.waitForURL('**/pos/billing', {
      timeout: 10000,
    });

    expect(page.url()).toContain('/pos/billing');
  });
});
