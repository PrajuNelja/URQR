import { getOfflineQueueStoreId, isLiveOrderMode, isOrderTransportFailure, useOfflineOrderReplay } from "./useOfflineOrderReplay";
import { bufferOfflineOrder } from "../../../lib/indexedDB/offlineOrderStorage";
import { useAuthStore } from "../../../lib/authStore";
import { CheckoutError } from "../Components/Billing/checkoutErrors";
import {
  useState,
  useMemo,
  useCallback,
  useRef,
} from "react";

import { useCatalogSync } from "./useCatalogSync";
import { useCentrifugo } from "./useCentrifugo";

import {
  CheckoutRequestSchema,
  type CheckoutRequest,
} from "@urqr/types";

import type {
  CartItem,
  PaymentMethod,
  ReceiptData,
  Dish,
} from "../Types/billing.types";

import {
  TAX_RATE,
  CATEGORIES,
} from "../Config/billing.config";

import {
  usePosHotkeys,
} from "./usePosHotkeys";

import {
  useCartStore,
} from "../../../lib/cartStore";

// DAY 5 MORNING TASK 3

import {
  useCheckoutIdempotency,
} from "./useCheckoutIdempotency";

// DAY 5 MORNING TASK 4

import {
  useOrderMutation,
} from "./useOrderMutation";

// DAY 5 AFTERNOON TASK 1


import { fetchOrderReceipt, type OrderPayload } from "../Components/Billing/orderApi";
import { canBufferPayment, normalizePaymentReference, toOrderPaymentMethod } from "../Components/Billing/paymentPolicy";
import { useAutoReceiptPrint } from "./useAutoReceiptPrint";

// ==========================================
// MAIN BILLING HOOK
// ==========================================

const EMPTY_CATALOG: Dish[] = [];

export type CheckoutResult = boolean | "buffered";

