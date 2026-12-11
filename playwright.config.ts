
import { defineConfig, devices } from '@playwright/test';

/**
 * URQR Platform — Phase 1 Standalone Manager POS
 * Bharath | QA Automation & Hardware Lead
 * Playwright E2E & Cross-Browser Configuration
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [
    ['html', { open: 'never' }],
    ['json', { outputFile: 'qa/evidence/playwright-results.json' }],
    ['list']
  ],

  use: {
    baseURL: process.env.FRONTEND_BASE_URL || 'http://localhost:5173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
  },

  projects: [
    // Standard Desktop Cross-Browser Profiles
    {
      name: 'chromium',
      testIgnore: /phase3-customer-mobile\.spec\.ts|waiter-floor\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      testIgnore: /phase3-customer-mobile\.spec\.ts|waiter-floor\.spec\.ts/,
      fullyParallel: false,
      workers: 1,
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      testIgnore: /phase3-customer-mobile\.spec\.ts|waiter-floor\.spec\.ts/,
      use: { ...devices['Desktop Safari'] },
    },

    // POS Counter Terminal — Touch Display (1366x768 standard cashier counter)
    {
      name: 'POS-Counter-1366x768',
      testIgnore: /phase3-customer-mobile\.spec\.ts|waiter-floor\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1366, height: 768 },
        isMobile: false,
        hasTouch: true,
      },
    },

    // POS Standard Display — Touch Display (1600x900 widescreen terminal)
    {
      name: 'POS-Standard-1600x900',
      testIgnore: /phase3-customer-mobile\.spec\.ts|waiter-floor\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1600, height: 900 },
        isMobile: false,
        hasTouch: true,
      },
    },

    // POS Full Desktop Display — Touch Display (1920x1080 high-res counter display)
    {
      name: 'POS-Desktop-1920x1080',
      testIgnore: /phase3-customer-mobile\.spec\.ts|waiter-floor\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1920, height: 1080 },
        isMobile: false,
        hasTouch: true,
      },
    },

    // Phase 3 Customer Mobile QR Ordering — 360x800 Touch Viewport (:4174)
    {
      name: 'Customer-Mobile-360x800',
      testMatch: /phase3-customer-mobile\.spec\.ts/,
      testIgnore: /waiter-floor\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: process.env.PHASE3_FRONTEND_BASE_URL || 'http://localhost:4174',
        viewport: { width: 360, height: 800 },
        isMobile: true,
        hasTouch: true,
      },
    },

    // Waiter Mobile Floor Ordering — 360x800 Touch Viewport
    {
      name: 'Waiter-Mobile-360x800',
      testMatch: /waiter-floor\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: process.env.E2E_POS_BASE_URL || 'https://pos.neljatech.in',
        viewport: { width: 360, height: 800 },
        isMobile: true,
        hasTouch: true,
      },
    },

    // Waiter Tablet Floor Ordering — 820x1180 Touch Viewport
    {
      name: 'Waiter-Tablet-820x1180',
      testMatch: /waiter-floor\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: process.env.E2E_POS_BASE_URL || 'https://pos.neljatech.in',
        viewport: { width: 820, height: 1180 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
