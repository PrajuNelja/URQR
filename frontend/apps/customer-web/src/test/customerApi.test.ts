import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  advanceMockOrderStatus,
  createPublicOrder,
  createPublicPaymentIntent,
  CustomerApiError,
  fetchPublicMenu,
  fetchPublicOrder,
  fetchPublicRealtimeToken,
  publicApiClient,
  resetMockCustomerStore,
  setMockApiModeForTests,
  submitOrderFeedback,
} from "../lib/customerApi";
import {
  parsePublicOrderPublication,
  subscribeToPublicOrder,
} from "../lib/publicRealtimeClient";
import { useSessionStore } from "../stores/sessionStore";

describe("customerApi (standalone mock + live axios contract)", () => {
  beforeEach(() => {
    resetMockCustomerStore();
    setMockApiModeForTests(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    setMockApiModeForTests(null);
    useSessionStore.getState().clearSession();
  });

  it("fetches standalone mock menu and rejects invalid QR codes with 404", async () => {
    const menu = await fetchPublicMenu("GRANDHORIZON", "T04");
    expect(menu.hotelName).toContain("Grand Horizon");
    expect(menu.tableLabel).toBe("Table 4");
    expect(menu.items.length).toBeGreaterThanOrEqual(4);

    await expect(fetchPublicMenu("INVALID", "T04")).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });
  });

  it("creates order with idempotency deduplication, tracks status, and issues scoped realtime token", async () => {
    const idemKey = "idem-test-001";
    const payload = {
      items: [
        { menuItemId: "MENUGRA0001", quantity: 2, notes: "Extra crispy" },
        { menuItemId: "MENUGRA0002", quantity: 1 },
      ],
      customerName: "Vennela",
    };

    const first = await createPublicOrder(
      "GRANDHORIZON",
      "T04",
      payload,
      idemKey,
    );
    const duplicate = await createPublicOrder(
      "GRANDHORIZON",
      "T04",
      payload,
      idemKey,
    );

    expect(duplicate).toEqual(first);
    expect(first.kitchenStatus).toBe("QUEUED");
    expect(first.subtotalPaise).toBe(34000);
    expect(first.taxPaise).toBe(1700);
    expect(first.totalPaise).toBe(35700);

    // Invalid token rejected with 403
    await expect(
      fetchPublicOrder(first.orderId, "wrong-token"),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });

    // Advance mock status and verify tracking endpoint
    advanceMockOrderStatus(first.orderId, "PREPARING");
    const tracked = await fetchPublicOrder(first.orderId, first.trackingToken);
    expect(tracked.kitchenStatus).toBe("PREPARING");
    expect(tracked.items).toHaveLength(2);

    // Realtime token scoped strictly to hotel:{hotelId}:order:{orderId}
    const rtToken = await fetchPublicRealtimeToken(
      first.orderId,
      first.trackingToken,
    );
    expect(rtToken.channel).toBe(`hotel:HTLGRA0001:order:${first.orderId}`);
  });

  it("calls live backend endpoints with Idempotency-Key when mock mode is disabled", async () => {
    setMockApiModeForTests(false);

    const getSpy = vi.spyOn(publicApiClient, "get").mockResolvedValueOnce({
      data: {
        hotelName: "Grand Horizon",
        hotelCode: "GRANDHORIZON",
        tableCode: "T04",
        tableLabel: "Table 4",
        categories: [{ id: "cat-1", name: "Mains" }],
        items: [
          {
            id: "MENU-1",
            categoryId: "cat-1",
            name: "Masala Dosa",
            pricePaise: 12000,
            cgstRate: 2.5,
            sgstRate: 2.5,
            available: true,
            veg: true,
            description: "Crisp",
          },
        ],
      },
    });

    const menu = await fetchPublicMenu("GRANDHORIZON", "T04");
    expect(menu.items[0].id).toBe("MENU-1");
    expect(getSpy).toHaveBeenCalledWith(
      "/public/h/GRANDHORIZON/t/T04/menu",
      { signal: undefined },
    );

    const postSpy = vi.spyOn(publicApiClient, "post").mockResolvedValueOnce({
      data: {
        orderId: "ORD-LIVE-1",
        orderNumber: "QR-0099",
        trackingToken: "trk_live_1",
        kitchenStatus: "QUEUED",
        subtotalPaise: 12000,
        taxPaise: 600,
        totalPaise: 12600,
        createdAt: "2026-12-08T10:00:00Z",
      },
    });

    const order = await createPublicOrder(
      "GRANDHORIZON",
      "T04",
      { items: [{ menuItemId: "MENU-1", quantity: 1 }] },
      "idem-live-123",
    );
    expect(order.orderId).toBe("ORD-LIVE-1");
    expect(postSpy).toHaveBeenCalledWith(
      "/public/h/GRANDHORIZON/t/T04/orders",
      { items: [{ menuItemId: "MENU-1", quantity: 1 }] },
      expect.objectContaining({
        headers: { "Idempotency-Key": "idem-live-123" },
      }),
    );

    vi.spyOn(publicApiClient, "post").mockRejectedValueOnce({
      response: { status: 409, data: { message: "Item sold out" } },
    });

    try {
      await createPublicOrder("GRANDHORIZON", "T04", {
        items: [{ menuItemId: "MENU-1", quantity: 1 }],
      });
      expect.unreachable("Should have thrown CustomerApiError");
    } catch (error) {
      expect(error).toBeInstanceOf(CustomerApiError);
      expect((error as CustomerApiError).code).toBe("CONFLICT");
    }
  });

  it("parses Centrifugo order publications and connects cleanly in mock mode", async () => {
    const parsed = parsePublicOrderPublication(
      {
        eventId: "evt-1",
        payload: {
          orderId: "ORD-PUB-0001",
          kitchenStatus: "READY",
          kitchenUpdatedAt: "2026-12-08T10:15:00Z",
        },
      },
      "ORD-PUB-0001",
    );
    expect(parsed).toEqual({
      eventId: "evt-1",
      orderId: "ORD-PUB-0001",
      kitchenStatus: "READY",
      updatedAt: "2026-12-08T10:15:00Z",
    });

    const created = await createPublicOrder("GRANDHORIZON", "T04", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });

    const states: string[] = [];
    const unsubscribe = subscribeToPublicOrder({
      orderId: created.orderId,
      trackingToken: created.trackingToken,
      onConnectionStateChange: (state) => states.push(state),
    });

    await vi.waitFor(() => {
      expect(states).toContain("connected");
    });

    unsubscribe();
  });

  it("forwards session qr_token to live menu and order endpoints when present", async () => {
    setMockApiModeForTests(false);
    useSessionStore.getState().setTableSession({
      hotelCode: "a0000000-0000-0000-0000-000000000001",
      tableCode: "T01",
      qrToken: "qr-secret-t01",
    });

    const getSpy = vi.spyOn(publicApiClient, "get").mockResolvedValueOnce({
      data: {
        hotelName: "Grand Horizon",
        hotelCode: "a0000000-0000-0000-0000-000000000001",
        tableCode: "T01",
        tableLabel: "Table 1",
        categories: [{ id: "cat-1", name: "Mains" }],
        items: [],
      },
    });

    await fetchPublicMenu("a0000000-0000-0000-0000-000000000001", "T01");
    expect(getSpy).toHaveBeenCalledWith(
      "/public/h/a0000000-0000-0000-0000-000000000001/t/T01/menu",
      { params: { qr_token: "qr-secret-t01" }, signal: undefined },
    );

    const postSpy = vi.spyOn(publicApiClient, "post").mockResolvedValueOnce({
      data: {
        orderId: "ORD-LIVE-2",
        orderNumber: "QR-0100",
        trackingToken: "trk_live_2",
        kitchenStatus: "QUEUED",
        subtotalPaise: 12000,
        taxPaise: 600,
        totalPaise: 12600,
        createdAt: "2026-12-09T10:00:00Z",
      },
    });

    await createPublicOrder(
      "a0000000-0000-0000-0000-000000000001",
      "T01",
      { items: [{ menuItemId: "MENU-1", quantity: 1 }] },
      "idem-qr-token-1",
    );
    expect(postSpy).toHaveBeenCalledWith(
      "/public/h/a0000000-0000-0000-0000-000000000001/t/T01/orders",
      { items: [{ menuItemId: "MENU-1", quantity: 1 }] },
      expect.objectContaining({
        params: { qr_token: "qr-secret-t01" },
        headers: { "Idempotency-Key": "idem-qr-token-1" },
      }),
    );
  });

  it("creates idempotent UPI payment intents and persists guest feedback in mock and live modes", async () => {
    const created = await createPublicOrder("GRANDHORIZON", "T04", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });

    const intentA = await createPublicPaymentIntent(
      created.orderId,
      created.trackingToken,
      { method: "UPI" },
      "idem-pay-1",
    );
    const intentB = await createPublicPaymentIntent(
      created.orderId,
      created.trackingToken,
      { method: "UPI" },
      "idem-pay-1",
    );
    expect(intentA.intentId).toBe(intentB.intentId);
    expect(intentA.upiUri).toContain("upi://pay?");
    expect(intentA.currency).toBe("INR");

    const fbMock = await submitOrderFeedback(
      created.orderId,
      created.trackingToken,
      { rating: 5, tags: ["Great Food"] },
    );
    expect(fbMock.saved).toBe(true);

    // Cancelled order rejects payment-intent in mock mode with 409 CONFLICT
    advanceMockOrderStatus(created.orderId, "CANCELLED");
    await expect(
      createPublicPaymentIntent(
        created.orderId,
        created.trackingToken,
        { method: "UPI" },
        "idem-pay-2",
      ),
    ).rejects.toMatchObject({ code: "CONFLICT", status: 409 });

    // Live axios calls include ?token= and Idempotency-Key header
    setMockApiModeForTests(false);
    const postSpy = vi
      .spyOn(publicApiClient, "post")
      .mockResolvedValueOnce({
        data: {
          intentId: "PAY-LIVE-1",
          orderId: "ORD-LIVE-9",
          amountPaise: 14700,
          currency: "INR",
          method: "UPI",
          upiUri: "upi://pay?pa=hotel@upi&am=147.00",
          status: "PENDING",
        },
      })
      .mockResolvedValueOnce({ data: { saved: true } });

    const liveIntent = await createPublicPaymentIntent(
      "ORD-LIVE-9",
      "trk-live-9",
      { method: "UPI" },
      "idem-pay-live-1",
    );
    expect(liveIntent.intentId).toBe("PAY-LIVE-1");
    expect(postSpy).toHaveBeenNthCalledWith(
      1,
      "/public/orders/ORD-LIVE-9/payment-intent",
      { method: "UPI" },
      expect.objectContaining({
        params: { token: "trk-live-9" },
        headers: { "Idempotency-Key": "idem-pay-live-1" },
      }),
    );

    const liveFeedback = await submitOrderFeedback(
      "ORD-LIVE-9",
      "trk-live-9",
      { rating: 4, tags: ["Quick Service"] },
    );
    expect(liveFeedback.saved).toBe(true);
    expect(postSpy).toHaveBeenNthCalledWith(
      2,
      "/public/orders/ORD-LIVE-9/feedback",
      { rating: 4, tags: ["Quick Service"] },
      expect.objectContaining({
        params: { token: "trk-live-9" },
      }),
    );
  });

  it("parses Centrifugo payment confirmation events cleanly", () => {
    const parsedPayment = parsePublicOrderPublication(
      {
        eventId: "evt-paid-1",
        payload: {
          orderId: "ORD-PUB-0009",
          paymentStatus: "PAID",
          paymentMode: "UPI",
          paidAt: "2026-12-10T10:15:00Z",
        },
      },
      "ORD-PUB-0009",
    );

    expect(parsedPayment).toEqual({
      eventId: "evt-paid-1",
      orderId: "ORD-PUB-0009",
      paymentStatus: "PAID",
      paymentMode: "UPI",
      updatedAt: "2026-12-10T10:15:00Z",
    });
  });
});
