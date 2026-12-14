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
import axios from "axios";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiClient } from "../../lib/apiClient";
import { useAuthStore } from "../../lib/authStore";
import { useCentrifugoStore } from "../../lib/centrifugo/centrifugoStore";
import * as waiterApi from "./waiterApi";
import { WaiterFloorPage } from "./WaiterFloorPage";

function createWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

const TIMESTAMP = "2026-12-11T06:00:00Z";

const SAMPLE_MENU_ITEMS: waiterApi.WaiterMenuItem[] = [
  {
    id: "MENU-1",
    categoryId: "cat-mains",
    categoryName: "Mains",
    name: "Paneer Butter Masala",
    price: 240,
    available: true,
    veg: true,
  },
  {
    id: "MENU-2",
    categoryId: "cat-mains",
    categoryName: "Mains",
    name: "Butter Chicken",
    price: 320,
    available: true,
    veg: false,
  },
  {
    id: "MENU-3",
    categoryId: "cat-bev",
    categoryName: "Beverages",
    name: "Fresh Lime Soda",
    price: 90,
    available: true,
    veg: true,
  },
  {
    id: "MENU-4",
    categoryId: "cat-desserts",
    categoryName: "Desserts",
    name: "Sold Out Tiramisu",
    price: 180,
    available: false,
    veg: true,
  },
];

