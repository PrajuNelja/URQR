// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../../lib/apiClient";
import { useAuthStore } from "../../lib/authStore";
import { useCentrifugoStore } from "../../lib/centrifugo/centrifugoStore";
import * as ordersApi from "../../pages/Table_Management/Components/Dashboard/ordersApi";
import * as chairsApi from "../../lib/chairsApi";
import * as billingOrderApi from "../../pages/Table_Management/Components/Billing/orderApi";
import * as networkHooks from "../../pages/Table_Management/Hooks/useNetworkStatus";
import {
  formatIstDate,
  formatIstDateTime,
  formatIstTime,
  type OrderView,
} from "../../pages/Table_Management/Types/Orders";
import { DashboardOrderDrawer } from "./DashboardOrderDrawer";
import { DashboardOrdersTable } from "./DashboardOrdersTable";

function createWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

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

const sampleOrders: OrderView[] = [
  {
    id: "ORDGRA001",
    orderNumber: "ORD-ORDGRA001",
    status: "COMPLETED",
    paymentStatus: "PAID",
    subtotal: 200.0,
    discountTotal: 0.0,
    taxTotal: 10.0,
    grandTotal: 210.0,
    createdBy: "MGR01",
    cancelReason: null,
    createdAt: "2026-11-26T10:30:00Z", // 16:00 IST
    updatedAt: "2026-11-26T10:35:00Z",
    eventId: null,
    items: [
      {
        id: "ITM001",
        menuItemId: "MENU001",
        name: "Masala Dosa",
        price: 100.0,
        quantity: 2,
        discount: 0.0,
        cgst: 5.0,
        sgst: 5.0,
        vat: 0.0,
        lineTotal: 210.0,
      },
    ],
  },
  {
    id: "ORDGRA002",
    orderNumber: "ORD-ORDGRA002",
    status: "OPEN",
    paymentStatus: "UNPAID",
    subtotal: 150.0,
    discountTotal: 0.0,
    taxTotal: 7.5,
    grandTotal: 157.5,
    createdBy: "CSH01",
    cancelReason: null,
    createdAt: "2026-11-26T11:00:00Z", // 16:30 IST
    updatedAt: "2026-11-26T11:00:00Z",
    eventId: null,
    items: [
      {
        id: "ITM002",
        menuItemId: "MENU002",
        name: "Filter Coffee",
        price: 150.0,
        quantity: 1,
        discount: 0.0,
        cgst: 3.75,
        sgst: 3.75,
        vat: 0.0,
        lineTotal: 157.5,
      },
    ],
  },
  {
    id: "ORDGRA003",
    orderNumber: "ORD-ORDGRA003",
    status: "CANCELLED",
    paymentStatus: "UNPAID",
    subtotal: 80.0,
    discountTotal: 0.0,
    taxTotal: 4.0,
    grandTotal: 84.0,
    createdBy: "MGR01",
    cancelReason: "Customer changed mind",
    createdAt: "2026-11-26T12:00:00Z", // 17:30 IST
    updatedAt: "2026-11-26T12:05:00Z",
    eventId: null,
    items: [],
  },
];

describe("IST timestamp formatting & ordersApi", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("formats UTC timestamps into Asia/Kolkata (IST)", () => {
    // 2026-11-26T10:30:00Z = 26 Nov 2026, 04:00 pm IST (+05:30)
    expect(formatIstDate("2026-11-26T10:30:00Z")).toContain("26 Nov 2026");
    expect(formatIstTime("2026-11-26T10:30:00Z").toLowerCase()).toContain("4:00");
    expect(formatIstTime("2026-11-26T10:30:00Z")).toContain("IST");
    expect(formatIstDateTime("2026-11-26T10:30:00Z")).toContain("IST");
  });

  it("calls GET /orders with Spring Data Pageable params and validates response", async () => {
    const getSpy = vi.spyOn(apiClient, "get").mockResolvedValue({
      data: {
        content: sampleOrders,
        number: 0,
        size: 10,
        totalElements: 3,
        totalPages: 1,
      },
    });

    const page = await ordersApi.getOrders({ page: 0, size: 10, status: "COMPLETED" });
    expect(getSpy).toHaveBeenCalledWith("/orders", {
      params: {
        page: 0,
        size: 10,
        sort: "createdAt,desc",
        status: "COMPLETED",
      },
      signal: undefined,
    });
    expect(page.content).toHaveLength(3);
    expect(page.totalElements).toBe(3);
  });
});

