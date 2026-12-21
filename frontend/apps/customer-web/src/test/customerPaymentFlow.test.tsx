// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AppRouter } from "../AppRouter";
import * as customerApi from "../lib/customerApi";
import * as realtimeClient from "../lib/publicRealtimeClient";
import {
  advanceMockOrderStatus,
  createPublicOrder,
  publicApiClient,
  resetMockCustomerStore,
  setMockApiModeForTests,
  setMockOrderPaymentStatus,
  setMockWaiterPaymentSelection,
} from "../lib/customerApi";
import { createCustomerQueryClient } from "../lib/queryClient";
import { createCustomerMemoryRouter } from "../lib/router";
import { useCartStore } from "../stores/cartStore";
import { useSessionStore } from "../stores/sessionStore";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setMockApiModeForTests(null);
});

function renderWithQuery(initialEntries: string[]) {
  const queryClient = createCustomerQueryClient();
  const router = createCustomerMemoryRouter(initialEntries);
  return render(
    <QueryClientProvider client={queryClient}>
      <AppRouter router={router} />
    </QueryClientProvider>,
  );
}

describe("customer-web Stitch Screens 1, 5, 6, 7", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetMockCustomerStore();
    setMockApiModeForTests(true);
    useSessionStore.getState().clearSession();
    useCartStore.setState({
      tableKey: null,
      items: [],
      customerName: "",
      customerPhone: "",
    });
  });

  it("WelcomePage saves guest name to sessionStore and navigates to Menu", async () => {
    renderWithQuery(["/h/GRANDHORIZON/t/T04/welcome?qr_token=tok-t04"]);

    await waitFor(() => {
      expect(screen.getByText(/Welcome to/i)).toBeInTheDocument();
    });

    const heroImg = screen.getByRole("img");
    expect(heroImg).toHaveAttribute("src", "/images/dishes/main.webp");
    expect(heroImg).toHaveAttribute("width", "720");
    expect(heroImg).toHaveAttribute("height", "480");

    const input = screen.getByPlaceholderText("Enter your name (optional)");
    fireEvent.change(input, { target: { value: "Nayana" } });
    fireEvent.click(screen.getByTestId("welcome-continue-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("customer-menu-page")).toBeInTheDocument();
    });
    expect(useSessionStore.getState().customerName).toBe("Nayana");
    expect(useCartStore.getState().customerName).toBe("Nayana");
  });

  it("clears previous customerName when guest clicks Skip for Now on WelcomePage", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRHA2",
      qrToken: "tok-chair-2",
    });
    useSessionStore.getState().setCustomerName("OldGuest");
    useCartStore.getState().setCustomerDetails({ customerName: "OldGuest" });

    renderWithQuery(["/c/GRHA2/welcome?t=tok-chair-2"]);
    await waitFor(() => {
      expect(screen.getByTestId("welcome-skip-btn")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("welcome-skip-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("customer-menu-page")).toBeInTheDocument();
    });
    expect(useSessionStore.getState().customerName).toBeNull();
    expect(useCartStore.getState().customerName).toBe("");
  });

  it("UPI payment-intent flow -> optimistic feedback -> live ReceiptPage GSTIN & PAID badge", async () => {
    useSessionStore.getState().setTableSession({
      hotelCode: "GRANDHORIZON",
      tableCode: "T04",
      hotelName: "Grand Horizon Hotel & Restaurant",
      tableLabel: "Table 04",
    });

    const created = await createPublicOrder("GRANDHORIZON", "T04", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });

    const intentSpy = vi.spyOn(customerApi, "createPublicPaymentIntent");
    const feedbackSpy = vi.spyOn(customerApi, "submitOrderFeedback");

    renderWithQuery([
      `/order/${created.orderId}/payment?token=${created.trackingToken}`,
    ]);

    await waitFor(() => {
      expect(screen.getByText("Bill & Tax Breakdown")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("payment-category-SELF_PAY"));
    fireEvent.click(screen.getByTestId("payment-option-UPI"));
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("payment-intent-panel")).toBeInTheDocument();
    });
    expect(screen.getByTestId("self-pay-upi-qr-card")).toBeInTheDocument();
    expect(intentSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("upi-deeplink-anchor")).toHaveAttribute(
      "href",
      expect.stringContaining("upi://pay?"),
    );
    expect(screen.queryByTestId("proceed-confirmed-btn")).not.toBeInTheDocument();

    // Order settles only after payment webhook updates backend paymentStatus -> PAID
    setMockOrderPaymentStatus(created.orderId, "PAID", "UPI");
    fireEvent.click(screen.getByTestId("check-payment-status-btn"));

    await waitFor(() => {
      expect(screen.getByText("Payment Confirmed!")).toBeInTheDocument();
    });
    expect(useSessionStore.getState().selectedPaymentMethod).toBe("UPI");

    fireEvent.click(screen.getByRole("radio", { name: "5 star" }));
    expect(screen.getByText(/Rated 5\/5/)).toBeInTheDocument();
    expect(useSessionStore.getState().rating).toBe(5);
    await waitFor(() => {
      expect(feedbackSpy).toHaveBeenCalledWith(
        created.orderId,
        created.trackingToken,
        { rating: 5, tags: [] },
      );
    });

    fireEvent.click(screen.getByTestId("view-receipt-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("receipt-hotel-gstin")).toHaveTextContent(
        "GSTIN: 29ABCDE1234F1Z5",
      );
    });
    expect(screen.getByTestId("receipt-paid-badge")).toHaveTextContent("PAID");
    expect(screen.getByTestId("receipt-payment-mode")).toHaveTextContent("UPI");
    expect(screen.getByTestId("receipt-number")).toHaveTextContent(
      `REC-${created.orderNumber}`,
    );
    const barcodeSvg = screen.getByTestId("receipt-barcode");
    expect(barcodeSvg.tagName.toLowerCase()).toBe("svg");
    const barcodePayload = barcodeSvg.getAttribute("data-barcode-payload") ?? "";
    expect(barcodePayload).toContain("GRAND HORIZON HOTEL");
    expect(barcodePayload).toContain(`ORDER : #${created.orderNumber}`);
    expect(barcodePayload).toContain("MODE  : UPI");
    expect(barcodePayload).toContain("TOTAL : INR ");
    expect(barcodeSvg.querySelectorAll("rect, path").length).toBeGreaterThan(1);
    expect(screen.queryByTestId("receipt-barcode-details")).not.toBeInTheDocument();

    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    fireEvent.click(screen.getByRole("button", { name: /Download/i }));
    await waitFor(() => {
      expect(printSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Receipt saved to device")).toBeInTheDocument();
    });

    // When canvas is unavailable in jsdom fallback, Share opens print dialog cleanly without sending a URL link
    fireEvent.click(screen.getByRole("button", { name: /Share/i }));
    await waitFor(() => {
      expect(printSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByText("Receipt PDF ready")).toBeInTheDocument();
    });

    // Navigating back from Receipt keeps the persisted star rating & saved note intact
    fireEvent.click(screen.getByRole("link", { name: "Back to Payment Confirmed" }));
    await waitFor(() => {
      expect(screen.getByText("Payment Confirmed!")).toBeInTheDocument();
    });
    expect(screen.getByRole("radio", { name: "5 star" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByTestId("feedback-saved-note")).toHaveTextContent(
      "Feedback saved",
    );
  });

  it("selects multiple unpaid table orders and shows the combined amount", async () => {
    useSessionStore.getState().setTableSession({
      hotelCode: "GRANDHORIZON",
      tableCode: "T04",
      hotelName: "Grand Horizon Hotel & Restaurant",
      tableLabel: "Table 04",
    });
    const firstOrder = await createPublicOrder("GRANDHORIZON", "T04", {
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
    const secondOrder = await createPublicOrder("GRANDHORIZON", "T04", {
      items: [{ menuItemId: "MENUGRA0002", quantity: 1 }],
    });
    useSessionStore.getState().setActiveOrder({
      orderId: secondOrder.orderId,
      orderNumber: secondOrder.orderNumber,
      trackingToken: secondOrder.trackingToken,
      hotelCode: "GRANDHORIZON",
      tableCode: "T04",
      createdAt: secondOrder.createdAt,
    });
    const intentSpy = vi.spyOn(customerApi, "createPublicPaymentIntent");

    renderWithQuery([
      `/order/${secondOrder.orderId}/payment?token=${secondOrder.trackingToken}`,
    ]);

    await screen.findByTestId("unified-chair-bill");
    expect(screen.getByTestId("selected-payment-total")).toHaveTextContent("210.00");
    fireEvent.click(screen.getByTestId("payment-category-SELF_PAY"));
    fireEvent.click(screen.getByTestId("payment-option-UPI"));
    expect(screen.getByTestId("confirm-payment-btn")).toBeEnabled();
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("group-payment-intent-panel")).toBeInTheDocument();
    });
    expect(screen.getByTestId("self-pay-upi-qr-card")).toBeInTheDocument();
    expect(intentSpy).not.toHaveBeenCalled();
  });

  it("CASH notifies waiter via BILL_SETTLEMENT and shows Payment Confirmed only after waiter settles", async () => {
    useSessionStore.getState().setTableSession({
      hotelCode: "GRANDHORIZON",
      tableCode: "T04",
      hotelName: "Grand Horizon Hotel & Restaurant",
      tableLabel: "Table 04",
    });
    const created = await createPublicOrder("GRANDHORIZON", "T04", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });
    const intentSpy = vi.spyOn(customerApi, "createPublicPaymentIntent");
    const serviceReqSpy = vi.spyOn(customerApi, "createCustomerServiceRequest");

    renderWithQuery([
      `/order/${created.orderId}/payment?token=${created.trackingToken}`,
    ]);

    await waitFor(() => {
      expect(screen.getByTestId("confirm-payment-btn")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("payment-category-WAITER_PAY"));
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));

    await waitFor(() => {
      expect(
        screen.getByTestId("cash-awaiting-waiter-panel"),
      ).toBeInTheDocument();
    });
    expect(serviceReqSpy).toHaveBeenCalledWith(
      "GRANDHORIZON",
      "T04",
      expect.objectContaining({
        requestType: "BILL_SETTLEMENT",
      }),
      expect.objectContaining({
        qrToken: undefined,
      }),
    );
    expect(screen.getByTestId("cash-awaiting-waiter-panel")).toHaveTextContent(
      "Request Sent to Waiter",
    );
    expect(screen.queryByTestId("payment-intent-error")).not.toBeInTheDocument();
    expect(intentSpy).not.toHaveBeenCalled();
    expect(serviceReqSpy).toHaveBeenCalledTimes(1);
    expect(useSessionStore.getState().cashSubmittedOrderIds).toContain(created.orderId);
    expect(screen.queryByText("Payment Confirmed!")).not.toBeInTheDocument();

    // Re-tapping button before waiter settles refreshes status instead of sending a duplicate notification
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));
    expect(serviceReqSpy).toHaveBeenCalledTimes(1);

    // Only after waiter confirms cash settlement on Waiter Tablet/Mobile -> Payment Confirmed!
    setMockOrderPaymentStatus(created.orderId, "PAID", "CASH");
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));

    await waitFor(() => {
      expect(screen.getByText("Payment Confirmed!")).toBeInTheDocument();
      expect(screen.getByTestId("payment-done-method-banner")).toHaveTextContent(
        "Payment Done by Cash",
      );
    });
    expect(useSessionStore.getState().selectedPaymentMethod).toBe("CASH");
    expect(useSessionStore.getState().settledOrderIds).toContain(
      created.orderId,
    );
  });

  it("disables double-click while pending, clears error on method switch, and keeps feedback retry non-blocking", async () => {
    const created = await createPublicOrder("GRANDHORIZON", "T04", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });

    let resolvePending!: (val: customerApi.PublicPaymentIntentResponse) => void;
    const postSpy = vi
      .spyOn(customerApi, "createPublicPaymentIntent")
      .mockRejectedValueOnce(
        new customerApi.CustomerApiError({
          code: "NETWORK_ERROR",
          message: "Gateway unreachable",
        }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePending = resolve;
          }),
      );

    renderWithQuery([
      `/order/${created.orderId}/payment?token=${created.trackingToken}`,
    ]);

    await waitFor(() => {
      expect(screen.getByTestId("confirm-payment-btn")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("payment-category-SELF_PAY"));
    fireEvent.click(screen.getByTestId("payment-option-UPI"));
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("payment-intent-error")).toHaveTextContent(
        "Gateway unreachable",
      );
    });

    // Switching method clears error banner cleanly
    fireEvent.click(screen.getByTestId("payment-option-CARD"));
    expect(screen.queryByTestId("payment-intent-error")).not.toBeInTheDocument();

    // Pending state disables CTA against double-clicks
    fireEvent.click(screen.getByTestId("payment-option-UPI"));
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("confirm-payment-btn")).toBeDisabled();
    });
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));
    expect(postSpy).toHaveBeenCalledTimes(2);

    resolvePending({
      intentId: "PAY-TEST-2",
      orderId: created.orderId,
      amountPaise: created.totalPaise,
      currency: "INR",
      method: "UPI",
      upiUri: "upi://pay?pa=urqr@upi&am=147.00",
      status: "PENDING",
    });

    await waitFor(() => {
      expect(screen.getByTestId("payment-intent-panel")).toBeInTheDocument();
    });

    // Offline feedback failure shows retry toast but never blocks View Receipt
    setMockOrderPaymentStatus(created.orderId, "PAID", "UPI");
    fireEvent.click(screen.getByTestId("check-payment-status-btn"));
    await waitFor(() => {
      expect(screen.getByText("Payment Confirmed!")).toBeInTheDocument();
    });

    setMockApiModeForTests(false);
    vi.spyOn(publicApiClient, "post").mockRejectedValueOnce(new Error("Offline"));
    vi.spyOn(publicApiClient, "get").mockResolvedValue({
      data: {
        orderId: created.orderId,
        orderNumber: created.orderNumber,
        kitchenStatus: "READY",
        paymentStatus: "PAID",
        paymentMethod: "UPI",
        items: [
          {
            menuItemId: "MENUGRA0001",
            name: "Ghee Roast Masala Dosa",
            quantity: 1,
            unitPricePaise: 14000,
            lineTotalPaise: 14000,
          },
        ],
        subtotalPaise: 14000,
        taxPaise: 700,
        totalPaise: 14700,
        createdAt: created.createdAt,
      },
    });

    fireEvent.click(screen.getByRole("radio", { name: "4 star" }));
    await waitFor(() => {
      expect(screen.getByTestId("feedback-retry-toast")).toBeInTheDocument();
    });
    expect(screen.getByTestId("view-receipt-btn")).toBeEnabled();
  });

  it("blocks payment on cancelled orders and handles invalid receipt token / error recovery", async () => {
    const created = await createPublicOrder("GRANDHORIZON", "T04", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });
    advanceMockOrderStatus(created.orderId, "CANCELLED");

    renderWithQuery([
      `/order/${created.orderId}/payment?token=${created.trackingToken}`,
    ]);

    await waitFor(() => {
      expect(screen.getByTestId("payment-cancelled-banner")).toBeInTheDocument();
    });
    expect(screen.getByTestId("confirm-payment-btn")).toBeDisabled();

    // Route guard redirects missing token cleanly to InvalidQrPage
    cleanup();
    renderWithQuery([`/order/${created.orderId}/receipt`]);

    await waitFor(() => {
      expect(screen.getByTestId("invalid-qr-page")).toBeInTheDocument();
    });

    // ReceiptPage renders ErrorRecoveryState when order lookup fails
    cleanup();
    vi.spyOn(customerApi, "fetchPublicOrder").mockRejectedValueOnce(
      new customerApi.CustomerApiError({
        code: "FORBIDDEN",
        status: 403,
        message: "Receipt token expired",
      }),
    );
    renderWithQuery([`/order/${created.orderId}/receipt?token=bad-tok`]);

    await waitFor(() => {
      expect(screen.getByText("Could not load receipt")).toBeInTheDocument();
    });
  });

  it("auto-redirects PaymentPage to PaymentConfirmed when PAID arrives via Centrifugo", async () => {
    const created = await createPublicOrder("GRANDHORIZON", "T04", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });

    let triggerPaymentEvent:
      | ((event: realtimeClient.PublicOrderStatusEvent) => void)
      | undefined;
    vi.spyOn(realtimeClient, "subscribeToPublicOrder").mockImplementation(
      (opts) => {
        triggerPaymentEvent = opts.onStatusChange;
        opts.onConnectionStateChange?.("connected");
        return () => {};
      },
    );

    renderWithQuery([
      `/order/${created.orderId}/payment?token=${created.trackingToken}`,
    ]);

    await waitFor(() => {
      expect(screen.getByTestId("confirm-payment-btn")).toBeInTheDocument();
    });

    triggerPaymentEvent?.({
      eventId: "evt-paid-99",
      orderId: created.orderId,
      paymentStatus: "PAID",
      paymentMode: "UPI",
    });

    await waitFor(() => {
      expect(screen.getByText("Payment Confirmed!")).toBeInTheDocument();
    });
  });

  it("keeps full combined bill amount before Cash, after Cash waiter request, on Payment Confirmed, and on Receipt, without leaking into future orders", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRAA1",
      qrToken: "tok-c01",
    });

    const firstOrder = await createPublicOrder("CHAIR", "GRAA1", {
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

    const secondOrder = await createPublicOrder("CHAIR", "GRAA1", {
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

    const expectedCombinedPaise = firstOrder.totalPaise + secondOrder.totalPaise;
    const expectedCombinedRupees = (expectedCombinedPaise / 100).toFixed(2);
    const serviceReqSpy = vi.spyOn(customerApi, "createCustomerServiceRequest");

    renderWithQuery([
      `/order/${secondOrder.orderId}/payment?token=${secondOrder.trackingToken}`,
    ]);

    // 1. Before selecting Cash -> full combined amount is shown
    await screen.findByTestId("unified-chair-bill");
    expect(screen.getByTestId("selected-payment-total")).toHaveTextContent(
      expectedCombinedRupees,
    );

    // 2. Submit Pay via Waiter -> combined amount MUST stay identical
    fireEvent.click(screen.getByTestId("payment-category-WAITER_PAY"));
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("cash-awaiting-waiter-panel")).toBeInTheDocument();
    });
    expect(serviceReqSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("cash-awaiting-waiter-panel")).toHaveTextContent(
      expectedCombinedRupees,
    );
    expect(screen.getByTestId("selected-payment-total")).toHaveTextContent(
      expectedCombinedRupees,
    );

    // 3. After waiter settles BOTH orders -> Payment Confirmed & Receipt MUST show full combined amount
    setMockOrderPaymentStatus(firstOrder.orderId, "PAID", "CASH");
    setMockOrderPaymentStatus(secondOrder.orderId, "PAID", "CASH");
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));

    await waitFor(() => {
      expect(screen.getByText("Payment Confirmed!")).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(document.body.textContent).toContain(expectedCombinedRupees);
    });

    fireEvent.click(screen.getByTestId("view-receipt-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("receipt-paid-badge")).toHaveTextContent("PAID");
      expect(document.body.textContent).toContain(expectedCombinedRupees);
    });

    // 4. Subsequent new order starts fresh and does not re-include earlier paid orders
    cleanup();
    const thirdOrder = await createPublicOrder("CHAIR", "GRAA1", {
      items: [{ menuItemId: "MENUGRA0002", quantity: 1 }],
    });
    useSessionStore.getState().setActiveOrder({
      orderId: thirdOrder.orderId,
      orderNumber: thirdOrder.orderNumber,
      trackingToken: thirdOrder.trackingToken,
      hotelCode: "CHAIR",
      tableCode: "GRAA1",
      createdAt: thirdOrder.createdAt,
    });

    renderWithQuery([
      `/order/${thirdOrder.orderId}/payment?token=${thirdOrder.trackingToken}`,
    ]);
    await waitFor(() => {
      expect(screen.getByText("Bill & Tax Breakdown")).toBeInTheDocument();
    });
    const thirdRupees = (thirdOrder.totalPaise / 100).toFixed(2);
    expect(document.body.textContent).toContain(thirdRupees);
    expect(document.body.textContent).not.toContain(expectedCombinedRupees);
  });

  it("shows server UPI paymentMode and clean single Receipt Ref / aligned Order No. even when Centrifugo triggers before Receipt refetch", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRAA1",
      qrToken: "tok-c01",
    });
    // Default selectedPaymentMethod is CASH — must NOT leak onto receipt when waiter paid by UPI
    expect(useSessionStore.getState().selectedPaymentMethod).toBe("CASH");

    const orderA = await createPublicOrder("CHAIR", "GRAA1", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });
    useSessionStore.getState().setActiveOrder({
      orderId: orderA.orderId,
      orderNumber: orderA.orderNumber,
      trackingToken: orderA.trackingToken,
      hotelCode: "CHAIR",
      tableCode: "GRAA1",
      createdAt: orderA.createdAt,
    });
    const orderB = await createPublicOrder("CHAIR", "GRAA1", {
      items: [{ menuItemId: "MENUGRA0002", quantity: 1 }],
    });
    useSessionStore.getState().setActiveOrder({
      orderId: orderB.orderId,
      orderNumber: orderB.orderNumber,
      trackingToken: orderB.trackingToken,
      hotelCode: "CHAIR",
      tableCode: "GRAA1",
      createdAt: orderB.createdAt,
    });

    let triggerEvent:
      | ((event: realtimeClient.PublicOrderStatusEvent) => void)
      | undefined;
    vi.spyOn(realtimeClient, "subscribeToPublicOrder").mockImplementation((opts) => {
      triggerEvent = opts.onStatusChange;
      opts.onConnectionStateChange?.("connected");
      return () => {};
    });

    renderWithQuery([
      `/order/${orderB.orderId}/payment?token=${orderB.trackingToken}`,
    ]);
    await screen.findByTestId("unified-chair-bill");

    // Waiter settles BOTH orders via UPI, while backend mock holds the authoritative UPI mode + receipt + waiter name
    setMockOrderPaymentStatus(orderA.orderId, "PAID", "UPI", "Nayana");
    setMockOrderPaymentStatus(orderB.orderId, "PAID", "UPI", "Nayana");
    triggerEvent?.({
      eventId: "evt-waiter-upi",
      orderId: orderB.orderId,
      paymentStatus: "PAID",
    });

    await waitFor(() => {
      expect(screen.getByText("Payment Confirmed!")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("view-receipt-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("receipt-payment-mode")).toHaveTextContent("UPI");
    });
    expect(screen.getByTestId("receipt-payment-mode")).not.toHaveTextContent("Cash");
    expect(screen.getByTestId("receipt-settled-by")).toHaveTextContent("Nayana");
    const billText = screen.getByLabelText("Order receipt").textContent ?? "";
    const receiptRef = screen.getByTestId("receipt-number").textContent?.trim() ?? "";
    expect(receiptRef).toBe(`REC-${orderB.orderNumber}`);
    expect(billText).toContain("Bill No.HTLC/0002");
    expect(billText).not.toContain(`Bill No.${receiptRef}`);
    expect(screen.getByTestId("receipt-order-numbers").textContent).toContain(`#${orderB.orderNumber}`);
    expect(screen.getByTestId("receipt-order-numbers").textContent).toContain(`#${orderA.orderNumber}`);
  });

  it("redirects OrderTrackingPage straight to Payment Confirmed when waiter settles without customer visiting PaymentPage", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRAA1",
      qrToken: "tok-c01",
    });

    const created = await createPublicOrder("CHAIR", "GRAA1", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });
    useSessionStore.getState().setActiveOrder({
      orderId: created.orderId,
      orderNumber: created.orderNumber,
      trackingToken: created.trackingToken,
      hotelCode: "CHAIR",
      tableCode: "GRAA1",
      createdAt: created.createdAt,
    });

    const listeners: Array<(event: realtimeClient.PublicOrderStatusEvent) => void> = [];
    vi.spyOn(realtimeClient, "subscribeToPublicOrder").mockImplementation((opts) => {
      if (opts.onStatusChange) listeners.push(opts.onStatusChange);
      opts.onConnectionStateChange?.("connected");
      return () => {};
    });

    renderWithQuery([`/order/${created.orderId}?token=${created.trackingToken}`]);

    await waitFor(() => {
      expect(screen.getByTestId("customer-order-page")).toBeInTheDocument();
    });

    setMockOrderPaymentStatus(created.orderId, "PAID", "UPI", "Nayana");
    for (const emit of listeners) {
      emit({
        eventId: "evt-direct-waiter-pay",
        orderId: created.orderId,
        paymentStatus: "PAID",
        paymentMode: "UPI",
        settledBy: "Nayana",
      });
    }

    await waitFor(() => {
      expect(screen.getByText("Payment Confirmed!")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("customer-order-page")).not.toBeInTheDocument();
    expect(screen.getByTestId("view-receipt-btn")).toBeInTheDocument();
  });

  it("redirects CustomerMenuPage to Payment Confirmed on direct waiter settlement and stays on menu after Back to Menu", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRAA1",
      qrToken: "tok-c01",
    });

    const created = await createPublicOrder("CHAIR", "GRAA1", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });
    useSessionStore.getState().setActiveOrder({
      orderId: created.orderId,
      orderNumber: created.orderNumber,
      trackingToken: created.trackingToken,
      hotelCode: "CHAIR",
      tableCode: "GRAA1",
      createdAt: created.createdAt,
    });

    const listeners: Array<(event: realtimeClient.PublicOrderStatusEvent) => void> = [];
    vi.spyOn(realtimeClient, "subscribeToPublicOrder").mockImplementation((opts) => {
      if (opts.onStatusChange) listeners.push(opts.onStatusChange);
      opts.onConnectionStateChange?.("connected");
      return () => {};
    });

    renderWithQuery(["/c/GRAA1?t=tok-c01"]);

    await waitFor(() => {
      expect(screen.getByTestId("customer-menu-page")).toBeInTheDocument();
    });

    setMockOrderPaymentStatus(created.orderId, "PAID", "CARD", "Nayana");
    for (const emit of listeners) {
      emit({
        eventId: "evt-menu-waiter-pay",
        orderId: created.orderId,
        paymentStatus: "PAID",
        paymentMode: "CARD",
        settledBy: "Nayana",
      });
    }

    await waitFor(() => {
      expect(screen.getByText("Payment Confirmed!")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Back to Menu/i }));

    await waitFor(() => {
      expect(screen.getByTestId("customer-menu-page")).toBeInTheDocument();
    });
    expect(screen.queryByText("Payment Confirmed!")).not.toBeInTheDocument();
  });

  it("aligns item add-on pre-tax price, discount, and non-2.5% GST across Payment Confirmed and Thermal Receipt", async () => {
    setMockApiModeForTests(false);
    useSessionStore.getState().setChairSession({
      chairCode: "GRAA1",
      qrToken: "tok-c01",
    });
    useSessionStore.getState().setActiveOrder({
      orderId: "ORD-ADDON-DISC",
      orderNumber: "ORD-202612170099",
      trackingToken: "tok-addon-disc",
      hotelCode: "CHAIR",
      tableCode: "GRAA1",
      createdAt: "2026-12-17T12:00:00Z",
    });

    vi.spyOn(realtimeClient, "subscribeToPublicOrder").mockImplementation((opts) => {
      opts.onConnectionStateChange?.("connected");
      return () => {};
    });

    // Item base ₹100 + add-on ₹20 = ₹120 gross; 10% discount = ₹12; taxable = ₹108; 9% CGST + 9% SGST = ₹9.72 + ₹9.72; total = ₹127.44
    vi.spyOn(publicApiClient, "get").mockResolvedValue({
      data: {
        orderId: "ORD-ADDON-DISC",
        orderNumber: "ORD-202612170099",
        kitchenStatus: "SERVED",
        paymentStatus: "PAID",
        paymentMethod: "UPI",
        receiptNumber: "HTLR/0099",
        settledBy: "Nayana",
        hotelName: "Grand Horizon",
        chairCode: "GRAA1",
        tableLabel: "Chair GRAA1",
        items: [
          {
            id: "ITM-99",
            menuItemId: "MENU-99",
            name: "Special Biryani",
            quantity: 1,
            unitPricePaise: 10000,
            lineTotalPaise: 12744,
            preTaxTotalPaise: 10800,
            discountPaise: 1200,
            cgstPaise: 972,
            sgstPaise: 972,
            vatPaise: 0,
            addons: ["Extra Sherva"],
            kitchenStatus: "SERVED",
          },
        ],
        subtotalPaise: 12000,
        discountPaise: 1200,
        cgstPaise: 972,
        sgstPaise: 972,
        taxPaise: 1944,
        totalPaise: 12744,
        createdAt: "2026-12-17T12:00:00Z",
        updatedAt: "2026-12-17T12:05:00Z",
      },
    });

    renderWithQuery(["/order/ORD-ADDON-DISC/confirmed?token=tok-addon-disc"]);

    await waitFor(() => {
      expect(screen.getByText("Payment Confirmed!")).toBeInTheDocument();
    });
    expect(screen.getAllByText(/127\.44/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByTestId("confirmed-bill-summary")).toHaveTextContent("₹127.44");
    expect(screen.getByTestId("confirmed-payment-mode")).toHaveTextContent("UPI");

    fireEvent.click(screen.getByTestId("view-receipt-btn"));

    await waitFor(() => {
      expect(screen.getByLabelText("Order receipt")).toBeInTheDocument();
    });
    const receiptText = screen.getByLabelText("Order receipt").textContent ?? "";
    expect(receiptText).toContain("₹120.00");
    expect(receiptText).toContain("DISCOUNT");
    expect(receiptText).toContain("−₹12.00");
    expect(receiptText).toContain("CGST (9%)");
    expect(receiptText).toContain("SGST (9%)");
    expect(receiptText).toContain("₹9.72");
    expect(receiptText).toContain("₹127.44");
    expect(receiptText).not.toContain("CGST (2.5%)");
  });

  it("enforces Self Pay (UPI/Card with standard Card details) vs Pay via Waiter (no customer method picker) and reflects live Waiter UPI QR / Card / Cash selection identically", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRAA1",
      qrToken: "tok-c01",
    });

    const created = await createPublicOrder("CHAIR", "GRAA1", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });
    const serviceReqSpy = vi.spyOn(customerApi, "createCustomerServiceRequest");
    const intentSpy = vi.spyOn(customerApi, "createPublicPaymentIntent");

    let triggerEvent:
      | ((event: realtimeClient.PublicOrderStatusEvent) => void)
      | undefined;
    vi.spyOn(realtimeClient, "subscribeToPublicOrder").mockImplementation((opts) => {
      triggerEvent = opts.onStatusChange;
      opts.onConnectionStateChange?.("connected");
      return () => {};
    });

    renderWithQuery([
      `/order/${created.orderId}/payment?token=${created.trackingToken}`,
    ]);

    await waitFor(() => {
      expect(screen.getByTestId("payment-category-SELF_PAY")).toBeInTheDocument();
      expect(screen.getByTestId("payment-category-WAITER_PAY")).toBeInTheDocument();
    });

    // Self Pay exposes ONLY UPI and Card (no Cash)
    fireEvent.click(screen.getByTestId("payment-category-SELF_PAY"));
    expect(screen.queryByTestId("payment-option-CASH")).not.toBeInTheDocument();
    expect(screen.getByTestId("payment-option-UPI")).toBeInTheDocument();
    expect(screen.getByTestId("payment-option-CARD")).toBeInTheDocument();

    // Selecting Self Pay Card displays interactive Card inputs with standard placeholders (never hardcoded)
    fireEvent.click(screen.getByTestId("payment-option-CARD"));
    const standardCardPanel = await screen.findByTestId("self-pay-card-standard-details");
    expect(standardCardPanel).toHaveTextContent("Credit / Debit Card Details");
    const holderInput = screen.getByPlaceholderText("Name on card") as HTMLInputElement;
    const cardNumberInput = screen.getByPlaceholderText("0000 0000 0000 0000") as HTMLInputElement;
    const expiryInput = screen.getByPlaceholderText("MM/YY") as HTMLInputElement;
    const cvvInput = screen.getByPlaceholderText("CVV") as HTMLInputElement;
    expect(holderInput.value).toBe("");
    expect(cardNumberInput.value).toBe("");
    expect(expiryInput.value).toBe("");
    expect(cvvInput.value).toBe("");

    // Confirming with blank Card details displays soft warm-amber validation without calling API
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));
    const cardNudge = await screen.findByTestId("card-validation-nudge");
    expect(cardNudge.className).toContain("bg-[#FEF6E7]");
    expect(intentSpy).not.toHaveBeenCalled();

    // Entering valid Card details detects Visa and starts encrypted Card payment intent
    fireEvent.change(holderInput, { target: { value: "Swaroopa Rao" } });
    fireEvent.change(cardNumberInput, { target: { value: "4111111111114242" } });
    fireEvent.change(expiryInput, { target: { value: "0929" } });
    fireEvent.change(cvvInput, { target: { value: "742" } });
    expect(cardNumberInput.value).toBe("4111 1111 1111 4242");
    expect(expiryInput.value).toBe("09/29");
    expect(screen.getByTestId("self-pay-card-network-badge")).toHaveTextContent("Visa");

    // Confirming Self Pay Card creates intent, navigates to /payment/card, and displays dummy Card details + 3DS OTP
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("self-pay-card-details")).toBeInTheDocument();
    });
    expect(screen.getByTestId("self-pay-card-details")).toHaveTextContent("Card Checkout Amount");
    expect(screen.getByTestId("self-pay-card-details")).toHaveTextContent("4242");
    expect(screen.getByTestId("card-3ds-otp-panel")).toBeInTheDocument();
    expect(intentSpy).toHaveBeenCalledWith(
      created.orderId,
      created.trackingToken,
      { method: "CARD" },
      expect.any(String),
    );

    // Return to Payment Options to verify Pay via Waiter mode
    fireEvent.click(screen.getByRole("button", { name: "Back to Payment Options" }));
    await waitFor(() => {
      expect(screen.getByTestId("payment-category-WAITER_PAY")).toBeInTheDocument();
    });

    // Switching to Pay via Waiter hides Cash/UPI/Card options (waiter confirms face-to-face)
    fireEvent.click(screen.getByTestId("payment-category-WAITER_PAY"));
    expect(screen.queryByTestId("payment-option-CASH")).not.toBeInTheDocument();
    expect(screen.queryByTestId("payment-option-UPI")).not.toBeInTheDocument();
    expect(screen.queryByTestId("payment-option-CARD")).not.toBeInTheDocument();
    expect(screen.getByTestId("waiter-pay-guidance-banner")).toHaveTextContent(
      "Pay Directly to Your Waiter",
    );

    // Sending Pay via Waiter notification notifies waiter with calm amber awaiting panel
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("cash-awaiting-waiter-panel")).toHaveTextContent(
        "Request Sent to Waiter",
      );
      expect(screen.getByTestId("cash-awaiting-waiter-panel")).toHaveTextContent(
        "Waiting for waiter response...",
      );
    });
    expect(serviceReqSpy).toHaveBeenCalledWith(
      "CHAIR",
      "GRAA1",
      expect.objectContaining({
        requestType: "BILL_SETTLEMENT",
        message: expect.stringContaining("Pay via Waiter Requested"),
      }),
      expect.objectContaining({ qrToken: "tok-c01" }),
    );

    // 1. Waiter selects UPI -> Customer screen immediately displays live UPI QR, Open UPI App & Scan UPI QR camera trigger
    setMockWaiterPaymentSelection(created.orderId, "UPI");
    triggerEvent?.({
      eventId: "evt-waiter-mode-upi",
      orderId: created.orderId,
      waiterPaymentMode: "UPI",
      waiterUpiUri: "upi://pay?pa=grandhorizon@upi&pn=Grand%20Horizon&am=147.00&cu=INR",
      waiterPaymentAmountPaise: created.totalPaise,
    });
    await waitFor(() => {
      expect(screen.getByTestId("waiter-live-upi-qr-card")).toBeInTheDocument();
      expect(screen.getByTestId("waiter-live-upi-link")).toHaveAttribute(
        "href",
        expect.stringContaining("upi://pay?"),
      );
      expect(screen.getByTestId("waiter-live-upi-scan-btn")).toHaveTextContent(
        "Scan UPI QR",
      );
    });

    // 2. Waiter switches to CARD -> Customer screen updates to "Payment Processing by Card" (NO card input fields on customer screen)
    setMockWaiterPaymentSelection(created.orderId, "CARD");
    triggerEvent?.({
      eventId: "evt-waiter-mode-card",
      orderId: created.orderId,
      waiterPaymentMode: "CARD",
      waiterUpiUri: null,
      waiterPaymentAmountPaise: created.totalPaise,
    });
    await waitFor(() => {
      expect(screen.getByTestId("waiter-live-card-panel")).toBeInTheDocument();
      expect(screen.getByTestId("waiter-live-card-panel")).toHaveTextContent(
        "Payment Processing by Card",
      );
      expect(screen.getByTestId("waiter-live-selection-panel")).toHaveTextContent(
        "Waiter Selected Card Payment",
      );
    });
    expect(screen.queryByPlaceholderText("0000 0000 0000 0000")).not.toBeInTheDocument();

    // 3. Waiter switches to CASH -> Customer screen updates to Cash Payment panel
    setMockWaiterPaymentSelection(created.orderId, "CASH");
    triggerEvent?.({
      eventId: "evt-waiter-mode-cash",
      orderId: created.orderId,
      waiterPaymentMode: "CASH",
      waiterUpiUri: null,
      waiterPaymentAmountPaise: created.totalPaise,
    });
    await waitFor(() => {
      expect(screen.getByTestId("waiter-live-cash-panel")).toBeInTheDocument();
      expect(screen.getByTestId("waiter-live-selection-panel")).toHaveTextContent(
        "Waiter Selected Cash Payment",
      );
    });

    // 4. Waiter completes payment as CARD -> Customer Confirmation & Receipt match CARD identically
    setMockOrderPaymentStatus(created.orderId, "PAID", "CARD", "Nayana");
    triggerEvent?.({
      eventId: "evt-paid-card",
      orderId: created.orderId,
      paymentStatus: "PAID",
      paymentMode: "CARD",
      settledBy: "Nayana",
    });

    await waitFor(() => {
      expect(screen.getByText("Payment Confirmed!")).toBeInTheDocument();
      expect(screen.getByTestId("payment-done-method-banner")).toHaveTextContent(
        "Paid via Card",
      );
    });
    await waitFor(() => {
      expect(screen.getByTestId("confirmed-payment-mode")).toHaveTextContent("Card");
      const summary = screen.getByTestId("confirmed-bill-summary");
      expect(summary).toHaveTextContent("Item Subtotal");
      expect(summary).toHaveTextContent("Taxes (GST)");
      expect(summary).toHaveTextContent("Total Paid");
    });

    fireEvent.click(screen.getByTestId("view-receipt-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("receipt-payment-mode")).toHaveTextContent("Card");
    });
    const receiptOrderNos = screen.getByTestId("receipt-order-numbers");
    expect(receiptOrderNos.className).toContain("min-w-0");
  });

  it("includes waiter-added chair items in bill total and disables payment until waiter items are SERVED", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRHA2",
      qrToken: "tok-grha2",
    });

    const customerOrder = await createPublicOrder("CHAIR", "GRHA2", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });
    advanceMockOrderStatus(customerOrder.orderId, "SERVED");
    useSessionStore.getState().setActiveOrder({
      orderId: customerOrder.orderId,
      orderNumber: customerOrder.orderNumber,
      trackingToken: customerOrder.trackingToken,
      hotelCode: "CHAIR",
      tableCode: "GRHA2",
      createdAt: customerOrder.createdAt,
    });

    customerApi.seedMockWaiterChairOrderForTests({
      chairCode: "GRHA2",
      orderId: "ORD-WAITER-PAY-2",
      orderNumber: "ORD-W303",
      items: [
        {
          menuItemId: "MENUGRA0101",
          name: "Chicken Kabab",
          quantity: 1,
          pricePaise: 20000,
          kitchenStatus: "QUEUED",
        },
      ],
    });

    let triggerWaiterEvent:
      | ((event: realtimeClient.PublicOrderStatusEvent) => void)
      | undefined;
    vi.spyOn(realtimeClient, "subscribeToPublicOrder").mockImplementation(
      (opts) => {
        if (opts.orderId === "ORD-WAITER-PAY-2") {
          triggerWaiterEvent = opts.onStatusChange;
        }
        opts.onConnectionStateChange?.("connected");
        return () => {};
      },
    );

    renderWithQuery([
      `/order/${customerOrder.orderId}/payment?token=${customerOrder.trackingToken}`,
    ]);

    // 147.00 + 210.00 = 357.00 combined, but payment disabled while waiter round is QUEUED
    await waitFor(() => {
      expect(screen.getByTestId("selected-payment-total")).toHaveTextContent(
        "357.00",
      );
      expect(
        screen.getByTestId("payment-awaiting-served-banner"),
      ).toBeInTheDocument();
    });
    expect(screen.getByTestId("confirm-payment-btn")).toBeDisabled();

    // Mark waiter round SERVED -> payment unlocks automatically
    advanceMockOrderStatus("ORD-WAITER-PAY-2", "SERVED");
    act(() => {
      triggerWaiterEvent?.({
        eventId: "evt-waiter-pay-served",
        orderId: "ORD-WAITER-PAY-2",
        kitchenStatus: "SERVED",
      });
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("payment-awaiting-served-banner"),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId("confirm-payment-btn")).toBeEnabled();
    });
  });

  it("renders item name left and quantity centered in Bill & Tax Breakdown on Payment screen", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRHA2",
      qrToken: "tok-c02",
    });
    const created = await createPublicOrder("CHAIR", "GRHA2", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 3 }],
    });
    advanceMockOrderStatus(created.orderId, "SERVED");
    useSessionStore.getState().setActiveOrder({
      orderId: created.orderId,
      orderNumber: created.orderNumber,
      trackingToken: created.trackingToken,
      hotelCode: "CHAIR",
      tableCode: "GRHA2",
      createdAt: created.createdAt,
    });

    renderWithQuery([`/order/${created.orderId}/payment?token=${created.trackingToken}`]);

    const itemRow = await screen.findByTestId("bill-breakdown-item-0");
    const cells = Array.from(itemRow.children);
    expect(cells).toHaveLength(3);
    expect(cells[0].textContent).toBe("Ghee Roast Masala Dosa");
    expect(cells[1].textContent).toBe("3");
    expect(cells[1].className).toContain("text-center");
    expect(cells[2].textContent).toContain("420.00");
  });

  it("downloads direct PDF receipt without roller bar and shares direct PDF file instead of a URL link", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRHA2",
      qrToken: "tok-c02",
    });
    const first = await createPublicOrder("CHAIR", "GRHA2", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });
    setMockOrderPaymentStatus(first.orderId, "PAID", "UPI", "Self Checkout");
    useSessionStore.getState().setActiveOrder({
      orderId: first.orderId,
      orderNumber: first.orderNumber,
      trackingToken: first.trackingToken,
      hotelCode: "CHAIR",
      tableCode: "GRHA2",
      createdAt: first.createdAt,
    });

    const mockCtx = {
      font: "",
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      lineCap: "butt",
      lineJoin: "miter",
      textAlign: "left",
      shadowColor: "",
      shadowBlur: 0,
      shadowOffsetY: 0,
      measureText: (t: string) => ({ width: t.length * 6 }),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      fillText: vi.fn(),
      setLineDash: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      scale: vi.fn(),
    };
    const getCtxSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(mockCtx as unknown as CanvasRenderingContext2D);
    const toDataUrlSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "toDataURL")
      .mockReturnValue("data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/");

    const capturedBlobs: Blob[] = [];
    const origCreateObjectURL = URL.createObjectURL;
    const createUrlSpy = vi.fn((blob: Blob) => {
      capturedBlobs.push(blob);
      return "blob:receipt-pdf";
    });
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createUrlSpy,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });

    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    renderWithQuery([
      `/order/${first.orderId}/receipt?token=${first.trackingToken}`,
    ]);

    await waitFor(() => {
      expect(screen.getByTestId("receipt-number")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Download/i }));
    await waitFor(() => {
      expect(capturedBlobs).toHaveLength(1);
      expect(capturedBlobs[0].type).toBe("application/pdf");
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      expect(mockCtx.fillRect.mock.calls.length).toBeGreaterThan(30);
    });

    const shareCalls: Array<{ files?: File[]; url?: string }> = [];
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      value: (data: { files?: File[] }) => Boolean(data.files && data.files.length > 0),
    });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: vi.fn(async (payload: { files?: File[]; url?: string }) => {
        shareCalls.push(payload);
      }),
    });
    fireEvent.click(screen.getByRole("button", { name: /Share/i }));
    await waitFor(() => {
      expect(shareCalls).toHaveLength(1);
      expect(shareCalls[0].url).toBeUndefined();
      expect(shareCalls[0].files).toHaveLength(1);
      expect(shareCalls[0].files?.[0].type).toBe("application/pdf");
      expect(shareCalls[0].files?.[0].name).toMatch(/\.pdf$/i);
    });
    expect(screen.getByText("Receipt shared")).toBeInTheDocument();

    getCtxSpy.mockRestore();
    toDataUrlSpy.mockRestore();
    anchorClickSpy.mockRestore();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: origCreateObjectURL,
    });
  });

  it("handles dedicated Self Pay UPI app selection (PhonePe) -> Complete Payment -> Payment Confirmed -> Receipt", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRHA2",
      qrToken: "tok-c02",
    });
    const created = await createPublicOrder("CHAIR", "GRHA2", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });

    renderWithQuery([
      `/order/${created.orderId}/payment?token=${created.trackingToken}`,
    ]);

    await waitFor(() => {
      expect(screen.getByTestId("payment-category-SELF_PAY")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("payment-category-SELF_PAY"));
    fireEvent.click(screen.getByTestId("payment-option-UPI"));
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));

    await waitFor(() => {
      expect(screen.getByText("UPI Self Pay")).toBeInTheDocument();
      expect(screen.getByTestId("upi-app-phonepe")).toBeInTheDocument();
    });

    // No fake test/demo failure controls or dummy modals should appear
    expect(screen.queryByTestId("upi-sandbox-scenarios")).not.toBeInTheDocument();
    expect(screen.queryByTestId("dummy-upi-app-dialog")).not.toBeInTheDocument();

    // Selecting PhonePe updates status cleanly and completing payment routes straight to Payment Confirmed
    fireEvent.click(screen.getByTestId("upi-app-phonepe"));
    expect(screen.getByTestId("selected-upi-app-status")).toHaveTextContent("Selected PhonePe");
    expect(screen.getByTestId("complete-upi-payment-btn")).toHaveTextContent(
      "Complete PhonePe Payment",
    );

    fireEvent.click(screen.getByTestId("complete-upi-payment-btn"));

    await waitFor(() => {
      expect(screen.getByText("Payment Confirmed!")).toBeInTheDocument();
    });
    expect(screen.getByTestId("confirmed-payment-mode")).toHaveTextContent("UPI");
    fireEvent.click(screen.getByTestId("view-receipt-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("receipt-payment-mode")).toHaveTextContent("UPI");
    });
  });

  it("opens real PaymentAlertDialog on live UPI error -> Full Failure Screen -> Call Waiter & Pay Cash fallback", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRHA2",
      qrToken: "tok-c02",
    });
    const created = await createPublicOrder("CHAIR", "GRHA2", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });
    const serviceReqSpy = vi.spyOn(customerApi, "createCustomerServiceRequest");
    vi.spyOn(customerApi, "applyDevPaymentOutcome").mockRejectedValueOnce(
      new customerApi.CustomerApiError({
        code: "NETWORK_ERROR",
        message: "No internet connection while confirming PhonePe payment.",
      }),
    );

    renderWithQuery([
      `/order/${created.orderId}/payment?token=${created.trackingToken}`,
    ]);

    await waitFor(() => {
      expect(screen.getByTestId("confirm-payment-btn")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("payment-category-SELF_PAY"));
    fireEvent.click(screen.getByTestId("payment-option-UPI"));
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("upi-app-phonepe")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("upi-app-phonepe"));
    fireEvent.click(screen.getByTestId("complete-upi-payment-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("payment-alert-dialog")).toHaveTextContent(
        "Network Connection Error",
      );
    });

    fireEvent.click(screen.getByTestId("alert-open-failed-screen-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("payment-failed-page")).toHaveTextContent(
        "Network Connection Error",
      );
    });

    fireEvent.click(screen.getByTestId("failed-page-waiter-cash-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("cash-awaiting-waiter-panel")).toHaveTextContent(
        "Request Sent to Waiter",
      );
    });
    expect(serviceReqSpy).toHaveBeenCalledWith(
      "CHAIR",
      "GRHA2",
      expect.objectContaining({
        requestType: "BILL_SETTLEMENT",
        message: expect.stringContaining("Network Connection Error"),
      }),
      expect.objectContaining({ qrToken: "tok-c02" }),
    );
  });

  it("handles dedicated Self Pay Card checkout, empty OTP validation, and valid 3DS OTP settlement", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRHA2",
      qrToken: "tok-c02",
    });
    const created = await createPublicOrder("CHAIR", "GRHA2", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });

    renderWithQuery([
      `/order/${created.orderId}/payment?token=${created.trackingToken}`,
    ]);

    await waitFor(() => {
      expect(screen.getByTestId("payment-category-SELF_PAY")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("payment-category-SELF_PAY"));
    fireEvent.click(screen.getByTestId("payment-option-CARD"));
    fireEvent.change(screen.getByTestId("self-pay-card-holder-input"), {
      target: { value: "Rohan Verma" },
    });
    fireEvent.change(screen.getByTestId("self-pay-card-number-input"), {
      target: { value: "5244111122228888" },
    });
    fireEvent.change(screen.getByTestId("self-pay-card-expiry-input"), {
      target: { value: "1029" },
    });
    fireEvent.change(screen.getByTestId("self-pay-card-cvv-input"), {
      target: { value: "915" },
    });
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("card-3ds-otp-panel")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("card-sandbox-scenarios")).not.toBeInTheDocument();
    expect(screen.getByTestId("self-pay-card-details")).toHaveTextContent("Mastercard");
    expect(screen.getByTestId("self-pay-card-details")).toHaveTextContent("8888");
    expect(screen.getByTestId("self-pay-card-details")).toHaveTextContent("Rohan Verma");

    // Empty or short OTP triggers inline validation prompt
    fireEvent.click(screen.getByTestId("verify-card-pay-btn"));
    expect(
      screen.getByText("Please enter the 6-digit 3D Secure verification OTP."),
    ).toBeInTheDocument();

    // Entering valid 6-digit OTP settles Card payment and navigates to Payment Confirmed
    fireEvent.change(screen.getByTestId("card-3ds-otp-input"), {
      target: { value: "246810" },
    });
    fireEvent.click(screen.getByTestId("verify-card-pay-btn"));

    await waitFor(() => {
      expect(screen.getByText("Payment Confirmed!")).toBeInTheDocument();
    });
    expect(screen.getByTestId("confirmed-payment-mode")).toHaveTextContent("Card");
  });
});
