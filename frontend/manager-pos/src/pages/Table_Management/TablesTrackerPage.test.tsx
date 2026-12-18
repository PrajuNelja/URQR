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
import * as ordersApi from "./Components/Dashboard/ordersApi";
import { TablesTrackerPage } from "./TablesTrackerPage";
import type { ChairResponse, LiveChairStatusDto } from "./Types/chairs";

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
      "Manage Chairs & QR",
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
});
