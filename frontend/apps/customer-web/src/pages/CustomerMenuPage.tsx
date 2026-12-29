import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import type { PublicMenuItem } from "@urqr/types";
import { Bell, Leaf, ShoppingCart, X } from "lucide-react";
import {
  OfflineBufferedIcon,
  OrderTrackerIcon,
  QuickSearchIcon,
} from "../components/icons/UrqrCustomerIcons";
import {
  EmptyState,
  ErrorRecoveryState,
  MenuSkeleton,
} from "../components/CustomerStates";
import { ItemDetailSheet } from "../components/ItemDetailSheet";
import { ChairOccupiedDialog } from "../components/ChairOccupiedDialog";
import { StitchMenuCard } from "../components/stitch/StitchMenuCard";
import { StitchStickyCartFooter } from "../components/stitch/StitchStickyCartFooter";
import {
  fetchChairSplitAccess,
  fetchPublicMenu,
  isCustomerApiError,
} from "../lib/customerApi";
import { isOrderSettledPaid } from "../lib/money";
import { customerQueryKeys } from "../lib/queryClient";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { useActiveTableOrders } from "../lib/useActiveTableOrders";
import { computeCartTotals, useCartStore } from "../stores/cartStore";
import {
  CHAIR_ROUTE_SENTINEL,
  formatCustomerSeatLabel,
  useSessionStore,
} from "../stores/sessionStore";

export interface CustomerMenuPageProps {
  hotelCode: string;
  tableCode: string;
}