function makeLiveTables(): waiterApi.LiveTableStatusDto[] {
  return [
    {
      tableId: "tbl-1",
      tableCode: "T01",
      tableLabel: "Window 1",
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
    {
      tableId: "tbl-2",
      tableCode: "T02",
      tableLabel: "Patio 2",
      active: true,
      floorState: "COOKING",
      orderId: "ord-2",
      orderNumber: "ORD-2002",
      orderStatus: "OPEN",
      orderSource: "POS",
      kitchenStatus: "PREPARING",
      paymentStatus: "UNPAID",
      itemCount: 2,
      grandTotal: 504,
      paidAmount: 0,
      balanceDue: 504,
      customerName: null,
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [
        {
          id: "line-1",
          menuItemId: "MENU-1",
          name: "Paneer Butter Masala",
          quantity: 2,
          price: 240,
          lineTotal: 504,
        },
      ],
    },
    {
      tableId: "tbl-3",
      tableCode: "T03",
      tableLabel: "Booth 3",
      active: true,
      floorState: "READY",
      orderId: "ord-3",
      orderNumber: "ORD-2003",
      orderStatus: "OPEN",
      orderSource: "QR_CUSTOMER",
      kitchenStatus: "READY",
      paymentStatus: "UNPAID",
      itemCount: 1,
      grandTotal: 336,
      paidAmount: 0,
      balanceDue: 336,
      customerName: "Asha",
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [
        {
          id: "line-2",
          menuItemId: "MENU-2",
          name: "Butter Chicken",
          quantity: 1,
          price: 320,
          lineTotal: 336,
        },
      ],
    },
    {
      tableId: "tbl-4",
      tableCode: "T04",
      tableLabel: "Corner 4",
      active: true,
      floorState: "BILL_DUE",
      orderId: "ord-4",
      orderNumber: "ORD-2004",
      orderStatus: "OPEN",
      orderSource: "POS",
      kitchenStatus: "SERVED",
      paymentStatus: "UNPAID",
      itemCount: 1,
      grandTotal: 94.5,
      paidAmount: 0,
      balanceDue: 94.5,
      customerName: null,
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [],
    },
  ];
}

describe("WaiterFloorPage & WaiterOrderSheet", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    window.localStorage.clear();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useAuthStore.setState({
      accessToken: "waiter-jwt",
      tenantId: "hotel-1",
      user: { id: "u-waiter", name: "Ramesh", role: "WAITER" },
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

  it("renders live tables from /tables/live, filters by All/Free/Cooking/Ready/Bill Due, and works at 360px & 820px", async () => {
    const tables = makeLiveTables();
    const getSpy = vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tables/live") {
        return { data: tables };
      }
      if (url === "/kitchen/orders") {
        return { data: [] };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 360,
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() =>
      expect(screen.getByTestId("waiter-table-card-T01")).toBeTruthy(),
    );
    expect(getSpy).toHaveBeenCalledWith("/tables/live", {
      signal: expect.any(AbortSignal),
    });

    expect(screen.getByTestId("waiter-table-card-T01").textContent).toContain("Free");
    expect(screen.getByTestId("waiter-table-card-T02").textContent).toContain("Cooking");
    expect(screen.getByTestId("waiter-table-card-T03").textContent).toContain("Ready");
    expect(screen.getByTestId("waiter-table-card-T04").textContent).toContain("Bill Due");

    const filterGroup = screen.getByRole("group", {
      name: "Filter tables by floor status",
    });

    fireEvent.click(within(filterGroup).getByRole("button", { name: /^Free\b/i }));
    expect(screen.getByTestId("waiter-table-card-T01")).toBeTruthy();
    expect(screen.queryByTestId("waiter-table-card-T02")).toBeNull();

    fireEvent.click(within(filterGroup).getByRole("button", { name: /^Cooking\b/i }));
    expect(screen.getByTestId("waiter-table-card-T02")).toBeTruthy();
    expect(screen.queryByTestId("waiter-table-card-T01")).toBeNull();

    fireEvent.click(within(filterGroup).getByRole("button", { name: /^Ready\b/i }));
    expect(screen.getByTestId("waiter-table-card-T03")).toBeTruthy();

    fireEvent.click(within(filterGroup).getByRole("button", { name: /^Bill Due\b/i }));
    expect(screen.getByTestId("waiter-table-card-T04")).toBeTruthy();

    fireEvent.click(within(filterGroup).getByRole("button", { name: /^All\b/i }));
    expect(screen.getByTestId("waiter-tables-grid")).toBeTruthy();
    expect(
      document.documentElement.scrollWidth <= window.innerWidth,
    ).toBe(true);

    // Tablet 820px keeps table grid & side order sheet both mounted with zero overflow
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 820,
    });
    expect(screen.getByTestId("waiter-table-card-T01")).toBeTruthy();
    expect(
      document.documentElement.scrollWidth <= window.innerWidth,
    ).toBe(true);
  });

  it("creates a new DINE_IN order (POST /orders) from a Free table with search, category, veg toggle & +/- controls", async () => {
    const tables = makeLiveTables();
    let t01Ordered = false;

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tables/live") {
        if (!t01Ordered) return { data: tables };
        return {
          data: tables.map((t) =>
            t.tableCode === "T01"
              ? {
                  ...t,
                  floorState: "COOKING",
                  orderId: "ord-new-1",
                  orderNumber: "ORD-9001",
                  orderStatus: "OPEN",
                  orderSource: "POS",
                  kitchenStatus: "QUEUED",
                  paymentStatus: "UNPAID",
                  itemCount: 2,
                  grandTotal: 480,
                  balanceDue: 480,
                }
              : t,
          ),
        };
      }
      if (url === "/menu/items/all") {
        return { data: SAMPLE_MENU_ITEMS };
      }
      if (url === "/kitchen/orders") {
        return { data: [] };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    const postSpy = vi.spyOn(apiClient, "post").mockImplementation(async (url) => {
      if (url === "/orders") {
        t01Ordered = true;
        return {
          status: 201,
          data: {
            id: "ord-new-1",
            orderNumber: "ORD-9001",
            status: "OPEN",
            paymentStatus: "UNPAID",
            orderSource: "POS",
            tableCode: "T01",
            kitchenStatus: "QUEUED",
            subtotal: 480,
            discountTotal: 0,
            taxTotal: 24,
            grandTotal: 504,
            createdBy: "u-waiter",
            createdAt: TIMESTAMP,
            updatedAt: TIMESTAMP,
            items: [
              {
                id: "l-1",
                menuItemId: "MENU-1",
                name: "Paneer Butter Masala",
                price: 240,
                quantity: 2,
                discount: 0,
                cgst: 12,
                sgst: 12,
                vat: 0,
                lineTotal: 504,
              },
            ],
          },
        };
      }
      throw new Error(`Unexpected POST ${url}`);
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() =>
      expect(screen.getByTestId("waiter-table-card-T01")).toBeTruthy(),
    );
    expect(screen.getByTestId("waiter-table-seats-T01").textContent).toBe("0/4 seats");
    fireEvent.click(screen.getByTestId("waiter-table-card-T01"));

    // Clean drawer displays Chair Occupancy & Setup synced live with the floor card
    const sheet = await screen.findByTestId("waiter-order-sheet");
    expect(within(sheet).getByTestId("waiter-chair-setup")).toBeTruthy();
    fireEvent.click(within(sheet).getByTestId("waiter-chair-btn-2"));
    expect(screen.getByTestId("waiter-table-seats-T01").textContent).toBe("2/4 seats");

    fireEvent.click(within(sheet).getByTestId("waiter-chairs-inc-btn"));
    expect(within(sheet).getByTestId("waiter-chairs-count-label").textContent).toBe("5 Chairs");
    expect(screen.getByTestId("waiter-table-seats-T01").textContent).toBe("2/5 seats");

    // Click "Take Table Order" in fixed drawer footer to open full-page Menu & KOT Order
    fireEvent.click(within(sheet).getByTestId("waiter-take-order-btn"));

    const menuView = await screen.findByTestId("waiter-menu-view");
    await waitFor(() =>
      expect(within(menuView).getByTestId("waiter-menu-item-MENU-1")).toBeTruthy(),
    );

    // Unavailable item cannot be incremented
    const soldOutBtn = within(menuView).getByTestId("waiter-menu-item-MENU-4") as HTMLButtonElement;
    expect(soldOutBtn.disabled).toBe(true);

    // Veg filter hides Butter Chicken
    fireEvent.click(within(menuView).getByRole("button", { name: "Veg" }));
    expect(within(menuView).queryByTestId("waiter-menu-item-MENU-2")).toBeNull();

    // Category filter Beverages shows Fresh Lime Soda
    fireEvent.click(within(menuView).getByRole("tab", { name: "Beverages" }));
    expect(within(menuView).getByTestId("waiter-menu-item-MENU-3")).toBeTruthy();
    expect(within(menuView).queryByTestId("waiter-menu-item-MENU-1")).toBeNull();

    fireEvent.click(within(menuView).getByRole("tab", { name: "All" }));

    // Add 2x Paneer Butter Masala
    fireEvent.click(within(menuView).getByTestId("waiter-menu-item-MENU-1"));
    fireEvent.click(within(menuView).getByTestId("waiter-qty-inc-MENU-1"));
    expect(within(menuView).getByTestId("waiter-qty-val-MENU-1").textContent).toBe("2");

    const submitBtn = within(menuView).getByTestId("waiter-submit-order-btn") as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(false);
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/orders",
        {
          orderType: "DINE_IN",
          tableCode: "T01",
          items: [{ menuItemId: "MENU-1", quantity: 2 }],
          payments: [],
        },
        {
          headers: {
            "Idempotency-Key": expect.any(String),
          },
        },
      );
    });

    await waitFor(() =>
      expect(screen.getByTestId("waiter-table-card-T01").textContent).toContain(
        "Cooking",
      ),
    );
  });

  it("creates a new order round for an occupied table with only the newly added items", async () => {
    const tables = makeLiveTables();
    const existingOrder = {
      id: "ord-2",
      orderNumber: "ORD-2002",
      status: "OPEN",
      paymentStatus: "UNPAID",
      orderSource: "POS",
      tableCode: "T02",
      kitchenStatus: "PREPARING",
      subtotal: 480,
      discountTotal: 0,
      taxTotal: 24,
      grandTotal: 504,
      createdBy: "u-waiter",
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [
        {
          id: "line-1",
          menuItemId: "MENU-1",
          name: "Paneer Butter Masala",
          price: 240,
          quantity: 2,
          discount: 0,
          cgst: 12,
          sgst: 12,
          vat: 0,
          lineTotal: 504,
        },
      ],
    };

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tables/live") return { data: tables };
      if (url === "/menu/items/all") return { data: SAMPLE_MENU_ITEMS };
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/orders") {
        return {
          data: {
            content: [existingOrder],
            totalPages: 1,
            totalElements: 1,
            number: 0,
            size: 100,
          },
        };
      }
      if (url === "/orders/ord-2") return { data: existingOrder };
      throw new Error(`Unexpected GET ${url}`);
    });

    const postSpy = vi.spyOn(apiClient, "post").mockResolvedValue({
      data: {
        ...existingOrder,
        id: "ord-2-round-1",
        orderNumber: "ORD-2002-R1",
        subtotal: 330,
        taxTotal: 16.5,
        grandTotal: 346.5,
        items: [
          {
            id: "line-2",
            menuItemId: "MENU-1",
            name: "Paneer Butter Masala",
            price: 240,
            quantity: 1,
            discount: 0,
            cgst: 12,
            sgst: 12,
            vat: 0,
            lineTotal: 264,
          },
          {
            id: "line-3",
            menuItemId: "MENU-3",
            name: "Fresh Lime Soda",
            price: 90,
            quantity: 1,
            discount: 0,
            cgst: 2.25,
            sgst: 2.25,
            vat: 0,
            lineTotal: 94.5,
          },
        ],
      },
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() =>
      expect(screen.getByTestId("waiter-table-card-T02")).toBeTruthy(),
    );
    fireEvent.click(screen.getByTestId("waiter-table-card-T02"));

    await waitFor(() => {
      const sheet = screen.getByTestId("waiter-order-sheet");
      expect(within(sheet).getByText("2×")).toBeTruthy();
      expect(within(sheet).queryByTestId("waiter-drawer-add-more-btn")).toBeNull();
      expect(screen.queryByTestId("waiter-filter-calls-shortcut")).toBeNull();
      expect(
        (within(sheet).getByTestId("waiter-receive-payment-btn") as HTMLButtonElement).disabled,
      ).toBe(true);
    });

    // Click "+ Add Items" inside the clean occupied-table drawer to open Menu & KOT Order
    fireEvent.click(screen.getByTestId("waiter-drawer-add-items-btn"));
    const menuView = await screen.findByTestId("waiter-menu-view");
    await waitFor(() =>
      expect(within(menuView).getByTestId("waiter-menu-item-MENU-1")).toBeTruthy(),
    );

    // Add 1 more Paneer Butter Masala and 1 Fresh Lime Soda as a new KOT round
    fireEvent.click(within(menuView).getByTestId("waiter-menu-item-MENU-1"));
    fireEvent.click(within(menuView).getByTestId("waiter-menu-item-MENU-3"));

    fireEvent.click(within(menuView).getByTestId("waiter-submit-order-btn"));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/orders",
        {
          orderType: "DINE_IN",
          tableCode: "T02",
          items: [
            { menuItemId: "MENU-1", quantity: 1 },
            { menuItemId: "MENU-3", quantity: 1 },
          ],
          payments: [],
        },
        {
          headers: {
            "Idempotency-Key": expect.any(String),
          },
        },
      );
    });
  });

  it("switches to Ready to Serve tab and calls PATCH kitchen item status with SERVED (disabled while mutating)", async () => {
    let tables = makeLiveTables();
    let readyTickets: waiterApi.WaiterKitchenTicket[] = [
      {
        id: "ord-3",
        orderNumber: "ORD-2003",
        kitchenStatus: "READY",
        createdAt: TIMESTAMP,
        orderSource: "QR_CUSTOMER",
        tableCode: "T03",
        tableLabel: "Booth 3",
        items: [{ id: "k-1", name: "Butter Chicken", quantity: 1, kitchenStatus: "READY" }],
      },
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tables/live") return { data: tables };
      if (url === "/kitchen/orders") return { data: readyTickets };
      throw new Error(`Unexpected GET ${url}`);
    });

    let resolveServe!: (value: unknown) => void;
    const patchSpy = vi.spyOn(apiClient, "patch").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveServe = resolve;
        }),
    );

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() =>
      expect(screen.getByTestId("waiter-tab-ready").textContent).toContain("1"),
    );

    fireEvent.click(screen.getByTestId("waiter-tab-ready"));

    const readyCard = await screen.findByTestId("waiter-ready-card-ord-3");
    expect(readyCard.textContent).toContain("T03");
    expect(readyCard.textContent).toContain("Butter Chicken");

    const markServedBtn = screen.getByTestId(
      "waiter-ready-serve-item-k-1",
    ) as HTMLButtonElement;
    fireEvent.click(markServedBtn);

    await waitFor(() => expect(markServedBtn.disabled).toBe(true));
    expect(patchSpy).toHaveBeenCalledTimes(1);
    expect(patchSpy.mock.calls[0]?.[0]).toBe("/kitchen/orders/ord-3/items/k-1/status");
    expect(patchSpy.mock.calls[0]?.[1]).toEqual({ kitchenStatus: "SERVED" });

    readyTickets = [];
    tables = tables.map((t) =>
      t.tableCode === "T03"
        ? { ...t, floorState: "BILL_DUE", kitchenStatus: "SERVED" }
        : t,
    );

    resolveServe({
      data: {
        id: "ord-3",
        orderNumber: "ORD-2003",
        kitchenStatus: "SERVED",
        createdAt: TIMESTAMP,
        tableCode: "T03",
        items: [{ id: "k-1", name: "Butter Chicken", quantity: 1, kitchenStatus: "SERVED" }],
      },
    });

    fireEvent.click(screen.getByTestId("waiter-tab-tables"));

    await waitFor(() => {
      expect(screen.getByTestId("waiter-table-card-T03").textContent).toContain(
        "Bill Due",
      );
    });
  });

  it("renders Live Sync ticker, toggles chime button, and opens Menu & KOT view from Menu / KOT shortcut", async () => {
    const tables = makeLiveTables();
    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tables/live") return { data: tables };
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/menu/items/all") return { data: SAMPLE_MENU_ITEMS };
      throw new Error(`Unexpected GET ${url}`);
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() =>
      expect(screen.getByTestId("waiter-table-card-T01")).toBeTruthy(),
    );

    expect(screen.getByTestId("waiter-live-sync-ticker").textContent).toContain(
      "hotel:hotel-1:orders",
    );

    const chimeBtn = screen.getByRole("button", { name: "Mute ready chime" });
    expect(chimeBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(chimeBtn);
    expect(
      screen.getByRole("button", { name: "Enable ready chime" }).getAttribute("aria-pressed"),
    ).toBe("false");

    fireEvent.click(
      screen.getByRole("button", { name: "Open Menu and KOT order picker" }),
    );
    const menuView = await screen.findByTestId("waiter-menu-view");
    expect(menuView.textContent).toContain("Menu & KOT Order");
    await waitFor(() =>
      expect(menuView.textContent).toContain("Paneer Butter Masala"),
    );

    fireEvent.click(within(menuView).getByRole("button", { name: "Floor" }));
    expect(screen.getByTestId("waiter-tables-grid")).toBeTruthy();
  });

  it("falls back cleanly to GET /tables + GET /orders when /tables/live returns 500 INTERNAL_ERROR", async () => {
    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tables/live") {
        const err = new axios.AxiosError(
          "Internal Error",
          "ERR_BAD_RESPONSE",
          undefined,
          undefined,
          {
            status: 500,
            statusText: "Internal Server Error",
            headers: {},
            config: {} as never,
            data: { code: "INTERNAL_ERROR", message: "An unexpected error occurred" },
          },
        );
        throw err;
      }
      if (url === "/tables") {
        return {
          data: [
            { id: "t1", tableCode: "T01", label: "Window Booth", active: true },
            { id: "t2", tableCode: "T04", label: "Garden Patio", active: true },
          ],
        };
      }
      if (url === "/orders") {
        return {
          data: {
            content: [
              {
                id: "ord-t01",
                orderNumber: "KOT-1041",
                status: "OPEN",
                paymentStatus: "UNPAID",
                subtotal: 300,
                discountTotal: 0,
                taxTotal: 15,
                grandTotal: 315,
                createdAt: TIMESTAMP,
                updatedAt: TIMESTAMP,
                orderSource: "POS",
                tableCode: "T01",
                tableLabel: "Window Booth",
                kitchenStatus: "READY",
                items: [
                  {
                    id: "li-1",
                    menuItemId: "MENU-1",
                    name: "Paneer Butter Masala",
                    price: 300,
                    quantity: 1,
                    discount: 0,
                    cgst: 7.5,
                    sgst: 7.5,
                    vat: 0,
                    lineTotal: 315,
                  },
                ],
              },
            ],
          },
        };
      }
      if (url === "/kitchen/orders") {
        return { data: [] };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() =>
      expect(screen.getByTestId("waiter-table-card-T01")).toBeTruthy(),
    );
    expect(screen.getByTestId("waiter-table-card-T01").textContent).toContain(
      "Ready to Serve",
    );
    expect(screen.getByTestId("waiter-table-card-T04").textContent).toContain(
      "Free",
    );
  });

  it("renders Customer Calls tab & enables Receive Payment ONLY after SERVED (settling via POST /orders/{id}/payments)", async () => {
    let tables = makeLiveTables();
    const servedOrder = {
      id: "ord-4",
      orderNumber: "ORD-2004",
      status: "OPEN",
      paymentStatus: "UNPAID",
      orderSource: "POS",
      tableCode: "T04",
      kitchenStatus: "SERVED",
      subtotal: 90,
      discountTotal: 0,
      taxTotal: 4.5,
      grandTotal: 94.5,
      createdBy: "u-waiter",
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [
        {
          id: "line-4",
          menuItemId: "MENU-3",
          name: "Fresh Lime Soda",
          price: 90,
          quantity: 1,
          discount: 0,
          cgst: 2.25,
          sgst: 2.25,
          vat: 0,
          lineTotal: 94.5,
        },
      ],
    };

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tables/live") return { data: tables };
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/orders") {
        return {
          data: {
            content: [servedOrder],
            totalPages: 1,
            totalElements: 1,
            number: 0,
            size: 100,
          },
        };
      }
      if (url === "/orders/ord-4") return { data: servedOrder };
      throw new Error(`Unexpected GET ${url}`);
    });

    const postSpy = vi.spyOn(apiClient, "post").mockImplementation(async (url) => {
      if (url === "/orders/ord-4/payments") {
        tables = tables.map((t) =>
          t.tableCode === "T04"
            ? {
                ...t,
                floorState: "FREE",
                orderId: null,
                orderNumber: null,
                orderStatus: null,
                kitchenStatus: null,
                paymentStatus: null,
                itemCount: 0,
                grandTotal: 0,
                balanceDue: 0,
                items: [],
              }
            : t,
        );
        return {
          data: {
            id: "pay-1",
            orderId: "ord-4",
            method: "UPI",
            amount: 94.5,
            referenceNo: "UTR123",
            createdAt: TIMESTAMP,
            paymentStatus: "PAID",
            openCashDrawer: false,
          },
        };
      }
      throw new Error(`Unexpected POST ${url}`);
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() =>
      expect(screen.getByTestId("waiter-table-card-T04")).toBeTruthy(),
    );

    // Header has Customer Calls tab & renders live queue panel
    fireEvent.click(screen.getByTestId("waiter-tab-calls"));
    expect(screen.getByTestId("waiter-calls-section").textContent).toContain(
      "Customer Assistance Calls",
    );

    // Switch back to Live Tables and open SERVED table T04
    fireEvent.click(screen.getByTestId("waiter-tab-tables"));
    fireEvent.click(screen.getByTestId("waiter-table-card-T04"));

    const receiveBtn = await screen.findByTestId("waiter-receive-payment-btn");
    await waitFor(() =>
      expect((receiveBtn as HTMLButtonElement).disabled).toBe(false),
    );

    fireEvent.click(receiveBtn);
    const modal = await screen.findByTestId("waiter-payment-modal");
    expect(modal.textContent).toContain("Payment Settlement");

    fireEvent.change(within(modal).getByLabelText("UPI reference number"), {
      target: { value: "UTR123" },
    });
    fireEvent.click(within(modal).getByTestId("waiter-confirm-payment-btn"));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/orders/ord-4/payments",
        {
          method: "UPI",
          amount: 94.5,
          referenceNo: "UTR123",
        },
        {
          headers: {
            "Idempotency-Key": expect.any(String),
          },
        },
      );
    });

    await waitFor(() =>
      expect(screen.getByTestId("waiter-table-seats-T04").textContent).toBe(
        "0/4 seats",
      ),
    );
  });
});
