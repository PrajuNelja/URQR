import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import axios from "axios";

import App from "./App";
import "./index.css";
import { queryClient } from "./queryClient";
import { isTauriRuntime } from "./lib/bridge/bridgeClient";
import { initOptionalSentry } from "./lib/sentry";

export const GLOBAL_MAX_QUERY_RETRIES = 2;
export const GLOBAL_RETRY_BASE_DELAY_MS = 1000;
export const GLOBAL_RETRY_MAX_DELAY_MS = 10000;

const NON_RETRYABLE_CLIENT_STATUSES = new Set([401, 403, 404, 409]);

/**
 * Extracts an HTTP status code from AxiosError, Fetch Response, plain error
 * objects (`status` / `statusCode` / `response.status`), or nested `cause`.
 */
export function extractHttpStatus(error: unknown, depth = 0): number | undefined {
  if (!error || typeof error !== "object" || depth > 3) {
    return undefined;
  }

  const record = error as {
    status?: unknown;
    statusCode?: unknown;
    response?: { status?: unknown };
    cause?: unknown;
  };

  if (typeof record.response?.status === "number" && Number.isFinite(record.response.status)) {
    return record.response.status;
  }
  if (typeof record.status === "number" && Number.isFinite(record.status)) {
    return record.status;
  }
  if (typeof record.statusCode === "number" && Number.isFinite(record.statusCode)) {
    return record.statusCode;
  }
  if (record.cause !== undefined) {
    return extractHttpStatus(record.cause, depth + 1);
  }

  return undefined;
}

function isCancelledError(error: unknown): boolean {
  if (axios.isCancel(error)) {
    return true;
  }
  if (error && typeof error === "object") {
    const name = (error as { name?: unknown }).name;
    return name === "AbortError" || name === "CanceledError";
  }
  return false;
}

/**
 * Global TanStack Query retry policy:
 * - Never retry 401, 403, 404, 409, or other non-retryable 4xx client errors.
 * - Never retry cancelled/aborted requests.
 * - Retry HTTP 503, other 5xx/408/429 transient errors, and network failures
 *   up to GLOBAL_MAX_QUERY_RETRIES times.
 */
export function shouldRetryGlobalQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= GLOBAL_MAX_QUERY_RETRIES || isCancelledError(error)) {
    return false;
  }

  const status = extractHttpStatus(error);
  if (status !== undefined) {
    if (NON_RETRYABLE_CLIENT_STATUSES.has(status)) {
      return false;
    }
    if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
      return false;
    }
    return true;
  }

  return true;
}

/**
 * Predictable bounded exponential backoff: 1s -> 2s -> 4s ... capped at 10s.
 */
export function getGlobalRetryDelay(attemptIndex: number): number {
  const safeAttempt = Math.max(
    0,
    Math.floor(Number.isFinite(attemptIndex) ? attemptIndex : 0),
  );
  return Math.min(
    GLOBAL_RETRY_BASE_DELAY_MS * 2 ** safeAttempt,
    GLOBAL_RETRY_MAX_DELAY_MS,
  );
}

/**
 * Applies hardened global retry & retryDelay defaults to the shared QueryClient
 * while preserving existing query defaults and mutation behaviour.
 */
export function configureGlobalQueryClient(client: QueryClient = queryClient): QueryClient {
  const existingDefaults = client.getDefaultOptions();
  client.setDefaultOptions({
    ...existingDefaults,
    queries: {
      ...existingDefaults.queries,
      retry: shouldRetryGlobalQuery,
      retryDelay: getGlobalRetryDelay,
    },
  });
  return client;
}

configureGlobalQueryClient(queryClient);

async function enableMocking() {
  const configuredApiMode = import.meta.env.VITE_API_MODE?.trim().toLowerCase();
  const useMockBackend =
    configuredApiMode === "mock" ||
    (configuredApiMode !== "live" && import.meta.env.VITE_ENABLE_MOCKS === "true");
  const enableMSW =
    import.meta.env.DEV &&
    useMockBackend &&
    !isTauriRuntime();

  if (enableMSW) {
    const { worker } = await import("./mocks/browser");

    await worker.start({
      onUnhandledRequest: "warn",
    });

    console.info("[API MODE] Mock backend enabled");
  } else {
    console.info(
      "[API MODE] Live backend:",
      import.meta.env.VITE_API_BASE_URL || "http://localhost:8080/api/v1",
    );
  }
}

async function bootstrapApplication() {
  initOptionalSentry("manager-pos");
  const { registerSW } = await import("virtual:pwa-register");
  registerSW({ immediate: true });

  const rootElement = document.getElementById("root");

  if (!rootElement) {
    throw new Error("Root element not found. Check index.html.");
  }

  if (isTauriRuntime()) {
    window.addEventListener(
      "contextmenu",
      (event) => {
        event.preventDefault();
      },
      true,
    );
  }

  await enableMocking();
  createRoot(rootElement).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </StrictMode>,
  );
}

if (!import.meta.env.VITEST) {
  void bootstrapApplication();
}
