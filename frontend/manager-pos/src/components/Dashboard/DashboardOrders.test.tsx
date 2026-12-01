// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../../lib/apiClient";
import { useAuthStore } from "../../lib/authStore";
import { useCentrifugoStore } from "../../lib/centrifugo/centrifugoStore";
import * as ordersApi from "../../pages/Table_Management/Components/Dashboard/ordersApi";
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

    await waitFor(() => expect(screen.getByText("CASH")).toBeTruthy());
    expect(screen.getByText("Cash Tendered")).toBeTruthy();
    expect(screen.getByText("₹300.00")).toBeTruthy();
    expect(screen.getByText("Change Due")).toBeTruthy();
    expect(screen.getByText("₹90.00")).toBeTruthy();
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

      await waitFor(() => expect(screen.getByText(method)).toBeTruthy());
      expect(screen.queryByText("Cash Tendered")).toBeNull();
      expect(screen.queryByText("Change Due")).toBeNull();
    },
  );
});