export const useBilling = () => {
  const tenantId = useAuthStore((state) => state.tenantId);
  const token = useAuthStore((state) => state.accessToken);
  const storeId = getOfflineQueueStoreId(tenantId, token);
  useOfflineOrderReplay(storeId, tenantId, token);
  // ==========================================
  // CHECKOUT IDEMPOTENCY
  // ==========================================

  const {
    getCheckoutHeaders,
    resetIdempotencyKey,
  } = useCheckoutIdempotency();

  // ==========================================
  // TANSTACK QUERY ORDER MUTATION
  // ==========================================

  const {
    mutateAsync: submitOrder,
    isPending: isCheckoutSubmitting,
  } = useOrderMutation();

  // ==========================================
  // AUTOMATIC RECEIPT PRINTING
  // ==========================================


  const { printConfirmedReceipt } = useAutoReceiptPrint();

  // Prevent duplicate checkout submission.

  const checkoutLock = useRef(false);

  // Preserve payload during checkout retries.

  const pendingPayload =
    useRef<string | null>(null);

  // ==========================================
  // BILLING STATES
  // ==========================================

  const [activeTab, setActiveTab] =
    useState("all");

  const [searchQuery, setSearchQuery] =
    useState("");

  const [cart, setCart] =
    useState<Record<string, number>>({});

  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>("Cash");

  const [cashCollected, setCashCollected] =
    useState("");

  const [receipt, setReceipt] =
    useState<ReceiptData | null>(null);

  // Day 10: keep the last retrieved live receipt separate from checkout UI state.
  const [lastReceiptEntry, setLastReceiptEntry] = useState<{
    receipt: ReceiptData;
    tenantId: string | null;
    token: string | null;
  } | null>(null);
  const lastCompletedReceipt =
    lastReceiptEntry && tenantId && token &&
    lastReceiptEntry.tenantId === tenantId && lastReceiptEntry.token === token
      ? lastReceiptEntry.receipt
      : null;

  const pendingReceipt = useRef<{ token: string | null; orderId: string; orderNumber: string; receivedPaise: number; payablePaise: number; tenantId: string | null; paymentMethod: PaymentMethod } | null>(null);
  const receiptFetchLock = useRef(false);
  const [isReceiptLoading, setIsReceiptLoading] = useState(false);
  const [receiptError, setReceiptError] = useState<string | null>(null);

  const loadConfirmedReceipt = useCallback(async (): Promise<ReceiptData | null> => {
    const pending = pendingReceipt.current;
    if (!pending || receiptFetchLock.current) return null;
    receiptFetchLock.current = true;
    setIsReceiptLoading(true);
    setReceiptError(null);
    try {
      if (useAuthStore.getState().tenantId !== pending.tenantId) throw new Error("Receipt belongs to a different session.");
      const backendReceipt = await fetchOrderReceipt(pending.orderId);
      const snapshot = backendReceipt.snapshot;
      if (snapshot.orderNumber !== pending.orderNumber || Math.round(snapshot.grandTotal * 100) !== pending.payablePaise || useAuthStore.getState().tenantId !== pending.tenantId) {
        throw new Error("Receipt does not match the confirmed payment.");
      }
      const paidAt = new Date(snapshot.paidAt);
      const mapped: ReceiptData = {
        orderId: snapshot.orderNumber, backendReceipt,
        date: paidAt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }),
        time: paidAt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
        items: snapshot.items.map(({ name, price, quantity }) => ({ name, price, quantity })),
        subtotal: snapshot.subtotal, tax: snapshot.taxTotal,
        taxRate: 0, // Live taxes are amounts, not an assumed percentage.
        total: snapshot.grandTotal, paymentMethod: pending.paymentMethod,
        ...(pending.paymentMethod === "Cash" ? {
          cashCollected: pending.receivedPaise / 100,
          change: (pending.receivedPaise - pending.payablePaise) / 100,
        } : {}),
      };
      setReceipt(mapped);
      if (pending.token && useAuthStore.getState().accessToken === pending.token) {
        setLastReceiptEntry({ receipt: mapped, tenantId: pending.tenantId, token: pending.token });
      }
      pendingReceipt.current = null;
      return mapped;
    } catch (cause) {
      console.error("[RECEIPT] Confirmed payment; receipt retrieval failed", cause);
      setReceiptError(`Payment confirmed (${pending.orderNumber}). Receipt unavailable. Retry View Receipt; do not pay again.`);
      return null;
    } finally {
      receiptFetchLock.current = false;
      setIsReceiptLoading(false);
    }
  }, []);

  const [isReceiptOpen, setIsReceiptOpen] =
    useState(false);

  // ==========================================
  // TANSTACK QUERY CATALOG
  // ==========================================

  const {
    data: dishes = EMPTY_CATALOG,
    refetch: refreshCatalog,
    isLoading: isCatalogLoading,
  } = useCatalogSync();

  // ==========================================
  // PRODUCT SEARCH AND CATEGORY FILTER
  // ==========================================

  const filteredDishes = useMemo(() => {
    return dishes.filter((dish) => {
      const matchesCategory =
        activeTab === "all" ||
        dish.category.toLowerCase() ===
          activeTab.toLowerCase();

      const matchesSearch =
        dish.name
          .toLowerCase()
          .includes(
            searchQuery.toLowerCase()
          );

      return matchesCategory && matchesSearch;
    });
  }, [
    dishes,
    activeTab,
    searchQuery,
  ]);

  // ==========================================
  // ADD PRODUCT TO CART
  // ==========================================

  const addToCart = useCallback(
    (dishId: string | number) => {
      if (
        checkoutLock.current ||
        pendingPayload.current !== null
      ) {
        return;
      }

      const dish = dishes.find(
        (d) => String(d.id) === String(dishId)
      );

      if (dish && (dish.available === false || dish.stock === 0)) {
        return;
      }

      setCart((previous) => ({
        ...previous,

        [dishId]:
          (previous[dishId] || 0) + 1,
      }));

      if (dish) {
        useCartStore.getState().addItem({
          id: String(dish.id),

          name: dish.name,

          unitPricePaise: Math.round(
            dish.price * 100
          ),

          taxable: true,
        });
      }
    },
    [dishes]
  );

  // ==========================================
  // UPDATE PRODUCT QUANTITY
  // ==========================================

  const updateQuantity = useCallback(
    (dishId: string | number, delta: number) => {
      if (
        checkoutLock.current ||
        pendingPayload.current !== null
      ) {
        return;
      }

      setCart((previous) => {
        const next = { ...previous };

        const quantity =
          (next[dishId] || 0) + delta;

        if (quantity <= 0) {
          delete next[dishId];
        } else {
          next[dishId] = quantity;
        }

        useCartStore
          .getState()
          .setQuantity(
            String(dishId),
            Math.max(0, quantity)
          );

        return next;
      });
    },
    []
  );

  // ==========================================
  // CLEAR CART
  // ==========================================

  const clearCart = useCallback(() => {
    if (
      checkoutLock.current ||
      pendingPayload.current !== null
    ) {
      return;
    }

    setCart({});

    setCashCollected("");

    useCartStore
      .getState()
      .clearCart();
  }, []);

  useCentrifugo({
    onOrderPaid: (event) => {
      const pending = pendingReceipt.current;
      const auth = useAuthStore.getState();
      if (
        !pending ||
        pending.orderId !== event.orderId ||
        pending.tenantId !== auth.tenantId ||
        pending.token !== auth.accessToken
      ) {
        return;
      }
      clearCart();
    },
  });

  // ==========================================
  // HOLD AND RECALL CART
  // ==========================================

  const heldCarts = useCartStore(
    (state) => state.heldCarts
  );

  // HOLD CART

  const holdCurrentCart = useCallback(() => {
    if (
      checkoutLock.current ||
      pendingPayload.current !== null
    ) {
      return;
    }

    if (
      Object.keys(cart).length === 0
    ) {
      return;
    }

    useCartStore
      .getState()
      .holdCurrentCart();

    setCart({});

    setCashCollected("");
  }, [cart]);

  // RECALL CART

  const recallCart = useCallback(
    (id: string) => {
      if (
        checkoutLock.current ||
        pendingPayload.current !== null
      ) {
        return;
      }

      const target = useCartStore
        .getState()
        .heldCarts.find(
          (c) => c.id === id
        );

      if (!target) return;

      useCartStore
        .getState()
        .recallCart(id);

      const restoredCart:
        Record<string, number> = {};

      for (const item of target.items) {
        restoredCart[
          String(item.productId)
        ] = item.quantity;
      }

      setCart(restoredCart);
    },
    []
  );

  // DELETE HELD CART

  const deleteHeldCart = useCallback(
    (id: string) => {
      useCartStore
        .getState()
        .deleteHeldCart(id);
    },
    []
  );

  // ==========================================
  // CART TOTAL CALCULATIONS
  // ==========================================

  const totals = useMemo(() => {
    const items: CartItem[] =
      Object.keys(cart)
        .map((id) => {
          const dish = dishes.find(
            (product) =>
              String(product.id) === id
          );

          if (!dish) return null;

          return {
            dish,

            quantity:
              cart[id],
          };
        })
        .filter(
          (item): item is CartItem =>
            item !== null
        );

    const hasItemTaxMetadata = items.some(
      ({ dish }) =>
        dish.cgstRate !== undefined ||
        dish.sgstRate !== undefined ||
        dish.vatRate !== undefined ||
        dish.discountPercent !== undefined
    );

    if (hasItemTaxMetadata) {
      let subtotalPaise = 0;
      let taxPaise = 0;
      let totalPaise = 0;

      for (const { dish, quantity } of items) {
        // Mirror backend OrderCalculationEngine: round each line component HALF_UP to 2 decimals.
        const grossPaise = Math.round(dish.price * quantity * 100);
        const discountPaise = Math.round(
          (grossPaise * (dish.discountPercent ?? 0)) / 100
        );
        const taxablePaise = grossPaise - discountPaise;
        const cgstPaise = Math.round(
          (taxablePaise * (dish.cgstRate ?? 0)) / 100
        );
        const sgstPaise = Math.round(
          (taxablePaise * (dish.sgstRate ?? 0)) / 100
        );
        const vatPaise = Math.round(
          (taxablePaise * (dish.vatRate ?? 0)) / 100
        );

        subtotalPaise += grossPaise;
        taxPaise += cgstPaise + sgstPaise + vatPaise;
        totalPaise += taxablePaise + cgstPaise + sgstPaise + vatPaise;
      }

      return {
        items,
        subtotal: subtotalPaise / 100,
        tax: taxPaise / 100,
        total: totalPaise / 100,
      };
    }

    // SUBTOTAL (legacy/mock dishes without per-item tax rates)

    const subtotal = items.reduce(
      (sum, item) =>
        sum +
        item.dish.price *
          item.quantity,
      0
    );

    // TAX

    const tax =
      Math.round(
        subtotal *
          (TAX_RATE / 100) *
          100
      ) / 100;

    // GRAND TOTAL

    const total =
      Math.round(
        (subtotal + tax) * 100
      ) / 100;

    return {
      items,
      subtotal,
      tax,
      total,
    };
  }, [cart, dishes]);

  // ==========================================
  // CHANGE DUE CALCULATION
  // ==========================================

  const change = useMemo(() => {
    if (paymentMethod !== "Cash") {
      return 0;
    }

    const cash =
      parseFloat(cashCollected);

    if (Number.isNaN(cash)) {
      return NaN;
    }

    return (
      Math.round(
        (cash - totals.total) * 100
      ) / 100
    );
  }, [
    paymentMethod,
    cashCollected,
    totals.total,
  ]);

  // ==========================================
  // CHECKOUT BACKEND API INTEGRATION
  // ==========================================

  const handleCompletePayment = useCallback(
    async (
      checkout: CheckoutRequest,
      selectedMethod: PaymentMethod = checkout.paymentMode,
      reference?: string
    ): Promise<CheckoutResult> => {
      // Prevent double submission.

      if (checkoutLock.current) {
        return false;
      }

      // ======================================
      // VALIDATE CHECKOUT
      // ======================================

      const parsed =
        CheckoutRequestSchema.safeParse(
          checkout
        );

      if (
        !parsed.success ||
        !totals.items.length
      ) {
        throw new Error(
          "Invalid checkout details or empty cart."
        );
      }

      const payment = parsed.data;

      if (payment.paymentMode !== selectedMethod) {
        throw new Error("Payment method does not match checkout details.");
      }
      const apiMethod = toOrderPaymentMethod(selectedMethod);
      const paymentReference = normalizePaymentReference(reference);
      const cashOnly = canBufferPayment(selectedMethod);

      // ======================================
      // INTEGER PAISE VALIDATION
      // ======================================

      const payablePaise = Math.round(
        totals.total * 100
      );

      const receivedPaise = Math.round(
        payment.amountTendered * 100
      );

      if (
        !Number.isSafeInteger(
          payablePaise
        ) ||
        payablePaise <= 0 ||
        !Number.isSafeInteger(
          receivedPaise
        ) ||
        receivedPaise < payablePaise ||
        (!cashOnly && receivedPaise !== payablePaise) ||
        Math.round(
          payment.payableAmount * 100
        ) !== payablePaise ||
        Math.round(
          payment.changeDue * 100
        ) !==
          receivedPaise - payablePaise
      ) {
        throw new Error(
          "Invalid payment amount or cart total."
        );
      }

      // ======================================
      // VALIDATE ORDER QUANTITIES
      // ======================================

      if (
        totals.items.length > 100 ||
        totals.items.some(
          ({ quantity }) =>
            !Number.isInteger(quantity) ||
            quantity < 1 ||
            quantity > 15
        )
      ) {
        throw new Error(
          "Invalid order quantities."
        );
      }

      // ======================================
      // PREPARE ORDER PAYLOAD
      // ======================================

      const payload: OrderPayload = {
        items: totals.items.map(
          ({ dish, quantity }) => ({
            // Numeric IDs are currently
            // used for MSW fixtures.

            menuItemId: String(dish.id),

            quantity,
          })
        ),

        payments: [
          {
            method: apiMethod,
            amount: payablePaise / 100,
            ...(paymentReference ? { reference: paymentReference } : {}),
          },
        ],
      };

      // ======================================
      // PRESERVE PAYLOAD FOR SAFE RETRY
      // ======================================

      const fingerprint = JSON.stringify({
        payload,

        receivedPaise,
      });

      if (
        pendingPayload.current !== null &&
        pendingPayload.current !== fingerprint
      ) {
        throw new Error(
          "Retry the unchanged checkout; the previous result is unresolved."
        );
      }

      const offline = !navigator.onLine;
      if (offline && !cashOnly) {
        throw new CheckoutError({
          title: "Online Payment Requires Connection",
          message: `${selectedMethod} cannot be saved offline. Reconnect and verify any existing payment before trying again.`,
          requiresVerification: true,
        });
      }
      if (offline && pendingPayload.current !== null) {
        throw new CheckoutError({
          title: "Previous Order Pending",
          message: "Reconnect and verify the original checkout before retrying.",
          requiresVerification: true,
        });
      }
      if (offline && (!storeId || !token || useAuthStore.getState().tenantId !== tenantId || useAuthStore.getState().accessToken !== token || localStorage.getItem("access_token") !== token || localStorage.getItem("tenant_id") !== tenantId)) {
        throw new Error("Offline checkout requires an authenticated tenant.");
      }
      checkoutLock.current = true;

      pendingPayload.current = fingerprint;

      try {
        if (offline && storeId && cashOnly) {
          try {
            await bufferOfflineOrder({
              storeId,
              idempotencyKey: getCheckoutHeaders()["Idempotency-Key"],
              payload,
              payablePaise,
              tenderedPaise: receivedPaise,
              changeDuePaise: receivedPaise - payablePaise,
            });
          } catch {
            pendingPayload.current = null;
            throw new CheckoutError({
              title: "Offline Order Not Saved",
              message: "Local storage failed. Keep the cart and retry after checking storage.",
              requiresVerification: false,
            });
          }
          setReceipt(null);
          setIsReceiptOpen(false);
          resetIdempotencyKey();
          pendingPayload.current = null;
          checkoutLock.current = false;
          clearCart();
          return "buffered";
        }
        // ====================================
        // RECORD CHECKOUT START TIME
        // ====================================


        if (import.meta.env.DEV) {
          console.log(
            "[CHECKOUT] Submitting order"
          );
        }

        // ====================================
        // POST ORDER REQUEST
        // ====================================

        const headers = getCheckoutHeaders();
        const result = await submitOrder({ payload, headers }).catch(async (cause: unknown) => {
          if (!cashOnly && isOrderTransportFailure(cause)) {
            // Never queue digital payments or automatically charge them again.
            throw new CheckoutError({
              title: "Digital Payment Verification Required",
              message: `The ${selectedMethod} order outcome is unknown. Verify the original payment and order before retrying.`,
              requiresVerification: true,
            });
          }
          if (!cashOnly) throw cause;
          // Only transport failures on the actual order POST are eligible.
          // Do not buffer validation, authentication or business-rule failures.
          if (!isLiveOrderMode() || !isOrderTransportFailure(cause) || !storeId || !token ||
              useAuthStore.getState().tenantId !== tenantId ||
              useAuthStore.getState().accessToken !== token) throw cause;
          try {
            await bufferOfflineOrder({
              storeId, idempotencyKey: headers["Idempotency-Key"], payload,
              payablePaise, tenderedPaise: receivedPaise,
              changeDuePaise: receivedPaise - payablePaise,
            });
          } catch {
            // The POST may already have committed. Keep the original key and cart.
            throw new CheckoutError({ title: "Order Verification Required", message: "Could not save the unresolved order locally. Verify the original payment before retrying.", requiresVerification: true });
          }
          return null;
        });
        if (result === null) {
          pendingReceipt.current = null;
          setReceiptError(null);
          setReceipt(null);
          setIsReceiptOpen(false);
          resetIdempotencyKey();
          pendingPayload.current = null;
          checkoutLock.current = false;
          clearCart();
          return "buffered";
        }

        // ====================================
        // CHECKOUT SUCCESS DEBUGGING
        // ====================================

        if (import.meta.env.DEV) {
          console.log(
            "[CHECKOUT] Order confirmed:",
            result.orderNumber
          );

          console.log(
            "[CHECKOUT] Is demo order:",
            result.demo
          );
        }

        if (result.demo === false) {
          // Payment has already been confirmed. Never send another POST for a receipt failure.
          setReceipt(null);
          setIsReceiptOpen(false);
          resetIdempotencyKey();
          pendingPayload.current = null;
          checkoutLock.current = false;
          clearCart();
          if (!result.orderId) {
            setReceiptError(`Payment confirmed (${result.orderNumber}). Backend order ID missing; contact support.`);
            return true;
          }
          pendingReceipt.current = { token, orderId: result.orderId, orderNumber: result.orderNumber, receivedPaise, payablePaise, tenantId, paymentMethod: selectedMethod };
          const confirmedReceipt = await loadConfirmedReceipt();
          if (confirmedReceipt) {
            // The print hook retains the Day 7 live-receipt safety gate.
            void printConfirmedReceipt(confirmedReceipt, undefined, selectedMethod);
          }
          return true;
        }

        pendingReceipt.current = null;
        setReceiptError(null);
        const now = new Date();

        // ====================================
        // GENERATE CONFIRMED RECEIPT
        // ====================================

        const newReceipt: ReceiptData = {
          orderId:
            `#${result.orderNumber}`,

          date: now.toLocaleDateString(
            "en-GB",
            {
              day: "2-digit",

              month: "short",

              year: "numeric",
            }
          ),

          time: now.toLocaleTimeString(
            "en-IN",
            {
              hour: "2-digit",

              minute: "2-digit",
            }
          ),

          items: totals.items.map(
            ({ dish, quantity }) => ({
              name: dish.name,

              price: dish.price,

              quantity,
            })
          ),

          subtotal:
            totals.subtotal,

          taxRate:
            TAX_RATE,

          tax:
            totals.tax,

          total:
            totals.total,

          paymentMethod: selectedMethod,
          ...(cashOnly ? {
            cashCollected: receivedPaise / 100,
            change: (receivedPaise - payablePaise) / 100,
          } : {}),
        };

        // ====================================
        // STORE RECEIPT DATA
        // ====================================

        setReceipt(newReceipt);
        if (tenantId && token) {
          setLastReceiptEntry({ receipt: newReceipt, tenantId, token });
        }

        // Receipt opens when the cashier
        // clicks the View Receipt button.

        setIsReceiptOpen(false);

        if (import.meta.env.DEV) {
          console.log(
            "[PRINT] Receipt generated:",
            newReceipt.orderId
          );
        }

        // ====================================
        // RESET CHECKOUT STATE
        // ====================================

        resetIdempotencyKey();

        pendingPayload.current = null;

        checkoutLock.current = false;

        // Clear cart only after confirmation.

        clearCart();

        // ====================================
        // DAY 5 AFTERNOON TASK 1
        // AUTOMATIC RECEIPT PRINTING
        // ====================================

        // Physical printing is allowed only
        // for explicitly confirmed non-demo orders.

        // Mock receipts are never physically printed automatically.
        // Printing failure does not change
        // successful checkout confirmation.

        return true;

      } finally {
        checkoutLock.current = false;
      }
    },
    [
      totals,
      submitOrder,
      getCheckoutHeaders,
      resetIdempotencyKey,
      clearCart,
      loadConfirmedReceipt,
      printConfirmedReceipt,
      tenantId,
      storeId,
      token,
    ]
  );

  // ==========================================
  // DAY 5 AFTERNOON TASK 2
  // F4 QUICK CASH PAYMENT
  // ==========================================

  const openCheckoutFromHotkey =
    useCallback(() => {
      if (
        checkoutLock.current ||
        isCheckoutSubmitting ||
        pendingPayload.current !== null ||
        isReceiptOpen
      ) {
        return;
      }

      if (
        totals.items.length === 0 ||
        totals.total <= 0
      ) {
        return;
      }

      const paymentButton =
        document.getElementById(
          "billing-select-payment"
        );

      if (
        !(paymentButton instanceof HTMLButtonElement) ||
        paymentButton.disabled
      ) {
        return;
      }

      setPaymentMethod("Cash");

      paymentButton.click();
    }, [
      isCheckoutSubmitting,
      isReceiptOpen,
      totals.items.length,
      totals.total,
    ]);

  // ==========================================
  // POS KEYBOARD SHORTCUTS
  // ==========================================

  usePosHotkeys({
    // F2 - Focus Search

    onSearchFocus: () => {
      const searchInput =
        document.querySelector<HTMLInputElement>(
          "input[type='text']"
        );

      searchInput?.focus();
    },

    // F3 - Next Category

    onNextCategory: () => {
      if (CATEGORIES.length === 0) {
        return;
      }

      const currentIndex =
        CATEGORIES.findIndex(
          (category) =>
            category.key.toLowerCase() ===
            activeTab.toLowerCase()
        );

      const nextIndex =
        (currentIndex + 1) %
        CATEGORIES.length;

      setActiveTab(
        CATEGORIES[nextIndex].key
      );
    },

    // F4 - Quick Cash Pay

    onQuickCashPay:
      openCheckoutFromHotkey,

    // Clear active cart

    onClearCart: () => {
      if (
        checkoutLock.current ||
        isCheckoutSubmitting ||
        pendingPayload.current !== null
      ) {
        return;
      }

      clearCart();
    },

    // F5 - Refresh Catalog

    onRefreshCatalog: () => {
      if (
        checkoutLock.current ||
        isCheckoutSubmitting ||
        pendingPayload.current !== null
      ) {
        return;
      }

      void refreshCatalog();
    },

    // F7 - Cash

    onSelectCash: () => {
      if (
        checkoutLock.current ||
        pendingPayload.current !== null
      ) {
        return;
      }

      setPaymentMethod("Cash");
    },

    // F8 - UPI

    onSelectUPI: () => {
      if (
        checkoutLock.current ||
        pendingPayload.current !== null
      ) {
        return;
      }

      setPaymentMethod("UPI");
    },

    // F9 is handled by Billing.tsx to respect the page's modal locks.

    // F10 - Checkout

    onCheckout: () => {
      if (
        checkoutLock.current ||
        isCheckoutSubmitting ||
        isReceiptOpen ||
        totals.items.length === 0
      ) {
        return;
      }

      const paymentButton =
        document.getElementById(
          "billing-select-payment"
        );

      if (
        paymentButton instanceof HTMLButtonElement &&
        !paymentButton.disabled
      ) {
        paymentButton.click();
      }
    },

    // ESC - Clear active cart

    onEscape: () => {
      if (
        checkoutLock.current ||
        isCheckoutSubmitting ||
        pendingPayload.current !== null
      ) {
        return;
      }

      if (isReceiptOpen) {
        setIsReceiptOpen(false);

        return;
      }

      if (
        Object.keys(cart).length === 0
      ) {
        return;
      }

      clearCart();
    },
  });

  // ==========================================
  // RETURN BILLING FUNCTIONALITY
  // ==========================================

  return {
    activeTab,
    setActiveTab,

    searchQuery,
    setSearchQuery,

    filteredDishes,
    dishes,

    isCatalogLoading,
    refreshCatalog,

    cart,
    addToCart,
    updateQuantity,
    clearCart,

    heldCarts,
    holdCurrentCart,
    recallCart,
    deleteHeldCart,

    totals,

    paymentMethod,
    setPaymentMethod,

    cashCollected,
    setCashCollected,
    change,

    handleCompletePayment,
    isCheckoutSubmitting: isCheckoutSubmitting || isReceiptLoading,

    receipt,
    lastCompletedReceipt,
    receiptError,
    loadConfirmedReceipt,
    isReceiptOpen,
    setIsReceiptOpen,
  };
};
