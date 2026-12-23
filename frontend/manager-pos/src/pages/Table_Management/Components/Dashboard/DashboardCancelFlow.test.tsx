// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "../../../../lib/authStore";
import { centrifugoClient } from "../../../../lib/centrifugo/centrifugoClient";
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
      expect(screen.getByText("Cancel Order #ORD-1001")).toBeTruthy(),
    );

    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Cancel" }));

    await waitFor(() =>
      expect(cancelSpy).toHaveBeenCalledWith(
        "ORD-PAID-1",
        "Duplicate",
        true,
      ),
    );

    await waitFor(() =>
      expect(screen.queryByText("Cancel Order #ORD-1001")).toBeNull(),
    );

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: [...DASHBOARD_QUERY_KEY, "orders", "hotel-1"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: [...DASHBOARD_QUERY_KEY, "summary", "hotel-1"],
    });
  }, 15000);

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

  it("passes noRefund=true when cancelling a PAID order with No Refund", async () => {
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
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");
    const cancelSpy = vi
      .spyOn(billingOrderApi, "cancelOrder")
      .mockResolvedValue({
        ...paidOrder,
        createdBy: "MGR01",
        items: [],
        status: "CANCELLED",
        cancelReason: "Guest Left",
        cancelledAt: "2026-12-03T08:06:00Z",
        refundStatus: "NONE",
        refundedAmount: 0,
      });

    render(<Dashboard />, { wrapper: createWrapper(client) });

    fireEvent.click(await screen.findByText("ORD-1001"));
    fireEvent.click(
      await screen.findByRole("button", { name: "Cancel Order" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Guest Left" }));
    fireEvent.click(screen.getByRole("button", { name: /No Refund/i }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Cancel" }));

    await waitFor(() =>
      expect(cancelSpy).toHaveBeenCalledWith(
        "ORD-PAID-1",
        "Guest Left",
        false,
        true,
      ),
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: [...DASHBOARD_QUERY_KEY, "orders", "hotel-1"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: [...DASHBOARD_QUERY_KEY, "summary", "hotel-1"],
    });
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

  it("Stage 3: updates table to strikethrough CANCELLED and subtracts KPI revenue after local cancel", async () => {
    const cancelledPaidOrder: OrderView = {
      ...paidOrder,
      status: "CANCELLED",
      cancelReason: "Duplicate Order",
      cancelledAt: "2026-12-03T08:05:00Z",
    };

    const getOrdersSpy = vi
      .spyOn(ordersApi, "getOrders")
      .mockResolvedValueOnce({
        content: [paidOrder],
        number: 0,
        size: 10,
        totalElements: 1,
        totalPages: 1,
        first: true,
        last: true,
        empty: false,
      })
      .mockResolvedValue({
        content: [cancelledPaidOrder],
        number: 0,
        size: 10,
        totalElements: 1,
        totalPages: 1,
        first: true,
        last: true,
        empty: false,
      });

    vi.spyOn(analyticsApi, "getAnalyticsSummary")
      .mockResolvedValueOnce({
        grossSalesRevenue: 210,
        totalOrderCount: 1,
        averageOrderValue: 210,
        totalTaxCollected: 10,
        cgst: 5,
        sgst: 5,
      })
      .mockResolvedValue({
        grossSalesRevenue: 0,
        totalOrderCount: 0,
        averageOrderValue: 0,
        totalTaxCollected: 0,
        cgst: 0,
        sgst: 0,
      });

    vi.spyOn(ordersApi, "getOrderById").mockResolvedValue(paidOrder);
    vi.spyOn(billingOrderApi, "cancelOrder").mockResolvedValue({
      ...cancelledPaidOrder,
      status: "CANCELLED",
      createdBy: "MGR01",
      items: [],
      cancelReason: "Duplicate Order",
      cancelledAt: "2026-12-03T08:05:00Z",
      refundStatus: "REFUNDED",
      refundedAmount: 210,
    });

    render(<Dashboard />, { wrapper: createWrapper(client) });

    await screen.findByText("ORD-1001");
    expect(screen.getAllByText("₹210.00").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText("ORD-1001"));
    fireEvent.click(
      await screen.findByRole("button", { name: "Cancel Order" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Cancel" }));

    await waitFor(() =>
      expect(
        screen.getByTestId("order-grand-total-ORD-PAID-1").className,
      ).toContain("line-through"),
    );
    expect(getOrdersSpy).toHaveBeenCalled();
    expect(screen.getByTestId("order-status-badge-ORD-PAID-1").textContent).toContain(
      "Cancelled",
    );
    await waitFor(() =>
      expect(screen.getAllByText("₹0.00").length).toBeGreaterThan(0),
    );
  });

  it("Stage 3: verifies 1366x768 Dashboard layout, long cancel reason wrapping, and offline Cancel Order guard", async () => {
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      writable: true,
      value: 1366,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      writable: true,
      value: 768,
    });

    const longReason =
      "Long_cancellation_reason_at_1366x768_" + "X".repeat(90);
    const cancelledLongOrder: OrderView = {
      ...paidOrder,
      id: "ORD-LONG-3",
      orderNumber: "ORD-1003",
      status: "CANCELLED",
      cancelReason: longReason,
      cancelledAt: "2026-12-03T08:10:00Z",
    };

    vi.spyOn(ordersApi, "getOrders").mockResolvedValue({
      content: [cancelledLongOrder, paidOrder],
      number: 0,
      size: 10,
      totalElements: 2,
      totalPages: 1,
      first: true,
      last: true,
      empty: false,
    });

    const networkSpy = vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);
    vi.spyOn(ordersApi, "getOrderById")
      .mockResolvedValueOnce(cancelledLongOrder)
      .mockResolvedValueOnce(paidOrder);

    const { rerender } = render(<Dashboard />, { wrapper: createWrapper(client) });

    await screen.findByText("ORD-1003");
    const badge = screen.getByTestId("order-status-badge-ORD-LONG-3");
    expect(badge.className).toContain("whitespace-nowrap");
    expect(badge.className).toContain("shrink-0");

    // Open CANCELLED order -> long reason wraps cleanly, Cancel Order hidden
    fireEvent.click(screen.getByText("ORD-1003"));
    const reasonEl = await screen.findByTestId("drawer-cancellation-reason");
    expect(reasonEl.textContent).toBe(longReason);
    expect(reasonEl.className).toContain("break-words");
    expect(reasonEl.className).toContain("whitespace-pre-wrap");
    expect(screen.queryByRole("button", { name: "Cancel Order" })).toBeNull();

    // Close drawer, open PAID order, then go offline -> Cancel Order disabled + offline hint
    fireEvent.click(screen.getByLabelText("Close Order Detail Drawer"));
    fireEvent.click(screen.getByText("ORD-1001"));
    await screen.findByRole("button", { name: "Cancel Order" });
    networkSpy.mockReturnValue(false);
    rerender(<Dashboard />);
    const cancelBtn = (await screen.findByRole("button", {
      name: "Cancel Order",
    })) as HTMLButtonElement;
    expect(cancelBtn.disabled).toBe(true);
    expect(screen.getByTestId("drawer-cancel-offline-hint")).toBeTruthy();
    expect(networkSpy).toHaveBeenCalled();
  });

  it("Stage 4: renders cached /pos/dashboard degraded view cleanly when offline without crashing", async () => {
    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(false);
    vi.spyOn(analyticsApi, "getAnalyticsSummary").mockResolvedValue({
      grossSalesRevenue: 210,
      totalOrderCount: 1,
      averageOrderValue: 210,
      totalTaxCollected: 10,
      cgst: 5,
      sgst: 5,
    });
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

    render(<Dashboard />, { wrapper: createWrapper(client) });

    expect(await screen.findAllByTestId("kpi-skeleton-card")).toHaveLength(4);
    expect(screen.getByText("Loading dashboard metrics...")).toBeTruthy();
  });

  it("Stage 3: updates Tab 2 Dashboard table and subtracts KPI revenue on live order.status_changed publication from Tab 1", async () => {
    const cancelledFromTab1: OrderView = {
      ...paidOrder,
      status: "CANCELLED",
      cancelReason: "Cancelled in Tab 1",
      cancelledAt: "2026-12-03T08:15:00Z",
    };

    vi.spyOn(ordersApi, "getOrders")
      .mockResolvedValueOnce({
        content: [paidOrder],
        number: 0,
        size: 10,
        totalElements: 1,
        totalPages: 1,
        first: true,
        last: true,
        empty: false,
      })
      .mockResolvedValue({
        content: [cancelledFromTab1],
        number: 0,
        size: 10,
        totalElements: 1,
        totalPages: 1,
        first: true,
        last: true,
        empty: false,
      });

    vi.spyOn(analyticsApi, "getAnalyticsSummary")
      .mockResolvedValueOnce({
        grossSalesRevenue: 210,
        totalOrderCount: 1,
        averageOrderValue: 210,
        totalTaxCollected: 10,
        cgst: 5,
        sgst: 5,
      })
      .mockResolvedValue({
        grossSalesRevenue: 0,
        totalOrderCount: 0,
        averageOrderValue: 0,
        totalTaxCollected: 0,
        cgst: 0,
        sgst: 0,
      });

    const invalidateSpy = vi.spyOn(client, "invalidateQueries");

    render(<Dashboard />, { wrapper: createWrapper(client) });

    await screen.findByText("ORD-1001");
    expect(screen.getAllByText("₹210.00").length).toBeGreaterThan(0);

    // Simulate backend-enveloped order.status_changed arriving from Tab 1 via Centrifugo
    act(() => {
      centrifugoClient.handleOrderPublication({
        eventId: "evt-tab1-cancel-1",
        hotelId: "hotel-1",
        type: "order.status_changed",
        payload: {
          orderId: "ORD-PAID-1",
          orderNumber: "ORD-1001",
          status: "CANCELLED",
          reason: "Cancelled in Tab 1",
        },
      });
    });

    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: [...DASHBOARD_QUERY_KEY, "order-detail", "hotel-1", "ORD-PAID-1"],
      }),
    );

    await waitFor(() =>
      expect(
        screen.getByTestId("order-grand-total-ORD-PAID-1").className,
      ).toContain("line-through"),
    );
    expect(screen.getByTestId("order-status-badge-ORD-PAID-1").textContent).toContain(
      "Cancelled",
    );
    await waitFor(() =>
      expect(screen.getAllByText("₹0.00").length).toBeGreaterThan(0),
    );
  });
});
