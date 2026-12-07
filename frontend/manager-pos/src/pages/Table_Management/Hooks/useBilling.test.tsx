
// @vitest-environment jsdom

import {
  act,
  cleanup,
  renderHook,
} from "@testing-library/react";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { CheckoutRequest } from "@urqr/types";

import type {
  PaymentMethod,
} from "../Types/billing.types";

import { useBilling } from "./useBilling";
import { useMenuCategorySyncStore } from "../../../lib/menuCategorySyncStore";

// ==========================================
// MOCK DEPENDENCIES
// ==========================================

const mocks = vi.hoisted(() => ({
  submitOrder: vi.fn(),

  bufferOfflineOrder: vi.fn(),

  fetchOrderReceipt: vi.fn(),

  printConfirmedReceipt: vi.fn(),

  resetIdempotencyKey: vi.fn(),

  getCheckoutHeaders: vi.fn(() => ({
    "Idempotency-Key": "test-checkout-key",
  })),

  refreshCatalog: vi.fn(),

  orderPaidHandlers: [] as Array<(event: { orderId: string; totalAmount: number; status?: string; eventType?: string }) => void>,

  authState: {
    tenantId: "test-tenant",
    accessToken: "test-token",
  },

  cartState: {
    heldCarts: [],

    addItem: vi.fn(),

    setQuantity: vi.fn(),

    clearCart: vi.fn(),

    holdCurrentCart: vi.fn(),

    recallCart: vi.fn(),

    deleteHeldCart: vi.fn(),
  },

  catalog: [
    {
      id: "test-menu-item-1",

      name: "Test Product",

      price: 100,

      category: "Food",

      stock: 100,

      lowStockThreshold: 5,

      imageUrl: "",

      cgstRate: 0,

      sgstRate: 0,

      vatRate: 0,

      discountPercent: 0,
    },
  ],
}));

// ==========================================
// MOCK AUTHENTICATION STORE
// ==========================================

vi.mock("../../../lib/authStore", () => ({
  useAuthStore: Object.assign(
    (
      selector: (
        state: typeof mocks.authState
      ) => unknown,
    ) => selector(mocks.authState),

    {
      getState: () => mocks.authState,
    },
  ),
}));

// ==========================================
// MOCK CART STORE
// ==========================================

vi.mock("../../../lib/cartStore", () => ({
  useCartStore: Object.assign(
    (
      selector: (
        state: typeof mocks.cartState
      ) => unknown,
    ) => selector(mocks.cartState),

    {
      getState: () => mocks.cartState,
    },
  ),
}));

// ==========================================
// MOCK PRODUCT CATALOG
// ==========================================

vi.mock("./useCatalogSync", () => ({
  useCatalogSync: () => ({
    data: mocks.catalog,

    refetch: mocks.refreshCatalog,

    isLoading: false,
  }),
}));

// ==========================================
// MOCK CHECKOUT IDEMPOTENCY
// ==========================================

vi.mock("./useCheckoutIdempotency", () => ({
  useCheckoutIdempotency: () => ({
    getCheckoutHeaders:
      mocks.getCheckoutHeaders,

    resetIdempotencyKey:
      mocks.resetIdempotencyKey,
  }),
}));

// ==========================================
// MOCK ORDER MUTATION
// ==========================================

vi.mock("./useOrderMutation", () => ({
  useOrderMutation: () => ({
    mutateAsync: mocks.submitOrder,

    isPending: false,
  }),
}));

// ==========================================
// MOCK OFFLINE ORDER REPLAY
// ==========================================

vi.mock("./useOfflineOrderReplay", () => ({
  isLiveOrderMode: () => true,

  isOrderTransportFailure: () => false,

  // Day 10: mock the cashier-scoped queue ID for checkout unit tests.
  getOfflineQueueStoreId: (
    tenantId: string | null,
    token: string | null,
  ) =>
    tenantId === "test-tenant" && token === "test-token"
      ? "live:orders-v3:test-tenant:test-cashier"
      : null,

  useOfflineOrderReplay: vi.fn(),
}));

