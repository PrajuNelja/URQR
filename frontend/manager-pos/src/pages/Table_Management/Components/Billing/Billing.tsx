import {
  useEffect,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { CheckoutRequest } from "@urqr/types";


import { CreditCard, Send, Trash2 } from "lucide-react";
import { PosIcon } from "../../../../components/Icons/PosIcon";
import { Button } from "../../../../components/Buttons/Button";
import { OrderTotals } from "../../../../components/Cart/OrderTotals";
import { useNotification } from "../../../../components/Notification/useNotification";
import { VirtualKeyboard } from "../../../../components/Keyboard/VirtualKeyboard";
import { AddonSelectionModal } from "../../../../components/MenuManagement/AddonSelectionModal";
import { inferDietaryTags } from "../MenuManagement/menuFilterOptions";

import type { Dish, ReceiptData } from "../../Types/billing.types";
import { TAX_RATE } from "../../Config/billing.config";
import { POS_MENU_CATEGORIES_KEY } from "../../Hooks/useCatalogSync";
import { usePosHotkeys } from "../../Hooks/usePosHotkeys";
import { useBilling } from "../../Hooks/useBilling";
import { useNetworkStatus } from "../../Hooks/useNetworkStatus";
import { useReceiptReprint } from "../../Hooks/useReceiptReprint";
import { MAX_HELD_CARTS } from "../../../../lib/cartStore";
import { formatINR } from "../../../../lib/money";
import { LIVE_CHAIRS_KEY, getLiveChairs } from "../../../../lib/chairsApi";
import { useCentrifugo } from "../../Hooks/useCentrifugo";
import { WAITER_LIVE_TABLES_KEY } from "../../../Waiter/waiterApi";
import { expandOrderItemsWithAddonCounts } from "../../../Waiter/Services/WaiterTabletApiHelpers";
import { useAuthStore } from "../../../../lib/authStore";
import { useMenuCategorySyncStore } from "../../../../lib/menuCategorySyncStore";
import { fetchCategories } from "./catalogApi";
import { submitOrder } from "./orderApi";

import { usePosPageHeader } from "../../../../components/Layout/PosLayoutContext";
import { BillingCatalog } from "./BillingCatalog";
import { BillingCart } from "./BillingCart";
import { OrderSummarySkeleton } from "./BillingSkeleton";
import { BillingReceiptModal } from "./BillingReceiptModal";
import { PosCheckoutModal } from "./PosCheckoutModal";
import { useHotelProfile } from "../../../../lib/useHotelProfile";

type PosOrderType = "DINE_IN" | "TAKEAWAY";
  

export default function Billing() {
  // ==========================================
  // BILLING HOOK
  // ==========================================

  const {
    activeTab,
    setActiveTab,

    searchQuery,
    setSearchQuery,

    filteredDishes,
    categories,
    isCatalogLoading,
    refreshCatalog,

    cart,
    addToCart,
    updateQuantity,
    clearCart,
    selectedAddonIdsByDishId,
    selectedAddonCountsByDishId = {},
    setDishAddons,
    comboSelectionsByDishId = {},
    setDishComboSelections,
    appliedCouponCode = "",
    setAppliedCouponCode,
    notesByDishId,
    setDishNote,

    heldCarts,
    holdCurrentCart,
    recallCart,

    totals,

    handleCompletePayment,
    isCheckoutSubmitting,

    receipt,
    confirmedOrderNumber,
    lastCompletedReceipt,
    receiptError,
    loadConfirmedReceipt,
    isReceiptOpen,
    setIsReceiptOpen,
  } = useBilling();

  const notification = useNotification();
  const isOnline = useNetworkStatus();
  const tenantId = useAuthStore((state) => state.tenantId);
  const token = useAuthStore((state) => state.accessToken);
  const setLiveCategories = useMenuCategorySyncStore((s) => s.setLiveCategories);
  const { isPrinting: isReprinting, reprintReceipt } = useReceiptReprint();
  const { hotelName, hotelUpiId } = useHotelProfile();

  const [orderType, setOrderType] = useState<PosOrderType>("DINE_IN");
  const [selectedChairCode, setSelectedChairCode] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    const params = new URLSearchParams(window.location.search);
    return (
      params.get("chairCode")?.trim() ??
      params.get("tableCode")?.trim() ??
      ""
    );
  });

  const [addonModalDish, setAddonModalDish] = useState<Dish | null>(null);

  const queryClient = useQueryClient();

  useCentrifugo({
    enabled: Boolean(token && tenantId && isOnline),
    onOrder: () => {
      void queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY });
    },
    onOrderPaid: () => {
      void queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY });
    },
    onOrderStatusChanged: () => {
      void queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY });
    },
  });

  const chairsQuery = useQuery({
    queryKey: [...LIVE_CHAIRS_KEY, tenantId],
    enabled: Boolean(token && tenantId && isOnline),
    retry: false,
    staleTime: 30_000,
    queryFn: ({ signal }) => getLiveChairs(signal),
  });

  const activeChairs = (chairsQuery.data ?? []).filter(
    (chair) => chair.active !== false,
  );

  const billingCategoriesQuery = useQuery({
    queryKey: [...POS_MENU_CATEGORIES_KEY, tenantId],
    enabled: Boolean(token && tenantId && isOnline),
    queryFn: () => fetchCategories(true, token ?? undefined),
  });

  useEffect(() => {
    if (token && tenantId && billingCategoriesQuery.data) {
      setLiveCategories(
        tenantId,
        billingCategoriesQuery.data.map((c) => ({
          id: c.id,
          name: c.name,
          active: c.active,
        })),
      );
    }
  }, [billingCategoriesQuery.data, setLiveCategories, tenantId, token]);

  useEffect(() => {
    if (
      activeTab !== "all" &&
      !categories.some((category) => category.key === activeTab)
    ) {
      setActiveTab("all");
    }
  }, [activeTab, categories, setActiveTab]);

  // ==========================================
  // MODAL STATES
  // ==========================================

  const [showSkeleton] =
    useState(false);

  const [isDark] = useState(() => {
    if (typeof document !== "undefined") {
      return document.documentElement.classList.contains("dark");
    }
    return false;
  });

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    if (isDark) {
      root.classList.add("dark");
      root.classList.remove("light");
    } else {
      root.classList.add("light");
      root.classList.remove("dark");
    }
  }, [isDark]);

  const [previewOpen, setPreviewOpen] =
    useState(false);

  const [reprintRequested, setReprintRequested] =
    useState(false);

  const [checkoutOpen, setCheckoutOpen] =
    useState(false);
  const [checkoutConfirmed, setCheckoutConfirmed] =
    useState(false);
  const [checkoutBaselineReceipt, setCheckoutBaselineReceipt] =
    useState<ReceiptData | null>(null);

  const [keyboardOpen, setKeyboardOpen] =
    useState(false);

  const [activeCartDishId, setActiveCartDishId] =
    useState<string | number | null>(null);

  const summaryFooterRef =
    useRef<HTMLDivElement>(null);

  const quantityBufferRef = useRef<{
    dishId: string | number;
    value: string;
    timer: number | null;
  }>({ dishId: "", value: "", timer: null });

  const resetQuantityBuffer = useCallback(() => {
    if (quantityBufferRef.current.timer !== null) {
      window.clearTimeout(quantityBufferRef.current.timer);
    }
    quantityBufferRef.current = { dishId: "", value: "", timer: null };
  }, []);

  useEffect(() => resetQuantityBuffer, [resetQuantityBuffer]);

  const [previewTime, setPreviewTime] =
    useState(() => new Date());

  const searchRef =
    useRef<HTMLInputElement>(null);

  const resolvedBackendOrderNumber =
    receipt && receipt !== checkoutBaselineReceipt
      ? receipt.orderNumber || receipt.orderId || undefined
      : checkoutConfirmed
        ? receipt?.orderNumber || receipt?.orderId || confirmedOrderNumber || undefined
        : undefined;

  // ==========================================
  // ORDER TOTALS
  // ==========================================

  const subtotalPaise = Math.round(
    totals.subtotal * 100
  );

  const grandTotalPaise = Math.round(
    totals.total * 100
  );

  const taxablePaise = Math.round(
    (totals.taxable ?? totals.subtotal) * 100
  );
  const cgstPaise = Math.round(
    (totals.cgst ?? totals.tax / 2) * 100
  );
  const sgstPaise = Math.round(
    (totals.sgst ?? totals.tax - totals.tax / 2) * 100
  );
  const vatPaise = Math.round(
    (totals.vat ?? 0) * 100
  );

  const formatRateLabel = (componentPaise: number, fallbackPct: number) => {
    const pct =
      taxablePaise > 0
        ? (componentPaise / taxablePaise) * 100
        : fallbackPct;
    const rounded = Number(pct.toFixed(2));
    return `${rounded}%`;
  };

  const taxLines =
    vatPaise > 0 && cgstPaise === 0 && sgstPaise === 0
      ? [
          {
            label: `VAT (${formatRateLabel(vatPaise, 0)})`,
            amountPaise: vatPaise,
          },
        ]
      : [
          {
            label: `CGST (${formatRateLabel(cgstPaise, TAX_RATE / 2)})`,
            amountPaise: cgstPaise,
          },
          {
            label: `SGST (${formatRateLabel(sgstPaise, TAX_RATE / 2)})`,
            amountPaise: sgstPaise,
          },
          ...(vatPaise > 0
            ? [
                {
                  label: `VAT (${formatRateLabel(vatPaise, 0)})`,
                  amountPaise: vatPaise,
                },
              ]
            : []),
        ];

  const hasItems =
    totals.items.length > 0;

  // Prevent other billing actions during checkout submission/modal.
  // Keep catalog & cart interactive offline so Cash orders can buffer in IndexedDB.
  const billingLocked =
    checkoutOpen || isCheckoutSubmitting;
  const showBillingSkeletons =
    showSkeleton || isCatalogLoading;

  // ==========================================
  // VIRTUAL KEYBOARD
  // ==========================================

  const toggleKeyboard = useCallback(() => {
    if (billingLocked) return;

    setKeyboardOpen(
      (previous) => !previous
    );
  }, [billingLocked]);

  const clearProductSearch = useCallback(() => {
    setSearchQuery("");
    setActiveTab("all");
  }, [setSearchQuery, setActiveTab]);

  const reprintOpen = reprintRequested && Boolean(lastCompletedReceipt);

  // Day 10: reprint the last confirmed receipt (opens preview modal + sends bridge reprint with openCashDrawer: false) without changing the active cart.
  const handleReprintLastReceipt = useCallback(() => {
    if (billingLocked || previewOpen || isReceiptOpen || isReprinting || reprintOpen) return;
    if (!lastCompletedReceipt) {
      notification.info("No completed receipt available in this session.");
      return;
    }
    setReprintRequested(true);
    if (lastCompletedReceipt.backendReceipt) {
      void reprintReceipt(lastCompletedReceipt);
    }
  }, [billingLocked, previewOpen, isReceiptOpen, isReprinting, reprintOpen, lastCompletedReceipt, notification, reprintReceipt, setReprintRequested]);

  const pageHeader = useMemo(() => ({
    searchText: searchQuery,
    onSearchChange: setSearchQuery,
    searchInputRef: searchRef,
    isKeyboardOpen: keyboardOpen,
    onToggleKeyboard: toggleKeyboard,
    onClearSearch: clearProductSearch,
    navigationLocked: billingLocked,
    onReprintLastReceipt: handleReprintLastReceipt,
    canReprintLastReceipt: Boolean(lastCompletedReceipt) && !billingLocked,
  }), [
    searchQuery,
    setSearchQuery,
    keyboardOpen,
    toggleKeyboard,
    clearProductSearch,
    billingLocked,
    handleReprintLastReceipt,
    lastCompletedReceipt,
  ]);

  usePosPageHeader(pageHeader);

  const closeKeyboard = () => {
    setKeyboardOpen(false);
  };

  const handleKeyPress = (
    key: string
  ) => {
    setSearchQuery(
      (previous) => previous + key
    );
  };

  const handleBackspace = () => {
    setSearchQuery(
      (previous) =>
        previous.slice(0, -1)
    );
  };

  // ==========================================
  // OPEN RECEIPT PREVIEW
  // ==========================================

  const openPreview = () => {
    if (!hasItems || billingLocked) {
      return;
    }

    setPreviewTime(new Date());
    setPreviewOpen(true);
  };

  // ==========================================
  // OPEN PAYMENT MODAL
  // ==========================================

  const [dineInSubmitting, setDineInSubmitting] = useState(false);

  const openPaymentModal = async () => {
    if (
      !hasItems ||
      billingLocked ||
      dineInSubmitting
    ) {
      return;
    }

    if (orderType === "DINE_IN") {
      if (!selectedChairCode) {
        notification.warning(
          "Select a free chair for Dine-In, or switch to Takeaway.",
        );
        return;
      }
      setDineInSubmitting(true);
      try {
        const keySuffix =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const result = await submitOrder(
          {
            orderType: "DINE_IN",
            chairCode: selectedChairCode,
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
            ...(appliedCouponCode.trim()
              ? { couponCode: appliedCouponCode.trim().toUpperCase() }
              : {}),
            payments: [],
          },
          {
            "Idempotency-Key": `dinein-${keySuffix}`,
          },
        );
        clearCart();
        const placedChair = selectedChairCode;
        setSelectedChairCode("");
        void queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY });
        void queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY });
        notification.success(
          `Order #${result.orderNumber} sent to Kitchen for ${placedChair}. Payment enables after served.`,
        );
      } catch (err) {
        const errMsg =
          err instanceof Error
            ? err.message
            : "Failed to send Dine-In order to kitchen.";
        if (errMsg.includes("Offer price updated") || errMsg.includes("PRICE_CHANGED")) {
          void refreshCatalog();
        }
        notification.error(errMsg);
      } finally {
        setDineInSubmitting(false);
      }
      return;
    }

    setKeyboardOpen(false);
    setPreviewOpen(false);
    setCheckoutBaselineReceipt(receipt);
    setCheckoutConfirmed(false);

    setCheckoutOpen(true);
  };

  const handleConfirmBillingPayment = async (checkout: CheckoutRequest) => {
    const orderContext =
      orderType === "DINE_IN"
        ? {
            orderType: "DINE_IN" as const,
            ...(selectedChairCode ? { chairCode: selectedChairCode } : {}),
          }
        : { orderType: "TAKEAWAY" as const };

    const completed = await handleCompletePayment(
      checkout,
      undefined,
      undefined,
      orderContext,
    );

    if (completed === true) {
      setCheckoutConfirmed(true);
      setSelectedChairCode("");
      void queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY });
      void queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY });
    } else if (completed === "buffered") {
      setSelectedChairCode("");
    }

    return completed;
  };

  // ==========================================
  // CLOSE CHECKOUT MODAL
  // ==========================================

  const closePaymentModal = () => {
    if (isCheckoutSubmitting) {
      return;
    }

    setCheckoutOpen(false);
  };

  // ==========================================
  // TASK 5 - VIEW CONFIRMED RECEIPT
  // ==========================================

  const handleViewReceipt = async () => {
    if (isCheckoutSubmitting) return;
    const confirmedReceipt = receipt ?? await loadConfirmedReceipt();
    if (!confirmedReceipt) {
      notification.info(receiptError ?? "Payment confirmed. Receipt unavailable. Select View Receipt again to retry.");
      return;
    }
    setCheckoutOpen(false);
    setIsReceiptOpen(true);
  };

  // DAY 7: Connect existing POS keyboard actions.
  // Leave modal keyboard handling to the modal itself.
  const handleHoldCartShortcut = () => {
    if (billingLocked) return;
    resetQuantityBuffer();
    if (heldCarts.length >= MAX_HELD_CARTS) {
      notification.info(
        "Only one order can be held at a time. Recall or clear the parked order first.",
      );
      return;
    }
    if (!hasItems) {
      notification.info("Add items to the cart before holding an order.");
      return;
    }
    holdCurrentCart();
    setActiveCartDishId(null);
    notification.info("Order parked on hold.");
  };

  const handlePreviewShortcut = () => {
    if (billingLocked) return;
    resetQuantityBuffer();
    if (!hasItems) {
      notification.info("Add items to the cart to preview the bill.");
      return;
    }
    openPreview();
  };

  const handleRecallCartShortcut = (targetId?: string) => {
    if (billingLocked) return;
    resetQuantityBuffer();
    const targetHeld = targetId
      ? heldCarts.find((item) => item.id === targetId)
      : heldCarts[0];
    if (!targetHeld) {
      notification.info("No parked orders available to recall.");
      return;
    }
    recallCart(targetHeld.id);
    const restoredLast = targetHeld.items[targetHeld.items.length - 1];
    setActiveCartDishId(restoredLast ? restoredLast.productId : null);
    notification.success("Parked order recalled.");
  };

  const handleClearCartAction = () => {
    if (billingLocked || !hasItems) return;
    resetQuantityBuffer();
    clearCart();
    setActiveCartDishId(null);
    notification.info("Cart cleared.");
  };

  const handleClearOrDismissShortcut = () => {
    if (billingLocked) return;
    resetQuantityBuffer();
    const activeEl = document.activeElement;
    if (activeEl === searchRef.current) {
      if (searchQuery) {
        setSearchQuery("");
      }
      searchRef.current?.blur();
      return;
    }
    if (
      activeEl instanceof HTMLInputElement ||
      activeEl instanceof HTMLTextAreaElement ||
      activeEl instanceof HTMLSelectElement
    ) {
      activeEl.blur();
      return;
    }
    if (keyboardOpen) {
      setKeyboardOpen(false);
      return;
    }
    handleClearCartAction();
  };

  const resolvedActiveItem = useMemo(() => {
    if (totals.items.length === 0) return null;
    if (activeCartDishId !== null) {
      const match = totals.items.find(
        (item) => String(item.dish.id) === String(activeCartDishId)
      );
      if (match) return match;
    }
    return totals.items[totals.items.length - 1];
  }, [totals.items, activeCartDishId]);

  const handleIncrementActiveItem = () => {
    if (billingLocked || !resolvedActiveItem) return;
    resetQuantityBuffer();
    const maxQuantity = Math.min(15, resolvedActiveItem.dish.stock ?? 15);
    if (resolvedActiveItem.quantity >= maxQuantity) {
      notification.info(`Maximum quantity (${maxQuantity}) reached for ${resolvedActiveItem.dish.name}.`);
      return;
    }
    setActiveCartDishId(resolvedActiveItem.dish.id);
    updateQuantity(resolvedActiveItem.dish.id, 1);
  };

  const handleDecrementActiveItem = () => {
    if (billingLocked || !resolvedActiveItem) return;
    resetQuantityBuffer();
    if (resolvedActiveItem.quantity <= 1) return;
    setActiveCartDishId(resolvedActiveItem.dish.id);
    updateQuantity(resolvedActiveItem.dish.id, -1);
  };

  const handleFocusQuantityInput = () => {
    if (billingLocked || !resolvedActiveItem) return;
    resetQuantityBuffer();
    setActiveCartDishId(resolvedActiveItem.dish.id);
    const activeInput = document.querySelector<HTMLInputElement>(
      '.urqr-billing-summary [data-active-cart-item="true"] input[aria-label="Item quantity"], .urqr-billing-summary input[aria-label="Item quantity"]'
    );
    if (activeInput) {
      activeInput.dataset.replaceNextDigit = "true";
      activeInput.focus();
      activeInput.select();
      window.requestAnimationFrame(() => {
        if (document.activeElement === activeInput) {
          activeInput.select();
        }
      });
      activeInput.addEventListener(
        "blur",
        () => {
          delete activeInput.dataset.replaceNextDigit;
        },
        { once: true }
      );
    }
  };

  const handleDirectQuantityDigit = (digit: string) => {
    if (billingLocked || !resolvedActiveItem) return;
    const dishId = resolvedActiveItem.dish.id;
    const currentBuffer =
      String(quantityBufferRef.current.dishId) === String(dishId) &&
      quantityBufferRef.current.timer !== null
        ? quantityBufferRef.current.value
        : "";
    if (currentBuffer === "" && digit === "0") {
      return;
    }

    const nextBuffer = `${currentBuffer}${digit}`.slice(-3);
    const parsed = parseInt(nextBuffer, 10);
    if (Number.isNaN(parsed) || parsed < 1) return;

    const maxQuantity = Math.min(15, resolvedActiveItem.dish.stock ?? 15);
    const clampedQuantity = Math.min(parsed, maxQuantity);

    if (quantityBufferRef.current.timer !== null) {
      window.clearTimeout(quantityBufferRef.current.timer);
    }

    const delta = clampedQuantity - resolvedActiveItem.quantity;
    setActiveCartDishId(dishId);
    if (delta !== 0) {
      updateQuantity(dishId, delta);
    }

    if (parsed > maxQuantity) {
      notification.info(`Maximum quantity (${maxQuantity}) reached for ${resolvedActiveItem.dish.name}.`);
      quantityBufferRef.current = { dishId: "", value: "", timer: null };
      return;
    }

    const timer = window.setTimeout(() => {
      quantityBufferRef.current = { dishId: "", value: "", timer: null };
    }, 900);
    quantityBufferRef.current = { dishId, value: nextBuffer, timer };
  };

  const handleRemoveActiveItem = () => {
    if (billingLocked || !resolvedActiveItem) return;
    resetQuantityBuffer();
    updateQuantity(resolvedActiveItem.dish.id, -resolvedActiveItem.quantity);
    notification.info(`Removed ${resolvedActiveItem.dish.name} from cart.`);
  };

  const handleCycleActiveCartItem = (direction: -1 | 1) => {
    if (billingLocked || totals.items.length === 0) return;
    resetQuantityBuffer();
    const currentIndex = resolvedActiveItem
      ? totals.items.findIndex(
          (item) => String(item.dish.id) === String(resolvedActiveItem.dish.id)
        )
      : 0;
    const nextIndex =
      (currentIndex + direction + totals.items.length) % totals.items.length;
    setActiveCartDishId(totals.items[nextIndex].dish.id);
  };

  const handleToggleTaxBreakdown = () => {
    const details = summaryFooterRef.current?.querySelector("details");
    if (details) {
      details.open = !details.open;
    }
  };

  usePosHotkeys({
    onHelp: () => notification.info(
      "F2 Search | F3/Shift+F3 Category | F4 Pay | F5 Refresh | F6 Hold | F7 Preview | F8 Recall | F9 Reprint | F11 Fullscreen | 0-9 / Q / +/- Qty | Del Remove | Alt+K Keyboard | Alt+T Tax | Alt+B/D/M/S Sidebar | Esc Clear"
    ),
    onSearchFocus: () => {
      searchRef.current?.focus();
      searchRef.current?.select();
    },
    onNextCategory: () => {
      if (categories.length === 0) return;
      const index = categories.findIndex((category) => category.key === activeTab);
      const next = categories[(index + 1) % categories.length];
      if (next) setActiveTab(next.key);
    },
    onPrevCategory: () => {
      if (categories.length === 0) return;
      const index = categories.findIndex((category) => category.key === activeTab);
      const prevIndex = index <= 0 ? categories.length - 1 : index - 1;
      const prev = categories[prevIndex];
      if (prev) setActiveTab(prev.key);
    },
    onQuickCashPay: openPaymentModal,
    onRefreshCatalog: () => { void refreshCatalog(); },
    onHoldCart: handleHoldCartShortcut,
    onPreviewOrder: handlePreviewShortcut,
    onRecallCart: () => handleRecallCartShortcut(),
    onToggleKeyboard: toggleKeyboard,
    onToggleTaxBreakdown: handleToggleTaxBreakdown,
    onIncrementQuantity: handleIncrementActiveItem,
    onDecrementQuantity: handleDecrementActiveItem,
    onFocusQuantityInput: handleFocusQuantityInput,
    onDirectQuantityDigit: handleDirectQuantityDigit,
    onRemoveActiveItem: handleRemoveActiveItem,
    onSelectPrevCartItem: () => handleCycleActiveCartItem(-1),
    onSelectNextCartItem: () => handleCycleActiveCartItem(1),
    onClearCart: handleClearOrDismissShortcut,
    onEscape: handleClearOrDismissShortcut,
    onToggleFullscreen: () => {
      const operation = document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen();
      void operation.catch(() => notification.info("Fullscreen is unavailable."));
    },
    onReprintLastReceipt: handleReprintLastReceipt,
    onPrintReceipt: handleReprintLastReceipt,
  }, !billingLocked && !showBillingSkeletons && !previewOpen && !isReceiptOpen && !isReprinting && !reprintOpen);

  // ==========================================
  // BILLING PAGE UI
  // ==========================================

  return (
    <>
      <div
        className="urqr-billing-workspace"
      >

        {/* =================================
            LEFT SECTION - PRODUCT CATALOG
            ================================= */}

        <div
          className="
            flex h-full min-h-0
            min-w-0 flex-col
            overflow-hidden
            max-[900px]:h-auto
            max-[900px]:overflow-visible
          "
        >
          <div
            className="
              min-h-0 min-w-0
              flex-1 overflow-y-auto
              pb-4
              max-[900px]:min-h-[420px]
            "
          >
            <BillingCatalog
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}

              activeTab={activeTab}

              setActiveTab={setActiveTab}

              categories={categories}

              filteredDishes={filteredDishes}

              addToCart={(dishId) => {
                if (!billingLocked) {
                  const targetDish = filteredDishes.find(
                    (d) => String(d.id) === String(dishId),
                  );
                  if (targetDish?.promo?.orderable === false) {
                    notification.warning(
                      targetDish.promo.unavailableReason ??
                        targetDish.promo.scheduleLabel ??
                        `${targetDish.name} is currently unavailable.`,
                    );
                    return;
                  }
                  const hasAvailableAddons = (targetDish?.addons ?? []).some(
                    (a) => a.available !== false,
                  );
                  const isCombo = Boolean(targetDish?.promo?.isCombo);
                  if (targetDish && (hasAvailableAddons || isCombo)) {
                    setAddonModalDish(targetDish);
                    return;
                  }
                  setActiveCartDishId(dishId);
                  addToCart(dishId);
                }
              }}

              cart={cart}
              isLoading={showBillingSkeletons}
              hotelName={hotelName}
            />
          </div>

          {/* REUSABLE VIRTUAL KEYBOARD */}

          {keyboardOpen && (
            <div
              className="
                w-full shrink-0
                pt-2 pb-1
              "
            >
              <VirtualKeyboard
                isOpen={keyboardOpen}

                onKeyPress={handleKeyPress}

                onBackspace={handleBackspace}

                onClear={clearProductSearch}

                onEnter={closeKeyboard}
              />
            </div>
          )}
        </div>

        {/* =================================
            RIGHT SECTION - ORDER CART
            ================================= */}

        {showBillingSkeletons ? (
          <OrderSummarySkeleton itemCount={totals.items.length || 3} />
        ) : (
          <aside
            className="urqr-billing-summary"
            aria-label="Order Summary"
          >
          <BillingCart
            orderId={resolvedBackendOrderNumber ?? null}

            items={totals.items}

            activeDishId={resolvedActiveItem?.dish.id ?? null}

            onSelectDish={(dishId) => setActiveCartDishId(dishId)}

            updateQuantity={(
              dishId,
              quantity
            ) => {
              if (!billingLocked) {
                setActiveCartDishId(dishId);
                updateQuantity(
                  dishId,
                  quantity
                );
              }
            }}

            orderContextSlot={
              <div
                data-testid="billing-order-context"
                className="mx-5 mb-2 flex items-center justify-between gap-2"
              >
                <div
                  role="group"
                  aria-label="Order type"
                  className="inline-flex shrink-0 items-center rounded-full bg-[#EFECE4] p-1 dark:bg-[#2A211A]"
                >
                  <button
                    type="button"
                    data-testid="order-type-dine-in"
                    aria-pressed={orderType === "DINE_IN"}
                    disabled={billingLocked}
                    onClick={() => setOrderType("DINE_IN")}
                    className={`h-[30px] rounded-full px-3.5 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                      orderType === "DINE_IN"
                        ? "bg-primary text-on-primary shadow-sm"
                        : "text-text-secondary hover:text-text"
                    }`}
                  >
                    Dine-In
                  </button>
                  <button
                    type="button"
                    data-testid="order-type-takeaway"
                    aria-pressed={orderType === "TAKEAWAY"}
                    disabled={billingLocked}
                    onClick={() => {
                      setOrderType("TAKEAWAY");
                      setSelectedChairCode("");
                    }}
                    className={`h-[30px] rounded-full px-3.5 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                      orderType === "TAKEAWAY"
                        ? "bg-primary text-on-primary shadow-sm"
                        : "text-text-secondary hover:text-text"
                    }`}
                  >
                    Takeaway
                  </button>
                </div>

                {orderType === "DINE_IN" && (
                  <div className="min-w-0 shrink">
                    <label
                      htmlFor="billing-chair-select"
                      className="sr-only"
                    >
                      Chair (Required for Dine-In)
                    </label>
                    <select
                      id="billing-chair-select"
                      data-testid="billing-chair-select"
                      aria-label="Select Chair"
                      disabled={billingLocked || dineInSubmitting}
                      value={selectedChairCode}
                      onChange={(event) => setSelectedChairCode(event.target.value)}
                      className="h-[34px] max-w-[140px] rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-text focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <option value="">
                        {chairsQuery.isLoading
                          ? "Loading..."
                          : "Chair No"}
                      </option>
                      {activeChairs.map((chair) => {
                        const isOccupied = Boolean(
                          chair.floorState && chair.floorState !== "FREE",
                        );
                        return (
                          <option
                            key={chair.chairId}
                            value={chair.chairCode}
                            disabled={isOccupied}
                          >
                            {isOccupied
                              ? `${chair.chairCode} · ${chair.floorState} (Occupied)`
                              : chair.chairCode}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}
              </div>
            }
          />

          <div ref={summaryFooterRef} className="urqr-billing-summary-footer">

            {/* BACKGROUND ORDER TOTALS (PRESERVED FOR ACCESSIBILITY & ALT+T TAX BREAKDOWN) */}

            <div className="sr-only">
              <OrderTotals
                subtotalPaise={subtotalPaise}

                grandTotalPaise={grandTotalPaise}

                taxLines={taxLines}

                collapsibleTaxes
              />
            </div>

            {/* GRAND TOTAL */}

            {totals.subtotal > (totals.taxable ?? totals.subtotal) && (
              <div className="flex items-center justify-between gap-3 text-[12px] font-semibold text-[#2A7B46]">
                <span>Offer Savings</span>
                <span className="font-mono tabular-nums">
                  −{formatINR(Math.round((totals.subtotal - (totals.taxable ?? totals.subtotal)) * 100))}
                </span>
              </div>
            )}

            {hasItems && (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  maxLength={24}
                  value={appliedCouponCode}
                  onChange={(e) => setAppliedCouponCode(e.target.value.toUpperCase())}
                  placeholder="Promo coupon code"
                  aria-label="Promo coupon code"
                  className="h-[30px] flex-1 rounded-lg border border-border bg-surface px-2.5 text-[11.5px] font-mono uppercase text-text placeholder:normal-case placeholder:text-text-secondary"
                />
                {appliedCouponCode && (
                  <button
                    type="button"
                    onClick={() => setAppliedCouponCode("")}
                    className="h-[30px] px-2.5 rounded-lg border border-border text-[11px] font-semibold text-text-secondary hover:text-text cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 py-0.5">
              <span className="text-[14px] font-medium text-[#5E5042] dark:text-[#C8B9A6]">
                Grand Total
              </span>
              <strong className="font-mono text-[22px] font-bold tracking-tight tabular-nums text-[#2A1F16] dark:text-[#F5EEE0]">
                {formatINR(grandTotalPaise)}
              </strong>
            </div>

            {/* =================================
                HOLD AND CLEAR BUTTONS
                ================================= */}

            <div className="grid grid-cols-2 gap-2.5">

              {/* HOLD CART */}

              <Button
                aria-keyshortcuts="F6"
                leftIcon={<PosIcon name="cart" size={17} aria-hidden="true" />}
                variant="outline"

                className="
                  h-10 text-xs font-semibold rounded-xl
                  text-[#3B2A1E] dark:text-[#F5EEE0]
                  bg-[#FAF8F4] dark:bg-[#2A2018]
                  hover:bg-[#F2ECE2] dark:hover:bg-[#382B20]
                  border-[#D8CFC2] dark:border-[#4A3B2E]
                  transition-colors
                "

                disabled={
                  !hasItems ||
                  billingLocked ||
                  heldCarts.length >= MAX_HELD_CARTS
                }
                title={
                  heldCarts.length >= MAX_HELD_CARTS
                    ? "Only one order can be held at a time"
                    : "Hold current order (F6)"
                }

                onClick={handleHoldCartShortcut}
              >
                {heldCarts.length >= MAX_HELD_CARTS
                  ? "Hold (1/1)"
                  : "Hold Cart"}
              </Button>

              {/* CLEAR CART */}

              <Button
                aria-keyshortcuts="Escape"
                leftIcon={<Trash2 size={15} aria-hidden="true" />}
                variant="outline"

                className="
                  h-10 text-xs font-semibold rounded-xl
                  text-[#B9382C] dark:text-[#E55353]
                  bg-[#FDF4F3] dark:bg-[#361A1A]
                  hover:bg-[#FAE7E5] dark:hover:bg-[#4A2020]
                  border-[#EBC8C5] dark:border-[#5C2626]
                  transition-colors
                "
                title="Clear cart (Esc)"

                disabled={
                  !hasItems ||
                  billingLocked
                }

                onClick={handleClearCartAction}
              >
                Clear
              </Button>
            </div>

            {/* =================================
                PARKED ORDERS
                ================================= */}

            {heldCarts.length > 0 && (
              <div
                className="
                  rounded-xl border
                  border-amber-200 dark:border-[#5C3D26]
                  bg-amber-50/60 dark:bg-[#2A1E14]
                  p-3 text-xs space-y-2
                "
              >
                <span
                  className="
                    block font-semibold
                    text-amber-900 dark:text-[#E08A2E]
                  "
                >
                  Parked Order:
                </span>

                <div
                  className="
                    flex flex-col
                    gap-2 max-h-28
                    overflow-y-auto
                  "
                >
                  {heldCarts.map((held, index) => (
                    <div
                      key={held.id}

                      className="
                        flex items-center
                        justify-between gap-2
                        rounded-lg bg-white dark:bg-[#1F1813]
                        border border-amber-100 dark:border-[#43352A]
                        px-3 py-2
                        shadow-2xs
                      "
                    >
                      <span
                        className="
                          text-[#7A6A5A] dark:text-[#BFAEA0] font-medium
                        "
                      >
                        {held.heldAt} •{" "}
                        {held.items.length} items
                      </span>

                      <button
                        type="button"
                        aria-keyshortcuts={index === 0 ? "F8" : undefined}

                        disabled={billingLocked}

                        onClick={() => handleRecallCartShortcut(held.id)}

                        className="
                          inline-flex items-center gap-1.5 font-semibold
                          text-[#8B5E3C] dark:text-[#B07C54]
                          hover:underline
                          disabled:cursor-not-allowed
                          disabled:opacity-50
                          cursor-pointer
                        "
                      >
                        <span>Recall</span>
                        {index === 0 && (
                          <kbd className="rounded border border-amber-300/70 bg-amber-50 px-1 py-0.5 font-sans text-[10px] font-semibold text-amber-900 dark:border-[#5C3D26] dark:bg-[#2E241C] dark:text-[#E08A2E]">
                            F8
                          </kbd>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* =================================
                PREVIEW BUTTON (HIDDEN VISUALLY — F7 HOTKEY PRESERVED)
                ================================= */}

            <Button
              variant="outline"
              aria-keyshortcuts="F7"
              className="sr-only !w-px !h-px !min-w-0 !min-h-0 !p-0 !m-0 !border-0"

              disabled={
                !hasItems ||
                billingLocked
              }

              onClick={openPreview}
            >
              Preview
            </Button>

            {/* =================================
                Proceed to Pay
                ================================= */}

            <Button
              id="billing-select-payment"
              aria-keyshortcuts="F4"

              variant="primary"

              fullWidth

              leftIcon={
                orderType === "DINE_IN" ? (
                  <Send size={15} aria-hidden="true" />
                ) : (
                  <CreditCard size={16} aria-hidden="true" />
                )
              }

              className="urqr-billing-pay-button"

              disabled={
                !hasItems ||
                billingLocked ||
                dineInSubmitting
              }

              isLoading={isCheckoutSubmitting || dineInSubmitting}

              onClick={() => void openPaymentModal()}
            >
              {orderType === "DINE_IN"
                ? dineInSubmitting
                  ? "SENDING TO KITCHEN..."
                  : "Send to Kitchen"
                : isCheckoutSubmitting
                  ? "PROCESSING PAYMENT..."
                  : "Proceed to Pay"}
            </Button>

          </div>
        </aside>
        )}
      </div>

      {/* =====================================
          RECEIPT PREVIEW MODAL
          ===================================== */}

      <BillingReceiptModal
        isOpen={
          previewOpen &&
          !checkoutOpen
        }

        onClose={() => {
          setPreviewOpen(false);
        }}

        receipt={null}

        previewOrder={{
          orderId: resolvedBackendOrderNumber ? `#${resolvedBackendOrderNumber}` : "",
          orderTypeLabel: orderType === "TAKEAWAY" ? "Takeaway" : "Dine In",
          ...(orderType === "DINE_IN" && selectedChairCode ? { chairCode: selectedChairCode } : {}),

          date: previewTime.toLocaleDateString(
            "en-GB",
            {
              day: "2-digit",
              month: "short",
              year: "numeric",
            }
          ),

          time: previewTime.toLocaleTimeString(
            "en-IN",
            {
              hour: "numeric",
              minute: "2-digit",
              hour12: true,
            }
          ),

          restaurantName: hotelName,

          items: totals.items.map(
            ({ dish, quantity }) => ({
              name: dish.name,
              price: dish.price,
              quantity,
            })
          ),

          subtotal: totals.subtotal,

          tax: totals.tax,

          taxRate: TAX_RATE,

          total: totals.total,
        }}
      />

      {/* =====================================
          CHECKOUT MODAL
          DAY 5 TASK 5
          ===================================== */}

      <PosCheckoutModal
        isOpen={checkoutOpen}

        onClose={closePaymentModal}

        orderId={resolvedBackendOrderNumber}

        subtotal={totals.subtotal}

        tax={totals.tax}

        total={totals.total}

        initialMode="Cash"

        isSubmitting={isCheckoutSubmitting}

        hotelUpiId={hotelUpiId}

        // =================================
        // TYPESCRIPT ERROR FIX
        // Return backend confirmation or buffered status.
        // =================================

        onConfirmPayment={handleConfirmBillingPayment}

        // Open receipt after success popup.
        onViewReceipt={() => void handleViewReceipt()}
      />

      {/* =====================================
          FINAL CONFIRMED RECEIPT MODAL
          ===================================== */}

      <BillingReceiptModal
        isOpen={!checkoutOpen && (reprintOpen || (isReceiptOpen && receipt !== null))}
        onClose={() => {
          setReprintRequested(false);
          setIsReceiptOpen(false);
        }}
        receipt={reprintOpen ? lastCompletedReceipt : receipt}
      />

      <AddonSelectionModal
        isOpen={addonModalDish !== null}
        itemName={addonModalDish?.name ?? ""}
        basePrice={addonModalDish?.price ?? 0}
        promo={addonModalDish?.promo}
        imageUrl={addonModalDish?.imageUrl}
        isVeg={
          addonModalDish
            ? inferDietaryTags(addonModalDish.name, addonModalDish.category).includes("non-veg")
              ? false
              : inferDietaryTags(addonModalDish.name, addonModalDish.category).includes("veg") ||
                  inferDietaryTags(addonModalDish.name, addonModalDish.category).includes("vegan")
                ? true
                : undefined
            : undefined
        }
        categoryName={addonModalDish?.category}
        addons={addonModalDish?.addons ?? []}
        initialQuantity={
          addonModalDish
            ? Math.min(15, addonModalDish.stock ?? 15, (cart[addonModalDish.id] ?? 0) + 1)
            : 1
        }
        initialSelectedIds={
          addonModalDish
            ? selectedAddonIdsByDishId[String(addonModalDish.id)] ?? []
            : []
        }
        initialAddonCounts={
          addonModalDish
            ? selectedAddonCountsByDishId[String(addonModalDish.id)]
            : undefined
        }
        initialComboSelections={
          addonModalDish
            ? comboSelectionsByDishId[String(addonModalDish.id)]
            : undefined
        }
        initialNote={
          addonModalDish ? notesByDishId[String(addonModalDish.id)] ?? "" : ""
        }
        confirmLabel={
          addonModalDish && (cart[addonModalDish.id] ?? 0) > 0 ? "Update" : "Add"
        }
        onClose={() => setAddonModalDish(null)}
        onConfirm={() => {}}
        onConfirmSelection={({ quantity, addonCounts, addonIds, comboSelections, note }) => {
          if (!addonModalDish) return;
          const currentQty = cart[addonModalDish.id] ?? 0;
          if (currentQty === 0) {
            addToCart(addonModalDish.id);
            if (quantity > 1) {
              updateQuantity(addonModalDish.id, quantity - 1);
            }
          } else if (quantity !== currentQty) {
            updateQuantity(addonModalDish.id, quantity - currentQty);
          }
          setDishAddons(addonModalDish.id, addonIds, addonCounts);
          setDishComboSelections(addonModalDish.id, comboSelections);
          setDishNote(addonModalDish.id, note ?? "");
          setActiveCartDishId(addonModalDish.id);
          setAddonModalDish(null);
        }}
      />
    </>
  );
}