describe("DashboardOrdersTable & DashboardOrderDrawer", () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: {
        queries: { retry: false, retryDelay: 0 },
      },
    });
    useAuthStore.setState({
      accessToken: "token-1",
      tenantId: "hotel-1",
      user: { id: "mgr-1", name: "Manager", role: "ROLE_MANAGER" },
    });
    useCentrifugoStore.getState().clearOrders();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    client.clear();
  });

  it("renders persisted orders, status badges, IST timestamps, and handles pagination & page size changes", async () => {
    const getOrdersSpy = vi
      .spyOn(ordersApi, "getOrders")
      .mockImplementation(async (params) => ({
        content: sampleOrders,
        number: params?.page ?? 0,
        size: params?.size ?? 10,
        totalElements: 25,
        totalPages: 3,
        first: (params?.page ?? 0) === 0,
        last: (params?.page ?? 0) === 2,
        empty: false,
      }));

    render(
      <DashboardOrdersTable
        from="2026-11-26"
        to="2026-11-26"
        onSelectOrder={vi.fn()}
      />,
      {
        wrapper: createWrapper(client),
      },
    );

    await waitFor(() =>
      expect(getOrdersSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          page: 0,
          size: 10,
          from: new Date("2026-11-26T00:00:00.000+05:30").toISOString(),
          to: new Date("2026-11-26T23:59:59.999+05:30").toISOString(),
        }),
        expect.any(AbortSignal),
      ),
    );

    await waitFor(() =>
      expect(screen.getByText("ORD-ORDGRA001")).toBeTruthy(),
    );

    expect(screen.getByText("ORD-ORDGRA002")).toBeTruthy();
    expect(screen.getByText("ORD-ORDGRA003")).toBeTruthy();
    expect(screen.getByText("Completed")).toBeTruthy();
    expect(screen.getByText("Open")).toBeTruthy();
    expect(screen.getByText("Cancelled")).toBeTruthy();

    // Click page 2 (0-indexed page=1)
    fireEvent.click(screen.getByRole("button", { name: "2" }));
    await waitFor(() =>
      expect(getOrdersSpy).toHaveBeenCalledWith(
        expect.objectContaining({ page: 1, size: 10 }),
        expect.any(AbortSignal),
      ),
    );

    // Change page size to 20 (resets to page=0)
    fireEvent.change(screen.getByLabelText("Rows per page"), {
      target: { value: "20" },
    });
    await waitFor(() =>
      expect(getOrdersSpy).toHaveBeenCalledWith(
        expect.objectContaining({ page: 0, size: 20 }),
        expect.any(AbortSignal),
      ),
    );
  });

  it("renders empty state when backend returns 0 orders", async () => {
    vi.spyOn(ordersApi, "getOrders").mockResolvedValue({
      content: [],
      number: 0,
      size: 10,
      totalElements: 0,
      totalPages: 1,
      first: true,
      last: true,
      empty: true,
    });

    render(<DashboardOrdersTable />, { wrapper: createWrapper(client) });

    await waitFor(() =>
      expect(screen.getByText("No orders found.")).toBeTruthy(),
    );
  });

  it("displays clean error states for 401, 500, and network errors", async () => {
    const spy = vi
      .spyOn(ordersApi, "getOrders")
      .mockRejectedValue(makeAxiosError(401));

    const { unmount } = render(<DashboardOrdersTable />, {
      wrapper: createWrapper(client),
    });
    await waitFor(() =>
      expect(
        screen.getByText("Session expired or unauthorized. Please sign in again."),
      ).toBeTruthy(),
    );
    unmount();
    client.clear();

    spy.mockRejectedValue(makeAxiosError(500));
    const res500 = render(<DashboardOrdersTable />, {
      wrapper: createWrapper(client),
    });
    await waitFor(() =>
      expect(
        screen.getByText("Server error while loading orders. Please retry."),
      ).toBeTruthy(),
    );
    res500.unmount();
    client.clear();

    spy.mockRejectedValue(makeAxiosError(undefined));
    render(<DashboardOrdersTable />, { wrapper: createWrapper(client) });
    await waitFor(() =>
      expect(
        screen.getByText(
          "Network error while loading orders. Check your connection and retry.",
        ),
      ).toBeTruthy(),
    );
  });

  it("fetches order detail via GET /orders/{id} when DashboardOrderDrawer opens", async () => {
    const getByIdSpy = vi
      .spyOn(ordersApi, "getOrderById")
      .mockResolvedValue(sampleOrders[0]);

    render(
      <DashboardOrderDrawer
        orderId="ORDGRA001"
        isOpen={true}
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper(client) },
    );

    await waitFor(() =>
      expect(getByIdSpy).toHaveBeenCalledWith(
        "ORDGRA001",
        expect.any(AbortSignal),
      ),
    );
    await waitFor(() =>
      expect(screen.getByText("Masala Dosa")).toBeTruthy(),
    );
    expect(screen.getByText("MGR01")).toBeTruthy();
    expect(screen.getByText("Completed")).toBeTruthy();
  });

  it("displays distinguishable CASH, UPI, and CARD payment method badges in DashboardOrdersTable", async () => {
    const ordersWithMethods: OrderView[] = [
      { ...sampleOrders[0], id: "ORD-CASH", orderNumber: "ORD-101", paymentMethod: "CASH" },
      { ...sampleOrders[0], id: "ORD-UPI", orderNumber: "ORD-102", paymentMethod: "UPI" },
      { ...sampleOrders[0], id: "ORD-CARD", orderNumber: "ORD-103", paymentMethod: "CARD" },
    ];

    vi.spyOn(ordersApi, "getOrders").mockResolvedValue({
      content: ordersWithMethods,
      number: 0,
      size: 10,
      totalElements: 3,
      totalPages: 1,
      first: true,
      last: true,
      empty: false,
    });

    render(<DashboardOrdersTable />, { wrapper: createWrapper(client) });

    await waitFor(() => expect(screen.getByText("ORD-101")).toBeTruthy());
    expect(screen.getByText("CASH")).toBeTruthy();
    expect(screen.getByText("UPI")).toBeTruthy();
    expect(screen.getByText("CARD")).toBeTruthy();
  });

  it("displays CASH badge with Cash Tendered and Change Due in DashboardOrderDrawer", async () => {
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValue({
      ...sampleOrders[0],
      id: "ORD-CASH-D",
      paymentMethod: "CASH",
      cashTendered: 300,
      changeDue: 90,
    });

    render(
      <DashboardOrderDrawer
        orderId="ORD-CASH-D"
        isOpen={true}
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper(client) },
    );

    await waitFor(() =>
      expect(document.getElementById("drawerPaymentMethodBadge")?.textContent).toContain("CASH"),
    );
    expect(screen.getAllByText("Cash Tendered").length).toBeGreaterThan(0);
    expect(screen.getAllByText("₹300.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Change Due").length).toBeGreaterThan(0);
    expect(screen.getAllByText("₹90.00").length).toBeGreaterThan(0);
  });

  it.each(["UPI", "CARD"] as const)(
    "displays %s badge and hides Cash Tendered and Change Due in DashboardOrderDrawer",
    async (method) => {
      vi.spyOn(ordersApi, "getOrderById").mockResolvedValue({
        ...sampleOrders[0],
        id: `ORD-${method}-D`,
        paymentMethod: method,
        cashTendered: 300,
        changeDue: 90,
      });

      render(
        <DashboardOrderDrawer
          orderId={`ORD-${method}-D`}
          isOpen={true}
          onClose={vi.fn()}
        />,
        { wrapper: createWrapper(client) },
      );

      await waitFor(() =>
        expect(document.getElementById("drawerPaymentMethodBadge")?.textContent).toContain(method),
      );
      expect(screen.queryByText("Cash Tendered")).toBeNull();
      expect(screen.queryByText("Change Due")).toBeNull();
    },
  );

  it("renders CANCELLED orders with strikethrough amount, muted badge, and leaves PAID/OPEN styles unchanged", async () => {
    const ordersWithCancelledMinimal: OrderView[] = [
      ...sampleOrders,
      {
        id: "ORDGRA004",
        orderNumber: "ORD-ORDGRA004",
        status: "CANCELLED",
        paymentStatus: "PAID",
        paymentMethod: null,
        subtotal: 100.0,
        discountTotal: 0.0,
        taxTotal: 5.0,
        grandTotal: 105.0,
        createdBy: null,
        cancelReason: null,
        createdAt: "2026-11-26T13:00:00Z",
        updatedAt: "2026-11-26T13:05:00Z",
        eventId: null,
        items: [],
      },
    ];

    vi.spyOn(ordersApi, "getOrders").mockResolvedValue({
      content: ordersWithCancelledMinimal,
      number: 0,
      size: 10,
      totalElements: ordersWithCancelledMinimal.length,
      totalPages: 1,
      first: true,
      last: true,
      empty: false,
    });

    render(<DashboardOrdersTable />, { wrapper: createWrapper(client) });

    await waitFor(() => expect(screen.getByText("ORD-ORDGRA003")).toBeTruthy());
    expect(screen.getByText("ORD-ORDGRA004")).toBeTruthy();

    // CANCELLED rows use strikethrough on amounts
    const cancelledTotal = screen.getByTestId("order-grand-total-ORDGRA003");
    expect(cancelledTotal.className).toContain("line-through");

    const cancelledMinimalTotal = screen.getByTestId("order-grand-total-ORDGRA004");
    expect(cancelledMinimalTotal.className).toContain("line-through");

    // CANCELLED badge is muted and preserves optional cancelReason tooltip when present
    const cancelledBadge = screen.getByTestId("order-status-badge-ORDGRA003");
    expect(cancelledBadge.textContent).toContain("Cancelled");
    expect(cancelledBadge.className).toContain("bg-[#F3EFE8]");
    expect(cancelledBadge.className).toContain("text-[#5E5042]");
    expect(cancelledBadge.getAttribute("title")).toBe("Customer changed mind");

    // COMPLETED (PAID) and OPEN (UNPAID) rows remain unchanged without line-through
    const completedTotal = screen.getByTestId("order-grand-total-ORDGRA001");
    expect(completedTotal.className).not.toContain("line-through");
    expect(completedTotal.className).toContain("text-[#3B2A1E]");
    expect(screen.getByTestId("order-status-badge-ORDGRA001").className).toContain(
      "text-[#3F6B3A]",
    );

    const openTotal = screen.getByTestId("order-grand-total-ORDGRA002");
    expect(openTotal.className).not.toContain("line-through");
    expect(screen.getByTestId("order-status-badge-ORDGRA002").className).toContain(
      "text-[#8B5E3C]",
    );
  });

  it("renders cancellation reason for CANCELLED order, wraps long reasons, and falls back when missing", async () => {
    const longReason =
      "Customer requested cancellation due to duplicate kitchen ticket submission_" +
      "A".repeat(80);

    const getByIdSpy = vi
      .spyOn(ordersApi, "getOrderById")
      .mockResolvedValueOnce({
        ...sampleOrders[2],
        cancelReason: longReason,
        cancelledAt: "2026-11-26T12:05:00Z",
      })
      .mockResolvedValueOnce({
        ...sampleOrders[2],
        id: "ORDGRA003-EMPTY",
        cancelReason: "   ",
      })
      .mockResolvedValueOnce(sampleOrders[0]);

    const { rerender } = render(
      <DashboardOrderDrawer
        orderId="ORDGRA003"
        isOpen={true}
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper(client) },
    );

    await waitFor(() =>
      expect(screen.getByTestId("drawer-cancellation-section")).toBeTruthy(),
    );
    const reasonEl = screen.getByTestId("drawer-cancellation-reason");
    expect(reasonEl.textContent).toBe(longReason);
    expect(reasonEl.className).toContain("break-words");
    expect(reasonEl.className).toContain("whitespace-pre-wrap");

    // Missing / whitespace-only cancelReason renders safe fallback
    rerender(
      <DashboardOrderDrawer
        orderId="ORDGRA003-EMPTY"
        isOpen={true}
        onClose={vi.fn()}
      />,
    );
    await waitFor(() =>
      expect(screen.getByTestId("drawer-cancellation-reason").textContent).toBe(
        "No cancellation reason provided.",
      ),
    );

    // Non-cancelled order does not render cancellation section
    rerender(
      <DashboardOrderDrawer
        orderId="ORDGRA001"
        isOpen={true}
        onClose={vi.fn()}
      />,
    );
    await waitFor(() => expect(getByIdSpy).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.getByText("Masala Dosa")).toBeTruthy());
    expect(screen.queryByTestId("drawer-cancellation-section")).toBeNull();
  });

  it("shows Cancel Order for MANAGER on PAID and PENDING orders, invokes onCancelClick, and hides it for CANCELLED or non-MANAGER", async () => {
    const onCancelClick = vi.fn();
    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);

    // 1. MANAGER + PAID (COMPLETED / PAID)
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValueOnce(sampleOrders[0]);
    const { rerender } = render(
      <DashboardOrderDrawer
        orderId="ORDGRA001"
        isOpen={true}
        onClose={vi.fn()}
        onCancelClick={onCancelClick}
      />,
      { wrapper: createWrapper(client) },
    );

    const paidCancelBtn = (await screen.findByRole("button", {
      name: "Cancel Order",
    })) as HTMLButtonElement;
    expect(paidCancelBtn.disabled).toBe(false);
    fireEvent.click(paidCancelBtn);
    expect(onCancelClick).toHaveBeenCalledTimes(1);
    expect(onCancelClick).toHaveBeenCalledWith(sampleOrders[0]);

    // 2. MANAGER + PENDING (OPEN / UNPAID)
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValueOnce(sampleOrders[1]);
    rerender(
      <DashboardOrderDrawer
        orderId="ORDGRA002"
        isOpen={true}
        onClose={vi.fn()}
        onCancelClick={onCancelClick}
      />,
    );
    const pendingCancelBtn = (await screen.findByRole("button", {
      name: "Cancel Order",
    })) as HTMLButtonElement;
    expect(pendingCancelBtn.disabled).toBe(false);
    fireEvent.click(pendingCancelBtn);
    expect(onCancelClick).toHaveBeenCalledTimes(2);
    expect(onCancelClick).toHaveBeenLastCalledWith(sampleOrders[1]);

    // 3. MANAGER + CANCELLED -> hidden
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValueOnce(sampleOrders[2]);
    rerender(
      <DashboardOrderDrawer
        orderId="ORDGRA003"
        isOpen={true}
        onClose={vi.fn()}
        onCancelClick={onCancelClick}
      />,
    );
    await waitFor(() =>
      expect(screen.getByTestId("drawer-cancellation-section")).toBeTruthy(),
    );
    expect(screen.queryByRole("button", { name: "Cancel Order" })).toBeNull();

    // 4. Non-MANAGER + PAID -> hidden
    useAuthStore.setState({
      user: { id: "csh-1", name: "Cashier", role: "ROLE_CASHIER" },
    });
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValueOnce({
      ...sampleOrders[0],
      id: "ORDGRA001-CSH",
    });
    rerender(
      <DashboardOrderDrawer
        orderId="ORDGRA001-CSH"
        isOpen={true}
        onClose={vi.fn()}
        onCancelClick={onCancelClick}
      />,
    );
    await waitFor(() => expect(screen.getByText("ORDGRA001-CSH")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Cancel Order" })).toBeNull();
  });

  it("disables Cancel Order and blocks onCancelClick when offline", async () => {
    const onCancelClick = vi.fn();
    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(false);
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValueOnce(sampleOrders[0]);

    render(
      <DashboardOrderDrawer
        orderId="ORDGRA001"
        isOpen={true}
        onClose={vi.fn()}
        onCancelClick={onCancelClick}
      />,
      { wrapper: createWrapper(client) },
    );

    const cancelBtn = (await screen.findByRole("button", {
      name: "Cancel Order",
    })) as HTMLButtonElement;
    expect(cancelBtn.disabled).toBe(true);
    expect(screen.getByTestId("drawer-cancel-offline-hint")).toBeTruthy();

    fireEvent.click(cancelBtn);
    expect(onCancelClick).not.toHaveBeenCalled();
  });

  it("renders Refunded, No Refund, and Not Paid states consistently in table and drawer and shows skeletons when offline", async () => {
    const ordersWithRefundCases: OrderView[] = [
      {
        ...sampleOrders[0],
        id: "ORD-REF-1",
        orderNumber: "ORD-R1",
        status: "CANCELLED",
        paymentStatus: "PARTIAL",
        refundStatus: "REFUNDED",
        refundedAmount: 85,
        cancelReason: "Guest left",
      },
      {
        ...sampleOrders[0],
        id: "ORD-NOREF-1",
        orderNumber: "ORD-R2",
        status: "CANCELLED",
        paymentStatus: "PAID",
        refundStatus: "NONE",
        refundedAmount: 0,
        cancelReason: "No refund issued",
      },
      {
        ...sampleOrders[2],
        id: "ORD-UNPAID-1",
        orderNumber: "ORD-R3",
        refundStatus: "NONE",
        refundedAmount: 0,
      },
    ];

    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);
    vi.spyOn(ordersApi, "getOrders").mockResolvedValue({
      content: ordersWithRefundCases,
      number: 0,
      size: 10,
      totalElements: 3,
      totalPages: 1,
      first: true,
      last: true,
      empty: false,
    });
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValue(ordersWithRefundCases[1]);

    const { rerender } = render(
      <>
        <DashboardOrdersTable />
        <DashboardOrderDrawer orderId="ORD-NOREF-1" isOpen={true} onClose={vi.fn()} />
      </>,
      { wrapper: createWrapper(client) },
    );

    await waitFor(() =>
      expect(screen.getByTestId("order-refund-status-ORD-REF-1").textContent).toBe("Refunded"),
    );
    expect(screen.getByText("₹85.00")).toBeTruthy();
    expect(screen.getByTestId("order-refund-status-ORD-NOREF-1").textContent).toBe("No Refund");
    expect(screen.getByTestId("order-refund-status-ORD-UNPAID-1").textContent).toBe("Not Paid");
    expect((await screen.findByTestId("drawer-refund-status")).textContent).toBe("No Refund");

    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(false);
    rerender(<DashboardOrdersTable />);
    expect(screen.queryByText("ORD-R1")).toBeNull();
  });

  it("uses reusable SearchInput with w-64/h-9 sizing, clear button, and order filter dropdown", async () => {
    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);
    vi.spyOn(ordersApi, "getOrders").mockResolvedValue({
      content: sampleOrders,
      number: 0,
      size: 10,
      totalElements: 3,
      totalPages: 1,
      first: true,
      last: true,
      empty: false,
    });

    render(<DashboardOrdersTable />, { wrapper: createWrapper(client) });

    await waitFor(() => expect(screen.getByText("ORD-ORDGRA001")).toBeTruthy());

    const searchInput = screen.getByLabelText("Search orders by Order ID or items") as HTMLInputElement;
    expect(searchInput.className).toContain("!h-9");
    expect(document.getElementById("orderSearchFilterWrapper")?.className).toContain("w-64");

    fireEvent.change(searchInput, { target: { value: "Filter Coffee" } });
    expect(screen.getByText("ORD-ORDGRA002")).toBeTruthy();
    expect(screen.queryByText("ORD-ORDGRA001")).toBeNull();

    const clearBtn = screen.getByRole("button", { name: "Clear search" });
    fireEvent.click(clearBtn);
    expect(searchInput.value).toBe("");
    expect(screen.getByText("ORD-ORDGRA001")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Filter order statuses" }));
    expect(screen.getByText("All Statuses")).toBeTruthy();
  });

  it("renders QR, Table, and UNPAID badges and collects payment via recordPayment in table and drawer", async () => {
    const qrOrder: OrderView = {
      ...sampleOrders[1],
      id: "ORD-QR-101",
      orderNumber: "ORD-QR-101",
      status: "OPEN",
      kitchenStatus: "SERVED",
      paymentStatus: "UNPAID",
      orderSource: "QR_CUSTOMER",
      tableCode: "T04",
      tableLabel: "Patio 4",
      grandTotal: 320,
    };

    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);
    vi.spyOn(ordersApi, "getOrders").mockResolvedValue({
      content: [qrOrder],
      number: 0,
      size: 10,
      totalElements: 1,
      totalPages: 1,
      first: true,
      last: true,
      empty: false,
    });
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValue(qrOrder);
    const recordSpy = vi.spyOn(billingOrderApi, "recordPayment").mockResolvedValue({
      id: "pay-1",
      orderId: "ORD-QR-101",
      method: "UPI",
      amount: 320,
      createdAt: "2026-11-26T11:10:00Z",
      paymentStatus: "PAID",
      openCashDrawer: false,
    });

    render(
      <>
        <DashboardOrdersTable />
        <DashboardOrderDrawer orderId="ORD-QR-101" isOpen={true} onClose={vi.fn()} />
      </>,
      { wrapper: createWrapper(client) },
    );

    await waitFor(() => {
      expect(screen.getByTestId("order-source-badge-ORD-QR-101").textContent).toBe("QR");
    });
    expect(screen.getByTestId("order-table-badge-ORD-QR-101").textContent).toBe("T04");
    expect(screen.getByTestId("order-payment-status-ORD-QR-101").textContent).toBe("Unpaid");
    expect(screen.getByTestId("drawer-order-source-badge").textContent).toBe("QR");
    expect(screen.getByTestId("drawer-table-badge").textContent).toContain("T04");

    // Collect Payment via UPI from table action (WaiterTabletPaymentPanel)
    fireEvent.click(screen.getByTestId("collect-payment-btn-ORD-QR-101"));
    fireEvent.click(screen.getByTestId("waiter-pay-mode-UPI"));
    fireEvent.click(screen.getByTestId("waiter-confirm-payment-btn"));

    await waitFor(() => {
      expect(recordSpy).toHaveBeenCalledWith(
        "ORD-QR-101",
        "UPI",
        expect.any(String),
        320,
        undefined,
      );
    });
  });

  it("displays customer details and persisted feedback rating/tags and keeps vacate restricted to Waiter", async () => {
    const paidFeedbackOrder: OrderView = {
      ...sampleOrders[0],
      id: "ORD-FB-1",
      orderNumber: "ORD-FB-1",
      status: "COMPLETED",
      paymentStatus: "PAID",
      orderSource: "QR_CUSTOMER",
      chairCode: "GRHA1",
      kitchenStatus: "SERVED",
      customerName: "Ananya Rao",
      customerPhone: "9876543210",
      feedbackRating: 4,
      feedbackTags: ["Great Food", "Quick Service"],
      feedbackCreatedAt: "2026-12-18T08:00:00Z",
    };

    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValue(paidFeedbackOrder);

    render(
      <DashboardOrderDrawer
        orderId="ORD-FB-1"
        chairFloorState="VACATE_PENDING"
        isOpen={true}
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper(client) },
    );

    const feedbackSection = await screen.findByTestId("drawer-customer-feedback-section");
    expect(feedbackSection.textContent).toContain("Ananya Rao");
    expect(feedbackSection.textContent).toContain("Chair GRHA1");
    expect(screen.getByTestId("drawer-feedback-rating").textContent).toContain("4 / 5");
    expect(feedbackSection.textContent).toContain("Great Food");
    expect(feedbackSection.textContent).toContain("Quick Service");

    const vacatePanel = screen.getByTestId("drawer-vacate-chair-panel");
    expect(vacatePanel.textContent).toContain("Paid & Served • Chair GRHA1");
    expect(screen.getByTestId("drawer-vacate-chair-btn")).toBeTruthy();
  });

  it("hides Collect Payment on Order Details rows when a Dine-In/QR order is not yet SERVED", async () => {
    const queuedQrOrder: OrderView = {
      ...sampleOrders[1],
      id: "ORD-QR-QUEUED",
      orderNumber: "ORD-QR-QUEUED",
      status: "OPEN",
      kitchenStatus: "QUEUED",
      paymentStatus: "UNPAID",
      orderSource: "QR_CUSTOMER",
      chairCode: "URQA4",
      grandTotal: 320,
    };

    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);
    vi.spyOn(ordersApi, "getOrders").mockResolvedValue({
      content: [queuedQrOrder],
      number: 0,
      size: 10,
      totalElements: 1,
      totalPages: 1,
      first: true,
      last: true,
      empty: false,
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(<DashboardOrdersTable />, { wrapper: createWrapper(client) });

    await waitFor(() => {
      expect(screen.getByText("ORD-QR-QUEUED")).toBeTruthy();
    });
    expect(screen.queryByTestId("collect-payment-btn-ORD-QR-QUEUED")).toBeNull();
  });

  it("inherits customer feedback from a sibling round in the same chair session", async () => {
    const round1NoFeedback: OrderView = {
      ...sampleOrders[0],
      id: "ORD-SESS-1",
      orderNumber: "ORD-SESS-1",
      chairCode: "GRHA1",
      status: "COMPLETED",
      paymentStatus: "PAID",
      kitchenStatus: "SERVED",
      feedbackRating: null,
      feedbackTags: [],
      feedbackCreatedAt: null,
    };
    const round2WithFeedback: OrderView = {
      ...sampleOrders[0],
      id: "ORD-SESS-2",
      orderNumber: "ORD-SESS-2",
      chairCode: "GRHA1",
      status: "COMPLETED",
      paymentStatus: "PAID",
      kitchenStatus: "SERVED",
      feedbackRating: 5,
      feedbackTags: ["Great Food"],
      feedbackCreatedAt: "2026-12-19T06:00:00Z",
    };

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValue(round1NoFeedback);

    render(
      <DashboardOrderDrawer
        orderId="ORD-SESS-1"
        sessionOrders={[round1NoFeedback, round2WithFeedback]}
        isOpen={true}
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper(client) },
    );

    expect(
      (await screen.findByTestId("drawer-feedback-rating")).textContent,
    ).toContain("5 / 5");
    expect(
      screen.getByTestId("drawer-customer-feedback-section").textContent,
    ).toContain("Great Food");

    fireEvent.click(screen.getByRole("button", { name: /ORD-SESS-1/i }));
    expect(screen.getByTestId("drawer-feedback-rating").textContent).toContain(
      "5 / 5",
    );
  });

  it("displays exact customerName from Welcome screen on Dashboard rows and keeps combined session name instead of waiter placeholder", async () => {
    const round1: OrderView = {
      ...sampleOrders[1],
      id: "ORD-CUST-1",
      orderNumber: "ORD-CUST-1",
      status: "OPEN",
      paymentStatus: "UNPAID",
      orderSource: "QR_CUSTOMER",
      chairCode: "GRHA2",
      customerName: "Ananya Rao",
      grandTotal: 250,
    };
    const round2Waiter: OrderView = {
      ...sampleOrders[1],
      id: "ORD-WTR-2",
      orderNumber: "ORD-WTR-2",
      status: "OPEN",
      paymentStatus: "UNPAID",
      orderSource: "WAITER",
      chairCode: "GRHA2",
      customerName: null,
      grandTotal: 150,
    };

    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);
    vi.spyOn(ordersApi, "getOrders").mockResolvedValue({
      content: [round2Waiter, round1],
      number: 0,
      size: 10,
      totalElements: 2,
      totalPages: 1,
      first: true,
      last: true,
      empty: false,
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(<DashboardOrdersTable />, { wrapper: createWrapper(client) });

    await waitFor(() => {
      expect(screen.getByTestId("order-customer-name-ORD-WTR-2")).toHaveTextContent(
        "Ananya Rao",
      );
    });
  });

  it("renders full customer-parity receipt details across session rounds and prints 80mm popup", async () => {
    const r1: OrderView = {
      ...sampleOrders[0],
      id: "ord-rec-1",
      orderNumber: "ORD-REC-1",
      chairCode: "GRHA1",
      status: "COMPLETED",
      paymentStatus: "PAID",
      paymentMethod: "UPI",
      subtotal: 200,
      discountTotal: 20,
      taxTotal: 15,
      grandTotal: 195,
      items: [
        {
          id: "li-1",
          menuItemId: "m-1",
          name: "Paneer Tikka",
          price: 200,
          quantity: 1,
          discount: 20,
          cgst: 4.5,
          sgst: 4.5,
          vat: 6,
          lineTotal: 195,
        },
      ],
    };
    const r2: OrderView = {
      ...sampleOrders[0],
      id: "ord-rec-2",
      orderNumber: "ORD-REC-2",
      chairCode: "GRHA1",
      status: "COMPLETED",
      paymentStatus: "PAID",
      paymentMethod: "UPI",
      subtotal: 100,
      discountTotal: 0,
      taxTotal: 5,
      grandTotal: 105,
      items: [
        {
          id: "li-2",
          menuItemId: "m-2",
          name: "Masala Chai",
          price: 50,
          quantity: 2,
          discount: 0,
          cgst: 2.5,
          sgst: 2.5,
          vat: 0,
          lineTotal: 105,
        },
      ],
    };

    const getSpy = vi.spyOn(apiClient, "get").mockImplementation(async (url: string) => {
      if (url === "/hotel") {
        return {
          data: {
            id: "HTLGRA0001",
            name: "Grand Horizon Hotel & Restaurant",
            receiptDetails: {
              address: "18 MG Road, Indiranagar",
              phone: "080-4123-4567",
              gstin: "29ABCDE1234F1Z5",
            },
          },
        };
      }
      if (url === "/orders/ord-rec-1/receipt") {
        return {
          data: {
            receiptNumber: "RCP-REC-99",
            paymentMethod: "UPI",
            settledBy: "waiter@example.com",
            snapshot: {
              receiptDetails: {
                billNumber: "BILL-REC-99",
                transactionId: "UPI-TXN-7788",
              },
            },
          },
        };
      }
      if (url.startsWith("/orders?page=")) {
        return { data: { content: [r1, r2], page: { size: 100, number: 0, totalElements: 2, totalPages: 1 } } };
      }
      return { data: [] };
    });
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValue(r1);
    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);

    let writtenHtml = "";
    const openSpy = vi.spyOn(window, "open").mockReturnValue({
      closed: false,
      document: {
        write: (html: string) => { writtenHtml = html; },
        close: vi.fn(),
      },
      addEventListener: vi.fn(),
      focus: vi.fn(),
      print: vi.fn(),
    } as unknown as Window);

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    try {
      render(
        <DashboardOrderDrawer
          orderId="ord-rec-1"
          chairCode="GRHA1"
          sessionOrders={[r1, r2]}
          isOpen={true}
          onClose={vi.fn()}
        />,
        { wrapper: createWrapper(client) },
      );

      await waitFor(() => {
        const printable = screen.getByTestId("drawer-print-receipt");
        expect(printable.textContent).toContain("BILL-REC-99");
        expect(printable.textContent).toContain("RCP-REC-99");
        expect(printable.textContent).toContain("waiter@example.com");
        expect(printable.textContent).toContain("18 MG Road, Indiranagar");
        expect(printable.textContent).toContain("Paneer Tikka");
        expect(printable.textContent).toContain("Masala Chai");
        expect(printable.textContent).toContain("#ORD-REC-1, #ORD-REC-2");
        expect(printable.textContent).toContain("DISCOUNT");
        expect(printable.textContent).toContain("OTHER TAX");
        expect(printable.textContent).toContain("Payment Status");
        expect(printable.textContent).toContain("Dine In · Chair GRHA1");
        expect(printable.textContent).not.toContain("Chair / Table");
      });

      fireEvent.click(screen.getByRole("button", { name: "Print Receipt" }));
      expect(openSpy).toHaveBeenCalled();
      expect(writtenHtml).toContain("@page { size: 80mm auto; margin: 4mm; }");
      expect(writtenHtml).toContain("BILL-REC-99");
      expect(writtenHtml).toContain("RCP-REC-99");
      expect(writtenHtml).toContain("Masala Chai");
      expect(writtenHtml).toContain("Dine In · Chair GRHA1");
      expect(writtenHtml).not.toContain("Chair / Table");

      // Unpaid/partial order must disable drawerPrintBtn until full payment completes
      cleanup();
      const partialOrder: OrderView = {
        ...sampleOrders[0],
        id: "ord-partial-gate-1",
        orderNumber: "ORD-PARTIAL-1",
        chairCode: "GRHA4",
        status: "OPEN",
        kitchenStatus: "SERVED",
        paymentStatus: "PARTIAL",
        grandTotal: 906,
        paidAmount: 453,
        balanceDue: 453,
      };
      vi.spyOn(ordersApi, "getOrderById").mockResolvedValue(partialOrder);
      render(
        <DashboardOrderDrawer
          orderId="ord-partial-gate-1"
          chairCode="GRHA4"
          sessionOrders={[partialOrder]}
          isOpen={true}
          onClose={vi.fn()}
        />,
        { wrapper: createWrapper(client) },
      );
      await waitFor(() => {
        expect(screen.getByTestId("drawer-partial-payment-summary")).toHaveTextContent("₹453.00");
      });
      expect(screen.getByRole("button", { name: "Print Receipt" })).toBeDisabled();
    } finally {
      getSpy.mockRestore();
      openSpy.mockRestore();
    }
  });

  it("excludes CANCELLED round amounts from combined chair active totals in DashboardOrderDrawer", async () => {
    const cancelledRound: OrderView = {
      ...sampleOrders[0],
      id: "ord-can-round",
      orderNumber: "ORD-CAN-1",
      chairCode: "GRHA1",
      status: "CANCELLED",
      paymentStatus: "UNPAID",
      subtotal: 300,
      taxTotal: 15,
      grandTotal: 315,
      balanceDue: 0,
      items: [],
    };
    const activeRound: OrderView = {
      ...sampleOrders[1],
      id: "ord-act-round",
      orderNumber: "ORD-ACT-2",
      chairCode: "GRHA1",
      status: "OPEN",
      paymentStatus: "UNPAID",
      subtotal: 200,
      taxTotal: 10,
      grandTotal: 210,
      balanceDue: 210,
      items: [
        {
          id: "li-act-1",
          menuItemId: "m-1",
          name: "Veg Pulao",
          price: 200,
          quantity: 1,
          discount: 0,
          cgst: 5,
          sgst: 5,
          vat: 0,
          lineTotal: 210,
        },
      ],
    };

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValue(activeRound);
    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);

    render(
      <DashboardOrderDrawer
        orderId="ord-act-round"
        chairCode="GRHA1"
        sessionOrders={[cancelledRound, activeRound]}
        isOpen={true}
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper(client) },
    );

    const drawer = await screen.findByRole("dialog");
    await waitFor(() => {
      expect(within(drawer).getByText("Veg Pulao")).toBeTruthy();
    });
    expect(within(drawer).getAllByText(/210\.00/).length).toBeGreaterThan(0);
    expect(within(drawer).queryByText(/525\.00/)).toBeNull();
  });

  it("renders windowed ellipsis pagination for 100+ pages without wrapping the record summary", async () => {
    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);
    const pageRows = Array.from({ length: 10 }, (_, idx) => ({
      ...sampleOrders[0],
      id: `ord-page-${idx}`,
      orderNumber: `ORD-PG-${idx}`,
      chairCode: null,
    }));
    vi.spyOn(ordersApi, "getOrders").mockResolvedValue({
      content: pageRows,
      number: 0,
      size: 10,
      totalElements: 1090,
      totalPages: 109,
      first: true,
      last: false,
      empty: false,
    });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<DashboardOrdersTable />, { wrapper: createWrapper(client) });

    await waitFor(() => {
      expect(screen.getByText("1090")).toBeTruthy();
    });
    expect(screen.getByText("1–10")).toBeTruthy();
    expect(screen.getByRole("button", { name: "1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "109" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "50" })).toBeNull();
    expect(screen.getByText("…")).toBeTruthy();
  });

  it("hides Cancel Order once a served paid chair order has been vacated", async () => {
    const vacatedOrder: OrderView = {
      ...sampleOrders[0],
      id: "ord-vacated-1",
      orderNumber: "ORD-VAC-1",
      chairCode: "GRHA1",
      status: "COMPLETED",
      paymentStatus: "PAID",
      kitchenStatus: "SERVED",
      vacatedAt: "2026-12-22T12:00:00Z",
    };

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValue(vacatedOrder);
    vi.spyOn(chairsApi, "getLiveChairs").mockResolvedValue([
      {
        chairId: "c-1",
        chairCode: "GRHA1",
        active: true,
        floorState: "FREE",
        activeOrderId: null,
        orderNumber: null,
        orderSource: null,
        kitchenStatus: null,
        paymentStatus: null,
        itemCount: 0,
        grandTotal: 0,
        balanceDue: 0,
        updatedAt: undefined,
      },
    ]);
    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);
    useAuthStore.setState({ user: { id: "u-mgr", name: "Mgr", role: "MANAGER" } });

    render(
      <DashboardOrderDrawer
        orderId="ord-vacated-1"
        chairCode="GRHA1"
        isOpen={true}
        onClose={vi.fn()}
        onCancelClick={vi.fn()}
      />,
      { wrapper: createWrapper(client) },
    );

    const drawer = await screen.findByRole("dialog");
    await waitFor(() => {
      expect(within(drawer).getByText("#ORD-VAC-1")).toBeTruthy();
    });
    expect(within(drawer).queryByTestId("drawer-cancel-btn")).toBeNull();
  });

  it("hides Cancel Order as soon as an order is SERVED and PAID even before chair vacating", async () => {
    const servedPaidUnvacated: OrderView = {
      ...sampleOrders[0],
      id: "ord-served-paid-1",
      orderNumber: "ORD-SRV-PAID-1",
      chairCode: "GRHA1",
      status: "COMPLETED",
      paymentStatus: "PAID",
      kitchenStatus: "SERVED",
      vacatedAt: null,
    };

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValue(servedPaidUnvacated);
    vi.spyOn(chairsApi, "getLiveChairs").mockResolvedValue([
      {
        chairId: "c-1",
        chairCode: "GRHA1",
        active: true,
        floorState: "VACATE_PENDING",
        activeOrderId: "ord-served-paid-1",
        orderNumber: "ORD-SRV-PAID-1",
        orderSource: "WAITER",
        kitchenStatus: "SERVED",
        paymentStatus: "PAID",
        itemCount: 1,
        grandTotal: 210,
        balanceDue: 0,
        updatedAt: undefined,
      },
    ]);
    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);
    useAuthStore.setState({ user: { id: "u-mgr", name: "Mgr", role: "MANAGER" } });

    render(
      <DashboardOrderDrawer
        orderId="ord-served-paid-1"
        isOpen={true}
        onClose={vi.fn()}
        onCancelClick={vi.fn()}
      />,
      { wrapper: createWrapper(client) },
    );

    const drawer = await screen.findByRole("dialog");
    await waitFor(() => {
      expect(within(drawer).getByText("#ORD-SRV-PAID-1")).toBeTruthy();
    });
    expect(within(drawer).queryByRole("button", { name: "Cancel Order" })).toBeNull();
  });

  it("allows MANAGER or WAITER to vacate an unvacated cancelled chair, but blocks CASHIER", async () => {
    const cancelledUnvacated: OrderView = {
      ...sampleOrders[0],
      id: "ord-can-vac-1",
      orderNumber: "ORD-CAN-VAC-1",
      chairCode: "GRHA2",
      status: "CANCELLED",
      paymentStatus: "UNPAID",
      vacatedAt: null,
    };

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValue(cancelledUnvacated);
    vi.spyOn(chairsApi, "getLiveChairs").mockResolvedValue([]);
    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);

    useAuthStore.setState({ user: { id: "u-cashier", name: "Cashier", role: "CASHIER" } });
    const { rerender } = render(
      <DashboardOrderDrawer
        orderId="ord-can-vac-1"
        chairCode="GRHA2"
        isOpen={true}
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper(client) },
    );

    let drawer = await screen.findByRole("dialog");
    await waitFor(() => {
      expect(within(drawer).getByText("#ORD-CAN-VAC-1")).toBeTruthy();
    });
    expect(within(drawer).queryByRole("button", { name: /Vacate Chair/i })).toBeNull();

    useAuthStore.setState({ user: { id: "u-mgr", name: "Mgr", role: "MANAGER" } });
    rerender(
      <DashboardOrderDrawer
        orderId="ord-can-vac-1"
        chairCode="GRHA2"
        isOpen={true}
        onClose={vi.fn()}
      />,
    );
    drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByRole("button", { name: /Vacate Chair/i })).toBeTruthy();
  });

  it("hides Cancel Order on Takeaway orders once kitchen status reaches PREPARING", async () => {
    const takeawayPreparing: OrderView = {
      ...sampleOrders[0],
      id: "ord-takeaway-prep",
      orderNumber: "ORD-TK-1",
      chairCode: null,
      tableCode: null,
      tableId: null,
      tableLabel: null,
      orderSource: "POS",
      status: "OPEN",
      paymentStatus: "PAID",
      kitchenStatus: "PREPARING",
    };

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValue(takeawayPreparing);
    vi.spyOn(chairsApi, "getLiveChairs").mockResolvedValue([]);
    vi.spyOn(networkHooks, "useNetworkStatus").mockReturnValue(true);
    useAuthStore.setState({ user: { id: "u-mgr", name: "Mgr", role: "MANAGER" } });

    render(
      <DashboardOrderDrawer
        orderId="ord-takeaway-prep"
        isOpen={true}
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper(client) },
    );

    const drawer = await screen.findByRole("dialog");
    await waitFor(() => {
      expect(within(drawer).getByText("#ORD-TK-1")).toBeTruthy();
    });
    expect(within(drawer).queryByRole("button", { name: /Cancel Order/i })).toBeNull();
  });
});