// ==========================================
// MOCK OFFLINE ORDER STORAGE
// ==========================================

vi.mock(
  "../../../lib/indexedDB/offlineOrderStorage",
  () => ({
    bufferOfflineOrder:
      mocks.bufferOfflineOrder,
  }),
);

// ==========================================
// MOCK RECEIPT API
// ==========================================

vi.mock(
  "../Components/Billing/orderApi",
  () => ({
    fetchOrderReceipt:
      mocks.fetchOrderReceipt,
  }),
);

// ==========================================
// MOCK AUTOMATIC RECEIPT PRINTING
// ==========================================

vi.mock("./useAutoReceiptPrint", () => ({
  useAutoReceiptPrint: () => ({
    printConfirmedReceipt:
      mocks.printConfirmedReceipt,
  }),
}));

// ==========================================
// MOCK KEYBOARD SHORTCUTS
// ==========================================

vi.mock("./usePosHotkeys", () => ({
  usePosHotkeys: vi.fn(),
}));

vi.mock("./useCentrifugo", () => ({
  useCentrifugo: (options?: {
    onOrderPaid?: (event: { orderId: string; totalAmount: number; status?: string; eventType?: string }) => void;
  }) => {
    if (options?.onOrderPaid) {
      mocks.orderPaidHandlers.push(options.onOrderPaid);
    }
    return {
      status: "connected",
      isConnected: true,
      ordersChannel: "hotel:test-tenant:orders",
      catalogChannel: "hotel:test-tenant:catalog",
      lastOrder: null,
      lastOrderPaid: null,
      lastOrderStatusChange: null,
      unreadCount: 0,
    };
  },
}));

// ==========================================
// TEST HELPERS
// ==========================================

function setupBilling() {
  const hook = renderHook(() => useBilling());

  act(() => {
    hook.result.current.addToCart(
      "test-menu-item-1",
    );
  });

  expect(
    hook.result.current.totals.items,
  ).toHaveLength(1);

  expect(
    hook.result.current.totals.total,
  ).toBeGreaterThan(0);

  return hook;
}

function createCheckout(
  method: PaymentMethod,

  payableAmount: number,

  amountTendered = payableAmount,
): CheckoutRequest {
  return {
    paymentMode: method,

    payableAmount,

    amountTendered,

    changeDue:
      Math.round(
        Math.max(
          0,
          amountTendered - payableAmount,
        ) * 100,
      ) / 100,
  };
}

// ==========================================
// DAY 8 MORNING TASK 5
// BILLING PAYMENT METHOD TESTS
// ==========================================

