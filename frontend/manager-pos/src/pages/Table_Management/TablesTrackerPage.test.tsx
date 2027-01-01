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
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockNavigate } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mockNavigate,
}));

import {
  PosLayoutContext,
  type PosPageHeader,
} from "../../components/Layout/PosLayoutContext";
import { apiClient } from "../../lib/apiClient";
import { useAuthStore } from "../../lib/authStore";
import * as chairsApi from "../../lib/chairsApi";
import * as billingOrderApi from "./Components/Billing/orderApi";
import * as ordersApi from "./Components/Dashboard/ordersApi";
import * as chairOperationsApi from "../Waiter/Services/waiterChairOperationsApi";
import { TablesTrackerPage } from "./TablesTrackerPage";
import type { ChairResponse, LiveChairStatusDto } from "./Types/chairs";
import type { OrderView } from "./Types/Orders";

function createWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    const [pageHeader, setPageHeader] = useState<PosPageHeader | null>(null);
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    return (
      <QueryClientProvider client={client}>
        <PosLayoutContext.Provider
          value={{ setPageHeader, sidebarCollapsed, setSidebarCollapsed }}
        >
          {pageHeader?.onSearchChange && (
            <input
              type="search"
              aria-label={pageHeader.searchAriaLabel ?? "Search"}
              value={pageHeader.searchText ?? ""}
              onChange={(e) => pageHeader.onSearchChange?.(e.target.value)}
            />
          )}
          {children}
        </PosLayoutContext.Provider>
      </QueryClientProvider>
    );
  };
}

const TIMESTAMP = "2026-12-16T06:00:00Z";

function makeLiveChairs(): LiveChairStatusDto[] {
  return [
    {
      chairId: "ch-1",
      chairCode: "URQRA1",
      active: true,
      floorState: "COOKING",
      activeOrderId: "ord-a1",
      orderNumber: "ORD-5001",
      orderSource: "QR_CUSTOMER",
      kitchenStatus: "PREPARING",
      paymentStatus: "UNPAID",
      itemCount: 2,
      grandTotal: 828.46,
      balanceDue: 828.46,
      updatedAt: TIMESTAMP,
    },
    {
      chairId: "ch-2",
      chairCode: "URQRA2",
      active: true,
      floorState: "FREE",
      activeOrderId: null,
      orderNumber: null,
      orderSource: null,
      kitchenStatus: null,
      paymentStatus: null,
      itemCount: 0,
      grandTotal: null,
      balanceDue: null,
      updatedAt: TIMESTAMP,
    },
    {
      chairId: "ch-3",
      chairCode: "URQRA3",
      active: true,
      floorState: "READY",
      activeOrderId: "ord-a3",
      orderNumber: "ORD-5003",
      orderSource: "WAITER",
      kitchenStatus: "READY",
      paymentStatus: "UNPAID",
      itemCount: 1,
      grandTotal: 250,
      balanceDue: 250,
      updatedAt: TIMESTAMP,
    },
    {
      chairId: "ch-4",
      chairCode: "URQRA4",
      active: true,
      floorState: "BILL_DUE",
      activeOrderId: "ord-a4",
      orderNumber: "ORD-5004",
      orderSource: "WAITER",
      kitchenStatus: "SERVED",
      paymentStatus: "UNPAID",
      itemCount: 3,
      grandTotal: 420,
      balanceDue: 420,
      updatedAt: TIMESTAMP,
    },
  ];
}

function makeChairList(): ChairResponse[] {
  return [
    {
      id: "ch-1",
      chairCode: "URQRA1",
      active: true,
      assignedWaiterId: "waiter-1",
      qrUrl: null,
    },
    {
      id: "ch-2",
      chairCode: "URQRA2",
      active: true,
      assignedWaiterId: null,
      qrUrl: null,
    },
  ];
}

