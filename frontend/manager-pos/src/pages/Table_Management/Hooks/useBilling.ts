import { getOfflineQueueStoreId, isLiveOrderMode, isOrderTransportFailure, useOfflineOrderReplay } from "./useOfflineOrderReplay";
import { bufferOfflineOrder } from "../../../lib/indexedDB/offlineOrderStorage";
import { useAuthStore } from "../../../lib/authStore";
import { useMenuCategorySyncStore } from "../../../lib/menuCategorySyncStore";
import { CheckoutError } from "../Components/Billing/checkoutErrors";
import {
  useEffect,
  useState,
  useMemo,
  useCallback,
  useContext,
  useRef,
} from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { LIVE_CHAIRS_KEY } from "../../../lib/chairsApi";
import { getHotelPromos, type CouponRule } from "../../../lib/hotelSettingsApi";
import { WAITER_LIVE_TABLES_KEY } from "../../Waiter/waiterApi";
import {
  expandOrderItemsWithAddonCounts,
  normalizeAddonCounts,
} from "../../Waiter/Services/WaiterTabletApiHelpers";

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
  CATEGORIES,
  TAX_RATE,
} from "../Config/billing.config";
import type { Category } from "@urqr/types";

import {
  MAX_HELD_CARTS,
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

export interface BillingOrderContext {
  orderType?: "DINE_IN" | "TAKEAWAY";
  tableCode?: string;
  chairCode?: string;
}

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
  const queryClient = useContext(QueryClientContext);

  // Prevent duplicate checkout submission.

  const checkoutLock = useRef(false);
  const [notesByDishId, setNotesByDishId] = useState<Record<string, string>>({});
  const [selectedAddonIdsByDishId, setSelectedAddonIdsByDishId] = useState<
    Record<string, string[]>
  >({});
  const [selectedAddonCountsByDishId, setSelectedAddonCountsByDishId] = useState<
    Record<string, Record<string, number>>
  >({});
  const [comboSelectionsByDishId, setComboSelectionsByDishId] = useState<
    Record<string, Record<string, string>>
  >({});
  const [appliedCouponCode, setAppliedCouponCode] = useState<string>("");
  const [availableCoupons, setAvailableCoupons] = useState<CouponRule[]>([]);

  useEffect(() => {
    if (!tenantId || !token) {
      setAvailableCoupons([]);
      return;
    }
    let cancelled = false;
    void getHotelPromos()
      .then((res) => {
        if (!cancelled) {
          setAvailableCoupons(
            res.combosHappyHourEnabled ? res.promoRules.coupons.filter((c) => c.active) : [],
          );
        }
      })
      .catch(() => {
        // Ignore if endpoint unsupported or offline
      });
    return () => {
      cancelled = true;
    };
  }, [tenantId, token]);

  const setDishComboSelections = useCallback(
    (dishId: string | number, selections?: Record<string, string>) => {
      const key = String(dishId);
      setComboSelectionsByDishId((prev) => {
        if (!selections || Object.keys(selections).length === 0) {
          if (!(key in prev)) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        }
        return { ...prev, [key]: selections };
      });
    },
    [],
  );

  const setDishNote = useCallback((dishId: string | number, note: string) => {
    const key = String(dishId);
    const cleanNote = note.slice(0, 500);
    setNotesByDishId((previous) => {
      if (!cleanNote.trim()) {
        if (!(key in previous)) return previous;
        const next = { ...previous };
        delete next[key];
        return next;
      }
      return { ...previous, [key]: cleanNote };
    });
  }, []);

  const setDishAddons = useCallback(
    (
      dishId: string | number,
      addonIds: string[],
      addonCounts?: Record<string, number>,
    ) => {
      const key = String(dishId);
      const cleanIds = addonCounts
        ? Object.entries(addonCounts)
            .filter(([, count]) => Number.isFinite(count) && Math.floor(count) > 0)
            .map(([id]) => id)
        : addonIds;
      setSelectedAddonIdsByDishId((prev) => {
        if (cleanIds.length === 0) {
          if (!(key in prev)) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        }
        return { ...prev, [key]: cleanIds };
      });
      setSelectedAddonCountsByDishId((prev) => {
        if (!addonCounts || cleanIds.length === 0) {
          if (!(key in prev)) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        }
        const cleanCounts: Record<string, number> = {};
        for (const id of cleanIds) {
          cleanCounts[id] = Math.max(1, Math.floor(addonCounts[id]));
        }
        return { ...prev, [key]: cleanCounts };
      });
    },
    [],
  );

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
  const [confirmedOrderNumber, setConfirmedOrderNumber] =
    useState<string | null>(null);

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

  const pendingReceipt = useRef<{
    token: string | null;
    orderId: string;
    orderNumber: string;
    receivedPaise: number;
    payablePaise: number;
    tenantId: string | null;
    paymentMethod: PaymentMethod;
    transactionId?: string;
    orderType?: "DINE_IN" | "TAKEAWAY";
    chairCode?: string;
  } | null>(null);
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
      const authUserName = useAuthStore.getState().user?.name?.trim();
      const resolvedSettledBy =
        backendReceipt.settledBy?.trim() ||
        snapshot.settledBy?.trim() ||
        (typeof snapshot.receiptDetails?.settledBy === "string"
          ? snapshot.receiptDetails.settledBy.trim()
          : "") ||
        (authUserName || undefined);
      const mapped: ReceiptData = {
        orderId: snapshot.orderNumber,
        orderNumber: snapshot.orderNumber,
        backendReceipt,
        ...(resolvedSettledBy ? { settledBy: resolvedSettledBy } : {}),
        date: paidAt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }),
        time: paidAt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
        items: snapshot.items.map(({ name, price, quantity }) => ({ name, price, quantity })),
        subtotal: snapshot.subtotal, tax: snapshot.taxTotal,
        taxRate: 0, // Live taxes are amounts, not an assumed percentage.
        total: snapshot.grandTotal, paymentMethod: pending.paymentMethod,
        ...(pending.orderType ? { orderType: pending.orderType } : {}),
        ...(pending.chairCode ? { chairCode: pending.chairCode } : {}),
        ...(pending.transactionId ? { transactionId: pending.transactionId } : {}),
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
      if (import.meta.env.DEV) {
        console.error("[RECEIPT] Confirmed payment; receipt retrieval failed", cause);
      }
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

  const liveMenuCategories = useMenuCategorySyncStore((s) =>
    s.liveTenantId === tenantId ? s.liveCategories : null
  );
  const localMenuCategories = useMenuCategorySyncStore((s) => s.localCategories);

  const categories = useMemo<Category[]>(() => {
    const seenKeys = new Set<string>(["all"]);
    const seenLabels = new Set<string>(["all"]);
    const result: Category[] = [{ key: "all", label: "All" }];

    const addCategory = (key: string, label: string) => {
      const normalizedKey = key.trim().toLowerCase();
      const normalizedLabel = label.trim().toLowerCase();
      if (!normalizedKey || !normalizedLabel) return;
      if (seenKeys.has(normalizedKey) || seenLabels.has(normalizedLabel)) return;
      seenKeys.add(normalizedKey);
      seenLabels.add(normalizedLabel);
      result.push({ key: key.trim(), label: label.trim() });
    };

    if (token && tenantId && liveMenuCategories) {
      for (const cat of liveMenuCategories) {
        if (cat.active !== false) {
          addCategory(cat.name, cat.name);
        }
      }
      for (const dish of dishes) {
        if (dish.category) {
          addCategory(dish.category, dish.category);
        }
      }
      return result;
    }

    if (!token || !tenantId) {
      for (const cat of localMenuCategories) {
        if (cat.active !== false) {
          addCategory(cat.id, cat.name);
        }
      }
      for (const dish of dishes) {
        if (dish.category) {
          addCategory(dish.category, dish.category);
        }
      }
      return result;
    }

    for (const category of CATEGORIES) {
      addCategory(category.key, category.label);
    }
    for (const dish of dishes) {
      if (dish.category) {
        addCategory(dish.category, dish.category);
      }
    }
    return result;
  }, [dishes, liveMenuCategories, localMenuCategories, tenantId, token]);

  // ==========================================
  // PRODUCT SEARCH AND CATEGORY FILTER
  // ==========================================

  const filteredDishes = useMemo(() => {
    const activeCategory = categories.find((cat) => cat.key === activeTab);
    const targetKey = activeTab.trim().toLowerCase();
    const targetLabel = activeCategory?.label.trim().toLowerCase() ?? "";

    return dishes.filter((dish) => {
      const dishCat = dish.category.trim().toLowerCase();
      const matchesCategory =
        activeTab === "all" ||
        dishCat === targetKey ||
        (targetLabel !== "" && dishCat === targetLabel) ||
        (targetKey === "drinks" && dishCat === "beverages") ||
        (targetKey === "beverages" && dishCat === "drinks") ||
        (targetLabel === "drinks" && dishCat === "beverages");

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
    categories,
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

      const currentQuantity = cart[String(dishId)] ?? 0;
      const nextQty = currentQuantity + delta;
      if (nextQty <= 0) {
        setNotesByDishId((previous) => {
          const next = { ...previous };
          delete next[String(dishId)];
          return next;
        });
        setSelectedAddonIdsByDishId((previous) => {
          if (!(String(dishId) in previous)) return previous;
          const next = { ...previous };
          delete next[String(dishId)];
          return next;
        });
        setSelectedAddonCountsByDishId((previous) => {
          if (!(String(dishId) in previous)) return previous;
          const next = { ...previous };
          delete next[String(dishId)];
          return next;
        });
      } else {
        setSelectedAddonCountsByDishId((previous) => {
          const existing = previous[String(dishId)];
          if (!existing) return previous;
          const clamped = normalizeAddonCounts(existing, nextQty);
          return { ...previous, [String(dishId)]: clamped };
        });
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
    [cart]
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
    setSelectedAddonIdsByDishId({});
    setSelectedAddonCountsByDishId({});
    setComboSelectionsByDishId({});
    setAppliedCouponCode("");
    setNotesByDishId({});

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
      if (queryClient) {
        void queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY });
        void queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY });
      }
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
      Object.keys(cart).length === 0 ||
      useCartStore.getState().heldCarts.length >= MAX_HELD_CARTS
    ) {
      return;
    }

    useCartStore
      .getState()
      .holdCurrentCart(notesByDishId);

    setCart({});
    setSelectedAddonIdsByDishId({});
    setSelectedAddonCountsByDishId({});
    setComboSelectionsByDishId({});
    setAppliedCouponCode("");
    setNotesByDishId({});

    setCashCollected("");
  }, [cart, notesByDishId]);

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
      setNotesByDishId(target.itemNotes ?? {});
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

  const totals = useMemo((): {
    items: CartItem[];
    subtotal: number;
    taxable?: number;
    cgst?: number;
    sgst?: number;
    vat?: number;
    tax: number;
    total: number;
  } => {
    const items: CartItem[] =
      Object.keys(cart)
        .map((id): CartItem | null => {
          const dish = dishes.find(
            (product) =>
              String(product.id) === id
          );

          if (!dish) return null;

          const qty = cart[id];
          const explicitCounts = selectedAddonCountsByDishId[id];
          const selectedSet = new Set(selectedAddonIdsByDishId[id] ?? []);
          const selectedAddons = (dish.addons ?? []).flatMap((addon) => {
            const count = explicitCounts
              ? Math.min(qty, Math.max(0, Math.floor(explicitCounts[addon.id] ?? 0)))
              : selectedSet.has(addon.id)
                ? qty
                : 0;
            return count > 0 ? [{ ...addon, count }] : [];
          });

          const comboSelections = comboSelectionsByDishId[id];
          return {
            dish,

            quantity: qty,
            notes: notesByDishId[id] ?? "",
            ...(selectedAddons.length > 0 ? { selectedAddons } : {}),
            ...(comboSelections && Object.keys(comboSelections).length > 0
              ? { comboSelections }
              : {}),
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
        dish.discountPercent !== undefined ||
        dish.promo != null
    );

    if (hasItemTaxMetadata) {
      let subtotalPaise = 0;
      const evaluatedLines: Array<{
        dish: Dish;
        grossPaise: number;
        netBeforeCouponPaise: number;
        couponEligibleBasePaise: number;
      }> = [];

      for (const { dish, quantity, selectedAddons } of items) {
        const promo = dish.promo;
        const addonTotalDelta = (selectedAddons ?? []).reduce(
          (sum, addon) => sum + addon.priceDelta * (addon.count ?? quantity),
          0,
        );
        const comboSelections = comboSelectionsByDishId[String(dish.id)];
        const comboUpgradePaisePerUnit = promo?.isCombo
          ? (promo.comboChoiceGroups ?? []).reduce((sum, grp) => {
              const pickedId = comboSelections?.[grp.id];
              const opt =
                grp.options.find((o) => o.menuItemId === pickedId) ??
                grp.options.find((o) => o.available) ??
                grp.options[0];
              return sum + Math.max(0, opt?.priceDeltaPaise ?? 0);
            }, 0)
          : 0;

        const baseRupees = promo ? promo.basePricePaise / 100 : dish.price;
        const baseGrossPaise = Math.round(baseRupees * quantity * 100);
        const extraGrossPaise =
          Math.round(addonTotalDelta * 100) + comboUpgradePaisePerUnit * quantity;
        const grossPaise = baseGrossPaise + extraGrossPaise;

        let discountPaise = 0;
        if (promo?.promoApplied) {
          const promoUnits =
            promo.maxPromoQtyPerOrder != null
              ? Math.min(quantity, Math.max(1, promo.maxPromoQtyPerOrder))
              : quantity;
          discountPaise = Math.min(
            baseGrossPaise,
            Math.max(0, promo.promoSavingsPaise) * promoUnits,
          );
        } else if (!promo) {
          discountPaise = Math.round((grossPaise * (dish.discountPercent ?? 0)) / 100);
        }

        const netBeforeCouponPaise = Math.max(0, grossPaise - discountPaise);
        const couponEligible =
          promo?.promoSource !== "COMBO" && promo?.promoSource !== "HAPPY_HOUR";
        const couponEligibleBasePaise = couponEligible
          ? Math.max(0, baseGrossPaise - discountPaise)
          : 0;

        subtotalPaise += grossPaise;
        evaluatedLines.push({
          dish,
          grossPaise,
          netBeforeCouponPaise,
          couponEligibleBasePaise,
        });
      }

      const netPostPromoSum = evaluatedLines.reduce(
        (sum, l) => sum + l.netBeforeCouponPaise,
        0,
      );
      const eligibleBaseSum = evaluatedLines.reduce(
        (sum, l) => sum + l.couponEligibleBasePaise,
        0,
      );
      const trimmedCoupon = appliedCouponCode.trim().toUpperCase();
      const matchedCoupon = trimmedCoupon
        ? availableCoupons.find((c) => c.code.toUpperCase() === trimmedCoupon)
        : undefined;
      let couponDiscountTotalPaise = 0;
      if (
        matchedCoupon &&
        netPostPromoSum >= Math.round(matchedCoupon.minSpendAmount * 100) &&
        eligibleBaseSum > 0
      ) {
        const rawCouponPaise =
          matchedCoupon.discountType === "PERCENT"
            ? Math.round((eligibleBaseSum * matchedCoupon.discountValue) / 100)
            : Math.round(matchedCoupon.discountValue * 100);
        const capped =
          matchedCoupon.maxDiscountAmount != null && matchedCoupon.maxDiscountAmount > 0
            ? Math.min(rawCouponPaise, Math.round(matchedCoupon.maxDiscountAmount * 100))
            : rawCouponPaise;
        couponDiscountTotalPaise = Math.max(0, Math.min(capped, eligibleBaseSum));
      }

      const eligibleIdx = evaluatedLines
        .map((l, i) => (l.couponEligibleBasePaise > 0 ? i : -1))
        .filter((i) => i >= 0);
      const lastEligibleIdx =
        eligibleIdx.length > 0 ? eligibleIdx[eligibleIdx.length - 1] : -1;
      let distributedCoupon = 0;

      let taxableTotalPaise = 0;
      let cgstTotalPaise = 0;
      let sgstTotalPaise = 0;
      let vatTotalPaise = 0;
      let taxPaise = 0;
      let totalPaise = 0;

      evaluatedLines.forEach((line, idx) => {
        let couponShare = 0;
        if (couponDiscountTotalPaise > 0 && line.couponEligibleBasePaise > 0) {
          couponShare =
            idx === lastEligibleIdx
              ? Math.max(0, couponDiscountTotalPaise - distributedCoupon)
              : Math.round(
                  (couponDiscountTotalPaise * line.couponEligibleBasePaise) /
                    eligibleBaseSum,
                );
          couponShare = Math.min(line.couponEligibleBasePaise, couponShare);
          distributedCoupon += couponShare;
        }
        const taxablePaise = Math.max(0, line.netBeforeCouponPaise - couponShare);
        const cgstPaise = Math.round(
          (taxablePaise * (line.dish.cgstRate ?? 0)) / 100
        );
        const sgstPaise = Math.round(
          (taxablePaise * (line.dish.sgstRate ?? 0)) / 100
        );
        const vatPaise = Math.round(
          (taxablePaise * (line.dish.vatRate ?? 0)) / 100
        );

        taxableTotalPaise += taxablePaise;
        cgstTotalPaise += cgstPaise;
        sgstTotalPaise += sgstPaise;
        vatTotalPaise += vatPaise;
        taxPaise += cgstPaise + sgstPaise + vatPaise;
        totalPaise += taxablePaise + cgstPaise + sgstPaise + vatPaise;
      });

      return {
        items,
        subtotal: subtotalPaise / 100,
        taxable: taxableTotalPaise / 100,
        cgst: cgstTotalPaise / 100,
        sgst: sgstTotalPaise / 100,
        vat: vatTotalPaise / 100,
        tax: taxPaise / 100,
        total: totalPaise / 100,
      };
    }

    // SUBTOTAL (legacy/mock dishes without per-item tax rates)

    const subtotal = items.reduce(
      (sum, item) => {
        const addonTotalDelta = (item.selectedAddons ?? []).reduce(
          (acc, addon) => acc + addon.priceDelta * (addon.count ?? item.quantity),
          0,
        );
        return sum + item.dish.price * item.quantity + addonTotalDelta;
      },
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

    const fallbackCgst = +(tax / 2).toFixed(2);
    return {
      items,
      subtotal,
      taxable: subtotal,
      cgst: fallbackCgst,
      sgst: +(tax - fallbackCgst).toFixed(2),
      vat: 0,
      tax,
      total,
    };
  }, [cart, dishes, notesByDishId, selectedAddonCountsByDishId, selectedAddonIdsByDishId, comboSelectionsByDishId, appliedCouponCode, availableCoupons]);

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
      reference?: string,
      orderContext?: BillingOrderContext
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

      const basePayload: OrderPayload = {
        items: totals.items.flatMap(({ dish, quantity, notes }) => {
          const id = String(dish.id);
          const explicitCounts = selectedAddonCountsByDishId[id];
          const comboSelections = comboSelectionsByDishId[id];
          const expectedUnitPricePaise = dish.promo?.effectiveUnitPricePaise;
          if (explicitCounts && Object.keys(explicitCounts).length > 0) {
            return expandOrderItemsWithAddonCounts(id, quantity, explicitCounts, notes).map(
              (line) => ({
                ...line,
                ...(comboSelections && Object.keys(comboSelections).length > 0
                  ? { comboSelections }
                  : {}),
                ...(expectedUnitPricePaise !== undefined ? { expectedUnitPricePaise } : {}),
              }),
            );
          }
          const addonIds = selectedAddonIdsByDishId[id];
          const cleanNote = notes?.trim();
          return [
            {
              menuItemId: id,
              quantity,
              ...(addonIds && addonIds.length > 0 ? { addonIds } : {}),
              ...(comboSelections && Object.keys(comboSelections).length > 0
                ? { comboSelections }
                : {}),
              ...(expectedUnitPricePaise !== undefined ? { expectedUnitPricePaise } : {}),
              ...(cleanNote ? { notes: cleanNote } : {}),
            },
          ];
        }),
        ...(appliedCouponCode.trim() ? { couponCode: appliedCouponCode.trim().toUpperCase() } : {}),

        payments: [
          {
            method: apiMethod,
            amount: payablePaise / 100,
            ...(paymentReference ? { reference: paymentReference } : {}),
          },
        ],
      };

      const payload: OrderPayload = orderContext
        ? ({
            ...basePayload,
            ...(orderContext.orderType
              ? { orderType: orderContext.orderType }
              : {}),
            ...(orderContext.tableCode
              ? { tableCode: orderContext.tableCode }
              : {}),
            ...(orderContext.chairCode
              ? { chairCode: orderContext.chairCode }
              : {}),
          } as OrderPayload)
        : basePayload;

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
          setConfirmedOrderNumber(null);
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

        if (result.demo === false) {
          setConfirmedOrderNumber(result.orderNumber);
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
          pendingReceipt.current = {
            token,
            orderId: result.orderId,
            orderNumber: result.orderNumber,
            receivedPaise,
            payablePaise,
            tenantId,
            paymentMethod: selectedMethod,
            ...(orderContext?.orderType ? { orderType: orderContext.orderType } : {}),
            ...(orderContext?.chairCode ? { chairCode: orderContext.chairCode } : {}),
            ...(paymentReference ? { transactionId: paymentReference } : {}),
          };
          const confirmedReceipt = await loadConfirmedReceipt();
          if (confirmedReceipt) {
            // The print hook retains the Day 7 live-receipt safety gate.
            void printConfirmedReceipt(confirmedReceipt, undefined, selectedMethod);
          }
          return true;
        }

        pendingReceipt.current = null;
        setConfirmedOrderNumber(result.orderNumber);
        setReceiptError(null);
        const now = new Date();

        // ====================================
        // GENERATE CONFIRMED RECEIPT
        // ====================================

        const newReceipt: ReceiptData = {
          orderId:
            `#${result.orderNumber}`,
          orderNumber: result.orderNumber,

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
          ...(orderContext?.orderType ? { orderType: orderContext.orderType } : {}),
          ...(orderContext?.chairCode ? { chairCode: orderContext.chairCode } : {}),
          ...(paymentReference ? { transactionId: paymentReference } : {}),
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
      selectedAddonCountsByDishId,
      selectedAddonIdsByDishId,
      comboSelectionsByDishId,
      appliedCouponCode,
      tenantId,
      storeId,
      token,
    ]
  );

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
    categories,

    isCatalogLoading,
    refreshCatalog,

    cart,
    addToCart,
    updateQuantity,
    clearCart,
    selectedAddonIdsByDishId,
    selectedAddonCountsByDishId,
    setDishAddons,
    comboSelectionsByDishId,
    setDishComboSelections,
    appliedCouponCode,
    setAppliedCouponCode,
    notesByDishId,
    setDishNote,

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
    confirmedOrderNumber,
    lastCompletedReceipt,
    receiptError,
    loadConfirmedReceipt,
    isReceiptOpen,
    setIsReceiptOpen,
  };
};