export function CustomerMenuPage({
  hotelCode,
  tableCode,
}: CustomerMenuPageProps) {
  const navigate = useNavigate();
  const isOnline = useOnlineStatus();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategoryId, setActiveCategoryId] = useState<string>("all");
  const [foodFilter, setFoodFilter] = useState<"all" | "veg" | "non-veg">("all");
  const [isFoodFilterOpen, setIsFoodFilterOpen] = useState(false);
  const foodFilterRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (event: PointerEvent) => {
      if (
        foodFilterRef.current &&
        !foodFilterRef.current.contains(event.target as Node)
      ) {
        setIsFoodFilterOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsFoodFilterOpen(false);
      }
    };

    document.addEventListener("pointerdown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("pointerdown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);
  const [selectedItem, setSelectedItem] = useState<PublicMenuItem | null>(null);
  const [selectedMode, setSelectedMode] = useState<"add" | "edit">("add");

  const items = useCartStore((state) => state.items);
  const appliedCoupon = useCartStore((state) => state.appliedCoupon);
  const syncMenuItemPrices = useCartStore((state) => state.syncMenuItemPrices);
  const addItem = useCartStore((state) => state.addItem);
  const replaceMenuItemLines = useCartStore((state) => state.replaceMenuItemLines);
  const decrementItem = useCartStore((state) => state.decrementItem);

  const setTableMetadata = useSessionStore((state) => state.setTableMetadata);
  const clearSession = useSessionStore((state) => state.clearSession);
  const activeOrder = useSessionStore((state) => state.activeOrder);
  const orderHistory = useSessionStore((state) => state.orderHistory);
  const settledOrderIds = useSessionStore((state) => state.settledOrderIds);
  const qrToken = useSessionStore((state) => state.qrToken);
  const clearCart = useCartStore((state) => state.clearCart);

  const totals = useMemo(
    () => computeCartTotals(items, appliedCoupon),
    [items, appliedCoupon],
  );

  const {
    activeOrders,
    cancelledOrderIds,
    isChairOccupied: isActiveOrdersChairOccupied,
  } = useActiveTableOrders(hotelCode, tableCode, undefined, {
    redirectOnSettlement: true,
  });

  const previousOrdersTotalPaise = useMemo(() => {
    let total = 0;
    for (const { order } of activeOrders) {
      if (
        isOrderSettledPaid(order) ||
        order.kitchenStatus === "CANCELLED" ||
        settledOrderIds.includes(order.orderId)
      ) {
        continue;
      }
      total += order.totalPaise;
    }
    return total;
  }, [activeOrders, settledOrderIds]);

  const activeTrackTarget = useMemo(() => {
    const unpaidActive = activeOrders.filter(
      (entry) =>
        !isOrderSettledPaid(entry.order) &&
        entry.order.kitchenStatus !== "CANCELLED" &&
        !settledOrderIds.includes(entry.order.orderId),
    );
    if (unpaidActive.length > 0) {
      return {
        orderId: unpaidActive[0].order.orderId,
        trackingToken: unpaidActive[0].trackingToken,
        count: unpaidActive.length,
      };
    }
    if (
      activeOrder &&
      activeOrder.hotelCode === hotelCode &&
      activeOrder.tableCode === tableCode &&
      !settledOrderIds.includes(activeOrder.orderId) &&
      !cancelledOrderIds.includes(activeOrder.orderId)
    ) {
      return {
        orderId: activeOrder.orderId,
        trackingToken: activeOrder.trackingToken,
        count: 1,
      };
    }
    const historyFallback = orderHistory.find(
      (entry) =>
        entry.hotelCode === hotelCode &&
        entry.tableCode === tableCode &&
        !settledOrderIds.includes(entry.orderId) &&
        !cancelledOrderIds.includes(entry.orderId),
    );
    if (historyFallback) {
      return {
        orderId: historyFallback.orderId,
        trackingToken: historyFallback.trackingToken,
        count: 1,
      };
    }
    return null;
  }, [activeOrder, activeOrders, cancelledOrderIds, hotelCode, orderHistory, settledOrderIds, tableCode]);

  const previousOrderQuantities = useMemo(() => {
    const quantities = new Map<string, number>();

    for (const { order } of activeOrders) {
      if (
        isOrderSettledPaid(order) ||
        order.kitchenStatus === "CANCELLED" ||
        settledOrderIds.includes(order.orderId)
      ) {
        continue;
      }
      for (const orderItem of order.items) {
        quantities.set(
          orderItem.menuItemId,
          (quantities.get(orderItem.menuItemId) ?? 0) + orderItem.quantity,
        );
      }
    }

    return quantities;
  }, [activeOrders, settledOrderIds]);

  const {
    data: menu,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: customerQueryKeys.menu(hotelCode, tableCode, qrToken),
    queryFn: ({ signal }) =>
      fetchPublicMenu(hotelCode, tableCode, {
        signal,
        qrToken: qrToken ?? undefined,
      }),
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchInterval: 10_000,
  });

  useEffect(() => {
    if (menu) {
      syncMenuItemPrices(menu.items);
      setTableMetadata(
        menu.hotelName,
        formatCustomerSeatLabel({
          hotelCode,
          tableCode: menu.tableCode || tableCode,
          tableLabel: menu.tableLabel,
        }),
      );
    }
  }, [hotelCode, menu, setTableMetadata, syncMenuItemPrices, tableCode]);

  const categoryTabs = useMemo(() => {
    if (!menu) return [];
    const sorted = [...menu.categories].sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
    );
    return [{ id: "all", name: "All" }, ...sorted];
  }, [menu]);

  const filteredItems = useMemo(() => {
    if (!menu) return [];
    const needle = searchQuery.trim().toLowerCase();
    return menu.items.filter((item) => {
      if (activeCategoryId !== "all" && item.categoryId !== activeCategoryId) {
        return false;
      }
      const itemType = item.dietaryType?.trim().toUpperCase();
      if (foodFilter === "veg") {
        if (itemType === "ALL" || itemType === "NON_VEG") return false;
        if (itemType !== "VEG" && !item.veg) return false;
      }
      if (foodFilter === "non-veg") {
        if (itemType === "ALL" || itemType === "VEG") return false;
        if (itemType !== "NON_VEG" && item.veg) return false;
      }
      if (needle) {
        const haystack = `${item.name} ${item.description ?? ""}`.toLowerCase();
        if (!haystack.includes(needle)) {
          return false;
        }
      }
      return true;
    });
  }, [menu, activeCategoryId, foodFilter, searchQuery]);

  const isPackageDisabled =
    isError &&
    isCustomerApiError(error) &&
    error.code === "FORBIDDEN" &&
    error.message.includes("PACKAGE_MODULE_DISABLED");

  const isExpiredOrInvalidQr =
    !isPackageDisabled &&
    isError &&
    isCustomerApiError(error) &&
    (error.code === "NOT_FOUND" || error.code === "FORBIDDEN");

  const isChairOccupiedError =
    (isError && isCustomerApiError(error) && error.code === "CONFLICT") ||
    (!isExpiredOrInvalidQr &&
      (isActiveOrdersChairOccupied ||
        (Boolean(menu?.vacatePending) && activeOrders.length === 0)));

  const { data: splitAccess } = useQuery({
    queryKey: customerQueryKeys.splitAccess(tableCode, qrToken),
    queryFn: ({ signal }) => fetchChairSplitAccess(tableCode, qrToken, signal),
    enabled: Boolean(
      isChairOccupiedError &&
        hotelCode === CHAIR_ROUTE_SENTINEL &&
        tableCode.trim().length > 0,
    ),
    retry: false,
    staleTime: 10_000,
  });

  useEffect(() => {
    if (isExpiredOrInvalidQr) {
      clearCart();
      clearSession();
    }
  }, [clearCart, clearSession, isExpiredOrInvalidQr]);

  if (isPackageDisabled) {
    return (
      <div
        data-testid="customer-package-disabled"
        className="min-h-screen flex items-center justify-center p-6 bg-[#FAF7F2]"
      >
        <div className="max-w-sm w-full rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-amber-800">
            Nelja Tech URQR
          </p>
          <h1 className="mt-2 text-lg font-bold text-stone-900">
            QR Ordering Not Enabled
          </h1>
          <p className="mt-2 text-sm text-stone-600">
            Contactless Customer QR ordering is not included in this hotel&apos;s active plan.
          </p>
        </div>
      </div>
    );
  }

  if (isExpiredOrInvalidQr) {
    return <Navigate to="/invalid-qr" replace />;
  }

  if (isChairOccupiedError) {
    return (
      <ChairOccupiedDialog
        chairCode={hotelCode === CHAIR_ROUTE_SENTINEL ? tableCode : null}
        message={
          error instanceof Error
            ? error.message
            : "Chair is occupied, please move to another chair."
        }
        splitAccess={splitAccess}
        onJoinSplitPay={
          splitAccess?.splitAvailable && splitAccess.splitJoinToken
            ? () => {
                void navigate({
                  to: "/c/$chairCode/split",
                  params: { chairCode: tableCode },
                  search: {
                    ...(qrToken ? { t: qrToken } : {}),
                    st: splitAccess.splitJoinToken!,
                  },
                });
              }
            : undefined
        }
      />
    );
  }

  const getCartQuantityForMenuItem = (menuItemId: string): number =>
    items.reduce(
      (sum, entry) =>
        entry.menuItemId === menuItemId ? sum + entry.quantity : sum,
      0,
    );

  const getCartCustomizationForMenuItem = (menuItemId: string) => {
    const matching = items.filter((entry) => entry.menuItemId === menuItemId);
    const addonCounts: Record<string, number> = {};
    let notes = "";
    let comboSelections: Record<string, string> | undefined;
    for (const entry of matching) {
      if (!notes && entry.notes) notes = entry.notes;
      if (!comboSelections && entry.comboSelections) {
        comboSelections = entry.comboSelections;
      }
      for (const label of entry.addons ?? []) {
        addonCounts[label] = (addonCounts[label] ?? 0) + entry.quantity;
      }
    }
    return {
      quantity: getCartQuantityForMenuItem(menuItemId),
      addonCounts,
      comboSelections,
      activeAddonKinds: Object.keys(addonCounts).length,
      notes,
    };
  };

  const handleTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    if (categoryTabs.length === 0) return;
    let nextIndex: number;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % categoryTabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + categoryTabs.length) % categoryTabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = categoryTabs.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    setActiveCategoryId(categoryTabs[nextIndex].id);
  };

  const trackActiveOrderLink = activeTrackTarget ? (
    <Link
      to="/order/$orderId"
      params={{ orderId: activeTrackTarget.orderId }}
      search={
        activeTrackTarget.trackingToken
          ? { token: activeTrackTarget.trackingToken }
          : {}
      }
      aria-label="Track order"
      data-testid="customer-track-order"
      className="urqr-focus relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--urqr-success-border)] bg-[var(--urqr-success-bg)] text-[var(--urqr-on-success-container)] transition-colors hover:bg-[var(--urqr-success-bg)]/80"
    >
      <OrderTrackerIcon size={18} />
      <span
        aria-hidden="true"
        className="absolute -right-1 -top-1 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--urqr-on-success-container)] px-1 text-[11px] font-semibold text-white"
      >
        {activeTrackTarget.count}
      </span>
    </Link>
  ) : null;

  return (
    <div className="h-dvh w-full overflow-hidden bg-[var(--urqr-bg)] text-[var(--urqr-text)] antialiased">
      <div
        data-testid="customer-menu-page"
        className="relative mx-auto flex h-dvh w-full max-w-[var(--urqr-shell-max-width)] flex-col overflow-hidden overflow-x-hidden bg-[var(--urqr-bg)]"
      >
        <a
          href="#main-content"
          className="urqr-visually-hidden rounded bg-[var(--urqr-primary)] px-3 py-2 text-sm font-medium text-[var(--urqr-on-primary)]"
        >
          Skip to content
        </a>

        <div className="urqr-visually-hidden" aria-live="polite" role="status">
          {totals.itemCount === 0
            ? "Cart is currently empty."
            : `Cart updated: ${totals.itemCount} ${totals.itemCount === 1 ? "dish" : "dishes"} selected.`}
        </div>

        {/* Stitch Mobile Top Bar matching menu_verdant_home_mobile/code.html:109-123 */}
        <header className="z-20 flex shrink-0 items-center justify-between gap-2 border-b border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-4 py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
            {hotelCode === CHAIR_ROUTE_SENTINEL ? (
              <Link
                to="/c/$chairCode/welcome"
                params={{ chairCode: tableCode }}
                search={qrToken ? { t: qrToken } : {}}
                aria-label="Back to welcome"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] bg-[var(--urqr-primary)] text-[var(--urqr-on-primary)] transition-colors hover:bg-[var(--urqr-primary-active)]"
              >
                <Leaf className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <Link
                to="/h/$hotelCode/t/$tableCode/welcome"
                params={{ hotelCode, tableCode }}
                aria-label="Back to welcome"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] bg-[var(--urqr-primary)] text-[var(--urqr-on-primary)] transition-colors hover:bg-[var(--urqr-primary-active)]"
              >
                <Leaf className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-[var(--urqr-font-display)] text-[16px] font-semibold leading-tight text-[var(--urqr-text)]">
                {menu?.hotelName ?? (hotelCode === CHAIR_ROUTE_SENTINEL ? "URQR" : hotelCode)}
              </span>
              <span className="truncate text-[12px] font-medium leading-tight text-[var(--urqr-text-muted)]">
                {formatCustomerSeatLabel({
                  hotelCode,
                  tableCode,
                  tableLabel: menu?.tableLabel,
                })}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {hotelCode === CHAIR_ROUTE_SENTINEL ? (
              <Link
                to="/c/$chairCode/assistance"
                params={{ chairCode: tableCode }}
                search={qrToken ? { t: qrToken } : {}}
                aria-label="Call waiter"
                data-testid="customer-call-waiter"
                className="urqr-focus inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] text-[var(--urqr-text)] transition-colors hover:bg-[var(--urqr-surface-container)]"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <Link
                to="/h/$hotelCode/t/$tableCode/assistance"
                params={{ hotelCode, tableCode }}
                search={qrToken ? { qr_token: qrToken } : {}}
                aria-label="Call waiter"
                data-testid="customer-call-waiter"
                className="urqr-focus inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] text-[var(--urqr-text)] transition-colors hover:bg-[var(--urqr-surface-container)]"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
            {trackActiveOrderLink}
            <Link
              to="/cart"
              aria-label="View cart items"
              className="urqr-focus relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] text-[var(--urqr-text)] transition-colors hover:bg-[var(--urqr-surface-container)]"
            >
              <ShoppingCart className="h-4 w-4" aria-hidden="true" />
              {totals.itemCount > 0 ? (
                <span
                  role="status"
                  className="absolute -right-1 -top-1 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--urqr-primary)] px-1 text-[11px] font-semibold text-[var(--urqr-on-primary)]"
                >
                  {totals.itemCount}
                </span>
              ) : null}
            </Link>
          </div>
        </header>

        {!isOnline ? (
          <div
            role="status"
            data-testid="offline-banner"
            className="flex shrink-0 items-center gap-2 border-b border-[var(--urqr-warning-border)] bg-[var(--urqr-warning-bg)] px-4 py-2 text-xs font-medium text-[var(--urqr-warning)]"
          >
            <OfflineBufferedIcon size={16} className="shrink-0" />
            <span>
              You are offline. Viewing cached menu; reconnect to place an order.
            </span>
          </div>
        ) : null}

        {/* Main Mobile Content */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-y-contain bg-[var(--urqr-bg)] px-2.5 pb-5 pt-3 min-[360px]:px-3.5"
        >
          <h1 className="urqr-visually-hidden">Restaurant Menu</h1>

          {isLoading ? <MenuSkeleton /> : null}

          {isError && !menu ? (
            <ErrorRecoveryState
              title={!isOnline ? "You're offline" : "Couldn't load menu"}
              message={
                isCustomerApiError(error)
                  ? error.message
                  : "Unable to fetch the menu right now. Please try again."
              }
              isOffline={!isOnline}
              onRetry={() => {
                void refetch();
              }}
            />
          ) : null}

          {menu ? (
            <>
              {menu.vacatePending ? (
                <ChairOccupiedDialog
                  chairCode={hotelCode === CHAIR_ROUTE_SENTINEL ? tableCode : null}
                  message="Chair is occupied, please move to another chair."
                  splitAccess={splitAccess}
                  onJoinSplitPay={
                    splitAccess?.splitAvailable && splitAccess.splitJoinToken
                      ? () => {
                          void navigate({
                            to: "/c/$chairCode/split",
                            params: { chairCode: tableCode },
                            search: {
                              ...(qrToken ? { t: qrToken } : {}),
                              st: splitAccess.splitJoinToken!,
                            },
                          });
                        }
                      : undefined
                  }
                />
              ) : null}
              {/* Search & Filter Bar */}
              <section aria-label="Filter menu items" className="flex flex-col gap-2">
                <div role="search">
                  <form
                    onSubmit={(event) => event.preventDefault()}
                    className="flex items-center gap-2"
                  >
                    <div className="relative min-w-0 flex-1">
                      <label htmlFor="customer-menu-search" className="urqr-visually-hidden">
                        Search dishes
                      </label>
                      <QuickSearchIcon
                        size={16}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--urqr-text-muted)]"
                      />
                      <input
                        id="customer-menu-search"
                        name="q"
                        type="search"
                        value={searchQuery}
                        onChange={(event) => setSearchQuery(event.target.value)}
                        placeholder="Search dishes..."
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        className="w-full rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] py-1.5 pl-9 pr-8 text-[14px] leading-[20px] text-[var(--urqr-text)] placeholder:text-[var(--urqr-text-muted)] focus:border-[var(--urqr-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--urqr-primary)]"
                      />
                      {searchQuery ? (
                        <button
                          type="button"
                          aria-label="Clear search"
                          onClick={() => setSearchQuery("")}
                          className="urqr-focus absolute right-1.5 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-[var(--urqr-text-muted)] hover:bg-[var(--urqr-surface-alt)]"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>

                    <div ref={foodFilterRef} className="relative shrink-0">
  <button
    type="button"
    aria-label="Food filter"
    aria-haspopup="menu"
    aria-expanded={isFoodFilterOpen}
    aria-controls="customer-food-filter-menu"
    onClick={() => setIsFoodFilterOpen((open) => !open)}
    className={`urqr-focus inline-flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full border transition-colors ${
      foodFilter === "veg"
        ? "border-[var(--urqr-veg)] bg-[var(--urqr-veg-bg)] text-[var(--urqr-veg)]"
        : foodFilter === "non-veg"
          ? "border-[var(--urqr-nonveg)] bg-[var(--urqr-nonveg-bg)] text-[var(--urqr-nonveg)]"
          : "border-[var(--urqr-border)] bg-[var(--urqr-surface)] text-[var(--urqr-text)] hover:bg-[var(--urqr-surface-alt)]"
    }`}
  >
    {foodFilter === "all" ? (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M4 6H20 M7 12H17 M10 18H14" />
      </svg>
    ) : (
      <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <rect
          x="3"
          y="3"
          width="18"
          height="18"
          rx="4"
          stroke="currentColor"
          strokeWidth="2"
        />
        <circle cx="12" cy="12" r="4.5" fill="currentColor" />
      </svg>
    )}
  </button>

  {isFoodFilterOpen ? (
    <div
      id="customer-food-filter-menu"
      role="menu"
      aria-label="Filter dishes"
      className="absolute right-0 top-full z-50 mt-2 w-[144px] rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-0.5 shadow-xl"
    >
      {([
        { value: "all", label: "All" },
        { value: "veg", label: "Veg" },
        { value: "non-veg", label: "Non-Veg" },
      ] as const).map((option) => {
        const selected = foodFilter === option.value;

        const indicatorColor =
          option.value === "veg"
            ? "border-[var(--urqr-veg)] text-[var(--urqr-veg)]"
            : option.value === "non-veg"
              ? "border-[var(--urqr-nonveg)] text-[var(--urqr-nonveg)]"
              : "border-[var(--urqr-primary)] text-[var(--urqr-primary)]";

        return (
          <button
            key={option.value}
            type="button"
            role="menuitemradio"
            aria-checked={selected}
            onClick={() => {
              setFoodFilter(option.value);
              setIsFoodFilterOpen(false);
            }}
            className={`flex min-h-8 w-full items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left text-xs transition-colors ${
              selected
                ? "bg-[var(--urqr-surface-alt)] font-semibold text-[var(--urqr-text)]"
                : "text-[var(--urqr-text-secondary)] hover:bg-[var(--urqr-surface-alt)]"
            }`}
          >
            <span
              className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border ${indicatorColor}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  option.value === "all"
                    ? "bg-[var(--urqr-primary)]"
                    : option.value === "veg"
                      ? "bg-[var(--urqr-veg)]"
                      : "bg-[var(--urqr-nonveg)]"
                }`}
              />
            </span>

            <span className="flex-1">{option.label}</span>

            {selected ? (
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 12l5 5L20 7" />
              </svg>
            ) : null}
          </button>
        );
      })}
    </div>
  ) : null}
</div>
                  </form>
                </div>

                {/* Category Tabs */}
                <div
                  role="tablist"
                  aria-label="Menu categories"
                  className="urqr-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1"
                >
                  {categoryTabs.map((category, index) => {
                    const selected = activeCategoryId === category.id;
                    return (
                      <button
                        key={category.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => setActiveCategoryId(category.id)}
                        onKeyDown={(event) => handleTabKeyDown(event, index)}
                        className={`urqr-focus inline-flex shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[12px] font-bold leading-[16px] transition ${
                          selected
                            ? "border-[#8A5634] bg-[#8A5634] text-[#FFFDF9] shadow-xs"
                            : "border-[#E6DEC8] bg-[#FAF3E6] text-[#78695B] hover:border-[#D7CBB5] hover:text-[#2B1F17]"
                        }`}
                      >
                        {category.name}
                      </button>
                    );
                  })}
                </div>
              </section>

              {filteredItems.length === 0 ? (
                <EmptyState
                  title="No matching dishes"
                  description="Try clearing your search text or switching back to all categories."
                  actionLabel="Reset Filters"
                  onAction={() => {
                    setSearchQuery("");
                    setActiveCategoryId("all");
                    setFoodFilter("all");
                  }}
                />
              ) : (
                <ul
                  aria-label="Menu items"
                  className="grid grid-cols-2 gap-2 min-[360px]:gap-2.5 sm:gap-3"
                >
                  {filteredItems.map((item) => {
                    const qtyInCart = getCartQuantityForMenuItem(item.id);
                    return (
                      <StitchMenuCard
                        key={item.id}
                        item={item}
                        qtyInCart={qtyInCart}
                        previousOrderQuantity={previousOrderQuantities.get(item.id) ?? 0}
                        onOpenDetail={(target) => {
                          const hasAvailableAddons = (target.addons ?? []).some(
                            (addon) => addon.available !== false,
                          );
                          const isCombo = Boolean(target.promo?.isCombo);
                          const isOrderable =
                            target.available && (target.promo?.orderable ?? true);
                          if (!isOrderable) return;
                          if (hasAvailableAddons || isCombo) {
                            const existingQty = getCartQuantityForMenuItem(target.id);
                            setSelectedMode(existingQty > 0 ? "edit" : "add");
                            setSelectedItem(target);
                          } else {
                            addItem(target, { quantity: 1 });
                          }
                        }}
                        onDecrement={(id) => decrementItem(id)}
                      />
                    );
                  })}
                </ul>
              )}
            </>
          ) : null}
        </main>

        {totals.itemCount > 0 ? (
          <footer className="z-20 shrink-0 border-t border-[var(--urqr-border)] bg-[var(--urqr-bg)]/95 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur-sm">
            <StitchStickyCartFooter
              itemCount={totals.itemCount}
              totalPaise={totals.totalPaise}
              previousOrdersTotalPaise={previousOrdersTotalPaise}
            />
          </footer>
        ) : null}

        {(() => {
          const existing = selectedItem
            ? getCartCustomizationForMenuItem(selectedItem.id)
            : null;
          const isEdit =
            selectedMode === "edit" && Boolean(existing && existing.quantity > 0);
          return (
            <ItemDetailSheet
              item={selectedItem}
              initialQuantity={isEdit && existing ? existing.quantity : 1}
              initialAddonCounts={isEdit && existing ? existing.addonCounts : undefined}
              initialComboSelections={
                isEdit && existing ? existing.comboSelections : undefined
              }
              initialNotes={isEdit && existing ? existing.notes : ""}
              submitLabel={isEdit ? "Update" : "Add"}
              onClose={() => setSelectedItem(null)}
              onAddToCart={(target, customization) => {
                addItem(target, customization);
              }}
              onReplaceInCart={
                isEdit
                  ? (target, entries) => {
                      replaceMenuItemLines(target, entries);
                    }
                  : undefined
              }
            />
          );
        })()}
      </div>
    </div>
  );
}
