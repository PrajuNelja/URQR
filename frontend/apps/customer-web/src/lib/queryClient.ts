import { QueryClient } from "@tanstack/react-query";
import axios from "axios";

export const CUSTOMER_MAX_QUERY_RETRIES = 2;
export const CUSTOMER_RETRY_BASE_DELAY_MS = 1000;
export const CUSTOMER_RETRY_MAX_DELAY_MS = 8000;

const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 409, 422]);

export const customerQueryKeys = {
  menu: (hotelCode: string, tableCode: string, qrToken?: string | null) =>
    ["customer", "menu", hotelCode, tableCode, qrToken?.trim() ?? ""] as const,
  order: (orderId: string, trackingToken: string) =>
    ["customer", "order", orderId, trackingToken] as const,
  splitAccess: (chairCode: string, qrToken?: string | null) =>
    ["customer", "split-access", chairCode.toUpperCase(), qrToken?.trim() ?? ""] as const,
  splitBill: (chairCode?: string | null, orderId?: string | null, splitJoinToken?: string | null) =>
    ["customer", "split-bill", chairCode?.toUpperCase() ?? "", orderId ?? "", splitJoinToken ?? ""] as const,
};

function extractStatusCode(error: unknown): number | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const record = error as {
    status?: unknown;
    response?: { status?: unknown };
  };
  if (typeof record.status === "number" && Number.isFinite(record.status)) {
    return record.status;
  }
  if (
    typeof record.response?.status === "number" &&
    Number.isFinite(record.response.status)
  ) {
    return record.response.status;
  }
  return undefined;
}

function isCancelled(error: unknown): boolean {
  if (axios.isCancel(error)) {
    return true;
  }
  if (error && typeof error === "object") {
    const name = (error as { name?: unknown }).name;
    return name === "AbortError" || name === "CanceledError";
  }
  return false;
}

export function shouldRetryCustomerQuery(
  failureCount: number,
  error: unknown,
): boolean {
  if (failureCount >= CUSTOMER_MAX_QUERY_RETRIES || isCancelled(error)) {
    return false;
  }

  const status = extractStatusCode(error);
  if (status === 429) {
    return failureCount < 1;
  }
  if (status !== undefined) {
    if (NON_RETRYABLE_STATUSES.has(status)) {
      return false;
    }
    if (status >= 400 && status < 500 && status !== 408) {
      return false;
    }
  }

  return true;
}

export function getCustomerRetryDelay(attemptIndex: number): number {
  const safeAttempt = Math.max(
    0,
    Math.floor(Number.isFinite(attemptIndex) ? attemptIndex : 0),
  );
  return Math.min(
    CUSTOMER_RETRY_BASE_DELAY_MS * 2 ** safeAttempt,
    CUSTOMER_RETRY_MAX_DELAY_MS,
  );
}

export function createCustomerQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetryCustomerQuery,
        retryDelay: getCustomerRetryDelay,
        staleTime: 60 * 1000,
        gcTime: 10 * 60 * 1000,
        refetchOnWindowFocus: false,
      },
    },
  });
}

export const customerQueryClient = createCustomerQueryClient();
