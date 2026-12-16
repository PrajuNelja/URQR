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

import { apiClient } from "../../../lib/apiClient";
import { useAuthStore } from "../../../lib/authStore";
import { useCentrifugoStore } from "../../../lib/centrifugo/centrifugoStore";
import type { OrderView } from "../../Table_Management/Types/Orders";
import * as waiterMobileApi from "../Services/WaiterMobileApi";
import { WaiterMobileFloorPage } from "./WaiterMobileFloorPage";

function createWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

const TIMESTAMP = "2026-12-16T08:00:00Z";

const SAMPLE_MENU_ITEMS: waiterMobileApi.WaiterMenuItem[] = [
  {
    id: "MENU-1",
    categoryId: "cat-mains",
    categoryName: "Main Course",
    name: "Paneer Butter Masala",
    price: 240,
    available: true,
    veg: true,
  },
  {
    id: "MENU-2",
    categoryId: "cat-mains",
    categoryName: "Main Course",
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
    categoryId: "cat-des",
    categoryName: "Desserts",
    name: "Sold Out Tiramisu",
    price: 180,
    available: false,
    veg: true,
  },
];

interface LiveChairFixture {
  chairId: string;
  chairCode: string;
  active: boolean;
  floorState: string;
  activeOrderId: string | null;
  orderNumber: string | null;
  orderSource: string | null;
  kitchenStatus: string | null;
  paymentStatus: string | null;
  itemCount: number;
  grandTotal: number;
  balanceDue: number;
  updatedAt: string;
}

function makeLiveChairs(): LiveChairFixture[] {
  return [
    {
      chairId: "ch-1",
      chairCode: "GRAA1",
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
      chairId: "ch-2",
      chairCode: "GRAA2",
      active: true,
      floorState: "READY",
      activeOrderId: "ord-2",
      orderNumber: "ORD-2002",
      orderSource: "QR_CUSTOMER",
      kitchenStatus: "READY",
      paymentStatus: "UNPAID",
      itemCount: 1,
      grandTotal: 336,
      balanceDue: 336,
      updatedAt: TIMESTAMP,
    },
  ];
}

