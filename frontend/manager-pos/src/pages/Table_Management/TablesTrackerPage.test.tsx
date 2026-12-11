// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockNavigate } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mockNavigate,
}));

import { apiClient } from "../../lib/apiClient";
import { useAuthStore } from "../../lib/authStore";
import { useCentrifugoStore } from "../../lib/centrifugo/centrifugoStore";
import * as waiterApi from "../Waiter/waiterApi";
import * as billingOrderApi from "./Components/Billing/orderApi";
import * as ordersApi from "./Components/Dashboard/ordersApi";
import { TablesTrackerPage } from "./TablesTrackerPage";

function createWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

const TIMESTAMP = "2026-12-11T06:00:00Z";

function makeTrackerTables(): waiterApi.LiveTableStatusDto[] {
  return [
    {
      tableId: "tbl-1",
      tableCode: "T01",
      tableLabel: "Window 1",
      active: true,
      floorState: "BILL_DUE",
      orderId: "ord-t01",
      orderNumber: "ORD-5001",
      orderStatus: "OPEN",
      orderSource: "QR_CUSTOMER",
      kitchenStatus: "SERVED",
      paymentStatus: "UNPAID",
      itemCount: 2,
      grandTotal: 420,
      paidAmount: 0,
      balanceDue: 420,
      customerName: "Guest",
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [],
    },
    {
      tableId: "tbl-2",
      tableCode: "T02",
      tableLabel: "Patio 2",
      active: true,
      floorState: "COOKING",
      orderId: "ord-t02",
      orderNumber: "ORD-5002",
      orderStatus: "OPEN",
      orderSource: "POS",
      kitchenStatus: "PREPARING",
      paymentStatus: "UNPAID",
      itemCount: 1,
      grandTotal: 250,
      paidAmount: 0,
      balanceDue: 250,
      customerName: null,
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [],
    },
    {
      tableId: "tbl-3",
      tableCode: "T03",
      tableLabel: "Garden 3",
      active: true,
      floorState: "READY",
      orderId: "ord-t03",
      orderNumber: "ORD-5003",
      orderStatus: "OPEN",
      orderSource: "POS",
      kitchenStatus: "READY",
      paymentStatus: "PARTIAL",
      itemCount: 3,
      grandTotal: 600,
      paidAmount: 200,
      balanceDue: 400,
      customerName: null,
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [],
    },
    {
      tableId: "tbl-4",
      tableCode: "T04",
      tableLabel: "Lounge 4",
      active: true,
      floorState: "FREE",
      orderId: null,
      orderNumber: null,
      orderStatus: null,
      orderSource: null,
      kitchenStatus: null,
      paymentStatus: null,
      itemCount: 0,
      grandTotal: 0,
      paidAmount: 0,
      balanceDue: 0,
      customerName: null,
      createdAt: null,
      updatedAt: null,
      items: [],
    },
  ];
}