describe("Day 8 useBilling checkout", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Mirror the authenticated browser session used by the offline guard.
    localStorage.setItem("access_token", mocks.authState.accessToken);
    localStorage.setItem("tenant_id", mocks.authState.tenantId);

    vi.spyOn(
      window.navigator,
      "onLine",
      "get",
    ).mockReturnValue(true);

    mocks.submitOrder.mockResolvedValue({
      orderId: "test-order-1",

      orderNumber: "DEMO-1001",

      demo: true,
    });

    mocks.bufferOfflineOrder
      .mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();

    localStorage.removeItem("access_token");
    localStorage.removeItem("tenant_id");

    vi.restoreAllMocks();
  });

  // ========================================
  // TEST 1–3
  // PAYMENT METHOD PAYLOAD
  // ========================================

  it.each([
    ["Cash", "CASH"],
    ["UPI", "UPI"],
    ["Card", "CARD"],
  ] as const)(
    "dispatches %s payment as %s",
    async (method, apiMethod) => {
      const { result } = setupBilling();

      const total =
        result.current.totals.total;

      const checkout =
        createCheckout(method, total);

      await act(async () => {
        const completed =
          await result.current
            .handleCompletePayment(
              checkout,
              method,
            );

        expect(completed).toBe(true);
      });

      expect(
        mocks.submitOrder,
      ).toHaveBeenCalledTimes(1);

      expect(
        mocks.submitOrder,
      ).toHaveBeenCalledWith({
        payload: {
          items: [
            {
              menuItemId:
                "test-menu-item-1",

              quantity: 1,
            },
          ],

          payments: [
            {
              method: apiMethod,

              amount: total,
            },
          ],
        },

        headers: {
          "Idempotency-Key":
            "test-checkout-key",
        },
      });

      expect(
        result.current.cart,
      ).toEqual({});

      expect(
        result.current.receipt
          ?.paymentMethod,
      ).toBe(method);

      expect(
        mocks.resetIdempotencyKey,
      ).toHaveBeenCalledTimes(1);

      expect(
        mocks.bufferOfflineOrder,
      ).not.toHaveBeenCalled();

      // Demo orders must not trigger
      // automatic physical receipt printing.

      expect(
        mocks.printConfirmedReceipt,
      ).not.toHaveBeenCalled();
    },
  );

  // ========================================
  // TEST 4
  // PAYMENT REFERENCE
  // ========================================

  it(
    "includes the normalized UPI reference",
    async () => {
      const { result } = setupBilling();

      const total =
        result.current.totals.total;

      await act(async () => {
        await result.current
          .handleCompletePayment(
            createCheckout("UPI", total),

            "UPI",

            "  UPI-TXN-12345  ",
          );
      });

      expect(
        mocks.submitOrder,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({
            payments: [
              {
                method: "UPI",

                amount: total,

                reference: "UPI-TXN-12345",
              },
            ],
          }),
        }),
      );
    },
  );

  // ========================================
  // TEST 5
  // OFFLINE CASH BUFFERING
  // ========================================

  it(
    "buffers Cash orders when offline",
    async () => {
      vi.mocked(
        Object.getOwnPropertyDescriptor(
          window.navigator,
          "onLine",
        )!.get!,
      ).mockReturnValue(false);

      const { result } = setupBilling();

      const total =
        result.current.totals.total;

      const tendered = total + 50;

      await act(async () => {
        const completed =
          await result.current
            .handleCompletePayment(
              createCheckout(
                "Cash",
                total,
                tendered,
              ),

              "Cash",
            );

        expect(completed)
          .toBe("buffered");
      });

      expect(
        mocks.submitOrder,
      ).not.toHaveBeenCalled();

      expect(
        mocks.bufferOfflineOrder,
      ).toHaveBeenCalledTimes(1);

      expect(
        mocks.bufferOfflineOrder,
      ).toHaveBeenCalledWith({
        storeId:
          "live:orders-v3:test-tenant:test-cashier",

        idempotencyKey:
          "test-checkout-key",

        payload: {
          items: [
            {
              menuItemId:
                "test-menu-item-1",

              quantity: 1,
            },
          ],

          payments: [
            {
              method: "CASH",

              amount: total,
            },
          ],
        },

        payablePaise:
          Math.round(total * 100),

        tenderedPaise:
          Math.round(tendered * 100),

        changeDuePaise: 5000,
      });

      expect(
        result.current.cart,
      ).toEqual({});

      expect(
        result.current.receipt,
      ).toBeNull();

      expect(
        mocks.printConfirmedReceipt,
      ).not.toHaveBeenCalled();
    },
  );

  // ========================================
  // TEST 6–7
  // OFFLINE UPI AND CARD REJECTION
  // ========================================

  it.each([
    "UPI",
    "Card",
  ] as const)(
    "rejects offline %s payments",
    async (method) => {
      vi.mocked(
        Object.getOwnPropertyDescriptor(
          window.navigator,
          "onLine",
        )!.get!,
      ).mockReturnValue(false);

      const { result } = setupBilling();

      const total =
        result.current.totals.total;

      await act(async () => {
        await expect(
          result.current
            .handleCompletePayment(
              createCheckout(
                method,
                total,
              ),

              method,
            ),
        ).rejects.toThrow();
      });

      expect(
        mocks.submitOrder,
      ).not.toHaveBeenCalled();

      expect(
        mocks.bufferOfflineOrder,
      ).not.toHaveBeenCalled();

      expect(
        result.current.cart[
          "test-menu-item-1"
        ],
      ).toBe(1);

      expect(
        mocks.printConfirmedReceipt,
      ).not.toHaveBeenCalled();
    },
  );

  // ========================================
  // TEST 8
  // INSUFFICIENT CASH
  // ========================================

  it(
    "rejects insufficient Cash payment",
    async () => {
      const { result } = setupBilling();

      const total =
        result.current.totals.total;

      await act(async () => {
        await expect(
          result.current
            .handleCompletePayment(
              createCheckout(
                "Cash",
                total,
                total - 1,
              ),

              "Cash",
            ),
        ).rejects.toThrow();
      });

      expect(
        mocks.submitOrder,
      ).not.toHaveBeenCalled();

      expect(
        mocks.bufferOfflineOrder,
      ).not.toHaveBeenCalled();

      expect(
        result.current.cart[
          "test-menu-item-1"
        ],
      ).toBe(1);
    },
  );

  // ========================================
  // TEST 9–10
  // INVALID DIGITAL PAYMENT AMOUNTS
  // ========================================

  it.each([
    "UPI",
    "Card",
  ] as const)(
    "rejects excess %s payment amount",
    async (method) => {
      const { result } = setupBilling();

      const total =
        result.current.totals.total;

      await act(async () => {
        await expect(
          result.current
            .handleCompletePayment(
              createCheckout(
                method,
                total,
                total + 10,
              ),

              method,
            ),
        ).rejects.toThrow();
      });

      expect(
        mocks.submitOrder,
      ).not.toHaveBeenCalled();

      expect(
        mocks.bufferOfflineOrder,
      ).not.toHaveBeenCalled();
    },
  );

  // ========================================
  // TEST 11
  // PAYMENT METHOD MISMATCH
  // ========================================

  it(
    "rejects mismatched payment methods",
    async () => {
      const { result } = setupBilling();

      const total =
        result.current.totals.total;

      await act(async () => {
        await expect(
          result.current
            .handleCompletePayment(
              createCheckout("Cash", total),

              "UPI",
            ),
        ).rejects.toThrow(
          "Payment method does not match checkout details.",
        );
      });

      expect(
        mocks.submitOrder,
      ).not.toHaveBeenCalled();
    },
  );

  // ========================================
  // TEST 12
  // CASH CHANGE CALCULATION
  // ========================================

  it(
    "generates correct Cash receipt change",
    async () => {
      const { result } = setupBilling();

      const total =
        result.current.totals.total;

      const tendered = total + 100;

      await act(async () => {
        await result.current
          .handleCompletePayment(
            createCheckout(
              "Cash",
              total,
              tendered,
            ),

            "Cash",
          );
      });

      expect(
        result.current.receipt,
      ).toEqual(
        expect.objectContaining({
          paymentMethod: "Cash",

          total,

          cashCollected: tendered,

          change: 100,
        }),
      );

      expect(
        mocks.submitOrder,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({
            payments: [
              {
                method: "CASH",

                amount: total,
              },
            ],
          }),
        }),
      );
    },
  );
});

