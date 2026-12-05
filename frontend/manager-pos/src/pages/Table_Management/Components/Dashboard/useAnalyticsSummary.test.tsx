// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "../../../../lib/authStore";
import { useCentrifugoStore } from "../../../../lib/centrifugo/centrifugoStore";
import * as analyticsApi from "./analyticsSummary";
import {
  ANALYTICS_REFETCH_INTERVAL_MS,
  ANALYTICS_STALE_TIME_MS,
  getAnalyticsErrorMessage,
  getAnalyticsSummaryQueryKey,
  shouldRetryAnalyticsQuery,
  useAnalyticsSummary,
} from "./useAnalyticsSummary";

function createTestWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

function makeAxiosError(status: number): AxiosError {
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

describe("useAnalyticsSummary", () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
      },
    });
    useAuthStore.setState({
      accessToken: "token-hotel-a",
      tenantId: "hotel-a",
      user: { id: "mgr-1", name: "Manager", role: "ROLE_MANAGER" },
    });
    useCentrifugoStore.getState().clearOrders();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    client.clear();
  });

  it("includes tenantId and date range in queryKey and triggers a new query when date range changes", async () => {
    const spy = vi
      .spyOn(analyticsApi, "getAnalyticsSummary")
      .mockImplementation(async (_from, to) => ({
        grossSalesRevenue: to === "2026-11-26" ? 12500 : 9000,
        totalOrderCount: to === "2026-11-26" ? 42 : 30,
        averageOrderValue: 300,
        totalTaxCollected: 0,
        cgst: 0,
        sgst: 0,
        businessDate: to,
      }));

    expect(getAnalyticsSummaryQueryKey("hotel-a", "2026-11-20", "2026-11-26")).toEqual([
      "pos",
      "dashboard",
      "summary",
      "hotel-a",
      "2026-11-20",
      "2026-11-26",
    ]);

    const { result, rerender } = renderHook(
      ({ from, to }) => useAnalyticsSummary(from, to),
      {
        initialProps: { from: "2026-11-20", to: "2026-11-26" },
        wrapper: createTestWrapper(client),
      },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.grossSalesRevenue).toBe(12500);

    rerender({ from: "2026-11-21", to: "2026-11-27" });

    await waitFor(() =>
      expect(result.current.data?.grossSalesRevenue).toBe(9000),
    );
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("isolates cached data across different hotel/tenant contexts", async () => {
    const spy = vi
      .spyOn(analyticsApi, "getAnalyticsSummary")
      .mockImplementation(async () => {
        const tenant = useAuthStore.getState().tenantId;
        return {
          grossSalesRevenue: tenant === "hotel-a" ? 50000 : 12000,
          totalOrderCount: tenant === "hotel-a" ? 100 : 20,
          averageOrderValue: tenant === "hotel-a" ? 500 : 600,
          totalTaxCollected: 0,
          cgst: 0,
          sgst: 0,
        };
      });

    const { result } = renderHook(
      () => useAnalyticsSummary("2026-11-26", "2026-11-26"),
      { wrapper: createTestWrapper(client) },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.grossSalesRevenue).toBe(50000);

    act(() => {
      useAuthStore.setState({ tenantId: "hotel-b" });
    });

    await waitFor(() =>
      expect(result.current.data?.grossSalesRevenue).toBe(12000),
    );
    expect(
      client.getQueryData<{ grossSalesRevenue: number }>(
        getAnalyticsSummaryQueryKey("hotel-a", "2026-11-26", "2026-11-26"),
      )?.grossSalesRevenue,
    ).toBe(50000);
    expect(
      client.getQueryData<{ grossSalesRevenue: number }>(
        getAnalyticsSummaryQueryKey("hotel-b", "2026-11-26", "2026-11-26"),
      )?.grossSalesRevenue,
    ).toBe(12000);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("configures staleTime, refetchInterval, and invalidates on Centrifugo order events", async () => {
    let callCount = 0;
    vi.spyOn(analyticsApi, "getAnalyticsSummary").mockImplementation(async () => {
      callCount += 1;
      return {
        grossSalesRevenue: callCount * 1000,
        totalOrderCount: callCount,
        averageOrderValue: 1000,
        totalTaxCollected: 0,
        cgst: 0,
        sgst: 0,
      };
    });

    const { result } = renderHook(
      () => useAnalyticsSummary("2026-11-26", "2026-11-26"),
      { wrapper: createTestWrapper(client) },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.grossSalesRevenue).toBe(1000);

    expect(ANALYTICS_STALE_TIME_MS).toBe(30000);
    expect(ANALYTICS_REFETCH_INTERVAL_MS).toBe(30000);

    // Simulate incoming Centrifugo order publication via shared store
    act(() => {
      useCentrifugoStore.getState().handleOrderCreated({
        orderId: "ord-999",
        totalAmount: 450,
      });
    });

    await waitFor(() =>
      expect(result.current.data?.grossSalesRevenue).toBe(2000),
    );
  });

  it("handles 401 Unauthorized without retrying and retries 500 Internal Server Error up to 2 times", () => {
    const err401 = makeAxiosError(401);
    const err500 = makeAxiosError(500);

    expect(shouldRetryAnalyticsQuery(0, err401)).toBe(false);
    expect(getAnalyticsErrorMessage(err401)).toBe(
      "Session expired or unauthorized. Please sign in again.",
    );

    expect(shouldRetryAnalyticsQuery(0, err500)).toBe(true);
    expect(shouldRetryAnalyticsQuery(1, err500)).toBe(true);
    expect(shouldRetryAnalyticsQuery(2, err500)).toBe(false);
    expect(getAnalyticsErrorMessage(err500)).toBe(
      "Unable to load daily sales due to a server error. Please retry.",
    );
  });
});