describe("WaiterMobileFloorPage", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    window.localStorage.clear();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useAuthStore.setState({
      accessToken: "waiter-jwt",
      tenantId: "hotel-1",
      user: { id: "u-waiter", name: "Vishal", role: "WAITER" },
    });
    useCentrifugoStore.getState().clearOrders();
    useCentrifugoStore.setState({ status: "connected" });
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 360,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    queryClient.clear();
    useAuthStore.getState().clearAuth();
  });

  it("renders header controls, 2-column chair grid (C01/C02), filter empty states, and bottom icon+label bar", async () => {
    const chairs = makeLiveChairs();
    const getSpy = vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: chairs };
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/waiter/customer-calls") return { data: [] };
      throw new Error(`Unexpected GET ${url}`);
    });

    render(<WaiterMobileFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    const c01Card = await screen.findByTestId("waiter-mobile-chair-card-GRAA1");
    const c02Card = await screen.findByTestId("waiter-mobile-chair-card-GRAA2");
    expect(getSpy).toHaveBeenCalledWith("/chairs/live", {
      signal: expect.any(AbortSignal),
    });

    // 2 chairs per row & displays C01/C02 only
    const grid = screen.getByTestId("waiter-mobile-chairs-grid");
    expect(grid.className).toContain("grid-cols-2");
    expect(c01Card.textContent).toContain("C01");
    expect(c01Card.textContent).not.toContain("GRAA1");
    expect(c02Card.textContent).toContain("C02");

    // Sound mute button toggles cleanly
    const soundBtn = screen.getByTestId("waiter-mobile-sound-toggle");
    expect(soundBtn.getAttribute("aria-label")).toBe("Mute ready chime");
    fireEvent.click(soundBtn);
    expect(soundBtn.getAttribute("aria-label")).toBe("Unmute ready chime");

    // Bottom bar shows stacked icon+text tabs & switches to rich Ready / Calls empty screens
    const bottomBar = screen.getByTestId("waiter-mobile-bottom-bar");
    const floorTab = within(bottomBar).getByTestId("waiter-mobile-tab-floor");
    expect(floorTab.className).toContain("flex-col");
    fireEvent.click(within(bottomBar).getByTestId("waiter-mobile-tab-calls"));
    expect((await screen.findByTestId("waiter-mobile-calls-empty")).textContent).toContain(
      "No active calls",
    );

    fireEvent.click(within(bottomBar).getByTestId("waiter-mobile-tab-ready"));
    expect(
      (await screen.findByTestId("waiter-mobile-ready-screen")).textContent,
    ).toContain("Ready to Serve");

    // Back to Floor and check filter empty state for Cooking
    fireEvent.click(within(bottomBar).getByTestId("waiter-mobile-tab-floor"));
    const filterGroup = await screen.findByRole("group", {
      name: "Filter chairs by floor status",
    });
    fireEvent.click(within(filterGroup).getByRole("button", { name: /^Cooking\b/i }));
    const emptyFloor = await screen.findByTestId("waiter-mobile-floor-empty");
    expect(emptyFloor.textContent).toContain("No chairs cooking");
  });

  it("opens full-screen Items -> KOT Basket -> sends KOT (chairCode) -> shows Order Details with tracking badges", async () => {
    let chairs = makeLiveChairs();
    let placedOrder: OrderView | null = null;
    let placedTicket: waiterMobileApi.WaiterKitchenTicket | null = null;

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: chairs };
      if (url === "/menu/items/all") return { data: SAMPLE_MENU_ITEMS };
      if (url === "/kitchen/orders") {
        return { data: placedTicket ? [placedTicket] : [] };
      }
      if (url === "/waiter/customer-calls") return { data: [] };
      if (url === "/orders") {
        return {
          data: {
            content: placedOrder ? [placedOrder] : [],
            totalPages: 1,
            totalElements: placedOrder ? 1 : 0,
            number: 0,
            size: 100,
          },
        };
      }
      if (url === "/orders/ord-new-c01" && placedOrder) {
        return { data: placedOrder };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    const postSpy = vi.spyOn(apiClient, "post").mockImplementation(async (url) => {
      if (url === "/orders") {
        placedOrder = {
          id: "ord-new-c01",
          orderNumber: "ORD-9101",
          status: "OPEN",
          paymentStatus: "UNPAID",
          orderSource: "POS",
          chairCode: "GRAA1",
          tableCode: "CHAIR",
          kitchenStatus: "QUEUED",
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
              id: "li-9101",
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
        placedTicket = {
          id: "tkt-9101",
          orderId: "ord-new-c01",
          orderNumber: "ORD-9101",
          kitchenStatus: "QUEUED",
          createdAt: TIMESTAMP,
          orderSource: "POS",
          chairCode: "GRAA1",
          items: [
            {
              id: "k-9101",
              menuItemId: "MENU-1",
              name: "Paneer Butter Masala",
              quantity: 1,
              kitchenStatus: "QUEUED",
            },
          ],
        };
        chairs = chairs.map((c) =>
          c.chairCode === "GRAA1"
            ? {
                ...c,
                floorState: "COOKING",
                activeOrderId: "ord-new-c01",
                orderNumber: "ORD-9101",
                kitchenStatus: "QUEUED",
                paymentStatus: "UNPAID",
                itemCount: 1,
                grandTotal: 252,
                balanceDue: 252,
              }
            : c,
        );
        return { status: 201, data: placedOrder };
      }
      throw new Error(`Unexpected POST ${url}`);
    });

    render(<WaiterMobileFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    // Click Free chair C01 -> navigates straight to full-screen Menu Items (1 per row, icon-only back)
    fireEvent.click(await screen.findByTestId("waiter-mobile-chair-card-GRAA1"));
    expect(screen.queryByTestId("waiter-mobile-order-details")).toBeNull();
    expect(await screen.findByTestId("waiter-mobile-menu-card-MENU-1")).toBeTruthy();
    const itemsBackBtn = screen.getByTestId("waiter-mobile-items-back-btn");
    expect(itemsBackBtn.getAttribute("aria-label")).toBe("Back to Floor");
    expect(itemsBackBtn.textContent?.trim()).toBe("");
    expect(screen.getByTestId("waiter-mobile-menu-list").className).toContain("grid-cols-1");
    expect(screen.getByTestId("waiter-mobile-menu-list").className).not.toContain("sm:grid-cols-2");

    // Category pill & Veg filter
    fireEvent.click(screen.getByTestId("waiter-mobile-diet-filter-btn"));
    fireEvent.click(screen.getByRole("button", { name: "Veg" }));
    expect(screen.queryByTestId("waiter-mobile-menu-card-MENU-2")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Beverages" }));
    expect(screen.getByTestId("waiter-mobile-menu-card-MENU-3")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "All" }));

    // Add item & open full-screen KOT Basket via Cart icon
    fireEvent.click(screen.getByTestId("waiter-mobile-menu-item-MENU-1"));
    expect(screen.getByTestId("waiter-mobile-qty-val-MENU-1").textContent).toBe("1");
    fireEvent.click(screen.getByTestId("waiter-mobile-menu-cart-btn"));

    const basket = await screen.findByTestId("waiter-mobile-kot-basket-screen");
    expect(basket.textContent).toContain("KOT Order Basket");
    expect(basket.textContent).toContain("C01");
    expect(basket.textContent).toContain("Paneer Butter Masala");
    expect(within(basket).getByTestId("waiter-mobile-basket-add-items-btn")).toBeTruthy();
    expect(within(basket).getByTestId("waiter-mobile-basket-back-btn").textContent?.trim()).toBe("");

    // Submit KOT -> sends chairCode: GRAA1 -> opens Order Details screen
    fireEvent.click(within(basket).getByTestId("waiter-mobile-submit-order-btn"));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/orders",
        {
          orderType: "DINE_IN",
          chairCode: "GRAA1",
          items: [{ menuItemId: "MENU-1", quantity: 1 }],
          payments: [],
        },
        { headers: { "Idempotency-Key": expect.any(String) } },
      );
    });

    const orderDetails = await screen.findByTestId("waiter-mobile-order-details");
    await waitFor(() => {
      expect(orderDetails.textContent).toContain("Order #ORD-9101");
      expect(orderDetails.textContent).toContain("Queued");
    });
    expect(within(orderDetails).getByTestId("waiter-mobile-add-items-btn")).toBeTruthy();

    // Payment button must remain disabled ("Payment Pending") until served
    const paymentBtn = within(orderDetails).getByTestId(
      "waiter-mobile-payment-btn",
    ) as HTMLButtonElement;
    expect(paymentBtn.disabled).toBe(true);
    expect(paymentBtn.textContent).toContain("Payment Pending");

    // Returning to Floor and re-opening C01 goes directly to Order Details (not Items)
    fireEvent.click(within(orderDetails).getByTestId("waiter-mobile-order-back-btn"));
    fireEvent.click(await screen.findByTestId("waiter-mobile-chair-card-GRAA1"));
    expect(await screen.findByTestId("waiter-mobile-order-details")).toBeTruthy();
    expect(screen.queryByTestId("waiter-mobile-menu-list")).toBeNull();
  });

  it("enables Payment only after serving all items, navigates to full-screen Payment methods, and vacates chair", async () => {
    let chairs = makeLiveChairs();
    let order2: OrderView = {
      id: "ord-2",
      orderNumber: "ORD-2002",
      status: "OPEN",
      paymentStatus: "UNPAID",
      orderSource: "QR_CUSTOMER",
      chairCode: "GRAA2",
      tableCode: "CHAIR",
      kitchenStatus: "READY",
      subtotal: 320,
      discountTotal: 0,
      taxTotal: 16,
      grandTotal: 336,
      balanceDue: 336,
      createdBy: "u-waiter",
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [
        {
          id: "li-2",
          menuItemId: "MENU-2",
          name: "Butter Chicken",
          price: 320,
          quantity: 1,
          discount: 0,
          cgst: 8,
          sgst: 8,
          vat: 0,
          lineTotal: 336,
        },
      ],
    };
    let ticket2: waiterMobileApi.WaiterKitchenTicket = {
      id: "tkt-2",
      orderId: "ord-2",
      orderNumber: "ORD-2002",
      kitchenStatus: "READY",
      createdAt: TIMESTAMP,
      orderSource: "QR_CUSTOMER",
      chairCode: "GRAA2",
      items: [
        {
          id: "k-2",
          menuItemId: "MENU-2",
          name: "Butter Chicken",
          quantity: 1,
          kitchenStatus: "READY",
        },
      ],
    };

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: chairs };
      if (url === "/kitchen/orders") return { data: [ticket2] };
      if (url === "/waiter/customer-calls") return { data: [] };
      if (url === "/orders") {
        return {
          data: {
            content: order2.paymentStatus === "PAID" ? [] : [order2],
            totalPages: 1,
            totalElements: order2.paymentStatus === "PAID" ? 0 : 1,
            number: 0,
            size: 100,
          },
        };
      }
      if (url === "/orders/ord-2") return { data: order2 };
      throw new Error(`Unexpected GET ${url}`);
    });

    vi.spyOn(apiClient, "patch").mockImplementation(async (url) => {
      if (url === "/kitchen/orders/tkt-2/items/k-2/status") {
        ticket2 = {
          ...ticket2,
          kitchenStatus: "SERVED",
          items: [{ ...ticket2.items[0], kitchenStatus: "SERVED" }],
        };
        order2 = { ...order2, kitchenStatus: "SERVED" };
        chairs = chairs.map((c) =>
          c.chairCode === "GRAA2"
            ? { ...c, floorState: "BILL_DUE", kitchenStatus: "SERVED" }
            : c,
        );
        return { data: ticket2 };
      }
      throw new Error(`Unexpected PATCH ${url}`);
    });

    const postSpy = vi.spyOn(apiClient, "post").mockImplementation(async (url) => {
      if (url === "/orders/ord-2/payments") {
        order2 = { ...order2, status: "COMPLETED", paymentStatus: "PAID", balanceDue: 0 };
        chairs = chairs.map((c) =>
          c.chairCode === "GRAA2"
            ? {
                ...c,
                floorState: "FREE",
                activeOrderId: null,
                orderNumber: null,
                kitchenStatus: null,
                paymentStatus: null,
                itemCount: 0,
                grandTotal: 0,
                balanceDue: 0,
              }
            : c,
        );
        return {
          data: {
            id: "pay-2",
            orderId: "ord-2",
            method: "UPI",
            amount: 336,
            referenceNo: "UTR777",
            createdAt: TIMESTAMP,
            paymentStatus: "PAID",
            openCashDrawer: false,
          },
        };
      }
      throw new Error(`Unexpected POST ${url}`);
    });

    render(<WaiterMobileFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    // Open READY chair C02 -> shows Order Details immediately
    fireEvent.click(await screen.findByTestId("waiter-mobile-chair-card-GRAA2"));
    const orderDetails = await screen.findByTestId("waiter-mobile-order-details");

    const serveAllBtn = await within(orderDetails).findByTestId(
      "waiter-mobile-serve-all-ord-2",
    );
    fireEvent.click(serveAllBtn);

    const payBtn = within(orderDetails).getByTestId(
      "waiter-mobile-payment-btn",
    ) as HTMLButtonElement;
    await waitFor(() => expect(payBtn.disabled).toBe(false));
    expect(payBtn.textContent).toContain("Payment");

    // Open full-screen Payment view, switch payment method & settle
    fireEvent.click(payBtn);
    const paymentScreen = await screen.findByTestId("waiter-mobile-payment-screen");
    expect(paymentScreen.textContent).toContain("C02");
    expect(paymentScreen.textContent).toContain("336.00");

    fireEvent.click(within(paymentScreen).getByTestId("waiter-mobile-pay-mode-CASH"));
    expect(within(paymentScreen).getByLabelText("Cash Tendered (₹)")).toBeTruthy();

    fireEvent.click(within(paymentScreen).getByTestId("waiter-mobile-pay-mode-UPI"));
    fireEvent.change(within(paymentScreen).getByLabelText("UPI reference number"), {
      target: { value: "UTR777" },
    });
    fireEvent.click(within(paymentScreen).getByTestId("waiter-mobile-confirm-payment-btn"));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/orders/ord-2/payments",
        { method: "UPI", amount: 336, referenceNo: "UTR777" },
        { headers: { "Idempotency-Key": expect.any(String) } },
      );
    });

    // Returns to Floor & vacates chair C02 to Free
    const c02After = await screen.findByTestId("waiter-mobile-chair-card-GRAA2");
    await waitFor(() => expect(c02After.textContent).toContain("Free"));
  });

  it("renders single-line order IDs in Ready and Calls screens and visible 20px search icon on Floor", async () => {
    const chairs = makeLiveChairs();
    const readyTickets: waiterMobileApi.WaiterKitchenTicket[] = [
      {
        id: "tkt-long-1",
        orderId: "ord-2",
        orderNumber: "ORD-GRA202612160002",
        kitchenStatus: "READY",
        createdAt: TIMESTAMP,
        orderSource: "QR_CUSTOMER",
        chairCode: "GRAA2",
        items: [
          {
            id: "k-long-1",
            name: "Butter Chicken",
            quantity: 1,
            kitchenStatus: "READY",
          },
        ],
      },
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: chairs };
      if (url === "/kitchen/orders") return { data: readyTickets };
      if (url === "/waiter/customer-calls") {
        return {
          data: [
            {
              id: "call-long-1",
              tableCode: null,
              tableLabel: "GRAA2",
              chairCode: "GRAA2",
              requestType: "WAITER_CALL",
              message: "Need bill please",
              status: "OPEN",
              createdAt: TIMESTAMP,
            },
          ],
        };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    render(<WaiterMobileFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await screen.findByTestId("waiter-mobile-chair-card-GRAA1");
    const searchInput = screen.getByLabelText("Search chairs by code or order number");
    const searchSvg = searchInput.parentElement?.querySelector("svg");
    expect(searchSvg?.getAttribute("class")).toContain("w-5 h-5");

    fireEvent.click(screen.getByTestId("waiter-mobile-tab-ready"));
    const readyCard = await screen.findByTestId("waiter-mobile-ready-card-tkt-long-1");
    const readyOrderSpan = within(readyCard).getByText("• #ORD-GRA202612160002");
    expect(readyOrderSpan.className).toContain("whitespace-nowrap");
    expect(readyOrderSpan.className).toContain("truncate");

    fireEvent.click(screen.getByTestId("waiter-mobile-tab-calls"));
    const callCard = await screen.findByTestId("waiter-mobile-call-card-GRAA2");
    const callOrderSpan = within(callCard).getByText("#ORD-2002");
    expect(callOrderSpan.className).toContain("whitespace-nowrap");
    expect(callOrderSpan.className).toContain("truncate");
  });
});