describe("TablesTrackerPage (Chair-Centric Manager Floor)", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false },
      },
    });
    useAuthStore.setState({
      user: {
        id: "mgr-1",
        name: "Manager",
        role: "MANAGER",
      },
      tenantId: "hotel-1",
      accessToken: "mock.mgr.token",
    });

    vi.spyOn(apiClient, "get").mockResolvedValue({ data: [] });
    vi.spyOn(chairsApi, "getLiveChairs").mockResolvedValue(makeLiveChairs());
    vi.spyOn(chairsApi, "getChairs").mockResolvedValue(makeChairList());
    vi.spyOn(chairsApi, "getHotelChairCode").mockResolvedValue("URQ");
    vi.spyOn(chairsApi, "getChairWaiters").mockResolvedValue([
      { id: "waiter-1", username: "waiter1@urqr.test", roleName: "WAITER", active: true },
    ]);
    vi.spyOn(ordersApi, "getOrderById").mockResolvedValue({
      id: "ord-a1",
      orderNumber: "ORD-5001",
      tableCode: "URQRA1",
      status: "OPEN",
      paymentStatus: "UNPAID",
      kitchenStatus: "PREPARING",
      subtotal: 789,
      taxTotal: 39.46,
      discountTotal: 0,
      grandTotal: 828.46,
      paidAmount: 0,
      balanceDue: 828.46,
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [
        {
          id: "line-1",
          menuItemId: "menu-1",
          name: "Paneer Tikka",
          price: 394.5,
          quantity: 2,
          discount: 0,
          cgst: 0,
          sgst: 0,
          vat: 0,
          lineTotal: 789,
        },
      ],
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    mockNavigate.mockReset();
  });

  it("renders chair-centric header, omits sync/refresh/KPI strip, and filters by status and search", async () => {
    render(<TablesTrackerPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    expect(screen.getByText("Live Chairs Tracker")).toBeTruthy();
    expect(screen.getByTestId("tracker-manage-qr-btn").textContent).toContain(
      "Manage Chairs",
    );
    expect(screen.queryByText(/Realtime Sync Active/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /Refresh/i })).toBeNull();
    expect(screen.queryByTestId("kpi-total-tables")).toBeNull();

    await waitFor(() => {
      expect(screen.getByTestId("pos-chair-card-URQRA1")).toBeTruthy();
    });

    const cookingCard = screen.getByTestId("pos-chair-card-URQRA1");
    expect(cookingCard.textContent).toContain("Cooking");
    expect(cookingCard.textContent).toContain("828.46");

    const freeCard = screen.getByTestId("pos-chair-card-URQRA2");
    expect(freeCard.textContent).toContain("Free");
    expect(freeCard.textContent).toContain("Empty");

    // Filter by Cooking
    fireEvent.click(screen.getByRole("tab", { name: /Cooking \(1\)/i }));
    expect(screen.getByTestId("pos-chair-card-URQRA1")).toBeTruthy();
    expect(screen.queryByTestId("pos-chair-card-URQRA2")).toBeNull();

    // Filter back to All and search by order number
    fireEvent.click(screen.getByRole("tab", { name: /All \(4\)/i }));
    fireEvent.change(
      screen.getByRole("searchbox", {
        name: /Search chairs by code or order number/i,
      }),
      { target: { value: "ORD-5003" } },
    );
    expect(screen.getByTestId("pos-chair-card-URQRA3")).toBeTruthy();
    expect(screen.queryByTestId("pos-chair-card-URQRA1")).toBeNull();
  });

  it("exposes hotel-wide chair actions to managers, including before-order chairs", async () => {
    vi.spyOn(chairOperationsApi, "fetchChairOperationSession").mockImplementation(
      async (chairCode) => ({
        chairCode,
        sessionId: null,
        active: false,
        version: 0,
        orderIds: [],
        billGroupId: null,
        billGroupChairCodes: [],
      }),
    );

    render(<TablesTrackerPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    fireEvent.click(
      await screen.findByRole("button", { name: "Chair actions for URQRA2" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/chair in this hotel/i)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Merge" }));
    expect(within(dialog).getByText("Chairs in this hotel")).toBeTruthy();
    expect(within(dialog).getByLabelText(/URQRA1/)).toBeTruthy();
    expect(within(dialog).getByText(/grouped before guests order/i)).toBeTruthy();
  });

  it("opens order drawer for occupied chair, navigates to billing on free chair, and opens ChairsModal from Manage button", async () => {
    render(<TablesTrackerPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      expect(screen.getByTestId("pos-chair-card-URQRA1")).toBeTruthy();
    });

    // Click occupied chair -> opens DashboardOrderDrawer
    fireEvent.click(screen.getByTestId("pos-chair-card-URQRA1"));
    await waitFor(() => {
      expect(ordersApi.getOrderById).toHaveBeenCalledWith(
        "ord-a1",
        expect.any(AbortSignal),
      );
    });

    // Close drawer
    const closeDrawerBtn = screen.getByRole("button", { name: /Close/i });
    fireEvent.click(closeDrawerBtn);

    // Click free chair -> navigates directly to /pos/billing?chairCode=URQRA2
    fireEvent.click(screen.getByTestId("pos-chair-card-URQRA2"));
    expect(mockNavigate).toHaveBeenCalledWith({
      to: "/pos/billing",
      search: { chairCode: "URQRA2" },
    });

    // Click Manage Chairs & QR -> opens ChairsModal
    fireEvent.click(screen.getByTestId("tracker-manage-qr-btn"));
    await waitFor(() => {
      expect(chairsApi.getChairs).toHaveBeenCalled();
    });
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Bulk Create Chairs")).toBeTruthy();
    expect(await within(dialog).findByText("URQRA2")).toBeTruthy();
  });

  it("shows combined customer + waiter chair orders in Manager drawer and disables payment until all rounds are SERVED", async () => {
    const grha2ChairCooking: LiveChairStatusDto = {
      chairId: "chair-grha2",
      chairCode: "GRHA2",
      active: true,
      floorState: "COOKING",
      activeOrderId: "ord-waiter-2",
      orderNumber: "ORD-W02",
      orderSource: "WAITER",
      kitchenStatus: "QUEUED",
      paymentStatus: "UNPAID",
      itemCount: 4,
      grandTotal: 1060,
      balanceDue: 1060,
      updatedAt: TIMESTAMP,
    };
    const customerOrder: OrderView = {
      id: "ord-cust-1",
      orderNumber: "ORD-C01",
      chairCode: "GRHA2",
      orderSource: "QR_CUSTOMER",
      status: "OPEN",
      paymentStatus: "UNPAID",
      kitchenStatus: "SERVED",
      subtotal: 609.52,
      taxTotal: 30.48,
      discountTotal: 0,
      grandTotal: 640,
      paidAmount: 0,
      balanceDue: 640,
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [
        {
          id: "line-c1",
          menuItemId: "menu-biryani",
          name: "Chicken Biryani",
          price: 250,
          quantity: 2,
          discount: 0,
          cgst: 12.5,
          sgst: 12.5,
          vat: 0,
          lineTotal: 525,
        },
        {
          id: "line-c2",
          menuItemId: "menu-lemon",
          name: "Fresh Lemon Juice",
          price: 54.76,
          quantity: 2,
          discount: 0,
          cgst: 2.74,
          sgst: 2.74,
          vat: 0,
          lineTotal: 115,
        },
      ],
    };
    const waiterOrderQueued: OrderView = {
      id: "ord-waiter-2",
      orderNumber: "ORD-W02",
      chairCode: "GRHA2",
      orderSource: "WAITER",
      status: "OPEN",
      paymentStatus: "UNPAID",
      kitchenStatus: "QUEUED",
      subtotal: 400,
      taxTotal: 20,
      discountTotal: 0,
      grandTotal: 420,
      paidAmount: 0,
      balanceDue: 420,
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [
        {
          id: "line-w1",
          menuItemId: "menu-kabab",
          name: "Chicken Kabab",
          price: 220,
          quantity: 1,
          discount: 0,
          cgst: 5.5,
          sgst: 5.5,
          vat: 0,
          lineTotal: 231,
        },
        {
          id: "line-w2",
          menuItemId: "menu-pepper",
          name: "Pepper Dry",
          price: 180,
          quantity: 1,
          discount: 0,
          cgst: 4.5,
          sgst: 4.5,
          vat: 0,
          lineTotal: 189,
        },
      ],
    };
    const waiterOrderServed: OrderView = {
      ...waiterOrderQueued,
      kitchenStatus: "SERVED",
    };

    let currentWaiterOrder = waiterOrderQueued;
    let currentChair = grha2ChairCooking;
    vi.spyOn(chairsApi, "getLiveChairs").mockImplementation(async () => [
      currentChair,
    ]);
    vi.spyOn(ordersApi, "getOrderById").mockImplementation(async (id) =>
      id === "ord-cust-1" ? customerOrder : currentWaiterOrder,
    );
    vi.spyOn(ordersApi, "getOrders").mockImplementation(async () => ({
      content: [customerOrder, currentWaiterOrder],
      number: 0,
      size: 100,
      totalElements: 2,
      totalPages: 1,
      first: true,
      last: true,
      empty: false,
    }));
    const recordPaymentSpy = vi
      .spyOn(billingOrderApi, "recordPayment")
      .mockImplementation(async (id, method, _key, amount) => ({
        id: `pay-${id}`,
        orderId: id,
        method,
        amount: typeof amount === "number" ? amount : id === "ord-cust-1" ? 640 : 420,
        referenceNo: null,
        createdAt: TIMESTAMP,
        paymentStatus: "PAID",
        openCashDrawer: false,
      }));

    render(<TablesTrackerPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      expect(screen.getByTestId("pos-chair-card-GRHA2")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("pos-chair-card-GRHA2"));

    // All 4 items (Customer + Waiter) visible in Manager drawer with combined 1,060 total and payment locked
    const drawer = await screen.findByRole("dialog");
    await waitFor(() => {
      expect(within(drawer).getByText("Chicken Biryani")).toBeTruthy();
      expect(within(drawer).getByText("Fresh Lemon Juice")).toBeTruthy();
      expect(within(drawer).getByText("Chicken Kabab")).toBeTruthy();
      expect(within(drawer).getByText("Pepper Dry")).toBeTruthy();
    });
    expect(within(drawer).getByText(/Combined Chair Total \(2 Orders\)/i)).toBeTruthy();
    expect(within(drawer).getAllByText(/1,060\.00/).length).toBeGreaterThan(0);
    expect(within(drawer).getByTestId("drawer-awaiting-served-hint")).toBeTruthy();
    expect(within(drawer).queryByTestId("drawer-open-payment-btn")).toBeNull();

    // Serve Waiter order -> Manager can open payment and settle BOTH orders together
    currentWaiterOrder = waiterOrderServed;
    currentChair = {
      ...grha2ChairCooking,
      floorState: "BILL_DUE",
      kitchenStatus: "SERVED",
    };
    await queryClient.invalidateQueries({ queryKey: chairsApi.LIVE_CHAIRS_KEY });
    await queryClient.invalidateQueries({ queryKey: ["drawer-chair-orders", "GRHA2"] });
    await queryClient.invalidateQueries({ queryKey: ["pos", "orders"] });

    await waitFor(() => {
      expect(screen.getByTestId("drawer-open-payment-btn")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("drawer-open-payment-btn"));
    fireEvent.click(screen.getByTestId("waiter-confirm-payment-btn"));

    await waitFor(() => {
      expect(recordPaymentSpy).toHaveBeenCalledTimes(2);
    });
    expect(recordPaymentSpy).toHaveBeenCalledWith(
      "ord-cust-1",
      "UPI",
      expect.any(String),
      640,
      undefined,
    );
    expect(recordPaymentSpy).toHaveBeenCalledWith(
      "ord-waiter-2",
      "UPI",
      expect.any(String),
      420,
      undefined,
    );
  });

  it("falls back cleanly to GET /chairs + GET /orders when GET /chairs/live returns 500 INTERNAL_ERROR", async () => {
    vi.mocked(chairsApi.getLiveChairs).mockRestore();
    vi.mocked(chairsApi.getChairs).mockRestore();
    const axiosError500 = Object.assign(new Error("Internal Server Error"), {
      isAxiosError: true,
      response: {
        status: 500,
        data: { code: "INTERNAL_ERROR", message: "An unexpected error occurred" },
      },
    });
    vi.spyOn(apiClient, "get").mockImplementation(async (url: string) => {
      if (url === "/chairs/live") {
        throw axiosError500;
      }
      if (url === "/chairs") {
        return {
          data: [
            {
              id: "ch-fb-1",
              chairCode: "GRHA1",
              active: true,
              assignedWaiterId: null,
              qrUrl: null,
            },
          ],
        };
      }
      if (url === "/orders") {
        return {
          data: {
            content: [
              {
                id: "ord-fb-1",
                orderNumber: "ORD-FB-1",
                chairCode: "GRHA1",
                orderSource: "WAITER",
                status: "OPEN",
                paymentStatus: "UNPAID",
                kitchenStatus: "PREPARING",
                grandTotal: 315,
                paidAmount: 0,
                balanceDue: 315,
                updatedAt: TIMESTAMP,
                items: [{ quantity: 2, kitchenStatus: "QUEUED" }],
              },
            ],
          },
        };
      }
      return { data: [] };
    });

    render(<TablesTrackerPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    const card = await screen.findByTestId("pos-chair-card-GRHA1");
    expect(card.textContent).toContain("315");
    expect(screen.queryByText("An unexpected error occurred")).toBeNull();
  });
});
