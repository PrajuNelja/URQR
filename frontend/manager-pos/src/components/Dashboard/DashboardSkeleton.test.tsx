// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "../../lib/authStore";
import * as ordersApi from "../../pages/Table_Management/Components/Dashboard/ordersApi";
import type { AnalyticsSummary } from "../../pages/Table_Management/Types/AnalyticsSummary";
import { DashboardKpiGrid } from "./DashboardKpiGrid";
import { DashboardOrdersTable } from "./DashboardOrdersTable";
import { DashboardRouteFallback } from "./DashboardSkeleton";

const sampleSummary: AnalyticsSummary = {
  grossSalesRevenue: 12500,
  totalOrderCount: 42,
  averageOrderValue: 297.62,
  totalTaxCollected: 625,
  cgst: 312.5,
  sgst: 312.5,
};

describe("Dashboard CLS-safe skeletons & Suspense fallback", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders accessible DashboardKpiGrid skeleton while loading with consistent card dimensions", () => {
    render(
      <DashboardKpiGrid isLoading={true} onRetry={vi.fn()} />,
    );

    const statusRegion = screen.getByRole("status", {
      name: "Loading dashboard metrics",
    });
    expect(statusRegion.getAttribute("aria-busy")).toBe("true");

    const skeletonCards = screen.getAllByTestId("kpi-skeleton-card");
    expect(skeletonCards).toHaveLength(4);
    for (const card of skeletonCards) {
      expect(card.className).toContain("min-h-[148px]");
      expect(card.className).toContain("h-full");
      expect(card.className).toContain("p-6");
      expect(card.className).toContain("flex-col");
      expect(card.className).toContain("justify-between");
    }
  });

  it("preserves DashboardKpiGrid loaded and error states after skeleton", () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <DashboardKpiGrid isLoading={true} onRetry={onRetry} />,
    );
    expect(screen.getAllByTestId("kpi-skeleton-card")).toHaveLength(4);

    // Error state when summary is missing and not loading
    rerender(
      <DashboardKpiGrid
        isLoading={false}
        error="Sales summary is unavailable."
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText("Sales summary is unavailable.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();

    // Loaded state
    rerender(
      <DashboardKpiGrid
        isLoading={false}
        summary={sampleSummary}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText("Gross Revenue")).toBeTruthy();
    expect(screen.getByText("Total Orders")).toBeTruthy();
    expect(screen.getByText("Average Order Value")).toBeTruthy();
    expect(screen.getByText("Tax Collected (GST 5%)")).toBeTruthy();
  });

  it("renders accessible DashboardRouteFallback for lazy-loaded Dashboard route", () => {
    render(<DashboardRouteFallback />);

    const routeFallback = screen.getByRole("status", {
      name: "Loading dashboard",
    });
    expect(routeFallback.getAttribute("aria-busy")).toBe("true");
    expect(screen.getAllByTestId("kpi-skeleton-card")).toHaveLength(4);
    expect(screen.getAllByTestId("orders-table-skeleton-row")).toHaveLength(5);
  });

  it("renders DashboardOrdersTable skeleton rows while pending and transitions to empty state", async () => {
    useAuthStore.setState({
      accessToken: "token-1",
      tenantId: "hotel-1",
      user: { id: "mgr-1", name: "Manager", role: "ROLE_MANAGER" },
    });

    let resolveOrders!: (value: Awaited<ReturnType<typeof ordersApi.getOrders>>) => void;
    vi.spyOn(ordersApi, "getOrders").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveOrders = resolve;
        }),
    );

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={client}>
        <DashboardOrdersTable />
      </QueryClientProvider>,
    );

    expect(screen.getAllByTestId("orders-table-skeleton-row")).toHaveLength(10);

    resolveOrders({
      content: [],
      number: 0,
      size: 10,
      totalElements: 0,
      totalPages: 1,
      first: true,
      last: true,
      empty: true,
    });

    await waitFor(() =>
      expect(screen.getByText("No orders found.")).toBeTruthy(),
    );
    expect(screen.queryAllByTestId("orders-table-skeleton-row")).toHaveLength(0);
    client.clear();
  });
});
