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

  it("retains already-ordered items in CartPage & combines rounds on OrderTrackingPage without prices inside CTA buttons", async () => {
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

    await waitFor(() => {
      expect(screen.getByTestId("active-table-orders-card")).toBeInTheDocument();
    });
    expect(screen.getByText("Ghee Roast Masala Dosa")).toBeInTheDocument();
    expect(screen.getByText("Crispy Paneer 65")).toBeInTheDocument();

    const placeOrderBtn = await screen.findByRole("button", {
      name: /^Place Order$/i,
    });
    expect(placeOrderBtn).not.toHaveTextContent(/₹/);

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

    const proceedPayLink = screen.getByRole("link", {
      name: /Proceed to Pay/i,
    });
    expect(proceedPayLink).not.toHaveTextContent(/₹/);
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
});
