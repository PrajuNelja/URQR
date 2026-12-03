// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "../../../../lib/authStore";
import { useCentrifugoStore } from "../../../../lib/centrifugo/centrifugoStore";
import { DASHBOARD_QUERY_KEY } from "../../../../queryClient";
import type { OrderView } from "../../Types/Orders";
import * as networkHooks from "../../Hooks/useNetworkStatus";
import * as billingOrderApi from "../Billing/orderApi";
import * as analyticsApi from "./analyticsSummary";
import * as ordersApi from "./ordersApi";
import Dashboard from "./Dashboard";

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useSearch: () => ({}),
}));

vi.mock("../../../../components/Layout/PosLayoutContext", () => ({
  usePosLayout: () => ({ setSidebarCollapsed: vi.fn() }),
  usePosPageHeader: vi.fn(),
}));

vi.mock("../../Hooks/useCatalogSync", () => ({
  useCatalogSync: () => ({ data: [] }),
}));

const paidOrder: OrderView = {
  id: "ORD-PAID-1",
  orderNumber: "ORD-1001",
  status: "COMPLETED",
  paymentStatus: "PAID",
  paymentMethod: "UPI",
  subtotal: 200,
  discountTotal: 0,
  taxTotal: 10,
  grandTotal: 210,
  createdBy: "MGR01",
  cancelReason: null,
  createdAt: "2026-12-03T08:00:00Z",
  updatedAt: "2026-12-03T08:00:00Z",
  eventId: null,
  items: [],
};

const unpaidOrder: OrderView = {
  ...paidOrder,
  id: "ORD-OPEN-2",
  orderNumber: "ORD-1002",
  status: "OPEN",
  paymentStatus: "UNPAID",
};

function createWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

describe("Stage 2: Dashboard OrderCancelModal + cancelOrder + live status invalidation", () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useAuthStore.setState({
      accessToken: "token-1",
      tenantId: "hotel-1",
      user: { id: "mgr-1", name: "Manager", role: "ROLE_MANAGER" },
    });
    useCentrifugoStore.getState().clearOrders();
    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);
    vi.spyOn(analyticsApi, "getAnalyticsSummary").mockResolvedValue({
      grossSalesRevenue: 210,
      totalOrderCount: 1,
      averageOrderValue: 210,
      totalTaxCollected: 10,
      cgst: 5,
      sgst: 5,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    client.clear();
  });

  it("opens OrderCancelModal from DashboardOrderDrawer, calls cancelOrder with refundConfirmed=true for PAID, and invalidates queries", async () => {
    vi.spyOn(ordersApi, "getOrders").mockResolvedValue({
      content: [paidOrder],
      number: 0,
      size: 10,
      totalElements: 1,
      totalPages: 1,
      first: true,
      last: true,
      empty: false,
    });
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValue(paidOrder);
    const cancelSpy = vi
      .spyOn(billingOrderApi, "cancelOrder")
      .mockResolvedValue({
        ...paidOrder,
        createdBy: "MGR01",
        items: [],
        status: "CANCELLED",
        cancelReason: "Duplicate Order",
        cancelledAt: "2026-12-03T08:05:00Z",
        refundStatus: "REFUNDED",
        refundedAmount: 210,
      });
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");

    render(<Dashboard />, { wrapper: createWrapper(client) });

    const row = await screen.findByText("ORD-1001");
    fireEvent.click(row);

    const cancelTrigger = await screen.findByRole("button", {
      name: "Cancel Order",
    });
    fireEvent.click(cancelTrigger);

    await waitFor(() =>
      expect(screen.getByText("Cancel Order ORD-1001")).toBeTruthy(),
    );

    fireEvent.click(screen.getByRole("button", { name: "Duplicate Order" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Cancel" }));

    await waitFor(() =>
      expect(cancelSpy).toHaveBeenCalledWith(
        "ORD-PAID-1",
        "Duplicate Order",
        true,
      ),
    );

    await waitFor(() =>
      expect(screen.queryByText("Cancel Order ORD-1001")).toBeNull(),
    );

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: [...DASHBOARD_QUERY_KEY, "orders", "hotel-1"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: [...DASHBOARD_QUERY_KEY, "summary", "hotel-1"],
    });
  });

  it("passes refundConfirmed=false when cancelling an UNPAID order", async () => {
    vi.spyOn(ordersApi, "getOrders").mockResolvedValue({
      content: [unpaidOrder],
      number: 0,
      size: 10,
      totalElements: 1,
      totalPages: 1,
      first: true,
      last: true,
      empty: false,
    });
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValue(unpaidOrder);
    const cancelSpy = vi
      .spyOn(billingOrderApi, "cancelOrder")
      .mockResolvedValue({
        ...unpaidOrder,
        createdBy: "MGR01",
        items: [],
        status: "CANCELLED",
        cancelReason: "Guest Left",
        cancelledAt: "2026-12-03T08:06:00Z",
        refundStatus: "NONE",
        refundedAmount: 0,
      });

    render(<Dashboard />, { wrapper: createWrapper(client) });

    fireEvent.click(await screen.findByText("ORD-1002"));
    fireEvent.click(
      await screen.findByRole("button", { name: "Cancel Order" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Guest Left" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Cancel" }));

    await waitFor(() =>
      expect(cancelSpy).toHaveBeenCalledWith("ORD-OPEN-2", "Guest Left", false),
    );
  });

  it("invalidates Dashboard orders, KPI summary, and detail queries on realtime CANCELLED event", async () => {
    vi.spyOn(ordersApi, "getOrders").mockResolvedValue({
      content: [paidOrder],
      number: 0,
      size: 10,
      totalElements: 1,
      totalPages: 1,
      first: true,
      last: true,
      empty: false,
    });
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");

    render(<Dashboard />, { wrapper: createWrapper(client) });

    await screen.findByText("ORD-1001");

    act(() => {
      useCentrifugoStore.getState().handleOrderCreated({
        orderId: "ORD-PAID-1",
        orderNumber: "ORD-1001",
        totalAmount: 210,
        status: "CANCELLED",
      });
    });

    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: [...DASHBOARD_QUERY_KEY, "summary", "hotel-1"],
      }),
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: [...DASHBOARD_QUERY_KEY, "orders", "hotel-1"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: [...DASHBOARD_QUERY_KEY, "order-detail", "hotel-1", "ORD-PAID-1"],
    });
  });
});
