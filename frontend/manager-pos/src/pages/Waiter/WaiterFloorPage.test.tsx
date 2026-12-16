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
import type { OrderView } from "../Table_Management/Types/Orders";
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
    let createdOrder: OrderView | null = null;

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
                  items: [
                    {
                      id: "l-1",
                      menuItemId: "MENU-1",
                      name: "Paneer Butter Masala",
                      quantity: 2,
                      price: 240,
                      lineTotal: 504,
                    },
                  ],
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
      if (url === "/orders") {
        return {
          data: {
            content: createdOrder ? [createdOrder] : [],
            totalPages: 1,
            totalElements: createdOrder ? 1 : 0,
            number: 0,
            size: 100,
          },
        };
      }
      if (url === "/orders/ord-new-1" && createdOrder) {
        return { data: createdOrder };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    const postSpy = vi.spyOn(apiClient, "post").mockImplementation(async (url) => {
      if (url === "/orders") {
        t01Ordered = true;
        createdOrder = {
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
        };
        return {
          status: 201,
          data: createdOrder,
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
    expect(screen.getByTestId("waiter-table-seats-T01").textContent).toBe("1/4 seats");
    fireEvent.click(within(sheet).getByTestId("waiter-chair-btn-4"));
    expect(screen.getByTestId("waiter-table-seats-T01").textContent).toBe("2/4 seats");

    fireEvent.click(within(sheet).getByTestId("waiter-chairs-inc-btn"));
    expect(within(sheet).getByTestId("waiter-chairs-count-label").textContent).toBe("5 Chairs");
    expect(screen.getByTestId("waiter-table-seats-T01").textContent).toBe("2/5 seats");

    fireEvent.click(within(sheet).getByRole("button", { name: "Close table order sheet" }));
    fireEvent.click(screen.getByTestId("waiter-table-card-T01"));
    const reopenedSheet = await screen.findByTestId("waiter-order-sheet");
    expect(within(reopenedSheet).getByTestId("waiter-chair-btn-2")).toHaveAttribute("aria-pressed", "true");
    expect(within(reopenedSheet).getByTestId("waiter-chair-btn-4")).toHaveAttribute("aria-pressed", "true");

    // Click "Take Table Order" in fixed drawer footer to open full-page Menu & KOT Order
    fireEvent.click(within(reopenedSheet).getByTestId("waiter-take-order-btn"));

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
    fireEvent.click(screen.getByTestId("waiter-table-card-T01"));
    const returnedTableSheet = await screen.findByTestId("waiter-order-sheet");
    await waitFor(() => {
      expect(returnedTableSheet.textContent).toContain("ORD-9001");
      expect(returnedTableSheet.textContent).toContain("Paneer Butter Masala");
    });
  });

  it("creates a distinct order for every waiter menu submission at an occupied table", async () => {
    const tables = makeLiveTables();
    const existingOrder: OrderView = {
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

    const createdOrders: OrderView[] = [];
    const postSpy = vi.spyOn(apiClient, "post").mockImplementation(async (url, payload) => {
      if (url !== "/orders") throw new Error(`Unexpected POST ${url}`);
      const items = (payload as { items: Array<{ menuItemId: string; quantity: number }> }).items;
      const id = `ord-new-${createdOrders.length + 1}`;
      const orderNumber = `ORD-NEW-${createdOrders.length + 1}`;
      const itemsById = new Map(SAMPLE_MENU_ITEMS.map((item) => [item.id, item]));
      const order: OrderView = {
        ...existingOrder,
        id,
        orderNumber,
        items: items.map((line, index) => {
          const menuItem = itemsById.get(line.menuItemId)!;
          return {
            id: `${id}-line-${index + 1}`,
            menuItemId: line.menuItemId,
            name: menuItem.name,
            price: menuItem.price,
            quantity: line.quantity,
            discount: 0,
            cgst: 0,
            sgst: 0,
            vat: 0,
            lineTotal: menuItem.price * line.quantity,
          };
        }),
      };
      createdOrders.push(order);
      return { status: 201, data: order };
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
    });

    // Click "+ Add Items" inside the clean occupied-table drawer to open Menu & KOT Order
    fireEvent.click(screen.getByTestId("waiter-drawer-add-items-btn"));
    const menuView = await screen.findByTestId("waiter-menu-view");
    await waitFor(() =>
      expect(within(menuView).getByTestId("waiter-menu-item-MENU-1")).toBeTruthy(),
    );

    // The new submission is posted as its own order even though T02 is occupied.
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
        { headers: { "Idempotency-Key": expect.any(String) } },
      );
    });

    const firstSubmissionKey = postSpy.mock.calls[0]?.[2]?.headers?.["Idempotency-Key"];
    await waitFor(() => expect(screen.queryByTestId("waiter-menu-view")).toBeNull());
    fireEvent.click(screen.getByTestId("waiter-table-card-T02"));
    const returnedSheet = await screen.findByTestId("waiter-order-sheet");
    fireEvent.click(within(returnedSheet).getByTestId("waiter-drawer-add-items-btn"));
    const secondMenu = await screen.findByTestId("waiter-menu-view");
    fireEvent.click(within(secondMenu).getByTestId("waiter-menu-item-MENU-2"));
    fireEvent.click(within(secondMenu).getByTestId("waiter-submit-order-btn"));

    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(2));
    expect(createdOrders.map((order) => order.id)).toEqual(["ord-new-1", "ord-new-2"]);
    expect(postSpy.mock.calls[1]?.[1]).toMatchObject({
      tableCode: "T02",
      items: [{ menuItemId: "MENU-2", quantity: 1 }],
    });
    expect(postSpy.mock.calls[1]?.[2]?.headers?.["Idempotency-Key"]).not.toBe(firstSubmissionKey);
  });

  it("does not show a previous paid order when a freed table gets a new order", async () => {
    const oldPaidOrder: OrderView = {
      id: "ord-old",
      orderNumber: "ORD-OLD",
      status: "OPEN",
      paymentStatus: "PAID",
      orderSource: "POS",
      tableCode: "T01",
      kitchenStatus: "SERVED",
      subtotal: 40,
      discountTotal: 0,
      taxTotal: 2,
      grandTotal: 42,
      paidAmount: 42,
      balanceDue: 0,
      createdBy: "u-waiter",
      createdAt: "2026-12-14T08:00:00.000Z",
      updatedAt: TIMESTAMP,
      items: [
        {
          id: "old-line",
          menuItemId: "MENU-1",
          name: "Previous Table Dish",
          price: 40,
          quantity: 1,
          discount: 0,
          cgst: 1,
          sgst: 1,
          vat: 0,
          lineTotal: 42,
        },
      ],
    };
    const currentOrder: OrderView = {
      ...oldPaidOrder,
      id: "ord-current",
      orderNumber: "ORD-CURRENT",
      paymentStatus: "UNPAID",
      kitchenStatus: "QUEUED",
      subtotal: 90,
      taxTotal: 4.5,
      grandTotal: 94.5,
      paidAmount: 0,
      balanceDue: 94.5,
      createdAt: TIMESTAMP,
      items: [
        {
          ...oldPaidOrder.items[0],
          id: "current-line",
          name: "Butter Chicken",
          price: 90,
          quantity: 1,
          lineTotal: 94.5,
        },
      ],
    };
    const tables = makeLiveTables().map((table) =>
      table.tableCode === "T01"
        ? {
            ...table,
            floorState: "COOKING" as const,
            orderId: currentOrder.id,
            orderNumber: currentOrder.orderNumber,
            orderStatus: "OPEN" as const,
            paymentStatus: "UNPAID" as const,
            kitchenStatus: "QUEUED" as const,
            itemCount: 1,
            grandTotal: currentOrder.grandTotal,
            balanceDue: currentOrder.balanceDue,
            items: [{ id: "current-line", menuItemId: "MENU-2", name: "Butter Chicken", quantity: 1, price: 90, lineTotal: 94.5 }],
          }
        : table,
    );
    const tickets: waiterApi.WaiterKitchenTicket[] = [
      {
        id: "old-ticket",
        orderId: oldPaidOrder.id,
        orderNumber: oldPaidOrder.orderNumber,
        kitchenStatus: "SERVED",
        createdAt: oldPaidOrder.createdAt!,
        tableCode: "T01",
        items: [{ id: "old-served-item", name: "Previous Table Dish", quantity: 1, kitchenStatus: "SERVED" }],
      },
      {
        id: "current-ticket",
        orderId: currentOrder.id,
        orderNumber: currentOrder.orderNumber,
        kitchenStatus: "QUEUED",
        createdAt: currentOrder.createdAt!,
        tableCode: "T01",
        items: [{ id: "current-item", name: "Butter Chicken", quantity: 1, kitchenStatus: "QUEUED" }],
      },
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tables/live") return { data: tables };
      if (url === "/kitchen/orders") return { data: tickets };
      if (url === "/orders") {
        return {
          data: { content: [oldPaidOrder, currentOrder], totalPages: 1, totalElements: 2, number: 0, size: 100 },
        };
      }
      if (url === `/orders/${currentOrder.id}`) return { data: currentOrder };
      throw new Error(`Unexpected GET ${url}`);
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => expect(screen.getByTestId("waiter-table-card-T01")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("waiter-table-card-T01"));
    const sheet = await screen.findByTestId("waiter-order-sheet");
    await waitFor(() =>
      expect(within(sheet).getByTestId("waiter-kitchen-order-ord-current")).toBeInTheDocument(),
    );

    expect(within(sheet).queryByTestId("waiter-kitchen-order-ord-old")).toBeNull();
    expect(sheet.textContent).toContain("Butter Chicken");
    expect(sheet.textContent).not.toContain("Previous Table Dish");
    expect(sheet.textContent).not.toContain("ORD-OLD");
  });

  it("groups items by order ID and only enables payment for served orders", async () => {
    const order: OrderView = {
      id: "ord-2",
      orderNumber: "ORD-2002",
      status: "OPEN",
      paymentStatus: "UNPAID",
      orderSource: "POS",
      tableCode: "T02",
      kitchenStatus: "SERVED",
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
    const queuedOrder = {
      ...order,
      id: "ord-3",
      orderNumber: "ORD-2003",
      kitchenStatus: "QUEUED",
      subtotal: 90,
      taxTotal: 4.5,
      grandTotal: 94.5,
      items: [
        {
          ...order.items[0],
          id: "line-queued",
          name: "Fresh Lime Soda",
          price: 90,
          quantity: 1,
          lineTotal: 94.5,
        },
      ],
    };
    const tickets: waiterApi.WaiterKitchenTicket[] = [
      {
        id: "ticket-queued",
        orderId: "ord-3",
        orderNumber: "ORD-2003",
        kitchenStatus: "QUEUED",
        createdAt: TIMESTAMP,
        tableCode: "T02",
        items: [
          {
            id: "queued-item",
            name: "Fresh Lime Soda",
            quantity: 1,
            kitchenStatus: "QUEUED",
          },
        ],
      },
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tables/live") return { data: makeLiveTables() };
      if (url === "/kitchen/orders") return { data: tickets };
      if (url === "/orders") {
        return {
          data: {
            content: [order, queuedOrder],
            totalPages: 1,
            totalElements: 2,
            number: 0,
            size: 100,
          },
        };
      }
      if (url === "/orders/ord-2") return { data: order };
      throw new Error("Unexpected GET " + url);
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() =>
      expect(screen.getByTestId("waiter-table-card-T02")).toBeTruthy(),
    );
    fireEvent.click(screen.getByTestId("waiter-table-card-T02"));

    const sheet = await screen.findByTestId("waiter-order-sheet");
    await waitFor(() =>
      expect(within(sheet).getByTestId("waiter-kitchen-ticket-ticket-queued")).toBeInTheDocument(),
    );
    expect(within(sheet).getByTestId("waiter-kitchen-order-ord-2")).toBeInTheDocument();
    expect(within(sheet).getByTestId("waiter-kitchen-order-ord-3")).toBeInTheDocument();
    expect(within(sheet).getByTestId("waiter-kitchen-ticket-served-order-ord-2")).toBeInTheDocument();
    expect(sheet.textContent).toContain("Fresh Lime Soda");
    expect(sheet.textContent).toContain("Paneer Butter Masala");
    expect(sheet.textContent).toContain("Served");

    const servedOrderPaymentButton = within(sheet).getByTestId("waiter-order-payment-btn-ord-2");
    const cookingOrderPaymentButton = within(sheet).getByTestId("waiter-order-payment-btn-ord-3");
    expect(servedOrderPaymentButton).toBeEnabled();
    expect(cookingOrderPaymentButton).toBeDisabled();
    expect(within(sheet).getByTestId("waiter-bottom-order-payment-btn")).toBeEnabled();

    fireEvent.click(within(sheet).getByTestId("waiter-bottom-order-payment-btn"));
    const orderPicker = await screen.findByTestId("waiter-served-order-picker");
    fireEvent.click(within(orderPicker).getByRole("checkbox", { name: "Select order #ORD-2002" }));
    fireEvent.click(within(orderPicker).getByTestId("waiter-continue-selected-payment-orders"));
    const paymentModal = await screen.findByTestId("waiter-payment-modal");
    expect(paymentModal.textContent).toContain("ORD-2002");
    expect(paymentModal.textContent).toContain("504");
    expect(paymentModal.textContent).not.toContain("ORD-2003");

    fireEvent.click(within(paymentModal).getByLabelText("Close payment settlement modal"));
    fireEvent.click(servedOrderPaymentButton);
    const individualPaymentModal = await screen.findByTestId("waiter-payment-modal");
    expect(individualPaymentModal.textContent).toContain("ORD-2002");
    expect(individualPaymentModal.textContent).toContain("504");
    expect(individualPaymentModal.textContent).not.toContain("ORD-2003");
  });

  it("serves all ready items in one order with a single order-level action", async () => {
    const tables = makeLiveTables();
    const order = {
      id: "ord-2",
      orderNumber: "ORD-2002",
      status: "OPEN",
      paymentStatus: "UNPAID",
      orderSource: "POS",
      tableCode: "T02",
      kitchenStatus: "READY",
      subtotal: 480,
      discountTotal: 0,
      taxTotal: 24,
      grandTotal: 504,
      createdBy: "u-waiter",
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [],
    };
    let tickets: waiterApi.WaiterKitchenTicket[] = [
      {
        id: "ticket-1",
        orderId: "ord-2",
        orderNumber: "ORD-2002",
        kitchenStatus: "READY",
        createdAt: TIMESTAMP,
        tableCode: "T02",
        items: [
          { id: "ready-1", name: "Paneer Butter Masala", quantity: 1, kitchenStatus: "READY" },
          { id: "ready-2", name: "Fresh Lime Soda", quantity: 1, kitchenStatus: "READY" },
        ],
      },
      {
        id: "ticket-2",
        orderId: "ord-2",
        orderNumber: "ORD-2002",
        kitchenStatus: "READY",
        createdAt: TIMESTAMP,
        tableCode: "T02",
        items: [
          { id: "ready-3", name: "Butter Chicken", quantity: 1, kitchenStatus: "READY" },
        ],
      },
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tables/live") return { data: tables };
      if (url === "/kitchen/orders") return { data: tickets };
      if (url === "/orders") {
        return {
          data: { content: [order], totalPages: 1, totalElements: 1, number: 0, size: 100 },
        };
      }
      if (url === "/orders/ord-2") return { data: order };
      throw new Error(`Unexpected GET ${url}`);
    });

    const patchSpy = vi.spyOn(apiClient, "patch").mockImplementation(async (url) => {
      const itemId = url.split("/items/")[1]?.split("/")[0];
      tickets = tickets.map((ticket) => {
        const items = ticket.items.map((item) =>
          item.id === itemId ? { ...item, kitchenStatus: "SERVED" as const } : item,
        );
        return {
          ...ticket,
          items,
          kitchenStatus: items.every((item) => item.kitchenStatus === "SERVED")
            ? "SERVED"
            : ticket.kitchenStatus,
        };
      });
      const ticketId = url.split("/kitchen/orders/")[1]?.split("/")[0];
      return { data: tickets.find((ticket) => ticket.id === ticketId) };
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });
    await waitFor(() => expect(screen.getByTestId("waiter-table-card-T02")).toBeTruthy());
    fireEvent.click(screen.getByTestId("waiter-table-card-T02"));

    const sheet = await screen.findByTestId("waiter-order-sheet");
    const serveAllButton = await within(sheet).findByTestId("waiter-serve-all-ord-2");
    fireEvent.click(serveAllButton);

    await waitFor(() => expect(patchSpy).toHaveBeenCalledTimes(3));
    expect(patchSpy).toHaveBeenNthCalledWith(
      1,
      "/kitchen/orders/ticket-1/items/ready-1/status",
      { kitchenStatus: "SERVED" },
      { signal: undefined },
    );
    expect(patchSpy).toHaveBeenNthCalledWith(
      2,
      "/kitchen/orders/ticket-1/items/ready-2/status",
      { kitchenStatus: "SERVED" },
      { signal: undefined },
    );
    expect(patchSpy).toHaveBeenNthCalledWith(
      3,
      "/kitchen/orders/ticket-2/items/ready-3/status",
      { kitchenStatus: "SERVED" },
      { signal: undefined },
    );
    await waitFor(() => expect(within(sheet).getByText("1 order(s) ready for payment")).toBeInTheDocument());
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

  it("puts the most recently updated ready items first in Ready to Serve", async () => {
    const tables = makeLiveTables().map((table) =>
      table.tableCode === "T02" || table.tableCode === "T03"
        ? { ...table, floorState: "READY" as const, kitchenStatus: "READY" as const }
        : table,
    );
    const readyTickets: waiterApi.WaiterKitchenTicket[] = [
      {
        id: "ord-3",
        orderId: "ord-3",
        orderNumber: "ORD-2003",
        kitchenStatus: "READY",
        createdAt: "2026-12-14T10:02:00.000Z",
        kitchenUpdatedAt: "2026-12-14T10:20:00.000Z",
        tableCode: "T03",
        items: [
          {
            id: "ready-new",
            name: "Butter Chicken",
            quantity: 1,
            kitchenStatus: "READY",
            kitchenUpdatedAt: "2026-12-14T10:20:00.000Z",
          },
          {
            id: "ready-middle",
            name: "Crispy Corn",
            quantity: 1,
            kitchenStatus: "READY",
            kitchenUpdatedAt: "2026-12-14T10:16:00.000Z",
          },
        ],
      },
      {
        id: "ord-2",
        orderId: "ord-2",
        orderNumber: "ORD-2002",
        kitchenStatus: "READY",
        createdAt: "2026-12-14T10:01:00.000Z",
        kitchenUpdatedAt: "2026-12-14T10:10:00.000Z",
        tableCode: "T02",
        items: [{ id: "ready-old", name: "Paneer Butter Masala", quantity: 1, kitchenStatus: "READY" }],
      },
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tables/live") return { data: tables };
      if (url === "/kitchen/orders") return { data: readyTickets };
      throw new Error(`Unexpected GET ${url}`);
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() =>
      expect(screen.getByTestId("waiter-tab-ready").textContent).toContain("3"),
    );
    fireEvent.click(screen.getByTestId("waiter-tab-ready"));
    await screen.findByTestId("waiter-ready-card-ord-3");

    expect(
      screen
        .getAllByTestId(/^waiter-ready-card-/)
        .map((card) => card.getAttribute("data-testid")),
    ).toEqual(["waiter-ready-card-ord-3", "waiter-ready-card-ord-2"]);

    const mostRecentlyUpdatedCard = screen.getByTestId("waiter-ready-card-ord-3");
    expect(mostRecentlyUpdatedCard.textContent!.indexOf("Butter Chicken")).toBeLessThan(
      mostRecentlyUpdatedCard.textContent!.indexOf("Crispy Corn"),
    );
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

  it("settles multiple selected served orders together and keeps individual payment actions available", async () => {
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
    const secondServedOrder = {
      ...servedOrder,
      id: "ord-5",
      orderNumber: "ORD-2005",
      subtotal: 60,
      taxTotal: 3,
      grandTotal: 63,
      items: [
        {
          ...servedOrder.items[0],
          id: "line-5",
          name: "Second Table Order Item",
          price: 60,
          quantity: 1,
          cgst: 1.5,
          sgst: 1.5,
          lineTotal: 63,
        },
      ],
    };

    let currentOrders = [servedOrder, secondServedOrder];
    const servedTickets: waiterApi.WaiterKitchenTicket[] = [
      {
        id: "ticket-ord-4",
        orderId: "ord-4",
        orderNumber: "ORD-2004",
        kitchenStatus: "SERVED",
        createdAt: TIMESTAMP,
        tableCode: "T04",
        items: [
          { id: "served-item-4", name: "Fresh Lime Soda", quantity: 1, kitchenStatus: "SERVED" },
        ],
      },
      {
        id: "ticket-ord-5",
        orderId: "ord-5",
        orderNumber: "ORD-2005",
        kitchenStatus: "SERVED",
        createdAt: TIMESTAMP,
        tableCode: "T04",
        items: [
          { id: "served-item-5", name: "Second Table Order Item", quantity: 1, kitchenStatus: "SERVED" },
        ],
      },
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tables/live") return { data: tables };
      if (url === "/kitchen/orders") return { data: servedTickets };
      if (url === "/orders") {
        return {
          data: {
            content: currentOrders,
            totalPages: 1,
            totalElements: currentOrders.length,
            number: 0,
            size: 100,
          },
        };
      }
      if (url === "/orders/ord-4") {
        return { data: currentOrders.find((order) => order.id === "ord-4") };
      }
      if (url === "/orders/ord-5") {
        return { data: currentOrders.find((order) => order.id === "ord-5") };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    const postSpy = vi.spyOn(apiClient, "post").mockImplementation(async (url) => {
      const paidOrderId = url.match(/^\/orders\/([^/]+)\/payments$/)?.[1];
      if (paidOrderId) {
        const paidOrder = currentOrders.find((order) => order.id === paidOrderId)!;
        currentOrders = currentOrders.map((order) =>
          order.id === paidOrderId
            ? {
                ...order,
                paymentStatus: "PAID",
                paidAmount: order.grandTotal,
                balanceDue: 0,
              }
            : order,
        );
        const paidAmount = currentOrders
          .filter((order) => order.paymentStatus === "PAID")
          .reduce((total, order) => total + order.grandTotal, 0);
        const remainingAmount = currentOrders
          .filter((order) => order.paymentStatus !== "PAID")
          .reduce((total, order) => total + order.grandTotal, 0);
        tables = tables.map((table) =>
          table.tableCode !== "T04"
            ? table
            : remainingAmount === 0
              ? {
                  ...table,
                  floorState: "FREE",
                  orderId: null,
                  orderNumber: null,
                  orderStatus: null,
                  kitchenStatus: null,
                  paymentStatus: null,
                  itemCount: 0,
                  grandTotal: 0,
                  paidAmount: 0,
                  balanceDue: 0,
                  items: [],
                }
              : {
                  ...table,
                  floorState: "BILL_DUE",
                  paymentStatus: paidAmount > 0 ? "PARTIAL" : "UNPAID",
                  grandTotal: paidAmount + remainingAmount,
                  paidAmount,
                  balanceDue: remainingAmount,
                },
        );
        return {
          data: {
            id: `pay-${paidOrderId}`,
            orderId: paidOrderId,
            method: "UPI",
            amount: paidOrder.grandTotal,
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

    // Switch back to Live Tables and open served table T04
    fireEvent.click(screen.getByTestId("waiter-tab-tables"));
    fireEvent.click(screen.getByTestId("waiter-table-card-T04"));

    const servedTableSheet = await screen.findByTestId("waiter-order-sheet");
    await waitFor(() => {
      expect(within(servedTableSheet).getByTestId("waiter-kitchen-order-ord-4")).toBeInTheDocument();
      expect(within(servedTableSheet).getByTestId("waiter-kitchen-order-ord-5")).toBeInTheDocument();
    });
    expect(servedTableSheet.textContent).toContain("Fresh Lime Soda");
    expect(servedTableSheet.textContent).toContain("Second Table Order Item");

    const orderPaymentButton = within(servedTableSheet).getByTestId("waiter-order-payment-btn-ord-4");
    expect(orderPaymentButton).toBeEnabled();
    expect(within(servedTableSheet).getByTestId("waiter-order-payment-btn-ord-5")).toBeEnabled();
    const bottomPaymentButton = within(servedTableSheet).getByTestId("waiter-bottom-order-payment-btn");
    expect(bottomPaymentButton).toBeEnabled();
    fireEvent.click(bottomPaymentButton);
    const orderPicker = await screen.findByTestId("waiter-served-order-picker");
    expect(within(orderPicker).getByTestId("waiter-select-payment-order-ord-4")).toBeInTheDocument();
    expect(within(orderPicker).getByTestId("waiter-select-payment-order-ord-5")).toBeInTheDocument();
    fireEvent.click(within(orderPicker).getByRole("checkbox", { name: "Select order #ORD-2004" }));
    fireEvent.click(within(orderPicker).getByRole("checkbox", { name: "Select order #ORD-2005" }));
    expect(within(orderPicker).getByText("Selected total").parentElement?.textContent).toContain("157.50");
    fireEvent.click(within(orderPicker).getByTestId("waiter-continue-selected-payment-orders"));
    const modal = await screen.findByTestId("waiter-payment-modal");
    expect(modal.textContent).toContain("ORD-2004");
    expect(modal.textContent).toContain("ORD-2005");
    expect(modal.textContent).toContain("157.50");

    fireEvent.change(within(modal).getByLabelText("UPI reference number"), {
      target: { value: "UTR123" },
    });
    fireEvent.click(within(modal).getByTestId("waiter-confirm-payment-btn"));

    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(2));
    expect(postSpy).toHaveBeenCalledWith(
      "/orders/ord-4/payments",
      { method: "UPI", amount: 94.5, referenceNo: "UTR123" },
      { headers: { "Idempotency-Key": expect.any(String) } },
    );
    expect(postSpy).toHaveBeenCalledWith(
      "/orders/ord-5/payments",
      { method: "UPI", amount: 63, referenceNo: "UTR123" },
      { headers: { "Idempotency-Key": expect.any(String) } },
    );
    await waitFor(() => {
      expect(screen.queryByTestId("waiter-order-sheet")).toBeNull();
      expect(screen.getByTestId("waiter-table-card-T04").textContent).toContain("Free");
    });
    expect(postSpy.mock.calls.map(([url]) => url)).toEqual([
      "/orders/ord-4/payments",
      "/orders/ord-5/payments",
    ]);
  });
});
