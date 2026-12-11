/**
 * Standardized E2E credential helpers for Playwright specs.
 * Reads credentials from environment variables without hardcoded production-like secrets.
 */
export function getManagerUsername(): string {
  return process.env.E2E_POS_USERNAME || process.env.E2E_MANAGER_USERNAME || 'pos_manager_1';
}

export function getManagerPassword(): string {
  return (
    process.env.E2E_POS_PASSWORD ||
    process.env.E2E_MANAGER_PASSWORD ||
    process.env.TEST_PASSWORD ||
    (process.env.E2E_MOCK_API === 'true' ? 'mock-e2e-password' : '')
  );
}

export function getCookUsername(): string {
  return process.env.E2E_COOK_USERNAME || 'qa_cook_day13@urqr.test';
}

export function getCookPassword(): string {
  return (
    process.env.E2E_COOK_PASSWORD ||
    (process.env.E2E_MOCK_API === 'true' ? 'mock-e2e-password' : '')
  );
}

export function getWaiterUsername(): string {
  return process.env.E2E_WAITER_USERNAME || 'waiter_1';
}

export function getWaiterPassword(): string {
  return (
    process.env.E2E_WAITER_PASSWORD ||
    (process.env.E2E_MOCK_API === 'true' ? 'mock-e2e-password' : '')
  );
}
