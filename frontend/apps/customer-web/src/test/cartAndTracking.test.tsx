// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRouter } from "../AppRouter";
import * as customerApi from "../lib/customerApi";
import * as realtimeClient from "../lib/publicRealtimeClient";
import { createCustomerQueryClient } from "../lib/queryClient";
import { createCustomerMemoryRouter } from "../lib/router";
import { useCartStore } from "../stores/cartStore";
import { useSessionStore } from "../stores/sessionStore";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  customerApi.setMockApiModeForTests(null);
});

function renderAt(initialEntries: string[]) {
  const queryClient = createCustomerQueryClient();
  const router = createCustomerMemoryRouter(initialEntries);
  return render(
    <QueryClientProvider client={queryClient}>
      <AppRouter router={router} />
    </QueryClientProvider>,
  );
}

describe("CartPage & OrderTrackingPage (360x800 Flow)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    customerApi.resetMockCustomerStore();
    customerApi.setMockApiModeForTests(true);
    useSessionStore.getState().clearSession();
    useCartStore.setState({
      tableKey: null,
      items: [],
      customerName: "",
      customerPhone: "",
    });
  });

  it("renders bill breakdown without duplicate guest details inputs and submits order to OrderTrackingPage", async () => {
    useSessionStore.getState().setTableSession({
      hotelCode: "GRANDHORIZON",
      tableCode: "T04",
      hotelName: "Grand Horizon Hotel & Restaurant",
      tableLabel: "Table 4",
    });
    useSessionStore.getState().setCustomerName("Nayana");
    useCartStore.getState().syncTableContext("GRANDHORIZON", "T04");
    useCartStore.getState().addItem(
      {
        id: "MENUGRA0001",
        categoryId: "cat-mains",
        name: "Ghee Roast Masala Dosa",
        pricePaise: 14000,
        cgstRate: 2.5,
        sgstRate: 2.5,
        available: true,
        veg: true,
      },
      { quantity: 2, notes: "Extra crisp" },
    );

    renderAt(["/cart"]);

    await waitFor(() => {
      expect(screen.getByTestId("customer-cart-page")).toBeInTheDocument();
    });

    expect(screen.getByTestId("cart-subtotal")).toHaveTextContent("280.00");
    expect(screen.getByTestId("cart-cgst")).toHaveTextContent("7.00");
    expect(screen.getByTestId("cart-sgst")).toHaveTextContent("7.00");
    expect(screen.getByTestId("cart-total")).toHaveTextContent("294.00");
    expect(screen.queryByRole("button", { name: /clear/i })).not.toBeInTheDocument();

    // Guest Details card removed from CartPage for clarity
    expect(screen.queryByText(/Guest Details/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Mobile Number")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Place Order/i }));

    await waitFor(() => {
      expect(screen.getByTestId("customer-order-page")).toBeInTheDocument();
    });

    await waitFor(() => {
      expect(screen.getByTestId("tracking-step-QUEUED")).toHaveAttribute(
        "aria-current",
        "step",
      );
    });
    expect(screen.getByTestId("tracked-order-total")).toHaveTextContent(
      "294.00",
    );
    expect(useCartStore.getState().items).toHaveLength(0);
  });

  it("displays 409 conflict error cleanly when order submission fails", async () => {
    useSessionStore.getState().setTableSession({
      hotelCode: "GRANDHORIZON",
      tableCode: "T04",
    });
    useCartStore.getState().syncTableContext("GRANDHORIZON", "T04");
    useCartStore.getState().addItem({
      id: "MENUGRA0001",
      categoryId: "cat-mains",
      name: "Ghee Roast Masala Dosa",
      pricePaise: 14000,
      cgstRate: 2.5,
      sgstRate: 2.5,
      available: true,
      veg: true,
    });

    vi.spyOn(customerApi, "createPublicOrder").mockRejectedValueOnce(
      new customerApi.CustomerApiError({
        code: "CONFLICT",
        status: 409,
        message: "Masala Dosa just sold out.",
      }),
    );

    renderAt(["/cart"]);

    await waitFor(() => {
      expect(screen.getByTestId("customer-cart-page")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Place Order/i }));

    await waitFor(() => {
      expect(screen.getByTestId("place-order-error")).toBeInTheDocument();
    });
    expect(screen.getByText("Masala Dosa just sold out.")).toBeInTheDocument();
  });

  it("updates OrderTrackingPage timeline live via Centrifugo events and handles CANCELLED state", async () => {
    const created = await customerApi.createPublicOrder("GRANDHORIZON", "T04", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });
    const trackedOrder = await customerApi.fetchPublicOrder(
      created.orderId,
      created.trackingToken,
    );
    const trackedItemId = trackedOrder.items[0].id;
    expect(trackedItemId).toBeTruthy();

    let capturedOnStatusChange:
      | ((event: realtimeClient.PublicOrderStatusEvent) => void)
      | undefined;

    vi.spyOn(realtimeClient, "subscribeToPublicOrder").mockImplementation(
      (opts) => {
        capturedOnStatusChange = opts.onStatusChange;
        opts.onConnectionStateChange?.("connected");
        return () => {};
      },
    );

    renderAt([`/order/${created.orderId}?token=${created.trackingToken}`]);

    await waitFor(() => {
      expect(screen.getByTestId("tracking-step-QUEUED")).toHaveAttribute(
        "aria-current",
        "step",
      );
    });
    expect(screen.getByTestId("realtime-status-badge")).toHaveTextContent(
      "Live",
    );

    act(() => {
      capturedOnStatusChange?.({
        eventId: "evt-prep",
        orderId: created.orderId,
        kitchenStatus: "PREPARING",
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("tracking-step-PREPARING")).toHaveAttribute(
        "aria-current",
        "step",
      );
    });

    act(() => {
      capturedOnStatusChange?.({
        eventId: "evt-item-ready",
        orderId: created.orderId,
        itemId: trackedItemId,
        itemKitchenStatus: "READY",
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId(`order-item-status-${trackedItemId}`)).toHaveTextContent("Ready");
    });
    expect(screen.getByTestId("tracking-step-PREPARING")).toHaveAttribute(
      "aria-current",
      "step",
    );

    act(() => {
      capturedOnStatusChange?.({
        eventId: "evt-cancel",
        orderId: created.orderId,
        kitchenStatus: "CANCELLED",
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("order-cancelled-banner")).toBeInTheDocument();
    });
  });

  it("keeps the cart focused on new items and combines rounds on OrderTrackingPage without prices inside CTA buttons", async () => {
    useSessionStore.getState().setTableSession({
      hotelCode: "GRANDHORIZON",
      tableCode: "T04",
      hotelName: "Grand Horizon Hotel & Restaurant",
      tableLabel: "Table 4",
    });

    const firstOrder = await customerApi.createPublicOrder("GRANDHORIZON", "T04", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });
    useSessionStore.getState().setActiveOrder({
      orderId: firstOrder.orderId,
      orderNumber: firstOrder.orderNumber,
      trackingToken: firstOrder.trackingToken,
      hotelCode: "GRANDHORIZON",
      tableCode: "T04",
      createdAt: firstOrder.createdAt,
    });

    useCartStore.getState().syncTableContext("GRANDHORIZON", "T04");
    useCartStore.getState().addItem({
      id: "MENUGRA0002",
      categoryId: "cat-starters",
      name: "Crispy Paneer 65",
      pricePaise: 18000,
      cgstRate: 2.5,
      sgstRate: 2.5,
      available: true,
      veg: true,
    });

    renderAt(["/cart"]);

    await screen.findByText("Crispy Paneer 65");
    expect(screen.queryByTestId("active-table-orders-card")).not.toBeInTheDocument();
    expect(screen.queryByText("Ghee Roast Masala Dosa")).not.toBeInTheDocument();

    const placeOrderBtn = await screen.findByRole("button", {
      name: /^Place Order$/i,
    });
    expect(placeOrderBtn).not.toHaveTextContent(/₹/);
    // Cart summary displays combined Total Payable (First order ₹147.00 + Paneer ₹189.00 = ₹336.00)
    expect(screen.getByTestId("cart-previous-orders-total")).toHaveTextContent("147.00");
    expect(screen.getByTestId("cart-total")).toHaveTextContent("336.00");

    fireEvent.click(placeOrderBtn);

    await waitFor(() => {
      expect(screen.getByTestId("customer-order-page")).toBeInTheDocument();
    });

    await waitFor(() => {
      expect(
        screen.getByTestId("order-item-tracker-MENUGRA0001"),
      ).toBeInTheDocument();
      expect(
        screen.getByTestId("order-item-tracker-MENUGRA0002"),
      ).toBeInTheDocument();
    });

    const proceedPayBtn = screen.getByRole("button", {
      name: /Proceed to Pay/i,
    });
    expect(proceedPayBtn).toBeDisabled();
    expect(proceedPayBtn).not.toHaveTextContent(/₹/);
  });

  it("clears stale session/cart and routes to InvalidQrPage on 403 expired order tracking", async () => {
    useSessionStore.getState().setTableSession({
      hotelCode: "GRANDHORIZON",
      tableCode: "T04",
      qrToken: "expired-qr-tok",
    });
    useCartStore.getState().syncTableContext("GRANDHORIZON", "T04");
    useCartStore.getState().addItem({
      id: "MENUGRA0001",
      categoryId: "cat-mains",
      name: "Ghee Roast Masala Dosa",
      pricePaise: 14000,
      cgstRate: 2.5,
      sgstRate: 2.5,
      available: true,
      veg: true,
    });

    vi.spyOn(customerApi, "fetchPublicOrder").mockRejectedValueOnce(
      new customerApi.CustomerApiError({
        code: "FORBIDDEN",
        status: 403,
        message: "Tracking token expired",
      }),
    );

    renderAt(["/order/ORD-EXPIRED-1?token=expired-tok"]);

    await waitFor(() => {
      expect(screen.getByTestId("invalid-qr-page")).toBeInTheDocument();
    });
    expect(useCartStore.getState().items).toHaveLength(0);
    expect(useSessionStore.getState().hotelCode).toBeNull();
  });

  it("ignores rapid double-tap on Place Order and submits only one POST /orders request", async () => {
    useSessionStore.getState().setTableSession({
      hotelCode: "GRANDHORIZON",
      tableCode: "T04",
      hotelName: "Grand Horizon Hotel & Restaurant",
      tableLabel: "Table 4",
    });
    useCartStore.getState().syncTableContext("GRANDHORIZON", "T04");
    useCartStore.getState().addItem({
      id: "MENUGRA0001",
      categoryId: "cat-mains",
      name: "Ghee Roast Masala Dosa",
      pricePaise: 14000,
      cgstRate: 2.5,
      sgstRate: 2.5,
      available: true,
      veg: true,
    });

    const createOrderSpy = vi.spyOn(customerApi, "createPublicOrder");
    renderAt(["/cart"]);

    const placeOrderBtn = await screen.findByRole("button", {
      name: /^Place Order$/i,
    });
    fireEvent.click(placeOrderBtn);
    fireEvent.click(placeOrderBtn);

    await waitFor(() => {
      expect(screen.getByTestId("customer-order-page")).toBeInTheDocument();
    });
    expect(createOrderSpy).toHaveBeenCalledTimes(1);
  });

  it("updates both the first order and subsequent sibling orders live on OrderTrackingPage without refresh", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRAA1",
      qrToken: "tok-chair-1",
    });

    const firstOrder = await customerApi.createPublicOrder("CHAIR", "GRAA1", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });
    useSessionStore.getState().setActiveOrder({
      orderId: firstOrder.orderId,
      orderNumber: firstOrder.orderNumber,
      trackingToken: firstOrder.trackingToken,
      hotelCode: "CHAIR",
      tableCode: "GRAA1",
      createdAt: firstOrder.createdAt,
    });

    const secondOrder = await customerApi.createPublicOrder("CHAIR", "GRAA1", {
      items: [{ menuItemId: "MENUGRA0002", quantity: 1 }],
    });
    useSessionStore.getState().setActiveOrder({
      orderId: secondOrder.orderId,
      orderNumber: secondOrder.orderNumber,
      trackingToken: secondOrder.trackingToken,
      hotelCode: "CHAIR",
      tableCode: "GRAA1",
      createdAt: secondOrder.createdAt,
    });

    const firstTracked = await customerApi.fetchPublicOrder(
      firstOrder.orderId,
      firstOrder.trackingToken,
    );
    const secondTracked = await customerApi.fetchPublicOrder(
      secondOrder.orderId,
      secondOrder.trackingToken,
    );
    const firstItemId = firstTracked.items[0].id;
    const secondItemId = secondTracked.items[0].id;

    const listenersByOrderId = new Map<
      string,
      (event: realtimeClient.PublicOrderStatusEvent) => void
    >();
    vi.spyOn(realtimeClient, "subscribeToPublicOrder").mockImplementation(
      (opts) => {
        if (opts.onStatusChange) {
          listenersByOrderId.set(opts.orderId, opts.onStatusChange);
        }
        opts.onConnectionStateChange?.("connected");
        return () => {};
      },
    );

    renderAt([`/order/${firstOrder.orderId}?token=${firstOrder.trackingToken}`]);

    await waitFor(() => {
      expect(screen.getByTestId(`order-item-status-${firstItemId}`)).toHaveTextContent(
        "Placed",
      );
      expect(screen.getByTestId(`order-item-status-${secondItemId}`)).toHaveTextContent(
        "Placed",
      );
    });

    // Advance 1st order to SERVED
    act(() => {
      listenersByOrderId.get(firstOrder.orderId)?.({
        eventId: "evt-o1-served",
        orderId: firstOrder.orderId,
        kitchenStatus: "SERVED",
        itemId: firstItemId,
        itemKitchenStatus: "SERVED",
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId(`order-item-status-${firstItemId}`)).toHaveTextContent(
        "Served",
      );
    });
    // Still blocked until 2nd order is also SERVED
    expect(screen.getByRole("button", { name: /Proceed to Pay/i })).toBeDisabled();

    // Advance 2nd (sibling) order item READY -> SERVED live via Centrifugo without page refresh
    act(() => {
      listenersByOrderId.get(secondOrder.orderId)?.({
        eventId: "evt-o2-ready",
        orderId: secondOrder.orderId,
        kitchenStatus: "READY",
        itemId: secondItemId,
        itemKitchenStatus: "READY",
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId(`order-item-status-${secondItemId}`)).toHaveTextContent(
        "Ready",
      );
    });

    act(() => {
      listenersByOrderId.get(secondOrder.orderId)?.({
        eventId: "evt-o2-served",
        orderId: secondOrder.orderId,
        kitchenStatus: "SERVED",
        itemId: secondItemId,
        itemKitchenStatus: "SERVED",
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId(`order-item-status-${secondItemId}`)).toHaveTextContent(
        "Served",
      );
      expect(screen.getByRole("link", { name: /Proceed to Pay/i })).toBeInTheDocument();
    });
  });

  it("advances item pills on ticket-level PREPARING and READY Kitchen events even without itemId", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRAA1",
      qrToken: "tok-chair-1",
    });

    const firstOrder = await customerApi.createPublicOrder("CHAIR", "GRAA1", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });
    useSessionStore.getState().setActiveOrder({
      orderId: firstOrder.orderId,
      orderNumber: firstOrder.orderNumber,
      trackingToken: firstOrder.trackingToken,
      hotelCode: "CHAIR",
      tableCode: "GRAA1",
      createdAt: firstOrder.createdAt,
    });
    const secondOrder = await customerApi.createPublicOrder("CHAIR", "GRAA1", {
      items: [{ menuItemId: "MENUGRA0002", quantity: 1 }],
    });
    useSessionStore.getState().setActiveOrder({
      orderId: secondOrder.orderId,
      orderNumber: secondOrder.orderNumber,
      trackingToken: secondOrder.trackingToken,
      hotelCode: "CHAIR",
      tableCode: "GRAA1",
      createdAt: secondOrder.createdAt,
    });

    const firstTracked = await customerApi.fetchPublicOrder(
      firstOrder.orderId,
      firstOrder.trackingToken,
    );
    const secondTracked = await customerApi.fetchPublicOrder(
      secondOrder.orderId,
      secondOrder.trackingToken,
    );
    const firstItemId = firstTracked.items[0].id;
    const secondItemId = secondTracked.items[0].id;

    const listenersByOrderId = new Map<
      string,
      (event: realtimeClient.PublicOrderStatusEvent) => void
    >();
    vi.spyOn(realtimeClient, "subscribeToPublicOrder").mockImplementation(
      (opts) => {
        if (opts.onStatusChange) {
          listenersByOrderId.set(opts.orderId, opts.onStatusChange);
        }
        opts.onConnectionStateChange?.("connected");
        return () => {};
      },
    );

    renderAt([`/order/${firstOrder.orderId}?token=${firstOrder.trackingToken}`]);

    await waitFor(() => {
      expect(screen.getByTestId(`order-item-status-${firstItemId}`)).toHaveTextContent("Placed");
      expect(screen.getByTestId(`order-item-status-${secondItemId}`)).toHaveTextContent("Placed");
    });

    act(() => {
      listenersByOrderId.get(firstOrder.orderId)?.({
        eventId: "evt-tkt-prep-1",
        orderId: firstOrder.orderId,
        kitchenStatus: "PREPARING",
      });
      listenersByOrderId.get(secondOrder.orderId)?.({
        eventId: "evt-tkt-prep-2",
        orderId: secondOrder.orderId,
        kitchenStatus: "PREPARING",
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId(`order-item-status-${firstItemId}`)).toHaveTextContent("Preparing");
      expect(screen.getByTestId(`order-item-status-${secondItemId}`)).toHaveTextContent("Preparing");
    });

    act(() => {
      listenersByOrderId.get(firstOrder.orderId)?.({
        eventId: "evt-tkt-ready-1",
        orderId: firstOrder.orderId,
        kitchenStatus: "READY",
      });
      listenersByOrderId.get(secondOrder.orderId)?.({
        eventId: "evt-tkt-ready-2",
        orderId: secondOrder.orderId,
        kitchenStatus: "READY",
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId(`order-item-status-${firstItemId}`)).toHaveTextContent("Ready");
      expect(screen.getByTestId(`order-item-status-${secondItemId}`)).toHaveTextContent("Ready");
    });
  });

  it("discovers waiter-added chair orders automatically and shows Total Payable without refresh", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRAA2",
      qrToken: "tok-chair-2",
    });

    const customerOrder = await customerApi.createPublicOrder("CHAIR", "GRAA2", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });
    useSessionStore.getState().setActiveOrder({
      orderId: customerOrder.orderId,
      orderNumber: customerOrder.orderNumber,
      trackingToken: customerOrder.trackingToken,
      hotelCode: "CHAIR",
      tableCode: "GRAA2",
      createdAt: customerOrder.createdAt,
    });

    // Waiter independently places a second order for the same chair
    customerApi.seedMockWaiterChairOrderForTests({
      chairCode: "GRAA2",
      orderId: "ORD-WAITER-99",
      orderNumber: "ORD-W99",
      items: [
        {
          menuItemId: "MENUGRA0002",
          name: "Crispy Paneer 65",
          quantity: 1,
          pricePaise: 18000,
          kitchenStatus: "QUEUED",
        },
      ],
    });

    vi.spyOn(realtimeClient, "subscribeToPublicOrder").mockImplementation(
      (opts) => {
        opts.onConnectionStateChange?.("connected");
        return () => {};
      },
    );

    renderAt([`/order/${customerOrder.orderId}?token=${customerOrder.trackingToken}`]);

    // Both customer item AND waiter-added item appear on OrderTrackingPage with combined Total Payable (147 + 189 = 336)
    await waitFor(() => {
      expect(screen.getByText("Ghee Roast Masala Dosa")).toBeInTheDocument();
      expect(screen.getByText("Crispy Paneer 65")).toBeInTheDocument();
      expect(screen.getByTestId("tracked-order-total")).toHaveTextContent("336.00");
    });
    expect(screen.getByText("Total Payable")).toBeInTheDocument();
  });

  it("disables Proceed to Pay when waiter adds unserved items to chair GRHA2 until all added items are SERVED", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRHA2",
      qrToken: "tok-grha2",
    });

    const customerOrder = await customerApi.createPublicOrder("CHAIR", "GRHA2", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 2 }],
    });
    customerApi.advanceMockOrderStatus(customerOrder.orderId, "SERVED");
    useSessionStore.getState().setActiveOrder({
      orderId: customerOrder.orderId,
      orderNumber: customerOrder.orderNumber,
      trackingToken: customerOrder.trackingToken,
      hotelCode: "CHAIR",
      tableCode: "GRHA2",
      createdAt: customerOrder.createdAt,
    });

    // Waiter adds new items (Chicken Kabab + Pepper Dry) that are still QUEUED
    customerApi.seedMockWaiterChairOrderForTests({
      chairCode: "GRHA2",
      orderId: "ORD-WAITER-GRHA2",
      orderNumber: "ORD-W202",
      items: [
        {
          menuItemId: "MENUGRA0101",
          name: "Chicken Kabab",
          quantity: 1,
          pricePaise: 22000,
          kitchenStatus: "QUEUED",
        },
        {
          menuItemId: "MENUGRA0102",
          name: "Pepper Dry",
          quantity: 1,
          pricePaise: 20000,
          kitchenStatus: "QUEUED",
        },
      ],
    });

    const listenersByOrderId = new Map<
      string,
      (event: realtimeClient.PublicOrderStatusEvent) => void
    >();
    vi.spyOn(realtimeClient, "subscribeToPublicOrder").mockImplementation(
      (opts) => {
        if (opts.onStatusChange) {
          listenersByOrderId.set(opts.orderId, opts.onStatusChange);
        }
        opts.onConnectionStateChange?.("connected");
        return () => {};
      },
    );

    renderAt([`/order/${customerOrder.orderId}?token=${customerOrder.trackingToken}`]);

    await waitFor(() => {
      expect(screen.getByText("Ghee Roast Masala Dosa")).toBeInTheDocument();
      expect(screen.getByText("Chicken Kabab")).toBeInTheDocument();
      expect(screen.getByText("Pepper Dry")).toBeInTheDocument();
    });

    // Combined bill: 2 * 147 (294) + (420 + 5% = 441) = 735.00
    expect(screen.getByTestId("tracked-order-total")).toHaveTextContent("735.00");
    // Must disable Proceed to Pay while waiter-added items are QUEUED
    const disabledPayBtn = screen.getByRole("button", { name: /Proceed to Pay/i });
    expect(disabledPayBtn).toBeDisabled();

    // Serve waiter items -> Proceed to Pay unlocks
    customerApi.advanceMockOrderStatus("ORD-WAITER-GRHA2", "SERVED");
    act(() => {
      listenersByOrderId.get("ORD-WAITER-GRHA2")?.({
        eventId: "evt-waiter-served-2",
        orderId: "ORD-WAITER-GRHA2",
        kitchenStatus: "SERVED",
      });
    });

    await waitFor(() => {
      expect(screen.getByRole("link", { name: /Proceed to Pay/i })).toBeInTheDocument();
    });
  });

  it("retries transient 429 on Place Order idempotently and progresses to tracking without blocking alert", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRHA4",
      qrToken: "tok-chair-4",
    });
    useCartStore.getState().syncTableContext("CHAIR", "GRHA4");
    useCartStore.getState().addItem(
      {
        id: "MENUGRA0001",
        categoryId: "CATGRA01",
        name: "Ghee Roast Masala Dosa",
        pricePaise: 14000,
        cgstRate: 2.5,
        sgstRate: 2.5,
        available: true,
        veg: true,
      },
      { quantity: 1 },
    );

    const originalCreate = customerApi.createPublicOrder;
    let attempts = 0;
    vi.spyOn(customerApi, "createPublicOrder").mockImplementation(async (...args) => {
      attempts += 1;
      if (attempts === 1) {
        throw new customerApi.CustomerApiError({
          code: "RATE_LIMITED",
          status: 429,
          serverCode: "RATE_LIMITED",
          message: "Too many requests right now. Please wait a moment and tap Try Again.",
        });
      }
      return originalCreate(...args);
    });

    renderAt(["/cart"]);
    const placeOrderBtn = await screen.findByRole("button", { name: /Place Order/i });
    fireEvent.click(placeOrderBtn);

    await waitFor(
      () => {
        expect(attempts).toBe(2);
        expect(screen.getByTestId("customer-order-page")).toBeInTheDocument();
      },
      { timeout: 5_000 },
    );
    expect(screen.queryByTestId("place-order-error")).toBeNull();
  });
});
