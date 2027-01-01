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

    // 2 chairs per row & displays exact manager chair codes (GRAA1/GRAA2)
    const grid = screen.getByTestId("waiter-mobile-chairs-grid");
    expect(grid.className).toContain("grid-cols-2");
    expect(c01Card.textContent).toContain("GRAA1");
    expect(c02Card.textContent).toContain("GRAA2");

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

    // Back to Floor and verify mobile filter pills omit Ready & Calls (which have dedicated bottom tabs)
    fireEvent.click(within(bottomBar).getByTestId("waiter-mobile-tab-floor"));
    const filterGroup = await screen.findByRole("group", {
      name: "Filter chairs by floor status",
    });
    expect(within(filterGroup).queryByRole("button", { name: /^Ready\b/i })).toBeNull();
    expect(within(filterGroup).queryByRole("button", { name: /^Calls\b/i })).toBeNull();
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
    expect(basket.textContent).toContain("GRAA1");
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
      expect(orderDetails.textContent).toContain("#ORD-9101");
      expect(orderDetails.textContent).toContain("Chair Order");
      expect(orderDetails.textContent).toContain("Queued");
    });
    expect(within(orderDetails).getByTestId("waiter-mobile-add-items-btn")).toBeTruthy();

    // Payment button must remain disabled ("Payment") until served
    const paymentBtn = within(orderDetails).getByTestId(
      "waiter-mobile-payment-btn",
    ) as HTMLButtonElement;
    expect(paymentBtn.disabled).toBe(true);
    expect(paymentBtn.textContent?.trim()).toBe("Payment");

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
                floorState: "VACATE_PENDING",
                paymentStatus: "PAID",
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
      if (url === "/chairs/GRAA2/vacate") {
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
        const freeChair = chairs.find((c) => c.chairCode === "GRAA2");
        return { data: freeChair };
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
      "waiter-mobile-serve-all-chair",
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
    expect(paymentScreen.textContent).toContain("GRAA2");
    expect(paymentScreen.textContent).toContain("336.00");

    fireEvent.click(within(paymentScreen).getByTestId("waiter-mobile-pay-mode-CASH"));
    expect(within(paymentScreen).getByLabelText("Cash Tendered (₹)")).toBeTruthy();
    const exactChip = within(paymentScreen).getByRole("button", { name: "Exact" });
    expect(exactChip.parentElement?.className).toContain("grid-cols-2");
    expect(exactChip.parentElement?.className).toContain("sm:grid-cols-4");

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

    // Stays on GRAA2 Order Details after payment (does NOT auto-redirect to Floor) until Waiter vacates chair
    const detailsAfterPay = await screen.findByTestId("waiter-mobile-order-details");
    const vacateBtn = await within(detailsAfterPay).findByTestId("waiter-mobile-vacate-btn");
    fireEvent.click(vacateBtn);

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/chairs/GRAA2/vacate",
        {},
        expect.any(Object),
      );
    });

    const c02After = await screen.findByTestId("waiter-mobile-chair-card-GRAA2");
    await waitFor(() => {
      expect(c02After.textContent).toContain("Free");
      expect(c02After.textContent).toContain("Empty");
      expect(c02After.textContent).not.toContain("QR");
    });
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

  it("handles BILL_SETTLEMENT Settle Bill CTA on mobile, View Cart bar, filter click-outside, and menu add-ons", async () => {
    let chairs = [
      ...makeLiveChairs(),
      {
        chairId: "ch-3",
        chairCode: "GRAA3",
        active: true,
        floorState: "BILL_DUE",
        activeOrderId: "ord-3",
        orderNumber: "ORD-2003",
        orderSource: "QR_CUSTOMER",
        kitchenStatus: "SERVED",
        paymentStatus: "UNPAID",
        itemCount: 1,
        grandTotal: 336,
        balanceDue: 336,
        updatedAt: TIMESTAMP,
      },
    ];
    let orderDetail: OrderView = {
      id: "ord-3",
      orderNumber: "ORD-2003",
      status: "OPEN",
      paymentStatus: "UNPAID",
      orderSource: "QR_CUSTOMER",
      chairCode: "GRAA3",
      tableCode: "CHAIR",
      kitchenStatus: "SERVED",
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
          id: "line-3",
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

    const menuWithAddons: waiterMobileApi.WaiterMenuItem[] = [
      {
        ...SAMPLE_MENU_ITEMS[0],
        addons: [
          {
            id: "addon-extra-butter",
            name: "Extra Butter",
            priceDelta: 30,
            available: true,
            sortOrder: 1,
          },
        ],
      },
      ...SAMPLE_MENU_ITEMS.slice(1),
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: chairs };
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/waiter/customer-calls") {
        return {
          data: [
            {
              id: "call-bill-mob-1",
              tableCode: null,
              tableLabel: "GRAA3",
              chairCode: "GRAA3",
              requestType: "BILL_SETTLEMENT",
              message: "Customer wants to pay bill by Cash",
              status: "OPEN",
              createdAt: TIMESTAMP,
            },
          ],
        };
      }
      if (url === "/menu/items/all") return { data: menuWithAddons };
      if (url === "/orders/ord-3") return { data: orderDetail };
      if (url === "/orders") {
        return {
          data: {
            content: [orderDetail],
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
      if (url === "/orders/ord-3/payments") {
        orderDetail = {
          ...orderDetail,
          status: "COMPLETED",
          paymentStatus: "PAID",
          paidAmount: 336,
          balanceDue: 0,
        };
        chairs = chairs.map((c) =>
          c.chairCode === "GRAA3"
            ? {
                ...c,
                floorState: "VACATE_PENDING",
                paymentStatus: "PAID",
                balanceDue: 0,
              }
            : c,
        );
        return {
          status: 201,
          data: {
            id: "pay-3",
            orderId: "ord-3",
            method: "CASH",
            amount: 336,
            createdAt: TIMESTAMP,
            paymentStatus: "PAID",
            openCashDrawer: true,
          },
        };
      }
      if (url === "/orders") {
        return { status: 201, data: { ...orderDetail, id: "ord-new-mob" } };
      }
      throw new Error(`Unexpected POST ${url}`);
    });
    const patchSpy = vi.spyOn(apiClient, "patch").mockImplementation(async (url) => {
      if (url === "/waiter/customer-calls/call-bill-mob-1/attend") {
        return {
          status: 200,
          data: {
            id: "call-bill-mob-1",
            tableCode: null,
            tableLabel: "GRAA3",
            chairCode: "GRAA3",
            requestType: "BILL_SETTLEMENT",
            message: "Customer wants to pay bill by Cash",
            status: "ATTENDED",
            createdAt: TIMESTAMP,
          },
        };
      }
      throw new Error(`Unexpected PATCH ${url}`);
    });

    render(<WaiterMobileFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    await screen.findByTestId("waiter-mobile-chair-card-GRAA1");

    // Ready view ignores synthetic live chairs when /kitchen/orders returns no READY tickets
    fireEvent.click(screen.getByTestId("waiter-mobile-tab-ready"));
    expect((await screen.findByTestId("waiter-mobile-ready-empty")).textContent).toContain(
      "No dishes ready",
    );

    // Calls view renders SETTLE BILL + Settle Bill CTA & navigates straight to Payment when all orders served
    fireEvent.click(screen.getByTestId("waiter-mobile-tab-calls"));
    const callCard = await screen.findByTestId("waiter-mobile-call-card-GRAA3");
    expect(callCard.textContent).toContain("SETTLE BILL");
    expect(callCard.textContent).toContain("#ORD-2003");
    fireEvent.click(within(callCard).getByTestId("waiter-mobile-settle-bill-call-call-bill-mob-1"));

    const confirmCashBtn = await screen.findByTestId("waiter-mobile-confirm-payment-btn");
    expect(confirmCashBtn.textContent).toContain("Confirm Cash Payment");
    expect(confirmCashBtn.className).toContain("#D97706");

    // Going back to Order Details keeps clean "Payment" CTA with amber call accent
    fireEvent.click(screen.getByTestId("waiter-mobile-payment-back-btn"));
    const payBtn = await screen.findByTestId("waiter-mobile-payment-btn");
    await waitFor(() => {
      expect(payBtn.textContent?.trim()).toBe("Payment");
      expect(payBtn.className).toContain("#D97706");
    });

    fireEvent.click(payBtn);
    const confirmCashBtn2 = await screen.findByTestId("waiter-mobile-confirm-payment-btn");
    fireEvent.click(confirmCashBtn2);
    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/orders/ord-3/payments",
        { method: "CASH", amount: 336, referenceNo: undefined },
        { headers: { "Idempotency-Key": expect.any(String) } },
      );
      expect(patchSpy).toHaveBeenCalledWith("/waiter/customer-calls/call-bill-mob-1/attend");
    });

    // Waiter stays on GRAA3 Order Details after payment -> return to Floor manually, then open Free chair C01 menu
    const gr3Details = await screen.findByTestId("waiter-mobile-order-details");
    await within(gr3Details).findByTestId("waiter-mobile-vacate-btn");
    fireEvent.click(within(gr3Details).getByTestId("waiter-mobile-order-back-btn"));

    fireEvent.click(await screen.findByTestId("waiter-mobile-chair-card-GRAA1"));
    await screen.findByTestId("waiter-mobile-menu-item-MENU-1");

    fireEvent.click(screen.getByTestId("waiter-mobile-diet-filter-btn"));
    expect(screen.getByRole("group", { name: "Dietary filter" })).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("group", { name: "Dietary filter" })).toBeNull();

    // Selecting MENU-1 opens add-on modal, shows no extra Add-ons button, and preserves selection when + stepper is tapped
    expect(screen.queryByTestId("waiter-mobile-addon-btn-MENU-1")).toBeNull();
    fireEvent.click(screen.getByTestId("waiter-mobile-menu-item-MENU-1"));
    const addonOption = await screen.findByTestId("addon-option-addon-extra-butter");
    fireEvent.click(addonOption);
    fireEvent.click(screen.getByTestId("addon-confirm-btn"));

    expect(screen.queryByTestId("waiter-mobile-addon-btn-MENU-1")).toBeNull();
    fireEvent.click(await screen.findByTestId("waiter-mobile-qty-inc-MENU-1"));
    expect((await screen.findByTestId("addon-item-qty-val")).textContent).toBe("1");
    expect(screen.getByTestId("addon-qty-val-addon-extra-butter").textContent).toBe("1");
    fireEvent.click(screen.getByTestId("addon-cancel-btn"));

    // Sticky bottom View Cart bar opens KOT basket and sends addonIds
    expect(screen.getByLabelText("Search menu dishes").getAttribute("type")).toBe("text");
    const viewCartBtn = await screen.findByTestId("waiter-mobile-view-cart-btn");
    expect(viewCartBtn.textContent).toContain("View Cart");
    expect(viewCartBtn.querySelector("svg")?.getAttribute("class")).toContain("h-[22px]");
    fireEvent.click(viewCartBtn);

    fireEvent.click(await screen.findByTestId("waiter-mobile-submit-order-btn"));
    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/orders",
        {
          orderType: "DINE_IN",
          chairCode: "GRAA1",
          items: [
            {
              menuItemId: "MENU-1",
              quantity: 1,
              addonIds: ["addon-extra-butter"],
            },
          ],
          payments: [],
        },
        { headers: { "Idempotency-Key": expect.any(String) } },
      );
    });
  });

  it("combines multiple unpaid chair orders into one single bill on mobile, settles cleanly, and excludes paid orders from future bills", async () => {
    let chairs: waiterMobileApi.LiveTableStatusDto[] = [
      {
        tableId: "ch-1",
        tableCode: "GRAA1",
        chairCode: "GRAA1",
        tableLabel: "GRAA1",
        active: true,
        floorState: "BILL_DUE",
        orderId: "ord-b",
        orderNumber: "ORD-3002",
        orderStatus: "OPEN",
        orderSource: "QR_CUSTOMER",
        kitchenStatus: "SERVED",
        paymentStatus: "UNPAID",
        itemCount: 2,
        grandTotal: 420,
        paidAmount: 0,
        balanceDue: 420,
        customerName: null,
        createdAt: TIMESTAMP,
        updatedAt: TIMESTAMP,
        items: [],
      },
    ];

    let chairOrders: OrderView[] = [
      {
        id: "ord-a",
        orderNumber: "ORD-3001",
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
        createdBy: "guest",
        createdAt: TIMESTAMP,
        updatedAt: TIMESTAMP,
        items: [
          {
            id: "li-a",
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
      },
      {
        id: "ord-b",
        orderNumber: "ORD-3002",
        status: "OPEN",
        paymentStatus: "UNPAID",
        orderSource: "POS",
        chairCode: "GRAA1",
        tableCode: "CHAIR",
        kitchenStatus: "SERVED",
        subtotal: 160,
        discountTotal: 0,
        taxTotal: 8,
        grandTotal: 168,
        balanceDue: 168,
        createdBy: "u-waiter",
        createdAt: TIMESTAMP,
        updatedAt: TIMESTAMP,
        items: [
          {
            id: "li-b",
            menuItemId: "MENU-2",
            name: "Garlic Naan",
            price: 80,
            quantity: 2,
            discount: 0,
            cgst: 4,
            sgst: 4,
            vat: 0,
            lineTotal: 168,
          },
        ],
      },
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: chairs };
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/waiter/customer-calls") return { data: [] };
      if (url === "/orders") {
        const openOrders = chairOrders.filter((o) => o.status === "OPEN");
        return {
          data: {
            content: openOrders,
            totalPages: 1,
            totalElements: openOrders.length,
            number: 0,
            size: 100,
          },
        };
      }
      if (url === "/orders/ord-b") {
        return { data: chairOrders.find((o) => o.id === "ord-b") };
      }
      if (url === "/orders/ord-c") {
        return { data: chairOrders.find((o) => o.id === "ord-c") };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    const postSpy = vi.spyOn(apiClient, "post").mockImplementation(async (url) => {
      if (url === "/orders/group-payments") {
        const paidOrderIds = ["ord-a", "ord-b"];
        const paidOrders = chairOrders.filter((order) => paidOrderIds.includes(order.id));
        chairOrders = chairOrders.map((order) =>
          paidOrderIds.includes(order.id)
            ? { ...order, status: "COMPLETED", paymentStatus: "PAID", paidAmount: order.grandTotal, balanceDue: 0 }
            : order,
        );
        chairs = chairs.map((chair) =>
          chair.chairCode === "GRAA1"
            ? { ...chair, floorState: "VACATE_PENDING", paymentStatus: "PAID", balanceDue: 0 }
            : chair,
        );
        return {
          data: paidOrders.map((order, index) => ({
            id: `pay-${order.id}`,
            orderId: order.id,
            method: "UPI",
            amount: order.grandTotal,
            referenceNo: index === 0 ? "UTR555" : "UTR555-2",
            createdAt: TIMESTAMP,
            paymentStatus: "PAID",
            openCashDrawer: false,
          })),
        };
      }
      const paidId = url.match(/^\/orders\/([^/]+)\/payments$/)?.[1];
      if (paidId) {
        const paidOrder = chairOrders.find((o) => o.id === paidId)!;
        chairOrders = chairOrders.map((o) =>
          o.id === paidId
            ? {
                ...o,
                status: "COMPLETED",
                paymentStatus: "PAID",
                paidAmount: o.grandTotal,
                balanceDue: 0,
              }
            : o,
        );
        const anyOpenLeft = chairOrders.some((o) => o.status === "OPEN");
        if (!anyOpenLeft) {
          chairs = chairs.map((c) =>
            c.chairCode === "GRAA1"
              ? {
                  ...c,
                  floorState: "VACATE_PENDING",
                  paymentStatus: "PAID",
                  balanceDue: 0,
                }
              : c,
          );
        }
        return {
          data: {
            id: `pay-${paidId}`,
            orderId: paidId,
            method: "UPI",
            amount: paidOrder.grandTotal,
            referenceNo: paidId === "ord-a" ? "UTR555" : "UTR555-2",
            createdAt: TIMESTAMP,
            paymentStatus: "PAID",
            openCashDrawer: false,
          },
        };
      }
      if (url === "/chairs/GRAA1/vacate") {
        chairs = chairs.map((c) =>
          c.chairCode === "GRAA1"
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
            chairId: "c-1",
            chairCode: "GRAA1",
            active: true,
            floorState: "FREE",
          },
        };
      }
      throw new Error(`Unexpected POST ${url}`);
    });

    render(<WaiterMobileFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    fireEvent.click(await screen.findByTestId("waiter-mobile-chair-card-GRAA1"));
    const orderDetails = await screen.findByTestId("waiter-mobile-order-details");

    // Grouped order containers (`Order 1`, `Order 2`) show cleanly with no dark summary box and combined total on Payment CTA (252 + 168 = 420.00)
    expect(within(orderDetails).queryByTestId("waiter-mobile-chair-bill-summary")).toBeNull();
    await waitFor(() => {
      expect(orderDetails.textContent).toContain("Single Bill (2 orders)");
      expect(orderDetails.textContent).toContain("Order 1");
      expect(orderDetails.textContent).toContain("Order 2");
      expect(within(orderDetails).getByTestId("waiter-mobile-payment-btn").textContent?.trim()).toBe("Payment");
    });

    // Payment view renders combined bill banner, breakdown toggle, and settles both orders with unique refs
    fireEvent.click(within(orderDetails).getByTestId("waiter-mobile-payment-btn"));
    const paymentScreen = await screen.findByTestId("waiter-mobile-payment-screen");
    expect(
      within(paymentScreen).getByTestId("waiter-mobile-single-chair-bill-banner")
        .textContent,
    ).toContain("Single Chair Bill (2 orders combined)");
    expect(paymentScreen.textContent).toContain("420.00");

    fireEvent.click(
      within(within(paymentScreen).getByTestId("waiter-mobile-payment-bill-breakdown")).getByRole(
        "button",
      ),
    );
    expect(paymentScreen.textContent).toContain("Paneer Butter Masala");
    expect(paymentScreen.textContent).toContain("Garlic Naan");

    fireEvent.change(within(paymentScreen).getByLabelText("UPI reference number"), {
      target: { value: "UTR555" },
    });
    fireEvent.click(
      within(paymentScreen).getByTestId("waiter-mobile-confirm-payment-btn"),
    );

    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1));
    expect(postSpy).toHaveBeenCalledWith("/orders/group-payments", {
      orderIds: ["ord-a", "ord-b"],
      method: "UPI",
      referenceNo: "UTR555",
    });

    // Stays on Order Details after paying -> click Vacate Chair -> returns to Floor with Free status, then simulate brand-new order ORD-3003 on GRAA1 -> must NOT include paid 420.00
    const detailsAfterBatch = await screen.findByTestId("waiter-mobile-order-details");
    fireEvent.click(await within(detailsAfterBatch).findByTestId("waiter-mobile-vacate-btn"));
    const freeCard = await screen.findByTestId("waiter-mobile-chair-card-GRAA1");
    await waitFor(() => expect(freeCard.textContent).toContain("Free"));

    chairOrders = [
      ...chairOrders,
      {
        id: "ord-c",
        orderNumber: "ORD-3003",
        status: "OPEN",
        paymentStatus: "UNPAID",
        orderSource: "POS",
        chairCode: "GRAA1",
        tableCode: "CHAIR",
        kitchenStatus: "SERVED",
        subtotal: 90,
        discountTotal: 0,
        taxTotal: 4.5,
        grandTotal: 94.5,
        balanceDue: 94.5,
        createdBy: "u-waiter",
        createdAt: TIMESTAMP,
        updatedAt: TIMESTAMP,
        items: [
          {
            id: "li-c",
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
    ];
    chairs = chairs.map((c) =>
      c.chairCode === "GRAA1"
        ? {
            ...c,
            floorState: "BILL_DUE",
            activeOrderId: "ord-c",
            orderNumber: "ORD-3003",
            kitchenStatus: "SERVED",
            paymentStatus: "UNPAID",
            itemCount: 1,
            grandTotal: 94.5,
            balanceDue: 94.5,
          }
        : c,
    );
    await queryClient.invalidateQueries();

    fireEvent.click(await screen.findByTestId("waiter-mobile-chair-card-GRAA1"));
    const nextOrderDetails = await screen.findByTestId("waiter-mobile-order-details");
    await waitFor(() => {
      expect(nextOrderDetails.textContent).toContain("#ORD-3003");
      expect(within(nextOrderDetails).getByTestId("waiter-mobile-payment-btn").textContent?.trim()).toBe("Payment");
      expect(nextOrderDetails.textContent).not.toContain("420.00");
      expect(nextOrderDetails.textContent).not.toContain("Single Bill");
    });
  });

  it("handles Pay via Waiter face-to-face call on Mobile, routes straight to Payment, and settles chosen Card mode", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const chairs = [
      {
        chairId: "chair-m-upi",
        chairCode: "GRAA3",
        label: "GRAA3",
        active: true,
        floorState: "BILL_DUE",
        activeOrderId: "ord-m-upi",
        orderNumber: "ORD-M-UPI",
        orderStatus: "OPEN",
        orderSource: "QR_CUSTOMER",
        kitchenStatus: "SERVED",
        paymentStatus: "UNPAID",
        itemCount: 1,
        grandTotal: 336,
        paidAmount: 0,
        balanceDue: 336,
        customerName: null,
        createdAt: TIMESTAMP,
        updatedAt: TIMESTAMP,
        items: [],
      },
    ];
    const orderDetail = {
      id: "ord-m-upi",
      orderNumber: "ORD-M-UPI",
      status: "OPEN",
      paymentStatus: "UNPAID",
      orderSource: "QR_CUSTOMER",
      chairCode: "GRAA3",
      tableCode: "CHAIR",
      kitchenStatus: "SERVED",
      subtotal: 320,
      discountTotal: 0,
      taxTotal: 16,
      grandTotal: 336,
      balanceDue: 336,
      createdBy: null,
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      items: [
        {
          id: "li-m-upi",
          menuItemId: "MENU-1",
          name: "Ghee Roast",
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
    const calls = [
      {
        id: "call-mob-pw",
        tableCode: null,
        chairCode: "GRAA3",
        tableLabel: "GRAA3",
        requestType: "BILL_SETTLEMENT",
        message: "Pay via Waiter Requested (₹336.00) for #ORD-M-UPI — Confirm Cash / UPI / Card at chair",
        status: "OPEN",
        createdAt: TIMESTAMP,
      },
    ];

    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: chairs };
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/waiter/customer-calls") return { data: calls };
      if (url === "/orders") {
        return {
          data: {
            content: [orderDetail],
            totalPages: 1,
            totalElements: 1,
            number: 0,
            size: 100,
          },
        };
      }
      if (url === "/orders/ord-m-upi") return { data: orderDetail };
      if (url === "/menu/items/all") return { data: [] };
      throw new Error(`Unexpected GET ${url}`);
    });

    const putSpy = vi.spyOn(apiClient, "put").mockImplementation(async (_url, body) => {
      const payload = body as { orderIds?: string[]; method?: string };
      return {
        data: {
          orderIds: payload.orderIds ?? ["ord-m-upi"],
          method: payload.method ?? "UPI",
          upiUri:
            payload.method === "UPI"
              ? "upi://pay?pa=grandhorizon@upi&pn=Grand%20Horizon&am=336.00&cu=INR"
              : null,
          amountPaise: 33600,
        },
      };
    });

    const postSpy = vi.spyOn(apiClient, "post").mockResolvedValue({
      data: {
        id: "pay-m-card",
        orderId: "ord-m-upi",
        method: "CARD",
        amount: 336,
        createdAt: TIMESTAMP,
        paymentStatus: "PAID",
        openCashDrawer: false,
      },
    });

    const patchSpy = vi.spyOn(apiClient, "patch").mockResolvedValue({
      data: { ...calls[0], status: "ATTENDED" },
    });

    render(<WaiterMobileFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    const chairCard = await screen.findByTestId("waiter-mobile-chair-card-GRAA3");
    expect(chairCard.textContent).toContain("PAY BILL");

    fireEvent.click(screen.getByTestId("waiter-mobile-tab-calls"));
    const callCard = await screen.findByTestId("waiter-mobile-call-card-GRAA3");
    expect(callCard.textContent).toContain("PAY VIA WAITER");
    fireEvent.click(within(callCard).getByTestId("waiter-mobile-settle-bill-call-call-mob-pw"));

    await screen.findByTestId("waiter-mobile-confirm-payment-btn");
    expect(screen.getByTestId("waiter-mobile-customer-mode-banner").textContent).toContain(
      "Customer is waiting for your response / payment option",
    );
    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith("/orders/waiter-payment-selection", {
        orderIds: ["ord-m-upi"],
        method: "UPI",
      });
    });

    // Backing out to Order Details displays waiting banner & clears selection ("NONE")
    fireEvent.click(screen.getByTestId("waiter-mobile-payment-back-btn"));
    await waitFor(() => {
      expect(putSpy).toHaveBeenLastCalledWith("/orders/waiter-payment-selection", {
        orderIds: ["ord-m-upi"],
        method: "NONE",
      });
    });
    expect(
      (await screen.findByTestId("waiter-mobile-customer-waiting-banner")).textContent,
    ).toContain("Customer is waiting for your response / payment option");

    // Order details waiting banner does not show redundant quick Cash/UPI/Card option chips; waiter taps Settle Bill -> Card
    expect(screen.queryByTestId("waiter-mobile-quick-mode-CASH")).toBeNull();
    expect(screen.queryByTestId("waiter-mobile-quick-mode-CARD")).toBeNull();
    fireEvent.click(await screen.findByTestId("waiter-mobile-payment-btn"));
    fireEvent.click(await screen.findByTestId("waiter-mobile-pay-mode-CARD"));
    await waitFor(() => {
      expect(putSpy).toHaveBeenLastCalledWith("/orders/waiter-payment-selection", {
        orderIds: ["ord-m-upi"],
        method: "CARD",
      });
    });
    const confirmCardBtn = await screen.findByTestId("waiter-mobile-confirm-payment-btn");
    expect(confirmCardBtn.textContent).toContain("Confirm & Approve Card Payment");
    expect(confirmCardBtn.className).toContain("#D97706");

    // Waiter screen ONLY displays interactive Card Entry form with empty placeholders
    expect(screen.getByTestId("waiter-mobile-card-entry-form")).toBeInTheDocument();
    const cardHolder = screen.getByPlaceholderText("Cardholder full name") as HTMLInputElement;
    const cardNum = screen.getByPlaceholderText("0000 0000 0000 0000") as HTMLInputElement;
    const cardExp = screen.getByPlaceholderText("MM/YY") as HTMLInputElement;
    const cardAuth = screen.getByPlaceholderText(
      "Enter 6-digit auth / approval code",
    ) as HTMLInputElement;
    expect(cardHolder.value).toBe("");
    expect(cardNum.value).toBe("");
    expect(cardExp.value).toBe("");
    expect(cardAuth.value).toBe("");
    expect(cardExp.closest(".grid")?.className).toContain("min-[420px]:grid-cols-2");

    // Clicking Confirm without entering Card details triggers calm warm-amber validation
    fireEvent.click(confirmCardBtn);
    const mobileErr = await screen.findByTestId("waiter-mobile-payment-error");
    expect(mobileErr.className).toContain("bg-[#FEF6E7]");
    expect(postSpy).not.toHaveBeenCalled();

    // Entering cardholder/number/expiry/auth approves cleanly and sends sanitized reference only
    fireEvent.change(cardHolder, { target: { value: "Karthik Nair" } });
    fireEvent.change(cardNum, { target: { value: "4111111111114242" } });
    fireEvent.change(cardExp, { target: { value: "1028" } });
    fireEvent.change(cardAuth, { target: { value: "AUTH88" } });
    fireEvent.click(confirmCardBtn);

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/orders/ord-m-upi/payments",
        { method: "CARD", amount: 336, referenceNo: "CARD-VISA-4242-AUTH88" },
        { headers: { "Idempotency-Key": expect.any(String) } },
      );
      expect(patchSpy).toHaveBeenCalledWith("/waiter/customer-calls/call-mob-pw/attend");
    });
  });

  it("opens ChairOccupied-styled profile popup with logged-in waiter name and email on mobile header icon click", async () => {
    useAuthStore.setState({
      accessToken: "fake-jwt",
      tenantId: "GRAINTN0001",
      user: {
        id: "WTRGRA02",
        name: "nayana@gmail.com",
        role: "WAITER",
      },
    });
    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/chairs/live") return { data: [] };
      if (url === "/kitchen/orders") return { data: [] };
      if (url === "/waiter/customer-calls") return { data: [] };
      if (url === "/orders") {
        return { data: { content: [], totalPages: 1, totalElements: 0, number: 0, size: 100 } };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    render(<WaiterMobileFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    const profileBtn = await screen.findByTestId("waiter-mobile-profile-btn");
    expect(profileBtn.textContent?.trim()).toBe("");
    fireEvent.click(profileBtn);

    const dialog = await screen.findByTestId("waiter-profile-dialog");
    expect(within(dialog).getByTestId("waiter-profile-name").textContent).toBe("Nayana");
    expect(within(dialog).getByTestId("waiter-profile-email").textContent).toBe(
      "nayana@gmail.com",
    );

    fireEvent.click(within(dialog).getByTestId("waiter-profile-close-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("waiter-profile-dialog")).toBeNull();
    });
  });

  it("keeps multiple unattended WAITER_CALL needs separate on Mobile until each is attended", async () => {
    let calls = [
      {
        id: "mob-water-1",
        tableCode: "GRHA2",
        chairCode: "GRHA2",
        tableLabel: "GRHA2",
        requestType: "WAITER_CALL" as const,
        message: "Drinking Water",
        status: "OPEN" as const,
        createdAt: TIMESTAMP,
      },
      {
        id: "mob-coffee-2",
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
      if (url === "/waiter/customer-calls/mob-water-1/attend") {
        const attended = { ...calls[0], status: "ATTENDED" as const };
        calls = calls.filter((c) => c.id !== "mob-water-1");
        return { data: attended };
      }
      throw new Error(`Unexpected PATCH ${url}`);
    });

    render(<WaiterMobileFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    fireEvent.click(await screen.findByTestId("waiter-mobile-tab-calls"));
    const callsScreen = await screen.findByTestId("waiter-mobile-calls-screen");
    expect(within(callsScreen).getByText("Drinking Water")).toBeInTheDocument();
    expect(within(callsScreen).getByText("Hot Coffee")).toBeInTheDocument();

    fireEvent.click(within(callsScreen).getByTestId("waiter-mobile-attend-call-mob-water-1"));
    await waitFor(() => {
      expect(patchSpy).toHaveBeenCalledWith("/waiter/customer-calls/mob-water-1/attend");
    });
    await waitFor(() => {
      expect(within(callsScreen).queryByText("Drinking Water")).toBeNull();
    });
    expect(within(callsScreen).getByText("Hot Coffee")).toBeInTheDocument();
  });

  it("keeps ultra-long dish names, notes, call messages, and menu items contained inside mobile Ready, Calls, Order, and Menu containers", async () => {
    const longItemName = "MobileUltraLongContinuouslyTypedSpecialtyDishNameWithoutSpacesForContainment".repeat(2);
    const longNote = "MobileExtraLongKitchenPreparationNoteWithoutAnySpacesToVerifyLineWrapping".repeat(2);
    const longCallMsg = "MobileGuestAssistanceMessageRequestingExtraCutleryAndBillBreakdownWithoutSpaces".repeat(2);

    vi.spyOn(apiClient, "get").mockImplementation(async (url, config) => {
      if (url === "/chairs/live") {
        return {
          data: [
            {
              chairId: "ch-mob-long-1",
              chairCode: "GRAA2",
              active: true,
              floorState: "READY",
              activeOrderId: "ord-mob-long-1",
              orderNumber: "ORD-MOB202612229999",
              orderSource: "QR_CUSTOMER",
              kitchenStatus: "READY",
              paymentStatus: "UNPAID",
              itemCount: 1,
              grandTotal: 320,
              balanceDue: 320,
              updatedAt: TIMESTAMP,
            },
          ],
        };
      }
      if (url === "/kitchen/orders") {
        return {
          data: [
            {
              id: "tkt-mob-long-1",
              orderId: "ord-mob-long-1",
              orderNumber: "ORD-MOB202612229999",
              orderSource: "QR_CUSTOMER",
              tableCode: "GRAA2",
              chairCode: "GRAA2",
              kitchenStatus: "READY",
              createdAt: TIMESTAMP,
              kitchenUpdatedAt: TIMESTAMP,
              notes: longNote,
              items: [
                {
                  id: "mi-mob-long-1",
                  menuItemId: "MENU-MOB-LONG-1",
                  name: longItemName,
                  quantity: 1,
                  notes: longNote,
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
              id: "call-mob-long-1",
              tableCode: "GRAA2",
              chairCode: "GRAA2",
              tableLabel: "GRAA2",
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
              id: "MENU-MOB-LONG-1",
              categoryId: "cat-mains",
              categoryName: "Main Course",
              name: longItemName,
              price: 320,
              available: true,
              veg: true,
            },
          ],
        };
      }
      if (url === "/orders") {
        const statusParam = (config?.params as { status?: string } | undefined)?.status;
        if (statusParam === "CANCELLED") {
          return { data: { content: [], totalPages: 1, totalElements: 0, number: 0, size: 100 } };
        }
        return {
          data: {
            content: [
              {
                id: "ord-mob-long-1",
                orderNumber: "ORD-MOB202612229999",
                orderType: "DINE_IN",
                tableCode: "GRAA2",
                chairCode: "GRAA2",
                status: "CONFIRMED",
                kitchenStatus: "READY",
                paymentStatus: "UNPAID",
                subtotal: 320,
                taxTotal: 0,
                discountTotal: 0,
                grandTotal: 320,
                paidAmount: 0,
                balanceDue: 320,
                items: [
                  {
                    id: "oi-mob-long-1",
                    menuItemId: "MENU-MOB-LONG-1",
                    name: longItemName,
                    quantity: 1,
                    unitPrice: 320,
                    lineTotal: 320,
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
            totalElements: 1,
            number: 0,
            size: 100,
          },
        };
      }
      if (url.includes("/orders/ord-mob-long-1")) {
        return {
          data: {
            id: "ord-mob-long-1",
            orderNumber: "ORD-MOB202612229999",
            orderType: "DINE_IN",
            tableCode: "GRAA2",
            chairCode: "GRAA2",
            orderStatus: "CONFIRMED",
            kitchenStatus: "READY",
            paymentStatus: "UNPAID",
            subtotal: 320,
            taxTotal: 0,
            discountTotal: 0,
            grandTotal: 320,
            paidAmount: 0,
            balanceDue: 320,
            items: [
              {
                id: "oi-mob-long-1",
                menuItemId: "MENU-MOB-LONG-1",
                name: longItemName,
                quantity: 1,
                unitPrice: 320,
                lineTotal: 320,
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
      throw new Error(`Unexpected GET ${url}`);
    });

    render(<WaiterMobileFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    // 1. Mobile Ready screen containment
    fireEvent.click(await screen.findByTestId("waiter-mobile-tab-ready"));
    const readyCard = await screen.findByTestId("waiter-mobile-ready-card-tkt-mob-long-1");
    expect(readyCard.className).toContain("overflow-hidden");
    expect(within(readyCard).getByText(new RegExp(longItemName)).className).toContain("[overflow-wrap:anywhere]");

    // 2. Mobile Calls screen containment
    fireEvent.click(screen.getByTestId("waiter-mobile-tab-calls"));
    const callCard = await screen.findByTestId("waiter-mobile-call-card-GRAA2");
    expect(callCard.className).toContain("overflow-hidden");
    expect(within(callCard).getByText(longCallMsg).className).toContain("[overflow-wrap:anywhere]");

    // 3. Open chair -> Order details & Menu containment
    fireEvent.click(within(callCard).getByRole("button", { name: "Open Chair" }));
    const orderDetails = await screen.findByTestId("waiter-mobile-order-details");
    const callBanner = await within(orderDetails).findByTestId("waiter-mobile-customer-waiting-banner");
    expect(callBanner.className).toContain("overflow-hidden");
    expect(within(callBanner).getByText(longCallMsg).className).toContain("[overflow-wrap:anywhere]");

    const orderGroup = await within(orderDetails).findByTestId("waiter-mobile-order-group-ord-mob-long-1");
    expect(orderGroup.className).toContain("overflow-hidden");
    expect(within(orderGroup).getByText(new RegExp(longItemName)).className).toContain("[overflow-wrap:anywhere]");

    fireEvent.click(within(orderDetails).getByTestId("waiter-mobile-add-items-btn"));
    const menuCard = await screen.findByTestId("waiter-mobile-menu-card-MENU-MOB-LONG-1");
    expect(menuCard.className).toContain("overflow-hidden");
    expect(within(menuCard).getByRole("heading", { name: longItemName }).className).toContain("[overflow-wrap:anywhere]");
  });

  it("dismisses mobile cancel notification after waiter reads & navigates back while keeping Vacate Chair available", async () => {
    const vacated: string[] = [];

    vi.spyOn(apiClient, "get").mockImplementation(async (url, config) => {
      if (url === "/chairs/live") {
        return {
          data: [
            {
              chairId: "ch-mob-can-1",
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
                id: "ord-mob-can-read-1",
                orderNumber: "ORD-MOB-CAN-1",
                chairCode: "GRHA1",
                tableCode: "GRHA1",
                orderSource: "WAITER",
                status: "CANCELLED",
                paymentStatus: "UNPAID",
                kitchenStatus: "QUEUED",
                subtotal: 180,
                taxTotal: 10,
                discountTotal: 0,
                grandTotal: 190,
                paidAmount: 0,
                balanceDue: 0,
                cancelReason: "Item unavailable",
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
      if (url === "/chairs/GRHA1/vacate") {
        vacated.push("GRHA1");
        return { data: { chairCode: "GRHA1", status: "VACATED" } };
      }
      throw new Error(`Unexpected POST ${url}`);
    });

    render(<WaiterMobileFloorPage enableRealtime={false} />, {
      wrapper: createWrapper(queryClient),
    });

    const cancelledPill = await screen.findByTestId("waiter-mobile-chair-cancelled-pill-GRHA1");
    expect(cancelledPill.textContent).toContain("Cancelled");

    fireEvent.click(await screen.findByTestId("waiter-mobile-chair-card-GRHA1"));
    const details = await screen.findByTestId("waiter-mobile-order-details");
    expect(await within(details).findByTestId("waiter-chair-cancelled-banner")).toBeInTheDocument();
    expect(within(details).getByTestId("waiter-mobile-vacate-btn")).toBeInTheDocument();

    // Navigate back after reading -> banner is marked read
    fireEvent.click(within(details).getByTestId("waiter-mobile-order-back-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("waiter-mobile-chair-cancelled-pill-GRHA1")).toBeNull();
    });

    // Reopen chair -> banner stays dismissed, Vacate Chair still works
    fireEvent.click(await screen.findByTestId("waiter-mobile-chair-card-GRHA1"));
    const secondDetails = await screen.findByTestId("waiter-mobile-order-details");
    expect(within(secondDetails).queryByTestId("waiter-chair-cancelled-banner")).toBeNull();
    fireEvent.click(await within(secondDetails).findByTestId("waiter-mobile-vacate-btn"));

    await waitFor(() => {
      expect(vacated).toEqual(["GRHA1"]);
    });
  });
});