describe("Day 10 Stage 3 Task 2: 2-tab order.paid cart isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.orderPaidHandlers.length = 0;
    mocks.authState.tenantId = "test-tenant";
    mocks.authState.accessToken = "test-token";
    localStorage.setItem("access_token", mocks.authState.accessToken);
    localStorage.setItem("tenant_id", mocks.authState.tenantId);
  });

  afterEach(() => {
    cleanup();
    localStorage.removeItem("access_token");
    localStorage.removeItem("tenant_id");
    vi.restoreAllMocks();
  });

  it("does not clear a second concurrent Billing tab's cart when order.paid fires for another order or switched session", async () => {
    const tabA = renderHook(() => useBilling());
    const tabB = renderHook(() => useBilling());

    act(() => {
      tabB.result.current.addToCart("test-menu-item-1");
    });
    expect(tabB.result.current.cart["test-menu-item-1"]).toBe(1);

    // Tab A finishes live order-A checkout while receipt lookup is still pending
    let resolveReceipt!: (value: unknown) => void;
    mocks.submitOrder.mockResolvedValueOnce({
      orderId: "order-tab-a",
      orderNumber: "ORD-A",
      demo: false,
    });
    mocks.fetchOrderReceipt.mockImplementationOnce(
      () => new Promise((resolve) => { resolveReceipt = resolve; }),
    );

    act(() => {
      tabA.result.current.addToCart("test-menu-item-1");
    });

    let checkoutPromise!: Promise<unknown>;
    act(() => {
      checkoutPromise = tabA.result.current.handleCompletePayment(
        createCheckout("Cash", 100),
        "Cash",
      );
    });

    await act(async () => {
      await Promise.resolve();
    });

    // Simulate order.paid broadcast reaching both Tab A and Tab B for order-tab-a
    act(() => {
      for (const handler of mocks.orderPaidHandlers) {
        handler({
          orderId: "order-tab-a",
          totalAmount: 100,
          status: "COMPLETED",
          eventType: "order.paid",
        });
      }
    });

    // Tab B's active cart is untouched!
    expect(tabB.result.current.cart["test-menu-item-1"]).toBe(1);

    // Also verify session change blocks stale order.paid auto-clear on Tab B
    mocks.authState.accessToken = "other-cashier-token";
    act(() => {
      for (const handler of mocks.orderPaidHandlers) {
        handler({
          orderId: "order-tab-a",
          totalAmount: 100,
          status: "COMPLETED",
          eventType: "order.paid",
        });
      }
    });
    expect(tabB.result.current.cart["test-menu-item-1"]).toBe(1);

    // Resolve pending receipt cleanly so no dangling promise leaks
    resolveReceipt({
      id: "rcpt-a",
      receiptNumber: "RCPT-A",
      orderId: "order-tab-a",
      createdAt: "2026-12-03T11:30:00Z",
      snapshot: {
        hotelName: "Grand Horizon",
        currency: "INR",
        receiptDetails: {},
        orderNumber: "ORD-A",
        items: [
          {
            name: "Test Product",
            price: 100,
            quantity: 1,
            discount: 0,
            cgst: 0,
            sgst: 0,
            vat: 0,
            lineTotal: 100,
          },
        ],
        subtotal: 100,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 100,
        paidAt: "2026-12-03T11:30:00Z",
      },
    });
    await act(async () => {
      await checkoutPromise;
    });
  });

  it("syncs newly added Menu categories dynamically into Billing categories and filters dishes accurately", () => {
    act(() => {
      useMenuCategorySyncStore
        .getState()
        .setLiveCategories("test-tenant", [
          { id: "cat-1", name: "Food", active: true },
          { id: "cat-2", name: "Specials", active: true },
        ]);
    });

    const { result } = renderHook(() => useBilling());
    expect(result.current.categories.map((c) => c.label)).toEqual([
      "All",
      "Food",
      "Specials",
    ]);

    act(() => {
      result.current.setActiveTab("Food");
    });
    expect(result.current.filteredDishes).toHaveLength(1);

    act(() => {
      result.current.setActiveTab("Specials");
    });
    expect(result.current.filteredDishes).toHaveLength(0);

    act(() => {
      useMenuCategorySyncStore.getState().setLiveCategories(null, null);
    });
  });
});