describe("TablesTrackerPage (/pos/tables)", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    window.localStorage.clear();
    mockNavigate.mockReset();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useAuthStore.setState({
      accessToken: "mgr-jwt",
      tenantId: "hotel-1",
      user: { id: "u-mgr", name: "S. Sharma", role: "MANAGER" },
    });
    useCentrifugoStore.getState().clearOrders();
    useCentrifugoStore.setState({ status: "connected" });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    queryClient.clear();
    useAuthStore.getState().clearAuth();
  });

  it("renders KPI strip, filters by status & search, and shows orderSource, kitchenStatus, paymentStatus, and balanceDue", async () => {
    const tables = makeTrackerTables();
    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tables/live") return { data: tables };
      throw new Error(`Unexpected GET ${url}`);
    });

    render(<TablesTrackerPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() =>
      expect(screen.getByTestId("pos-table-card-T01")).toBeTruthy(),
    );

    expect(screen.getByTestId("kpi-total-tables").textContent).toBe("4");
    expect(screen.getByTestId("kpi-free-tables").textContent).toBe("1");
    expect(screen.getByTestId("kpi-cooking-tables").textContent).toBe("1");
    expect(screen.getByTestId("kpi-ready-tables").textContent).toBe("1");
    expect(screen.getByTestId("kpi-bill-due-tables").textContent).toBe("1");

    const t01Card = screen.getByTestId("pos-table-card-T01");
    expect(t01Card.textContent).toContain("QR Customer");
    expect(t01Card.textContent).toContain("Served");
    expect(t01Card.textContent).toContain("Unpaid");
    expect(t01Card.textContent).toContain("₹420.00");
    expect(screen.getByTestId("pos-table-seats-T01").textContent).toBe(
      "2/4 seats • 4 Chairs",
    );
    expect(screen.getByTestId("pos-table-seats-T04").textContent).toBe(
      "0/4 seats • 4 Chairs",
    );

    const t02Card = screen.getByTestId("pos-table-card-T02");
    expect(t02Card.textContent).toContain("POS");
    expect(t02Card.textContent).toContain("Preparing");

    const filterTabs = screen.getByRole("tablist", {
      name: "Filter tables by status",
    });

    // Filter by Bill Due
    fireEvent.click(within(filterTabs).getByRole("tab", { name: /^Bill Due\b/i }));
    expect(screen.getByTestId("pos-table-card-T01")).toBeTruthy();
    expect(screen.queryByTestId("pos-table-card-T02")).toBeNull();

    // Reset to All and search by order #
    fireEvent.click(within(filterTabs).getByRole("tab", { name: /^All\b/i }));
    fireEvent.change(
      screen.getByLabelText("Search tables by code or order number"),
      { target: { value: "ORD-5003" } },
    );
    expect(screen.getByTestId("pos-table-card-T03")).toBeTruthy();
    expect(screen.queryByTestId("pos-table-card-T01")).toBeNull();
  });

  it("opens DashboardOrderDrawer on Collect Payment, settles order, and resets table to Free", async () => {
    let settled = false;
    const tables = makeTrackerTables();

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tables/live") {
        if (!settled) return { data: tables };
        return {
          data: tables.map((t) =>
            t.tableCode === "T01"
              ? {
                  ...t,
                  floorState: "FREE",
                  orderId: null,
                  orderNumber: null,
                  orderStatus: null,
                  orderSource: null,
                  kitchenStatus: null,
                  paymentStatus: null,
                  itemCount: 0,
                  grandTotal: 0,
                  paidAmount: 0,
                  balanceDue: 0,
                }
              : t,
          ),
        };
      }
      if (url === "/tables") {
        return { data: [] };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    vi.spyOn(ordersApi, "getOrderById").mockResolvedValue({
      id: "ord-t01",
      orderNumber: "ORD-5001",
      status: "OPEN",
      paymentStatus: "UNPAID",
      orderSource: "QR_CUSTOMER",
      tableCode: "T01",
      tableLabel: "Window 1",
      kitchenStatus: "SERVED",
      subtotal: 400,
      discountTotal: 0,
      taxTotal: 20,
      grandTotal: 420,
      paidAmount: 0,
      balanceDue: 420,
      createdBy: null,
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [
        {
          id: "line-1",
          menuItemId: "MENU-1",
          name: "Paneer Butter Masala",
          price: 200,
          quantity: 2,
          discount: 0,
          cgst: 10,
          sgst: 10,
          vat: 0,
          lineTotal: 420,
        },
      ],
    });

    const recordSpy = vi
      .spyOn(billingOrderApi, "recordPayment")
      .mockImplementation(async () => {
        settled = true;
        return {
          id: "pay-1",
          orderId: "ord-t01",
          method: "CASH",
          amount: 420,
          createdAt: TIMESTAMP,
          paymentStatus: "PAID",
          openCashDrawer: true,
        };
      });

    render(<TablesTrackerPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() =>
      expect(screen.getByTestId("pos-table-card-T01")).toBeTruthy(),
    );

    const collectBtns = screen.getAllByTestId("pos-table-collect-btn");
    fireEvent.click(collectBtns[0]);

    const confirmBtn = await screen.findByRole("button", {
      name: /Complete|Settle|Confirm|Record Payment/i,
    });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(recordSpy).toHaveBeenCalledWith(
        "ord-t01",
        "CASH",
        expect.any(String),
        420,
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId("pos-table-card-T01").textContent).toContain(
        "Free",
      );
    });
  });

  it("opens Billing via View / Add and opens TablesModal via Manage Table QR", async () => {
    const tables = makeTrackerTables();
    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tables/live") return { data: tables };
      if (url === "/tables") return { data: [] };
      throw new Error(`Unexpected GET ${url}`);
    });

    render(<TablesTrackerPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() =>
      expect(screen.getByTestId("pos-table-card-T01")).toBeTruthy(),
    );

    // View / Add navigates to /pos/billing
    const viewAddBtns = screen.getAllByRole("button", { name: /View \/ Add/i });
    fireEvent.click(viewAddBtns[0]);
    expect(mockNavigate).toHaveBeenCalledWith({
      to: "/pos/billing",
      search: { tableCode: "T01" },
    });

    // Manage Table QR opens existing TablesModal
    fireEvent.click(screen.getByTestId("tracker-manage-qr-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("tables-modal")).toBeTruthy(),
    );
  });
});
