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

import { apiClient } from "../../../lib/apiClient";
import { useAuthStore } from "../../../lib/authStore";
import { useCentrifugoStore } from "../../../lib/centrifugo/centrifugoStore";
import type { OrderView } from "../../Table_Management/Types/Orders";
import * as waiterApi from "../Services/WaiterTabletApi";
import { WaiterChairOperationsControl } from "./WaiterChairOperationsControl";
import { WaiterFloorPage } from "./WaiterTabletFloorPage";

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

  it("keeps existing members selected when a waiter extends a pre-order shared bill", async () => {
    const chairs = makeLiveTables();
    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chair-operations/T01") {
        return {
          data: {
            chairCode: "T01",
            sessionId: "session-1",
            active: true,
            version: 1,
            orderIds: [],
            billGroupId: "bill-1",
            billGroupChairCodes: ["T01", "T02"],
          },
        };
      }
      throw new Error("Unexpected GET " + url);
    });
    const postSpy = vi.spyOn(apiClient, "post").mockResolvedValue({
      data: {
        requestId: null,
        state: "EXECUTED",
        operation: {
          operation: "MERGE",
          sourceChairCodes: ["T01", "T02", "T03"],
          targetChairCode: "T01",
          sessionIds: ["session-1", "session-2", "session-3"],
          orderIds: [],
          billGroupId: "bill-1",
          completedAt: TIMESTAMP,
        },
      },
    } as never);

    render(
      <WaiterChairOperationsControl
        sourceChairCode="T01"
        assignedChairs={chairs}
        isOnline
      />,
      { wrapper: createWrapper(queryClient) },
    );

    fireEvent.click(screen.getByTestId("waiter-chair-actions-open"));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: /^Merge$/i }),
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole("checkbox", { name: /Patio 2/ }),
      ).toBeChecked(),
    );
    fireEvent.click(
      within(dialog).getByRole("checkbox", { name: /Booth 3/ }),
    );
    fireEvent.change(
      within(dialog).getByPlaceholderText("Customer requested a chair change"),
      { target: { value: "Add a chair before ordering" } },
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Merge chairs" }),
    );

    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1));
    expect(postSpy).toHaveBeenCalledWith(
      "/chair-operations/merge-requests",
      {
        chairCodes: ["T01", "T02", "T03"],
        targetChairCode: "T01",
        reason: "Add a chair before ordering",
      },
      { headers: { "Idempotency-Key": expect.any(String) } },
    );
  });

  it("renders live tables from /tables/live, filters by All/Free/Cooking/Ready/Bill Due, and works at 360px & 820px", async () => {
    const tables = makeLiveTables();
    const getSpy = vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") {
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
    expect(getSpy).toHaveBeenCalledWith("/chairs/live", {
      signal: expect.any(AbortSignal),
    });

    expect(screen.getByTestId("waiter-table-card-T01").textContent).toContain("T01");
    expect(screen.getByTestId("waiter-table-card-T01").textContent).toContain("Free");
    expect(screen.getByTestId("waiter-table-card-T02").textContent).toContain("Cooking");
    expect(screen.getByTestId("waiter-table-card-T03").textContent).toContain("Ready");
    expect(screen.getByTestId("waiter-table-card-T04").textContent).toContain("Bill Due");

    const searchInput = screen.getByLabelText("Search tables by code or order number");
    fireEvent.change(searchInput, { target: { value: "T01" } });
    expect(screen.getByTestId("waiter-table-card-T01")).toBeTruthy();
    expect(screen.queryByTestId("waiter-table-card-T02")).toBeNull();
    fireEvent.change(searchInput, { target: { value: "" } });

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
      if (url === "/chairs/live") {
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
    expect(screen.getByTestId("waiter-table-card-T01").textContent).toContain("Empty");
    fireEvent.click(await screen.findByTestId("waiter-table-card-T01"));

    const sheet = await screen.findByTestId("waiter-order-sheet");
    expect(within(sheet).getByRole("heading", { name: "T01" })).toBeTruthy();
    expect(within(sheet).queryByTestId("waiter-chair-setup")).toBeNull();
    expect(within(sheet).queryByTestId("waiter-take-order-btn")).toBeNull();

    const menuView = await screen.findByTestId("waiter-menu-view");
    await waitFor(() =>
      expect(within(menuView).getByTestId("waiter-menu-item-MENU-1")).toBeTruthy(),
    );
    expect(
      within(menuView).getByTestId("waiter-menu-item-MENU-1").closest(".grid")?.className,
    ).toContain("xl:grid-cols-2");

    // Unavailable item cannot be incremented
    const soldOutBtn = within(menuView).getByTestId("waiter-menu-item-MENU-4") as HTMLButtonElement;
    expect(soldOutBtn.disabled).toBe(true);

    // Veg filter hides Butter Chicken
    fireEvent.click(within(menuView).getByRole("button", { name: "Filter dietary options" }));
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

    // Navigate via Cart icon to KOT Order Basket screen
    fireEvent.click(within(menuView).getByTestId("waiter-menu-cart-btn"));
    const submitBtn = within(menuView).getByTestId("waiter-submit-order-btn") as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(false);
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/orders",
        {
          orderType: "DINE_IN",
          chairCode: "T01",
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

    const returnedTableSheet = await screen.findByTestId("waiter-order-sheet");
    await waitFor(() => {
      expect(returnedTableSheet.textContent).toContain("ORD-9001");
      expect(returnedTableSheet.textContent).toContain("Paneer Butter Masala");
    });
    fireEvent.click(within(returnedTableSheet).getByRole("button", { name: "Close table order sheet" }));
    await waitFor(() =>
      expect(screen.getByTestId("waiter-table-card-T01").textContent).toContain(
        "Cooking",
      ),
    );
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
      if (url === "/chairs/live") return { data: tables };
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

    // Add Items screen is already visible on the right (no duplicate Add Items button on left)
    expect(screen.queryByTestId("waiter-drawer-add-items-btn")).toBeNull();
    const menuView = await screen.findByTestId("waiter-menu-view");
    await waitFor(() =>
      expect(within(menuView).getByTestId("waiter-menu-item-MENU-1")).toBeTruthy(),
    );
    expect(
      within(menuView).getByTestId("waiter-menu-item-MENU-1").closest(".grid")?.className,
    ).toContain("xl:grid-cols-2");

    // The new submission is posted as its own order even though T02 is occupied.
    fireEvent.click(within(menuView).getByTestId("waiter-menu-item-MENU-1"));
    fireEvent.click(within(menuView).getByTestId("waiter-menu-item-MENU-3"));

    fireEvent.click(within(menuView).getByTestId("waiter-menu-cart-btn"));
    fireEvent.click(within(menuView).getByTestId("waiter-submit-order-btn"));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/orders",
        {
          orderType: "DINE_IN",
          chairCode: "T02",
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
    const secondMenu = await screen.findByTestId("waiter-menu-view");
    await waitFor(() =>
      expect(within(secondMenu).queryByTestId("waiter-menu-cart-count")).toBeNull(),
    );
    fireEvent.click(within(secondMenu).getByTestId("waiter-menu-item-MENU-2"));
    fireEvent.click(within(secondMenu).getByTestId("waiter-menu-cart-btn"));
    fireEvent.click(within(secondMenu).getByTestId("waiter-submit-order-btn"));

    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(2));
    expect(createdOrders.map((order) => order.id)).toEqual(["ord-new-1", "ord-new-2"]);
    expect(postSpy.mock.calls[1]?.[1]).toMatchObject({
      chairCode: "T02",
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
      if (url === "/chairs/live") return { data: tables };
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
    fireEvent.click(await screen.findByTestId("waiter-table-card-T01"));
    const sheet = await screen.findByTestId("waiter-order-sheet");
    await waitFor(() =>
      expect(within(sheet).getByTestId("waiter-unified-chair-order")).toBeInTheDocument(),
    );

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
      if (url === "/chairs/live") return { data: makeLiveTables() };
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
    expect(within(sheet).getByTestId("waiter-unified-chair-order")).toBeInTheDocument();
    expect(within(sheet).getByTestId("waiter-order-group-ord-3")).toHaveTextContent("Order 1");
    expect(within(sheet).getByTestId("waiter-order-group-ord-2")).toHaveTextContent("Order 2");
    expect(within(sheet).getByTestId("waiter-kitchen-ticket-served-order-ord-2")).toBeInTheDocument();
    expect(within(sheet).queryByTestId("waiter-chair-bill-summary")).toBeNull();
    expect(within(sheet).getByTestId("waiter-bottom-order-payment-btn").textContent?.trim()).toBe("Payment");
    expect(sheet.textContent).toContain("Fresh Lime Soda");
    expect(sheet.textContent).toContain("Paneer Butter Masala");
    expect(sheet.textContent).toContain("Served");

    // Complete table billing stays disabled until EVERY order at the chair is served
    expect(within(sheet).queryByTestId("waiter-order-payment-btn-ord-2")).toBeNull();
    expect(within(sheet).queryByTestId("waiter-order-payment-btn-ord-3")).toBeNull();
    expect(within(sheet).getByTestId("waiter-bottom-order-payment-btn")).toBeDisabled();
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
      if (url === "/chairs/live") return { data: tables };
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
    const serveAllButton = await within(sheet).findByTestId("waiter-serve-all-chair");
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
    await waitFor(() =>
      expect(within(sheet).getByTestId("waiter-bottom-order-payment-btn")).toBeEnabled(),
    );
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
      if (url === "/chairs/live") return { data: tables };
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

    fireEvent.click(screen.getByRole("button", { name: "Close Ready drawer" }));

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
      if (url === "/chairs/live") return { data: tables };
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

  it("renders Ready and Calls in header, omits sound/refresh/Menu-KOT/Live Sync, and opens right-side drawers", async () => {
    const tables = makeLiveTables();
    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: tables };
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

    expect(screen.queryByTestId("waiter-live-sync-ticker")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Open Menu and KOT order picker" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Mute ready chime" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Refresh floor tables" }),
    ).toBeNull();

    const readyBtn = screen.getByTestId("waiter-tab-ready");
    const callsBtn = screen.getByTestId("waiter-tab-calls");
    expect(readyBtn.textContent).toContain("Ready");
    expect(callsBtn.textContent).toContain("Calls");

    fireEvent.click(readyBtn);
    const readyDrawer = await screen.findByTestId("waiter-ready-drawer");
    expect(readyDrawer.textContent).not.toContain("Kitchen Pickup Queue");
    fireEvent.click(screen.getByRole("button", { name: "Close Ready drawer" }));

    const logoutBtn = screen.getByRole("button", { name: "Logout" });
    expect(logoutBtn.textContent).toBe("");
    fireEvent.click(logoutBtn);
    expect(
      await screen.findByText("Log out of Waiter Floor?"),
    ).toBeTruthy();
  });

  it("falls back cleanly to GET /chairs/assigned + GET /orders when /chairs/live returns 500 INTERNAL_ERROR", async () => {
    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") {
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
      if (url === "/chairs/assigned") {
        return {
          data: [
            { id: "c1", chairCode: "GRAA1", active: true },
            { id: "c4", chairCode: "GRAA4", active: true },
          ],
        };
      }
      if (url === "/orders") {
        return {
          data: {
            content: [
              {
                id: "ord-c01",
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
                chairCode: "GRAA1",
                tableCode: "CHAIR",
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
      expect(screen.getByTestId("waiter-table-card-GRAA1")).toBeTruthy(),
    );
    expect(screen.getByTestId("waiter-table-card-GRAA1").textContent).toContain("GRAA1");
    expect(screen.getByTestId("waiter-table-card-GRAA1").textContent).toContain(
      "Ready to Serve",
    );
    expect(screen.getByTestId("waiter-table-card-GRAA4").textContent).toContain("GRAA4");
    expect(screen.getByTestId("waiter-table-card-GRAA4").textContent).toContain(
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
      if (url === "/chairs/live") return { data: tables };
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
      if (url === "/orders/group-payments") {
        const paidOrderIds = ["ord-4", "ord-5"];
        const paidOrders = currentOrders.filter((order) => paidOrderIds.includes(order.id));
        currentOrders = currentOrders.map((order) =>
          paidOrderIds.includes(order.id)
            ? { ...order, paymentStatus: "PAID", paidAmount: order.grandTotal, balanceDue: 0 }
            : order,
        );
        const paidAmount = paidOrders.reduce((total, order) => total + order.grandTotal, 0);
        tables = tables.map((table) =>
          table.tableCode === "T04"
            ? { ...table, floorState: "VACATE_PENDING", paymentStatus: "PAID", paidAmount, balanceDue: 0 }
            : table,
        );
        return {
          data: paidOrders.map((order, index) => ({
            id: `pay-${order.id}`,
            orderId: order.id,
            method: "UPI",
            amount: order.grandTotal,
            referenceNo: index === 0 ? "UTR123" : "UTR123-2",
            createdAt: TIMESTAMP,
            paymentStatus: "PAID",
            openCashDrawer: false,
          })),
        };
      }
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
                  floorState: "VACATE_PENDING",
                  paymentStatus: "PAID",
                  paidAmount,
                  balanceDue: 0,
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
      if (url === "/chairs/T04/vacate") {
        tables = tables.map((table) =>
          table.tableCode === "T04"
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
            : table,
        );
        return {
          data: {
            chairId: "tbl-4",
            chairCode: "T04",
            active: true,
            floorState: "FREE",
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

    // Header has Calls button & opens right-side drawer without banner text
    fireEvent.click(screen.getByTestId("waiter-tab-calls"));
    expect(screen.getByTestId("waiter-calls-section").textContent).not.toContain(
      "Customer Assistance Calls",
    );

    // Close Calls drawer and open served table T04
    fireEvent.click(screen.getByRole("button", { name: "Close Calls drawer" }));
    fireEvent.click(screen.getByTestId("waiter-table-card-T04"));

    const servedTableSheet = await screen.findByTestId("waiter-order-sheet");
    await waitFor(() => {
      expect(within(servedTableSheet).getByTestId("waiter-unified-chair-order")).toBeInTheDocument();
      expect(within(servedTableSheet).queryByTestId("waiter-chair-bill-summary")).toBeNull();
      expect(within(servedTableSheet).getByTestId("waiter-bottom-order-payment-btn").textContent?.trim()).toBe("Payment");
    });
    expect(servedTableSheet.textContent).toContain("Single Bill (2 orders)");
    expect(servedTableSheet.textContent).toContain("Order 1");
    expect(servedTableSheet.textContent).toContain("Order 2");
    expect(servedTableSheet.textContent).toContain("Fresh Lime Soda");
    expect(servedTableSheet.textContent).toContain("Second Table Order Item");

    // Complete chair bill navigates directly to right-side Payment Settlement with combined breakdown
    const bottomPaymentButton = within(servedTableSheet).getByTestId("waiter-bottom-order-payment-btn");
    expect(bottomPaymentButton).toBeEnabled();
    fireEvent.click(bottomPaymentButton);
    expect(screen.queryByTestId("waiter-served-order-picker")).toBeNull();
    const modal = await screen.findByTestId("waiter-payment-modal");
    expect(within(modal).getByTestId("waiter-single-chair-bill-banner").textContent).toContain(
      "Single Chair Bill (2 orders combined)",
    );
    expect(within(modal).getByTestId("waiter-payment-bill-breakdown")).toBeInTheDocument();
    expect(modal.textContent).toContain("157.50");

    fireEvent.change(within(modal).getByLabelText("UPI reference number"), {
      target: { value: "UTR123" },
    });
    fireEvent.click(within(modal).getByTestId("waiter-confirm-payment-btn"));

    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1));
    expect(postSpy).toHaveBeenCalledWith("/orders/group-payments", {
      orderIds: ["ord-4", "ord-5"],
      method: "UPI",
      referenceNo: "UTR123",
    });
    // Stays in chair workspace after payment so Waiter can click Vacate Chair explicitly
    const sheetAfterPay = await screen.findByTestId("waiter-order-sheet");
    expect(within(sheetAfterPay).queryByTestId("waiter-payment-modal")).toBeNull();
    const vacateBtn = await within(sheetAfterPay).findByTestId("waiter-vacate-table-btn");
    fireEvent.click(vacateBtn);

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/chairs/T04/vacate",
        {},
        expect.any(Object),
      );
      expect(screen.queryByTestId("waiter-order-sheet")).toBeNull();
      expect(screen.getByTestId("waiter-table-card-T04").textContent).toContain("Free");
    });
    expect(postSpy.mock.calls.map(([url]) => url)).toEqual([
      "/orders/group-payments",
      "/chairs/T04/vacate",
    ]);
  });

  it("syncs with backend Phase 3 chair contracts (GRAA1 -> C01, null tableCode calls, chairCode POST /orders)", async () => {
    const chairLivePayload = [
      {
        chairId: "ch-1",
        chairCode: "GRAA1",
        active: true,
        floorState: "READY",
        activeOrderId: "ord-gra-1",
        orderNumber: "ORD-GRA-1",
        orderSource: "QR_CUSTOMER",
        kitchenStatus: "READY",
        paymentStatus: "UNPAID",
        itemCount: 1,
        grandTotal: 252,
        balanceDue: 252,
        updatedAt: TIMESTAMP,
      },
      {
        chairId: "ch-2",
        chairCode: "GRAA2",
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
        updatedAt: TIMESTAMP,
      },
    ];

    const chairOrder: OrderView = {
      id: "ord-gra-1",
      orderNumber: "ORD-GRA-1",
      status: "OPEN",
      paymentStatus: "UNPAID",
      orderSource: "QR_CUSTOMER",
      chairCode: "GRAA1",
      tableCode: "CHAIR",
      kitchenStatus: "READY",
      subtotal: 240,
      discountTotal: 0,
      taxTotal: 12,
      grandTotal: 252,
      balanceDue: 252,
      createdBy: "u-waiter",
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [
        {
          id: "line-gra-1",
          menuItemId: "MENU-1",
          name: "Paneer Butter Masala",
          price: 240,
          quantity: 1,
          discount: 0,
          cgst: 6,
          sgst: 6,
          vat: 0,
          lineTotal: 252,
        },
      ],
    };

    const chairTickets = [
      {
        id: "tkt-gra-1",
        orderId: "ord-gra-1",
        orderNumber: "ORD-GRA-1",
        kitchenStatus: "READY",
        createdAt: TIMESTAMP,
        orderSource: "QR_CUSTOMER",
        chairCode: "GRAA1",
        tableCode: "CHAIR",
        items: [
          {
            id: "k-gra-1",
            name: "Paneer Butter Masala",
            quantity: 1,
            kitchenStatus: "READY",
          },
        ],
      },
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: chairLivePayload };
      if (url === "/kitchen/orders") return { data: chairTickets };
      if (url === "/waiter/customer-calls") {
        return {
          data: [
            {
              id: "call-gra-1",
              tableCode: null,
              tableLabel: "GRAA1",
              chairCode: "GRAA1",
              requestType: "WAITER_CALL",
              message: "Need water",
              status: "OPEN",
              createdAt: TIMESTAMP,
            },
          ],
        };
      }
      if (url === "/menu/items/all") return { data: SAMPLE_MENU_ITEMS };
      if (url === "/orders/ord-gra-1") return { data: chairOrder };
      if (url === "/orders") {
        return {
          data: {
            content: [chairOrder],
            totalPages: 1,
            totalElements: 1,
            number: 0,
            size: 100,
          },
        };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    const postSpy = vi.spyOn(apiClient, "post").mockImplementation(async (url) => {
      if (url === "/orders") {
        return {
          status: 201,
          data: {
            ...chairOrder,
            id: "ord-gra-2",
            orderNumber: "ORD-GRA-2",
            chairCode: "GRAA2",
            kitchenStatus: "QUEUED",
          },
        };
      }
      throw new Error(`Unexpected POST ${url}`);
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    const card1 = await screen.findByTestId("waiter-table-card-GRAA1");
    const card2 = await screen.findByTestId("waiter-table-card-GRAA2");
    expect(card1.textContent).toContain("GRAA1");
    expect(card1.textContent).toContain("CALL");
    expect(card2.textContent).toContain("GRAA2");

    // Verify customer call badge & ready ticket badge both render exact chair code GRAA1
    fireEvent.click(screen.getByTestId("waiter-tab-calls"));
    const callCard = await screen.findByTestId("waiter-call-card-GRAA1");
    expect(callCard.textContent).toContain("GRAA1");
    fireEvent.click(screen.getByRole("button", { name: "Close Calls drawer" }));

    fireEvent.click(screen.getByTestId("waiter-tab-ready"));
    const readyCard = await screen.findByTestId("waiter-ready-card-tkt-gra-1");
    expect(readyCard.textContent).toContain("GRAA1");
    fireEvent.click(screen.getByRole("button", { name: "Close Ready drawer" }));

    // Open GRAA1 and verify order sheet displays exact code GRAA1 & matches open chair order
    fireEvent.click(card1);
    const sheet = await screen.findByTestId("waiter-order-sheet");
    expect(within(sheet).getByRole("heading", { name: "GRAA1" })).toBeTruthy();
    await waitFor(() => {
      expect(sheet.textContent).toContain("ORD-GRA-1");
      expect(sheet.textContent).toContain("Paneer Butter Masala");
    });

    // Switch to Free chair C02 and submit a KOT sending only chairCode
    fireEvent.click(within(sheet).getByRole("button", { name: "Close table order sheet" }));
    fireEvent.click(screen.getByTestId("waiter-table-card-GRAA2"));
    const menuView = await screen.findByTestId("waiter-menu-view");
    await waitFor(() =>
      expect(within(menuView).getByTestId("waiter-menu-item-MENU-1")).toBeTruthy(),
    );
    expect(
      within(menuView).getByTestId("waiter-menu-item-MENU-1").closest(".grid")?.className,
    ).toContain("xl:grid-cols-2");
    fireEvent.click(within(menuView).getByTestId("waiter-menu-item-MENU-1"));
    fireEvent.click(within(menuView).getByTestId("waiter-menu-cart-btn"));
    fireEvent.click(within(menuView).getByTestId("waiter-submit-order-btn"));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/orders",
        {
          orderType: "DINE_IN",
          chairCode: "GRAA2",
          items: [{ menuItemId: "MENU-1", quantity: 1 }],
          payments: [],
        },
        { headers: { "Idempotency-Key": expect.any(String) } },
      );
    });
  });

  it("handles BILL_SETTLEMENT call via Settle Bill CTA with amber Cash theme, click-outside filter close, View Cart bar, and non-synthetic Ready list", async () => {
    const chairLivePayload = [
      {
        chairId: "ch-1",
        chairCode: "GRAA1",
        active: true,
        floorState: "BILL_DUE",
        activeOrderId: "ord-gra-1",
        orderNumber: "ORD-GRA-1",
        orderSource: "QR_CUSTOMER",
        kitchenStatus: "SERVED",
        paymentStatus: "UNPAID",
        itemCount: 1,
        grandTotal: 252,
        balanceDue: 252,
        updatedAt: TIMESTAMP,
      },
      {
        chairId: "ch-2",
        chairCode: "GRAA2",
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
        updatedAt: TIMESTAMP,
      },
      {
        chairId: "ch-3",
        chairCode: "GRAA3",
        active: true,
        floorState: "READY",
        activeOrderId: "ord-gra-3",
        orderNumber: "ORD-GRA-3",
        orderSource: "QR_CUSTOMER",
        kitchenStatus: "READY",
        paymentStatus: "UNPAID",
        itemCount: 1,
        grandTotal: 320,
        balanceDue: 320,
        updatedAt: TIMESTAMP,
      },
    ];

    const chairOrder: OrderView = {
      id: "ord-gra-1",
      orderNumber: "ORD-GRA-1",
      status: "OPEN",
      paymentStatus: "UNPAID",
      orderSource: "QR_CUSTOMER",
      chairCode: "GRAA1",
      tableCode: "CHAIR",
      kitchenStatus: "SERVED",
      subtotal: 240,
      discountTotal: 0,
      taxTotal: 12,
      grandTotal: 252,
      balanceDue: 252,
      createdBy: "u-waiter",
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [
        {
          id: "line-gra-1",
          menuItemId: "MENU-1",
          name: "Paneer Butter Masala",
          price: 240,
          quantity: 1,
          discount: 0,
          cgst: 6,
          sgst: 6,
          vat: 0,
          lineTotal: 252,
        },
      ],
    };

    const duplicateReadyTickets = [
      {
        id: "tkt-dup-1",
        orderId: "ord-gra-3",
        orderNumber: "ORD-GRA-3",
        kitchenStatus: "READY",
        createdAt: TIMESTAMP,
        orderSource: "QR_CUSTOMER",
        chairCode: "GRAA3",
        tableCode: "CHAIR",
        items: [
          {
            id: "k-dup-1",
            name: "Butter Chicken",
            quantity: 1,
            kitchenStatus: "READY",
          },
          {
            id: "k-dup-1",
            name: "Butter Chicken",
            quantity: 1,
            kitchenStatus: "READY",
          },
        ],
      },
      {
        id: "tkt-dup-1",
        orderId: "ord-gra-3",
        orderNumber: "ORD-GRA-3",
        kitchenStatus: "READY",
        createdAt: TIMESTAMP,
        orderSource: "QR_CUSTOMER",
        chairCode: "GRAA3",
        tableCode: "CHAIR",
        items: [
          {
            id: "k-dup-1",
            name: "Butter Chicken",
            quantity: 1,
            kitchenStatus: "READY",
          },
        ],
      },
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: chairLivePayload };
      if (url === "/kitchen/orders") return { data: duplicateReadyTickets };
      if (url === "/waiter/customer-calls") {
        return {
          data: [
            {
              id: "call-bill-1",
              tableCode: null,
              tableLabel: "GRAA1",
              chairCode: "GRAA1",
              requestType: "BILL_SETTLEMENT",
              message: "Customer wants to pay bill by Cash",
              status: "OPEN",
              createdAt: TIMESTAMP,
            },
          ],
        };
      }
      if (url === "/menu/items/all") return { data: SAMPLE_MENU_ITEMS };
      if (url === "/orders/ord-gra-1") return { data: chairOrder };
      if (url === "/orders") {
        return {
          data: {
            content: [chairOrder],
            totalPages: 1,
            totalElements: 1,
            number: 0,
            size: 100,
          },
        };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    const postSpy = vi.spyOn(apiClient, "post").mockImplementation(async (url) => {
      if (url === "/orders/ord-gra-1/payments") {
        return {
          status: 201,
          data: {
            id: "pay-gra-1",
            orderId: "ord-gra-1",
            method: "CASH",
            amount: 252,
            createdAt: TIMESTAMP,
            paymentStatus: "PAID",
            openCashDrawer: true,
          },
        };
      }
      throw new Error(`Unexpected POST ${url}`);
    });
    const patchSpy = vi.spyOn(apiClient, "patch").mockImplementation(async (url) => {
      if (url === "/waiter/customer-calls/call-bill-1/attend") {
        return {
          status: 200,
          data: {
            id: "call-bill-1",
            tableCode: null,
            tableLabel: "GRAA1",
            chairCode: "GRAA1",
            requestType: "BILL_SETTLEMENT",
            message: "Customer wants to pay bill by Cash",
            status: "ATTENDED",
            createdAt: TIMESTAMP,
          },
        };
      }
      throw new Error(`Unexpected PATCH ${url}`);
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await screen.findByTestId("waiter-table-card-GRAA1");

    // Ready drawer deduplicates duplicate ticket IDs & duplicate ready item IDs
    fireEvent.click(screen.getByTestId("waiter-tab-ready"));
    const readyCards = await screen.findAllByTestId("waiter-ready-card-tkt-dup-1");
    expect(readyCards).toHaveLength(1);
    expect(within(readyCards[0]).getAllByTestId("waiter-ready-serve-item-k-dup-1")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Close Ready drawer" }));

    // Calls drawer shows SETTLE BILL badge and Settle Bill CTA
    fireEvent.click(screen.getByTestId("waiter-tab-calls"));
    const callCard = await screen.findByTestId("waiter-call-card-GRAA1");
    expect(callCard.textContent).toContain("SETTLE BILL");
    const settleCallBtn = within(callCard).getByTestId("waiter-settle-bill-call-call-bill-1");
    expect(settleCallBtn.textContent).toContain("Settle Bill");

    // Clicking Settle Bill jumps to C01 sheet, shows amber waiting banner & Confirm Cash Payment
    fireEvent.click(settleCallBtn);
    const sheet = await screen.findByTestId("waiter-order-sheet");
    const confirmCashBtn = await within(sheet).findByTestId("waiter-confirm-payment-btn");
    expect(confirmCashBtn.textContent).toContain("Confirm Cash Payment");
    expect(confirmCashBtn.className).toContain("#D97706");

    await waitFor(() => {
      expect(confirmCashBtn).toBeEnabled();
    });
    fireEvent.click(confirmCashBtn);
    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/orders/ord-gra-1/payments",
        { method: "CASH", amount: 252, referenceNo: undefined },
        { headers: { "Idempotency-Key": expect.any(String) } },
      );
      expect(patchSpy).toHaveBeenCalledWith("/waiter/customer-calls/call-bill-1/attend");
    });

    // Waiter stays in chair workspace after Cash payment -> manually click Floor back button, then open Free chair GRAA2 menu
    expect(within(sheet).getByRole("button", { name: "Close table order sheet" })).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Close table order sheet" }));
    fireEvent.click(await screen.findByTestId("waiter-table-card-GRAA2"));
    const menuView = await screen.findByTestId("waiter-menu-view");
    await waitFor(() =>
      expect(within(menuView).getByTestId("waiter-menu-item-MENU-1")).toBeTruthy(),
    );
    expect(
      within(menuView).getByTestId("waiter-menu-item-MENU-1").closest(".grid")?.className,
    ).toContain("xl:grid-cols-2");

    // Dietary filter closes when clicking outside
    fireEvent.click(within(menuView).getByRole("button", { name: "Filter dietary options" }));
    expect(within(menuView).getByRole("group", { name: "Dietary filter" })).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(within(menuView).queryByRole("group", { name: "Dietary filter" })).toBeNull();

    // Selecting an item reveals sticky right-side View Cart bar with larger right-side icon navigating to KOT basket
    fireEvent.click(within(menuView).getByTestId("waiter-menu-item-MENU-1"));
    const viewCartBtn = within(menuView).getByTestId("waiter-menu-view-cart-btn");
    expect(viewCartBtn.textContent).toContain("View Cart");
    const rightArrowSvg = viewCartBtn.querySelector("svg");
    expect(rightArrowSvg?.getAttribute("class")).toContain("h-[22px]");
    expect(within(menuView).getByLabelText("Search menu dishes").getAttribute("type")).toBe("text");
    fireEvent.click(viewCartBtn);
    expect(within(menuView).getByTestId("waiter-submit-order-btn")).toBeTruthy();
  });

  it("supports per-addon steppers (e.g., 5 Biryanis with 4 Sherva) and submits exact split KOT lines without duplicate search", async () => {
    const tables = makeLiveTables();
    const biryaniMenu: waiterApi.WaiterMenuItem[] = [
      {
        id: "MENU-BIRYANI",
        categoryId: "cat-mains",
        categoryName: "Mains",
        name: "Hyderabadi Biryani",
        price: 200,
        available: true,
        veg: false,
        addons: [
          {
            id: "addon-sherva",
            name: "Sherva",
            priceDelta: 30,
            available: true,
            sortOrder: 1,
          },
        ],
      },
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: tables };
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/waiter/customer-calls") return { data: [] };
      if (url === "/menu/items/all") return { data: biryaniMenu };
      throw new Error(`Unexpected GET ${url}`);
    });

    const postSpy = vi.spyOn(apiClient, "post").mockImplementation(async (url) => {
      if (url === "/orders") {
        return {
          status: 201,
          data: {
            id: "ord-bir-1",
            orderNumber: "ORD-BIR-1",
            status: "OPEN",
            paymentStatus: "UNPAID",
            orderSource: "POS",
            tableCode: "T01",
            kitchenStatus: "QUEUED",
            subtotal: 1120,
            discountTotal: 0,
            taxTotal: 0,
            grandTotal: 1120,
            balanceDue: 1120,
            createdBy: "u-waiter",
            createdAt: TIMESTAMP,
            updatedAt: TIMESTAMP,
            items: [],
          },
        };
      }
      throw new Error(`Unexpected POST ${url}`);
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    const floorSearch = await screen.findByLabelText("Search tables by code or order number");
    expect(floorSearch.getAttribute("type")).toBe("text");

    fireEvent.click(await screen.findByTestId("waiter-table-card-T01"));
    const menuView = await screen.findByTestId("waiter-menu-view");
    await waitFor(() =>
      expect(within(menuView).getByTestId("waiter-menu-item-MENU-BIRYANI")).toBeTruthy(),
    );

    // No extra Add-ons button; clicking + Add opens AddonSelectionModal with note input and steppers
    expect(within(menuView).queryByTestId("waiter-addon-btn-MENU-BIRYANI")).toBeNull();
    fireEvent.click(within(menuView).getByTestId("waiter-menu-item-MENU-BIRYANI"));
    fireEvent.change(await screen.findByTestId("addon-custom-note-input"), {
      target: { value: "Less spicy, extra hot" },
    });
    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(screen.getByTestId("addon-item-qty-inc"));
    }
    expect(screen.getByTestId("addon-item-qty-val").textContent).toBe("5");
    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(screen.getByTestId("addon-qty-inc-addon-sherva"));
    }
    expect(screen.getByTestId("addon-qty-val-addon-sherva").textContent).toBe("4");
    expect(screen.getByTestId("addon-modal-total").textContent).toContain("1,120.00");

    fireEvent.click(screen.getByTestId("addon-confirm-btn"));
    expect(within(menuView).getByTestId("waiter-qty-val-MENU-BIRYANI").textContent).toBe("5");
    expect(within(menuView).queryByTestId("waiter-addon-btn-MENU-BIRYANI")).toBeNull();

    // Clicking + on stepper reopens modal with saved 5 qty, 4 Sherva, and note instead of resetting to 0
    fireEvent.click(within(menuView).getByTestId("waiter-qty-inc-MENU-BIRYANI"));
    expect((await screen.findByTestId("addon-item-qty-val")).textContent).toBe("5");
    expect(screen.getByTestId("addon-qty-val-addon-sherva").textContent).toBe("4");
    expect((screen.getByTestId("addon-custom-note-input") as HTMLTextAreaElement).value).toBe(
      "Less spicy, extra hot",
    );
    fireEvent.click(screen.getByTestId("addon-confirm-btn"));

    fireEvent.click(within(menuView).getByTestId("waiter-menu-view-cart-btn"));
    expect(within(menuView).getAllByText("₹1,120.00").length).toBeGreaterThanOrEqual(1);
    fireEvent.click(within(menuView).getByTestId("waiter-submit-order-btn"));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/orders",
        {
          orderType: "DINE_IN",
          chairCode: "T01",
          items: [
            {
              menuItemId: "MENU-BIRYANI",
              quantity: 4,
              addonIds: ["addon-sherva"],
              notes: "Less spicy, extra hot",
            },
            {
              menuItemId: "MENU-BIRYANI",
              quantity: 1,
              notes: "Less spicy, extra hot",
            },
          ],
          payments: [],
        },
        { headers: { "Idempotency-Key": expect.any(String) } },
      );
    });
  });

  it("deduplicates repeated calls for the same chair and requestType and attends all duplicates together", async () => {
    const tables: waiterApi.LiveTableStatusDto[] = [
      {
        tableId: "ch-1",
        tableCode: "GRAA1",
        chairCode: "GRAA1",
        tableLabel: "GRAA1",
        active: true,
        floorState: "COOKING",
        orderId: "ord-dup-1",
        orderNumber: "ORD-9001",
        orderStatus: "OPEN",
        orderSource: "QR_CUSTOMER",
        kitchenStatus: "QUEUED",
        paymentStatus: "UNPAID",
        itemCount: 1,
        grandTotal: 150,
        paidAmount: 0,
        balanceDue: 150,
        customerName: null,
        createdAt: TIMESTAMP,
        updatedAt: TIMESTAMP,
        items: [],
      },
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: tables };
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/waiter/customer-calls") {
        return {
          data: [
            {
              id: "call-dup-1",
              tableCode: null,
              chairCode: "GRAA1",
              tableLabel: "GRAA1",
              requestType: "WAITER_CALL",
              message: "Need water",
              status: "OPEN",
              createdAt: TIMESTAMP,
            },
            {
              id: "call-dup-2",
              tableCode: null,
              chairCode: "GRAA1",
              tableLabel: "GRAA1",
              requestType: "WAITER_CALL",
              message: "Need water",
              status: "OPEN",
              createdAt: TIMESTAMP,
            },
          ],
        };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    const patchSpy = vi
      .spyOn(apiClient, "patch")
      .mockImplementation(async (url) => {
        if (url === "/waiter/customer-calls/call-dup-1/attend") {
          return {
            data: {
              id: "call-dup-1",
              tableCode: null,
              chairCode: "GRAA1",
              tableLabel: "GRAA1",
              requestType: "WAITER_CALL",
              message: "Need water",
              status: "ATTENDED",
              createdAt: TIMESTAMP,
            },
          };
        }
        if (url === "/waiter/customer-calls/call-dup-2/attend") {
          return {
            data: {
              id: "call-dup-2",
              tableCode: null,
              chairCode: "GRAA1",
              tableLabel: "GRAA1",
              requestType: "WAITER_CALL",
              message: "Need water",
              status: "ATTENDED",
              createdAt: TIMESTAMP,
            },
          };
        }
        throw new Error(`Unexpected PATCH ${url}`);
      });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await screen.findByTestId("waiter-table-card-GRAA1");
    fireEvent.click(screen.getByTestId("waiter-tab-calls"));
    const drawer = await screen.findByTestId("waiter-calls-section");
    expect(within(drawer).getAllByTestId("waiter-call-card-GRAA1")).toHaveLength(1);

    fireEvent.click(within(drawer).getByRole("button", { name: "Attend Call" }));
    await waitFor(() => {
      expect(patchSpy).toHaveBeenCalledWith("/waiter/customer-calls/call-dup-1/attend");
      expect(patchSpy).toHaveBeenCalledWith("/waiter/customer-calls/call-dup-2/attend");
    });
  });

  it("routes customer-requested UPI and Card BILL_SETTLEMENT calls to Waiter Tablet payment panel with matching mode", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    let tables: Array<Record<string, unknown>> = [
      {
        chairId: "chair-upi-1",
        chairCode: "GRAA1",
        label: "GRAA1",
        active: true,
        floorState: "BILL_DUE",
        activeOrderId: "ord-upi-1",
        orderNumber: "ORD-UPI-1",
        orderStatus: "OPEN",
        orderSource: "QR_CUSTOMER",
        kitchenStatus: "SERVED",
        paymentStatus: "UNPAID",
        itemCount: 1,
        grandTotal: 252,
        paidAmount: 0,
        balanceDue: 252,
        customerName: null,
        createdAt: TIMESTAMP,
        updatedAt: TIMESTAMP,
        items: [],
      },
      {
        chairId: "chair-card-2",
        chairCode: "GRAA2",
        label: "GRAA2",
        active: true,
        floorState: "BILL_DUE",
        activeOrderId: "ord-card-2",
        orderNumber: "ORD-CARD-2",
        orderStatus: "OPEN",
        orderSource: "QR_CUSTOMER",
        kitchenStatus: "SERVED",
        paymentStatus: "UNPAID",
        itemCount: 1,
        grandTotal: 180,
        paidAmount: 0,
        balanceDue: 180,
        customerName: null,
        createdAt: TIMESTAMP,
        updatedAt: TIMESTAMP,
        items: [],
      },
    ];
    let orders: Array<Record<string, unknown>> = [
      {
        id: "ord-upi-1",
        orderNumber: "ORD-UPI-1",
        status: "OPEN",
        paymentStatus: "UNPAID",
        orderSource: "QR_CUSTOMER",
        chairCode: "GRAA1",
        tableCode: "CHAIR",
        kitchenStatus: "SERVED",
        subtotal: 240,
        discountTotal: 0,
        taxTotal: 12,
        grandTotal: 252,
        balanceDue: 252,
        createdBy: null,
        createdAt: TIMESTAMP,
        updatedAt: TIMESTAMP,
        items: [
          {
            id: "li-upi-1",
            menuItemId: "MENU-1",
            name: "Masala Dosa",
            price: 240,
            quantity: 1,
            discount: 0,
            cgst: 6,
            sgst: 6,
            vat: 0,
            lineTotal: 252,
          },
        ],
      },
      {
        id: "ord-card-2",
        orderNumber: "ORD-CARD-2",
        status: "OPEN",
        paymentStatus: "UNPAID",
        orderSource: "QR_CUSTOMER",
        chairCode: "GRAA2",
        tableCode: "CHAIR",
        kitchenStatus: "SERVED",
        subtotal: 171.43,
        discountTotal: 0,
        taxTotal: 8.57,
        grandTotal: 180,
        balanceDue: 180,
        createdBy: null,
        createdAt: TIMESTAMP,
        updatedAt: TIMESTAMP,
        items: [
          {
            id: "li-card-2",
            menuItemId: "MENU-2",
            name: "Filter Coffee",
            price: 171.43,
            quantity: 1,
            discount: 0,
            cgst: 4.28,
            sgst: 4.29,
            vat: 0,
            lineTotal: 180,
          },
        ],
      },
    ];
    let calls = [
      {
        id: "call-upi-1",
        tableCode: null,
        chairCode: "GRAA1",
        tableLabel: "GRAA1",
        requestType: "BILL_SETTLEMENT",
        message: "UPI Settlement Requested (₹252.00) for #ORD-UPI-1",
        status: "OPEN",
        createdAt: TIMESTAMP,
      },
      {
        id: "call-card-2",
        tableCode: null,
        chairCode: "GRAA2",
        tableLabel: "GRAA2",
        requestType: "BILL_SETTLEMENT",
        message: "Card Settlement Requested (₹180.00) for #ORD-CARD-2",
        status: "OPEN",
        createdAt: TIMESTAMP,
      },
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: tables };
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/waiter/customer-calls") return { data: calls };
      if (url === "/orders") {
        return {
          data: {
            content: orders,
            totalPages: 1,
            totalElements: orders.length,
            number: 0,
            size: 100,
          },
        };
      }
      if (url === "/orders/ord-upi-1") return { data: orders[0] };
      if (url === "/orders/ord-card-2") return { data: orders[1] };
      if (url === "/menu/items/all") return { data: [] };
      throw new Error(`Unexpected GET ${url}`);
    });

    const postSpy = vi.spyOn(apiClient, "post").mockImplementation(async (url) => {
      if (url === "/orders/ord-upi-1/payments") {
        orders = orders.map((o) =>
          o.id === "ord-upi-1"
            ? { ...o, status: "COMPLETED", paymentStatus: "PAID", balanceDue: 0, paidAmount: 252 }
            : o,
        );
        return {
          data: {
            id: "pay-upi-1",
            orderId: "ord-upi-1",
            method: "UPI",
            amount: 252,
            createdAt: TIMESTAMP,
            paymentStatus: "PAID",
            openCashDrawer: false,
          },
        };
      }
      if (url === "/chairs/GRAA1/vacate") {
        tables = tables.map((t) =>
          t.chairCode === "GRAA1"
            ? {
                ...t,
                floorState: "FREE",
                activeOrderId: null,
                orderId: null,
                orderNumber: null,
                kitchenStatus: null,
                paymentStatus: null,
                itemCount: 0,
                grandTotal: 0,
                balanceDue: 0,
              }
            : t,
        );
        return { data: tables.find((t) => t.chairCode === "GRAA1") };
      }
      if (url === "/orders/ord-card-2/payments") {
        return {
          data: {
            id: "pay-card-2",
            orderId: "ord-card-2",
            method: "CARD",
            amount: 180,
            createdAt: TIMESTAMP,
            paymentStatus: "PAID",
            openCashDrawer: false,
          },
        };
      }
      throw new Error(`Unexpected POST ${url}`);
    });

    const patchSpy = vi.spyOn(apiClient, "patch").mockImplementation(async (url) => {
      const attended = calls.find((c) => url === `/waiter/customer-calls/${c.id}/attend`);
      if (attended) {
        calls = calls.filter((c) => c.id !== attended.id);
        return { data: { ...attended, status: "ATTENDED" } };
      }
      throw new Error(`Unexpected PATCH ${url}`);
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    const card1 = await screen.findByTestId("waiter-table-card-GRAA1");
    expect(card1.textContent).toContain("BILL • UPI");
    const card2 = await screen.findByTestId("waiter-table-card-GRAA2");
    expect(card2.textContent).toContain("BILL • CARD");

    fireEvent.click(screen.getByTestId("waiter-tab-calls"));
    const drawer = await screen.findByTestId("waiter-calls-section");
    expect(within(drawer).getByTestId("waiter-call-card-GRAA1").textContent).toContain(
      "SETTLE BILL • UPI",
    );
    expect(within(drawer).getByTestId("waiter-call-card-GRAA2").textContent).toContain(
      "SETTLE BILL • CARD",
    );

    // 1. Tap Settle Bill (UPI) -> jumps straight to GRAA1 Payment Panel in UPI mode
    fireEvent.click(within(drawer).getByTestId("waiter-settle-bill-call-call-upi-1"));
    const sheetUpi = await screen.findByTestId("waiter-order-sheet");
    const confirmUpiBtn = await within(sheetUpi).findByTestId("waiter-confirm-payment-btn");
    expect(confirmUpiBtn.textContent).toContain("Confirm UPI Received");
    expect(within(sheetUpi).getByTestId("waiter-customer-mode-banner").textContent).toContain(
      "UPI payment",
    );
    await waitFor(() => {
      expect(confirmUpiBtn).toBeEnabled();
    });
    fireEvent.click(confirmUpiBtn);

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/orders/ord-upi-1/payments",
        { method: "UPI", amount: 252, referenceNo: undefined },
        { headers: { "Idempotency-Key": expect.any(String) } },
      );
      expect(patchSpy).toHaveBeenCalledWith("/waiter/customer-calls/call-upi-1/attend");
    });
    // Stays in chair sheet after UPI payment -> click Vacate Chair explicitly
    const vacateUpiBtn = await within(sheetUpi).findByTestId("waiter-vacate-table-btn");
    fireEvent.click(vacateUpiBtn);
    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/chairs/GRAA1/vacate",
        {},
        expect.any(Object),
      );
      expect(screen.queryByTestId("waiter-order-sheet")).not.toBeInTheDocument();
    });

    // 2. Tap Settle Bill (Card) -> jumps straight to GRAA2 Payment Panel in CARD mode
    fireEvent.click(screen.getByTestId("waiter-tab-calls"));
    const drawer2 = await screen.findByTestId("waiter-calls-section");
    fireEvent.click(within(drawer2).getByTestId("waiter-settle-bill-call-call-card-2"));
    const sheetCard = await screen.findByTestId("waiter-order-sheet");
    const confirmCardBtn = await within(sheetCard).findByTestId("waiter-confirm-payment-btn");
    expect(confirmCardBtn.textContent).toContain("Confirm & Approve Card Payment");
    await waitFor(() => {
      expect(confirmCardBtn).toBeEnabled();
    });

    // Fill waiter-side Card verification fields (standard placeholders, no hardcoded values)
    fireEvent.change(within(sheetCard).getByPlaceholderText("Cardholder full name"), {
      target: { value: "Rohan Mehta" },
    });
    fireEvent.change(within(sheetCard).getByPlaceholderText("0000 0000 0000 0000"), {
      target: { value: "5123456789019876" },
    });
    fireEvent.change(within(sheetCard).getByPlaceholderText("MM/YY"), {
      target: { value: "0830" },
    });
    fireEvent.change(
      within(sheetCard).getByPlaceholderText("Enter 6-digit auth / approval code"),
      { target: { value: "AUTH55" } },
    );
    fireEvent.click(confirmCardBtn);

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/orders/ord-card-2/payments",
        { method: "CARD", amount: 180, referenceNo: "CARD-MASTERCARD-9876-AUTH55" },
        { headers: { "Idempotency-Key": expect.any(String) } },
      );
      expect(patchSpy).toHaveBeenCalledWith("/waiter/customer-calls/call-card-2/attend");
    });
  });

  it("handles face-to-face Pay via Waiter notification on Tablet and lets waiter pick Cash, UPI, or Card", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const tables: waiterApi.LiveTableStatusDto[] = [
      {
        tableId: "chair-pw-1",
        tableCode: "GRAA1",
        chairCode: "GRAA1",
        tableLabel: "GRAA1",
        active: true,
        floorState: "BILL_DUE",
        orderId: "ord-pw-1",
        orderNumber: "ORD-PW-1",
        orderStatus: "OPEN",
        orderSource: "QR_CUSTOMER",
        kitchenStatus: "SERVED",
        paymentStatus: "UNPAID",
        itemCount: 1,
        grandTotal: 420,
        paidAmount: 0,
        balanceDue: 420,
        customerName: null,
        createdAt: TIMESTAMP,
        updatedAt: TIMESTAMP,
        items: [],
      },
    ];
    const orderPw: OrderView = {
      id: "ord-pw-1",
      orderNumber: "ORD-PW-1",
      status: "OPEN",
      paymentStatus: "UNPAID",
      orderSource: "QR_CUSTOMER",
      chairCode: "GRAA1",
      tableCode: "CHAIR",
      kitchenStatus: "SERVED",
      subtotal: 400,
      discountTotal: 0,
      taxTotal: 20,
      grandTotal: 420,
      balanceDue: 420,
      createdBy: null,
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [
        {
          id: "li-pw-1",
          menuItemId: "MENU-1",
          name: "Ghee Roast",
          price: 400,
          quantity: 1,
          discount: 0,
          cgst: 10,
          sgst: 10,
          vat: 0,
          lineTotal: 420,
        },
      ],
    };
    const calls = [
      {
        id: "call-pw-1",
        tableCode: null,
        chairCode: "GRAA1",
        tableLabel: "GRAA1",
        requestType: "BILL_SETTLEMENT",
        message: "Pay via Waiter Requested (₹420.00) for #ORD-PW-1 — Confirm Cash / UPI / Card at chair",
        status: "OPEN",
        createdAt: TIMESTAMP,
      },
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: tables };
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/waiter/customer-calls") return { data: calls };
      if (url === "/orders") {
        return {
          data: {
            content: [orderPw],
            totalPages: 1,
            totalElements: 1,
            number: 0,
            size: 100,
          },
        };
      }
      if (url === "/orders/ord-pw-1") return { data: orderPw };
      if (url === "/menu/items/all") return { data: [] };
      throw new Error(`Unexpected GET ${url}`);
    });

    const putSpy = vi.spyOn(apiClient, "put").mockImplementation(async (_url, body) => {
      const payload = body as { orderIds?: string[]; method?: string };
      return {
        data: {
          orderIds: payload.orderIds ?? ["ord-pw-1"],
          method: payload.method ?? "UPI",
          upiUri:
            payload.method === "UPI"
              ? "upi://pay?pa=grandhorizon@upi&pn=Grand%20Horizon&am=420.00&cu=INR"
              : null,
          amountPaise: 42000,
        },
      };
    });
    const postSpy = vi.spyOn(apiClient, "post").mockResolvedValue({
      data: {
        id: "pay-pw-1",
        orderId: "ord-pw-1",
        method: "CARD",
        amount: 420,
        createdAt: TIMESTAMP,
        paymentStatus: "PAID",
        openCashDrawer: false,
      },
    });
    const patchSpy = vi.spyOn(apiClient, "patch").mockResolvedValue({
      data: { ...calls[0], status: "ATTENDED" },
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    const card = await screen.findByTestId("waiter-table-card-GRAA1");
    expect(card.textContent).toContain("PAY BILL");

    fireEvent.click(screen.getByTestId("waiter-tab-calls"));
    const drawer = await screen.findByTestId("waiter-calls-section");
    const callCard = within(drawer).getByTestId("waiter-call-card-GRAA1");
    expect(callCard.textContent).toContain("PAY VIA WAITER");

    fireEvent.click(within(callCard).getByTestId("waiter-settle-bill-call-call-pw-1"));
    const sheet = await screen.findByTestId("waiter-order-sheet");
    expect(
      (await within(sheet).findByTestId("waiter-tablet-customer-waiting-banner")).textContent,
    ).toContain("Customer is waiting for your response / payment option");
    expect(
      within(sheet).getByTestId("waiter-tablet-customer-waiting-banner").innerHTML,
    ).toContain("xl:flex-nowrap");
    expect(
      (await within(sheet).findByTestId("waiter-customer-mode-banner")).textContent,
    ).toContain("Customer is waiting for your response / payment option");
    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith("/orders/waiter-payment-selection", {
        orderIds: ["ord-pw-1"],
        method: "UPI",
      });
    });

    // Waiter asks guest face-to-face -> selects Card (syncs live to customer screen before confirming)
    fireEvent.click(within(sheet).getByTestId("waiter-pay-mode-CARD"));
    await waitFor(() => {
      expect(putSpy).toHaveBeenLastCalledWith("/orders/waiter-payment-selection", {
        orderIds: ["ord-pw-1"],
        method: "CARD",
      });
    });
    const confirmBtn = within(sheet).getByTestId("waiter-confirm-payment-btn");
    expect(confirmBtn.textContent).toContain("Confirm & Approve Card Payment");

    // Soft amber validation appears if waiter taps confirm before filling card details
    fireEvent.click(confirmBtn);
    const tabletErr = await within(sheet).findByTestId("waiter-payment-error");
    expect(tabletErr.className).toContain("bg-[#FEF6E7]");
    expect(postSpy).not.toHaveBeenCalledWith("/orders/ord-pw-1/payments", expect.anything(), expect.anything());

    // Enter Card details on waiter screen only -> sends sanitized reference on confirm
    fireEvent.change(within(sheet).getByPlaceholderText("Cardholder full name"), {
      target: { value: "Divya Menon" },
    });
    fireEvent.change(within(sheet).getByPlaceholderText("0000 0000 0000 0000"), {
      target: { value: "4532015112830366" },
    });
    fireEvent.change(within(sheet).getByPlaceholderText("MM/YY"), {
      target: { value: "1129" },
    });
    fireEvent.change(
      within(sheet).getByPlaceholderText("Enter 6-digit auth / approval code"),
      { target: { value: "APPR91" } },
    );
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/orders/ord-pw-1/payments",
        { method: "CARD", amount: 420, referenceNo: "CARD-VISA-0366-APPR91" },
        { headers: { "Idempotency-Key": expect.any(String) } },
      );
      expect(patchSpy).toHaveBeenCalledWith("/waiter/customer-calls/call-pw-1/attend");
    });
  });

  it("opens ChairOccupied-styled profile popup with logged-in waiter name and email on header icon click", async () => {
    useAuthStore.setState({
      accessToken: "fake-jwt",
      tenantId: "GRAINTN0001",
      user: {
        id: "WTRGRA02",
        name: "nayana.waiter@gmail.com",
        role: "WAITER",
      },
    });
    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: makeLiveTables() };
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/waiter/customer-calls") return { data: [] };
      if (url === "/orders") {
        return { data: { content: [], totalPages: 1, totalElements: 0, number: 0, size: 100 } };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    const profileBtn = await screen.findByTestId("waiter-tablet-profile-btn");
    expect(profileBtn.textContent?.trim()).toBe("");
    fireEvent.click(profileBtn);

    const dialog = await screen.findByTestId("waiter-profile-dialog");
    expect(within(dialog).getByTestId("waiter-profile-name").textContent).toBe("Nayana Waiter");
    expect(within(dialog).getByTestId("waiter-profile-email").textContent).toBe(
      "nayana.waiter@gmail.com",
    );

    fireEvent.click(within(dialog).getByTestId("waiter-profile-close-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("waiter-profile-dialog")).toBeNull();
    });
  });

  it("keeps multiple unattended WAITER_CALL needs separate on Tablet until each is attended", async () => {
    let calls = [
      {
        id: "call-water-1",
        tableCode: "GRHA2",
        chairCode: "GRHA2",
        tableLabel: "GRHA2",
        requestType: "WAITER_CALL" as const,
        message: "Drinking Water",
        status: "OPEN" as const,
        createdAt: TIMESTAMP,
      },
      {
        id: "call-coffee-2",
        tableCode: "GRHA2",
        chairCode: "GRHA2",
        tableLabel: "GRHA2",
        requestType: "WAITER_CALL" as const,
        message: "Hot Coffee",
        status: "OPEN" as const,
        createdAt: TIMESTAMP,
      },
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: [] };
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/waiter/customer-calls") return { data: calls };
      if (url === "/orders") {
        return { data: { content: [], totalPages: 1, totalElements: 0, number: 0, size: 100 } };
      }
      throw new Error(`Unexpected GET ${url}`);
    });
    const patchSpy = vi.spyOn(apiClient, "patch").mockImplementation(async (url) => {
      if (url === "/waiter/customer-calls/call-water-1/attend") {
        const attended = { ...calls[0], status: "ATTENDED" as const };
        calls = calls.filter((c) => c.id !== "call-water-1");
        return { data: attended };
      }
      throw new Error(`Unexpected PATCH ${url}`);
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    fireEvent.click(await screen.findByTestId("waiter-tab-calls"));
    const drawer = await screen.findByTestId("waiter-calls-section");
    expect(within(drawer).getByText("Drinking Water")).toBeInTheDocument();
    expect(within(drawer).getByText("Hot Coffee")).toBeInTheDocument();

    fireEvent.click(within(drawer).getByTestId("waiter-attend-call-call-water-1"));
    await waitFor(() => {
      expect(patchSpy).toHaveBeenCalledWith("/waiter/customer-calls/call-water-1/attend");
    });
    await waitFor(() => {
      expect(within(drawer).queryByText("Drinking Water")).toBeNull();
    });
    expect(within(drawer).getByText("Hot Coffee")).toBeInTheDocument();
  });

  it("filters Waiter calls strictly to chairs assigned to the logged-in waiter", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useAuthStore.setState({
      accessToken: "fake-jwt",
      tenantId: "GRAINTN0001",
      user: {
        id: "waiter-1",
        name: "nayana@urqr.in",
        role: "WAITER",
      },
    });

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") {
        return {
          data: [
            {
              chairId: "ch-1",
              chairCode: "GRHA1",
              active: true,
              floorState: "OCCUPIED",
              activeOrderId: "ORD-1",
              activeOrderNumber: "ORD-101",
              kitchenStatus: "SERVED",
              paymentStatus: "UNPAID",
              itemCount: 1,
              grandTotal: 150,
              balanceDue: 150,
              updatedAt: "2026-12-19T08:00:00Z",
            },
          ],
        };
      }
      if (url === "/kitchen/orders") {
        return {
          data: [
            {
              id: "KT-ASSIGNED-1",
              orderNumber: "ORD-101",
              tableId: null,
              tableCode: null,
              tableLabel: "GRHA1",
              chairCode: "GRHA1",
              kitchenStatus: "READY",
              createdAt: "2026-12-19T08:00:00Z",
              kitchenUpdatedAt: "2026-12-19T08:01:00Z",
              items: [
                {
                  id: "KTI-1",
                  menuItemId: "MENU-1",
                  name: "Assigned Ready Biryani",
                  quantity: 1,
                  kitchenStatus: "READY",
                },
              ],
            },
            {
              id: "KT-OTHER-5",
              orderNumber: "ORD-505",
              tableId: null,
              tableCode: null,
              tableLabel: "GRHA5",
              chairCode: "GRHA5",
              kitchenStatus: "READY",
              createdAt: "2026-12-19T08:00:00Z",
              kitchenUpdatedAt: "2026-12-19T08:02:00Z",
              items: [
                {
                  id: "KTI-5",
                  menuItemId: "MENU-5",
                  name: "Other Waiter Ready Pasta",
                  quantity: 1,
                  kitchenStatus: "READY",
                },
              ],
            },
          ],
        };
      }
      if (url === "/waiter/customer-calls") {
        return {
          data: [
            {
              id: "call-assigned",
              tableCode: "GRHA1",
              chairCode: "GRHA1",
              tableLabel: "GRHA1",
              requestType: "BILL_SETTLEMENT",
              message: "Pay via Waiter requested on GRHA1",
              status: "OPEN",
              createdAt: "2026-12-19T08:01:00Z",
            },
            {
              id: "call-other-waiter",
              tableCode: "GRHA5",
              chairCode: "GRHA5",
              tableLabel: "GRHA5",
              requestType: "WAITER_CALL",
              message: "Other waiter chair notification",
              status: "OPEN",
              createdAt: "2026-12-19T08:02:00Z",
            },
          ],
        };
      }
      if (url === "/orders") {
        return { data: { content: [], totalPages: 1, totalElements: 0, number: 0, size: 100 } };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    fireEvent.click(await screen.findByTestId("waiter-tab-calls"));
    const callsDrawer = await screen.findByTestId("waiter-calls-section");
    expect(within(callsDrawer).getByText(/Pay via Waiter requested on GRHA1/)).toBeInTheDocument();
    expect(within(callsDrawer).queryByText("Other waiter chair notification")).toBeNull();

    fireEvent.click(screen.getByTestId("waiter-tab-ready"));
    const readyDrawer = await screen.findByTestId("waiter-ready-drawer");
    expect(within(readyDrawer).getByText(/Assigned Ready Biryani/)).toBeInTheDocument();
    expect(within(readyDrawer).queryByText(/Other Waiter Ready Pasta/)).toBeNull();
  });

  it("renders all Floor filters and Menu categories on a single horizontal scrollable line without More dropdowns", async () => {
    const tables = makeLiveTables();
    const expandedMenu = [
      ...SAMPLE_MENU_ITEMS,
      {
        id: "m-3",
        name: "Paneer Tikka",
        categoryId: "cat-starters",
        categoryName: "Starters",
        price: 220,
        available: true,
        veg: true,
      },
      {
        id: "m-4",
        name: "Dal Makhani",
        categoryId: "cat-mains",
        categoryName: "Main Course",
        price: 260,
        available: true,
        veg: true,
      },
      {
        id: "m-5",
        name: "Truffle Fries",
        categoryId: "cat-sides",
        categoryName: "Sides",
        price: 180,
        available: true,
        veg: true,
      },
    ];
    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: tables };
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/waiter/customer-calls") return { data: [] };
      if (url === "/menu/items/all") return { data: expandedMenu };
      if (url === "/orders") {
        return { data: { content: [], totalPages: 1, totalElements: 0, number: 0, size: 100 } };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    const floorFilterGroup = screen.getByRole("group", {
      name: "Filter tables by floor status",
    });
    expect(floorFilterGroup.className).toContain("flex-nowrap");
    expect(floorFilterGroup.className).toContain("overflow-x-auto");
    expect(
      within(floorFilterGroup).queryByTestId("waiter-floor-more-filters-btn"),
    ).toBeNull();
    expect(
      within(floorFilterGroup).getByRole("button", { name: /^Calls\b/i }),
    ).toBeInTheDocument();
    expect(
      within(floorFilterGroup).getByRole("button", { name: /^Vacate\b/i }),
    ).toBeInTheDocument();

    // Open chair workspace and verify all categories render on one horizontal scrollable row (no More dropdown)
    fireEvent.click(await screen.findByTestId("waiter-table-card-T01"));
    const sheet = await screen.findByTestId("waiter-order-sheet");
    expect(
      within(sheet).queryByTestId("waiter-menu-more-categories-btn"),
    ).toBeNull();
    const categoryTablist = within(sheet).getByRole("tablist", {
      name: "Menu categories",
    });
    expect(categoryTablist.className).toContain("flex-nowrap");
    expect(categoryTablist.className).toContain("overflow-x-auto");
    const startersTab = await within(categoryTablist).findByRole("tab", {
      name: "Starters",
    });
    fireEvent.click(startersTab);
    expect(within(sheet).getByText("Paneer Tikka")).toBeInTheDocument();

    // Icon-only Floor back button (no "Floor" text) + clean 2-row dish card & KOT basket
    const backBtn = within(sheet).getByRole("button", {
      name: "Close table order sheet",
    });
    expect(backBtn.textContent?.trim()).toBe("");
    fireEvent.click(within(sheet).getByTestId("waiter-menu-item-m-3"));
    const viewCartBtn = within(sheet).getByTestId("waiter-menu-view-cart-btn");
    expect(viewCartBtn.textContent).toContain("View Cart");
    fireEvent.click(viewCartBtn);
    const kotBasket = await within(sheet).findByTestId("waiter-kot-basket-screen");
    expect(within(kotBasket).getByText("Paneer Tikka")).toBeInTheDocument();
    expect(within(kotBasket).getByRole("button", { name: "Decrease Paneer Tikka" })).toBeInTheDocument();
  });

  it("opens touch pad directly with inputMode=none on floor & menu search bars and displays inline chair cancellation banner without toast", async () => {
    const cancelledChairOrder: OrderView = {
      id: "ord-cancel-w1",
      orderNumber: "ORD-CN-101",
      chairCode: "T01",
      tableCode: "T01",
      orderSource: "WAITER",
      status: "CANCELLED",
      paymentStatus: "UNPAID",
      kitchenStatus: "QUEUED",
      subtotal: 200,
      taxTotal: 10,
      discountTotal: 0,
      grandTotal: 210,
      paidAmount: 0,
      balanceDue: 0,
      createdAt: "2026-12-22T10:00:00Z",
      updatedAt: new Date().toISOString(),
      cancelReason: "Kitchen out of stock",
      items: [],
    };

    vi.spyOn(apiClient, "get").mockImplementation(async (url: string, config) => {
      if (url === "/chairs/live") {
        return {
          data: [
            {
              chairId: "c-t1",
              chairCode: "T01",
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
            },
          ],
        };
      }
      if (url === "/orders") {
        const statusParam = (config?.params as { status?: string } | undefined)?.status;
        if (statusParam === "CANCELLED") {
          return { data: { content: [cancelledChairOrder], totalPages: 1 } };
        }
        return { data: { content: [], totalPages: 1 } };
      }
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/waiter/customer-calls") return { data: [] };
      if (url === "/menu/items/all") {
        return {
          data: [
            {
              id: "m-search-1",
              name: "Masala Dosa",
              categoryName: "Tiffins",
              price: 90,
              available: true,
            },
          ],
        };
      }
      return { data: [] };
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    const floorSearch = await screen.findByLabelText(
      "Search tables by code or order number",
    ) as HTMLInputElement;
    expect(floorSearch.inputMode).toBe("none");
    fireEvent.pointerDown(floorSearch);
    fireEvent.click(floorSearch);
    expect(await screen.findByTestId("waiter-tablet-keyboard-dock")).toBeInTheDocument();

    // Cancelled badge appears directly on the chair card (no floating toast)
    const cancelledPill = await screen.findByTestId("waiter-chair-cancelled-pill-T01");
    expect(cancelledPill.textContent).toContain("Cancelled");
    expect(screen.queryByRole("status")).toBeNull();

    // Open that chair and verify inline cancellation banner & menu search touch pad
    fireEvent.click(screen.getByTestId("waiter-table-card-T01"));
    const sheet = await screen.findByTestId("waiter-order-sheet");
    const banner = await within(sheet).findByTestId("waiter-chair-cancelled-banner");
    expect(banner.textContent).toContain("Order #ORD-CN-101 Cancelled by Manager");
    expect(banner.textContent).toContain("210.00 removed from chair bill");
    expect(banner.textContent).toContain("Reason: Kitchen out of stock");

    const menuSearch = within(sheet).getByLabelText("Search menu dishes") as HTMLInputElement;
    expect(menuSearch.inputMode).toBe("none");
    fireEvent.pointerDown(menuSearch);
    expect(screen.getByTestId("waiter-tablet-keyboard-dock")).toBeInTheDocument();

    // Waiter can dismiss the inline banner for that chair
    fireEvent.click(
      within(banner).getByRole("button", { name: "Dismiss cancellation notice for ORD-CN-101" }),
    );
    expect(within(sheet).queryByTestId("waiter-chair-cancelled-banner")).toBeNull();
  });

  it("falls back cleanly to /chairs when both /chairs/live and /chairs/assigned return 500 INTERNAL_ERROR", async () => {
    const server500 = Object.assign(new Error("Internal Server Error"), {
      isAxiosError: true,
      response: { status: 500, data: { code: "INTERNAL_ERROR", message: "An unexpected error occurred" } },
    });
    vi.spyOn(apiClient, "get").mockImplementation(async (url: string) => {
      if (url === "/chairs/live" || url === "/chairs/assigned") {
        throw server500;
      }
      if (url === "/chairs") {
        return { data: [{ id: "ch-fb-w1", chairCode: "C01", active: true }] };
      }
      if (url === "/orders") return { data: { content: [], totalPages: 1 } };
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/waiter/customer-calls") return { data: [] };
      return { data: [] };
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    expect(await screen.findByTestId("waiter-table-card-C01")).toBeInTheDocument();
    expect(screen.queryByText("An unexpected error occurred")).toBeNull();
  });

  it("keeps ultra-long dish names, notes, call messages, and menu items contained inside Ready, Calls, Order, and Menu containers", async () => {
    const longItemName = "SuperUltraLongContinuouslyTypedSpecialtyDishNameWithoutSpacesForContainmentVerification".repeat(2);
    const longItemNote = "ExtraSpicyNoGarlicNoOnionSpecialChefPreparationInstructionWithoutBreaks".repeat(2);
    const longCallMsg = "GuestRequestingAdditionalCutleryWarmWaterAndDetailedTaxInvoiceClarification".repeat(2);

    vi.spyOn(apiClient, "get").mockImplementation(async (url: string, config) => {
      if (url === "/chairs/live") {
        return {
          data: [
            {
              chairId: "ch-long-t1",
              chairCode: "T01",
              active: true,
              floorState: "READY",
              activeOrderId: "ord-long-1",
              orderNumber: "ORD-GRA202612229999",
              orderSource: "QR_CUSTOMER",
              kitchenStatus: "READY",
              paymentStatus: "UNPAID",
              itemCount: 1,
              grandTotal: 450,
              balanceDue: 450,
              updatedAt: TIMESTAMP,
            },
          ],
        };
      }
      if (url === "/kitchen/orders") {
        return {
          data: [
            {
              id: "tkt-long-tab-1",
              orderId: "ord-long-1",
              orderNumber: "ORD-GRA202612229999",
              orderSource: "QR_CUSTOMER",
              tableCode: "T01",
              chairCode: "T01",
              kitchenStatus: "READY",
              createdAt: TIMESTAMP,
              kitchenUpdatedAt: TIMESTAMP,
              notes: longItemNote,
              items: [
                {
                  id: "ti-long-1",
                  menuItemId: "MENU-LONG-1",
                  name: longItemName,
                  quantity: 1,
                  notes: longItemNote,
                  addons: ["ExtraLongAddonTokenWithoutBreaks"],
                  kitchenStatus: "READY",
                },
              ],
            },
          ],
        };
      }
      if (url === "/waiter/customer-calls") {
        return {
          data: [
            {
              id: "call-long-tab-1",
              tableCode: "T01",
              chairCode: "T01",
              tableLabel: "T01",
              requestType: "WAITER_CALL",
              message: longCallMsg,
              status: "OPEN",
              createdAt: TIMESTAMP,
            },
          ],
        };
      }
      if (url === "/menu/items/all") {
        return {
          data: [
            {
              id: "MENU-LONG-1",
              categoryId: "cat-mains",
              categoryName: "Mains",
              name: longItemName,
              price: 450,
              available: true,
              veg: true,
            },
          ],
        };
      }
      if (url === "/orders") {
        const statusParam = (config?.params as { status?: string } | undefined)?.status;
        if (statusParam === "CANCELLED") {
          return { data: { content: [], totalPages: 1 } };
        }
        return {
          data: {
            content: [
              {
                id: "ord-long-1",
                orderNumber: "ORD-GRA202612229999",
                orderType: "DINE_IN",
                tableCode: "T01",
                chairCode: "T01",
                status: "CONFIRMED",
                kitchenStatus: "READY",
                paymentStatus: "UNPAID",
                subtotal: 450,
                taxTotal: 0,
                discountTotal: 0,
                grandTotal: 450,
                paidAmount: 0,
                balanceDue: 450,
                items: [
                  {
                    id: "oi-long-1",
                    menuItemId: "MENU-LONG-1",
                    name: longItemName,
                    quantity: 1,
                    unitPrice: 450,
                    lineTotal: 450,
                    cgst: 0,
                    sgst: 0,
                    vat: 0,
                    discount: 0,
                  },
                ],
                createdAt: TIMESTAMP,
              },
            ],
            totalPages: 1,
          },
        };
      }
      if (url.includes("/orders/ord-long-1")) {
        return {
          data: {
            id: "ord-long-1",
            orderNumber: "ORD-GRA202612229999",
            orderType: "DINE_IN",
            tableCode: "T01",
            chairCode: "T01",
            orderStatus: "CONFIRMED",
            kitchenStatus: "READY",
            paymentStatus: "UNPAID",
            subtotal: 450,
            taxTotal: 0,
            discountTotal: 0,
            grandTotal: 450,
            paidAmount: 0,
            balanceDue: 450,
            items: [
              {
                id: "oi-long-1",
                menuItemId: "MENU-LONG-1",
                name: longItemName,
                quantity: 1,
                unitPrice: 450,
                lineTotal: 450,
                cgst: 0,
                sgst: 0,
                vat: 0,
                discount: 0,
              },
            ],
            createdAt: TIMESTAMP,
          },
        };
      }
      return { data: [] };
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    // 1. Ready drawer containment
    fireEvent.click(await screen.findByTestId("waiter-tab-ready"));
    const readyDrawer = await screen.findByTestId("waiter-ready-drawer");
    expect(readyDrawer.className).toContain("overflow-hidden");
    const readyCard = await within(readyDrawer).findByTestId("waiter-ready-card-tkt-long-tab-1");
    expect(readyCard.className).toContain("overflow-hidden");
    const readyItemText = within(readyCard).getByText(new RegExp(longItemName));
    expect(readyItemText.className).toContain("[overflow-wrap:anywhere]");

    // 2. Calls drawer containment
    fireEvent.click(screen.getByTestId("waiter-tab-calls"));
    const callsSection = await screen.findByTestId("waiter-calls-section");
    const callCard = await within(callsSection).findByTestId("waiter-call-card-T01");
    expect(callCard.className).toContain("overflow-hidden");
    const callMsgNode = within(callCard).getByText(longCallMsg);
    expect(callMsgNode.className).toContain("[overflow-wrap:anywhere]");

    // Close drawer, open chair sheet, check order pipeline & menu containment
    fireEvent.click(within(callsSection).getByRole("button", { name: "Close Calls drawer" }));
    fireEvent.click(screen.getByTestId("waiter-table-card-T01"));
    const sheet = await screen.findByTestId("waiter-order-sheet");
    const callBanner = await within(sheet).findByTestId("waiter-tablet-customer-waiting-banner");
    expect(callBanner.className).toContain("overflow-hidden");
    expect(within(callBanner).getByText(longCallMsg).className).toContain("[overflow-wrap:anywhere]");

    const orderGroup = await within(sheet).findByTestId("waiter-order-group-ord-long-1");
    expect(orderGroup.className).toContain("overflow-hidden");
    const orderItemName = within(orderGroup).getByText(new RegExp(longItemName));
    expect(orderItemName.className).toContain("[overflow-wrap:anywhere]");

    const menuDishTitle = await within(sheet).findByRole("heading", { name: longItemName });
    expect(menuDishTitle.className).toContain("[overflow-wrap:anywhere]");
  });

  it("dismisses chair cancel notification after waiter reads & closes it, while keeping Vacate Chair for unvacated cancelled chair", async () => {
    const vacatedOrders: string[] = [];

    vi.spyOn(apiClient, "get").mockImplementation(async (url, config) => {
      if (url === "/chairs/live") {
        return {
          data: [
            {
              chairId: "ch-can-1",
              chairCode: "T01",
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
              updatedAt: TIMESTAMP,
            },
          ],
        };
      }
      if (url === "/kitchen/orders" || url === "/waiter/customer-calls") {
        return { data: [] };
      }
      if (url === "/orders" && (config?.params as { status?: string } | undefined)?.status === "CANCELLED") {
        return {
          data: {
            content: [
              {
                id: "ord-can-read-1",
                orderNumber: "ORD-CAN-READ-1",
                chairCode: "T01",
                tableCode: "T01",
                orderSource: "WAITER",
                status: "CANCELLED",
                paymentStatus: "UNPAID",
                kitchenStatus: "QUEUED",
                subtotal: 240,
                taxTotal: 10,
                discountTotal: 0,
                grandTotal: 250,
                paidAmount: 0,
                balanceDue: 0,
                cancelReason: "Kitchen out of stock",
                updatedAt: new Date().toISOString(),
                createdAt: new Date().toISOString(),
                vacatedAt: null,
                items: [],
              },
            ],
            totalPages: 1,
            totalElements: 1,
            number: 0,
            size: 100,
          },
        };
      }
      if (url === "/orders") {
        return { data: { content: [], totalPages: 1 } };
      }
      return { data: [] };
    });

    vi.spyOn(apiClient, "post").mockImplementation(async (url) => {
      if (url === "/chairs/T01/vacate") {
        vacatedOrders.push("T01");
        return {
          data: {
            chairId: "ch-can-1",
            chairCode: "T01",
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
            updatedAt: TIMESTAMP,
          },
        };
      }
      throw new Error(`Unexpected POST ${url}`);
    });

    render(<WaiterFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    // Chair card shows cancel alert initially
    const cancelledPill = await screen.findByTestId("waiter-chair-cancelled-pill-T01");
    expect(cancelledPill.textContent).toContain("Cancelled");

    // Open chair -> banner is visible once and Vacate Chair is offered
    fireEvent.click(await screen.findByTestId("waiter-table-card-T01"));
    const sheet = await screen.findByTestId("waiter-order-sheet");
    expect(await within(sheet).findByTestId("waiter-chair-cancelled-banner")).toBeInTheDocument();
    expect(within(sheet).getByTestId("waiter-vacate-table-btn")).toBeInTheDocument();

    // Close sheet after reading -> notification is marked read and disappears
    fireEvent.click(within(sheet).getByRole("button", { name: "Close table order sheet" }));
    await waitFor(() => {
      expect(screen.queryByTestId("waiter-chair-cancelled-pill-T01")).toBeNull();
    });

    // Reopen chair -> notification stays gone, while Vacate Chair remains available until vacated
    fireEvent.click(await screen.findByTestId("waiter-table-card-T01"));
    const secondSheet = await screen.findByTestId("waiter-order-sheet");
    expect(within(secondSheet).queryByTestId("waiter-chair-cancelled-banner")).toBeNull();
    const vacateBtn = await within(secondSheet).findByTestId("waiter-vacate-table-btn");
    fireEvent.click(vacateBtn);

    await waitFor(() => {
      expect(vacatedOrders).toEqual(["T01"]);
    });

    // After vacating cleanly into Free state, reopening the vacated chair must NOT show Vacate Chair
    const freeCard = await screen.findByTestId("waiter-table-card-T01");
    expect(freeCard.textContent).toContain("Free");
    fireEvent.click(freeCard);
    const reopenedFreeSheet = await screen.findByTestId("waiter-order-sheet");
    expect(within(reopenedFreeSheet).queryByTestId("waiter-vacate-table-btn")).toBeNull();
  });
});
