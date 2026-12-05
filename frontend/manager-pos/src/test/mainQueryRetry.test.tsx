// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("virtual:pwa-register", () => ({
  registerSW: vi.fn(),
}));

import {
  GLOBAL_MAX_QUERY_RETRIES,
  GLOBAL_RETRY_BASE_DELAY_MS,
  GLOBAL_RETRY_MAX_DELAY_MS,
  configureGlobalQueryClient,
  extractHttpStatus,
  getGlobalRetryDelay,
  shouldRetryGlobalQuery,
} from "../main";
import { queryClient as singletonQueryClient } from "../queryClient";

function makeAxiosError(status?: number): AxiosError {
  if (status === undefined) {
    return new AxiosError("Network Error", "ERR_NETWORK");
  }
  return new AxiosError(
    `Request failed with status code ${status}`,
    "ERR_BAD_RESPONSE",
    undefined,
    undefined,
    {
      status,
      statusText: String(status),
      headers: new AxiosHeaders(),
      config: { headers: new AxiosHeaders() },
      data: {},
    },
  );
}

function createWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

function ProbeQuery({
  queryKey,
  fetcher,
}: {
  queryKey: readonly unknown[];
  fetcher: () => Promise<string>;
}) {
  const { data, isError, isSuccess } = useQuery({
    queryKey,
    queryFn: fetcher,
  });

  if (isSuccess) return <div data-testid="result">{data}</div>;
  if (isError) return <div data-testid="error">failed</div>;
  return <div data-testid="loading">loading</div>;
}

describe("main.tsx global TanStack Query retry & backoff", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("reuses the singleton QueryClient and preserves existing defaults", () => {
    const defaults = singletonQueryClient.getDefaultOptions();
    expect(defaults.queries?.staleTime).toBe(60 * 1000);
    expect(defaults.queries?.gcTime).toBe(5 * 60 * 1000);
    expect(defaults.queries?.refetchOnWindowFocus).toBe(false);
    expect(defaults.queries?.retry).toBe(shouldRetryGlobalQuery);
    expect(defaults.queries?.retryDelay).toBe(getGlobalRetryDelay);
  });

  it("extracts HTTP status from AxiosError, Response-like objects, statusCode, and nested cause", () => {
    expect(extractHttpStatus(makeAxiosError(401))).toBe(401);
    expect(extractHttpStatus({ status: 403 })).toBe(403);
    expect(extractHttpStatus({ statusCode: 404 })).toBe(404);
    expect(extractHttpStatus(new Error("Wrapped", { cause: { status: 409 } }))).toBe(409);
    expect(extractHttpStatus(new TypeError("Failed to fetch"))).toBeUndefined();
    expect(extractHttpStatus(null)).toBeUndefined();
  });

  it.each([401, 403, 404, 409])(
    "never retries HTTP %i responses (AxiosError and non-Axios errors)",
    async (status) => {
      expect(shouldRetryGlobalQuery(0, makeAxiosError(status))).toBe(false);
      expect(shouldRetryGlobalQuery(0, { status })).toBe(false);

      const client = configureGlobalQueryClient(new QueryClient());
      const fetcher = vi.fn().mockRejectedValue({ status });

      render(
        <ProbeQuery queryKey={["probe", status]} fetcher={fetcher} />,
        { wrapper: createWrapper(client) },
      );

      await waitFor(() => expect(screen.getByTestId("error")).toBeTruthy());
      expect(fetcher).toHaveBeenCalledTimes(1);
      client.clear();
    },
  );

  it("retries HTTP 503 up to GLOBAL_MAX_QUERY_RETRIES times and then stops", async () => {
    expect(shouldRetryGlobalQuery(0, makeAxiosError(503))).toBe(true);
    expect(shouldRetryGlobalQuery(1, makeAxiosError(503))).toBe(true);
    expect(shouldRetryGlobalQuery(GLOBAL_MAX_QUERY_RETRIES, makeAxiosError(503))).toBe(false);

    const client = configureGlobalQueryClient(new QueryClient());
    // Override retryDelay to 1ms on this test client to keep test execution fast while verifying bounded retry count
    client.setDefaultOptions({
      ...client.getDefaultOptions(),
      queries: {
        ...client.getDefaultOptions().queries,
        retryDelay: 1,
      },
    });

    const fetcher = vi.fn().mockRejectedValue(makeAxiosError(503));

    render(
      <ProbeQuery queryKey={["probe", 503]} fetcher={fetcher} />,
      { wrapper: createWrapper(client) },
    );

    await waitFor(() => expect(screen.getByTestId("error")).toBeTruthy());
    expect(fetcher).toHaveBeenCalledTimes(1 + GLOBAL_MAX_QUERY_RETRIES);
    client.clear();
  });

  it("retries network failures (no HTTP status) up to GLOBAL_MAX_QUERY_RETRIES times", async () => {
    expect(shouldRetryGlobalQuery(0, makeAxiosError(undefined))).toBe(true);
    expect(shouldRetryGlobalQuery(1, new TypeError("Failed to fetch"))).toBe(true);
    expect(shouldRetryGlobalQuery(GLOBAL_MAX_QUERY_RETRIES, new TypeError("Failed to fetch"))).toBe(false);

    const client = configureGlobalQueryClient(new QueryClient());
    client.setDefaultOptions({
      ...client.getDefaultOptions(),
      queries: {
        ...client.getDefaultOptions().queries,
        retryDelay: 1,
      },
    });

    const fetcher = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));

    render(
      <ProbeQuery queryKey={["probe", "network"]} fetcher={fetcher} />,
      { wrapper: createWrapper(client) },
    );

    await waitFor(() => expect(screen.getByTestId("error")).toBeTruthy());
    expect(fetcher).toHaveBeenCalledTimes(1 + GLOBAL_MAX_QUERY_RETRIES);
    client.clear();
  });

  it("does not retry unnecessarily on a successful response", async () => {
    const client = configureGlobalQueryClient(new QueryClient());
    const fetcher = vi.fn().mockResolvedValue("ok");

    render(
      <ProbeQuery queryKey={["probe", "success"]} fetcher={fetcher} />,
      { wrapper: createWrapper(client) },
    );

    await waitFor(() => expect(screen.getByTestId("result").textContent).toBe("ok"));
    expect(fetcher).toHaveBeenCalledTimes(1);
    client.clear();
  });

  it("computes predictable bounded exponential backoff delays", () => {
    expect(getGlobalRetryDelay(0)).toBe(GLOBAL_RETRY_BASE_DELAY_MS);
    expect(getGlobalRetryDelay(1)).toBe(2000);
    expect(getGlobalRetryDelay(2)).toBe(4000);
    expect(getGlobalRetryDelay(3)).toBe(8000);
    expect(getGlobalRetryDelay(4)).toBe(GLOBAL_RETRY_MAX_DELAY_MS);
    expect(getGlobalRetryDelay(50)).toBe(GLOBAL_RETRY_MAX_DELAY_MS);
    expect(getGlobalRetryDelay(-1)).toBe(GLOBAL_RETRY_BASE_DELAY_MS);
    expect(getGlobalRetryDelay(Number.NaN)).toBe(GLOBAL_RETRY_BASE_DELAY_MS);
  });
});
