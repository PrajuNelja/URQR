import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, Navigate } from "@tanstack/react-router";
import type { PublicMenuItem } from "@urqr/types";
import { Bell, Clock, Leaf, ShoppingCart, X } from "lucide-react";
import {
  OfflineBufferedIcon,
  QuickSearchIcon,
} from "../components/icons/UrqrCustomerIcons";
import {
  EmptyState,
  ErrorRecoveryState,
  MenuSkeleton,
} from "../components/CustomerStates";
import { ItemDetailSheet } from "../components/ItemDetailSheet";
import { StitchMenuCard } from "../components/stitch/StitchMenuCard";
import { StitchStickyCartFooter } from "../components/stitch/StitchStickyCartFooter";
import { fetchPublicMenu, isCustomerApiError } from "../lib/customerApi";
import { customerQueryKeys } from "../lib/queryClient";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { computeCartTotals, useCartStore } from "../stores/cartStore";
import { useSessionStore } from "../stores/sessionStore";

export interface CustomerMenuPageProps {
  hotelCode: string;
  tableCode: string;
}

export function CustomerMenuPage({
  hotelCode,
  tableCode,
}: CustomerMenuPageProps) {
  const isOnline = useOnlineStatus();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategoryId, setActiveCategoryId] = useState<string>("all");
  const [vegOnly, setVegOnly] = useState(false);
  const [selectedItem, setSelectedItem] = useState<PublicMenuItem | null>(null);

  const items = useCartStore((state) => state.items);
  const addItem = useCartStore((state) => state.addItem);
  const decrementItem = useCartStore((state) => state.decrementItem);

  const setTableMetadata = useSessionStore((state) => state.setTableMetadata);
  const clearSession = useSessionStore((state) => state.clearSession);
  const activeOrder = useSessionStore((state) => state.activeOrder);
  const qrToken = useSessionStore((state) => state.qrToken);
  const clearCart = useCartStore((state) => state.clearCart);

  const totals = useMemo(() => computeCartTotals(items), [items]);

  const {
    data: menu,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: customerQueryKeys.menu(hotelCode, tableCode),
    queryFn: ({ signal }) => fetchPublicMenu(hotelCode, tableCode, signal),
  });

  useEffect(() => {
    if (menu) {
      setTableMetadata(menu.hotelName, menu.tableLabel);
    }
  }, [menu, setTableMetadata]);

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
      if (vegOnly && !item.veg) {
        return false;
      }
      if (needle) {
        const haystack = `${item.name} ${item.description ?? ""}`.toLowerCase();
        if (!haystack.includes(needle)) {
          return false;
        }
      }
      return true;
    });
  }, [menu, activeCategoryId, vegOnly, searchQuery]);

  const isExpiredOrInvalidQr =
    isError &&
    isCustomerApiError(error) &&
    (error.code === "NOT_FOUND" || error.code === "FORBIDDEN");

  useEffect(() => {
    if (isExpiredOrInvalidQr) {
      clearCart();
      clearSession();
    }
  }, [clearCart, clearSession, isExpiredOrInvalidQr]);

  if (isExpiredOrInvalidQr) {
    return <Navigate to="/invalid-qr" replace />;
  }

  const getCartQuantityForMenuItem = (menuItemId: string): number =>
    items.reduce(
      (sum, entry) =>
        entry.menuItemId === menuItemId ? sum + entry.quantity : sum,
      0,
    );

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

  const trackActiveOrderLink =
    activeOrder &&
    activeOrder.hotelCode === hotelCode &&
    activeOrder.tableCode === tableCode ? (
      <Link
        to="/order/$orderId"
        params={{ orderId: activeOrder.orderId }}
        search={{ token: activeOrder.trackingToken }}
        className="urqr-focus inline-flex items-center gap-1 rounded-full border border-[var(--urqr-success-border)] bg-[var(--urqr-success-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--urqr-on-success-container)]"
      >
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Track</span>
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
            <Link
              to="/h/$hotelCode/t/$tableCode/welcome"
              params={{ hotelCode, tableCode }}
              aria-label="Back to welcome"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] bg-[var(--urqr-primary)] text-[var(--urqr-on-primary)] transition-colors hover:bg-[var(--urqr-primary-active)]"
            >
              <Leaf className="h-4 w-4" aria-hidden="true" />
            </Link>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-[var(--urqr-font-display)] text-[16px] font-semibold leading-tight text-[var(--urqr-text)]">
                {menu?.hotelName ?? hotelCode}
              </span>
              <span className="truncate text-[12px] font-medium leading-tight text-[var(--urqr-text-muted)]">
                {menu?.tableLabel ?? tableCode}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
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
          className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-y-contain bg-[var(--urqr-bg)] px-3.5 pb-5 pt-3"
        >
          <h1 className="urqr-visually-hidden">Restaurant Menu</h1>

          {isLoading ? <MenuSkeleton /> : null}

          {isError ? (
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

                    <button
                      type="button"
                      aria-pressed={vegOnly}
                      onClick={() => setVegOnly((prev) => !prev)}
                      className={`urqr-focus inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors ${
                        vegOnly
                          ? "border-[var(--urqr-veg)] bg-[var(--urqr-veg-bg)] text-[var(--urqr-veg)]"
                          : "border-[var(--urqr-border)] bg-[var(--urqr-surface)] text-[var(--urqr-text)] hover:bg-[var(--urqr-surface-alt)]"
                      }`}
                    >
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 12 12"
                        fill="none"
                        aria-hidden="true"
                        className="shrink-0"
                      >
                        <rect
                          x="1"
                          y="1"
                          width="10"
                          height="10"
                          rx="2"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          className="text-[var(--urqr-veg)]"
                        />
                        <circle cx="6" cy="6" r="2.75" fill="currentColor" className="text-[var(--urqr-veg)]" />
                      </svg>
                      <span>Veg</span>
                    </button>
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
                        className={`urqr-focus inline-flex shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[12px] font-medium leading-[16px] transition-colors ${
                          selected
                            ? "border-[var(--urqr-border)] bg-[var(--urqr-surface)] text-[var(--urqr-text)]"
                            : "border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] text-[var(--urqr-text-muted)]"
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
                    setVegOnly(false);
                  }}
                />
              ) : (
                <ul
                  aria-label="Menu items"
                  className="grid grid-cols-2 gap-2.5 sm:gap-3"
                >
                  {filteredItems.map((item) => (
                    <StitchMenuCard
                      key={item.id}
                      item={item}
                      qtyInCart={getCartQuantityForMenuItem(item.id)}
                      onOpenDetail={(target) => {
                        const hasAvailableAddons = (target.addons ?? []).some(
                          (addon) => addon.available !== false,
                        );
                        if (hasAvailableAddons) {
                          setSelectedItem(target);
                        } else if (target.available) {
                          addItem(target, { quantity: 1 });
                        }
                      }}
                      onDecrement={(id) => decrementItem(id)}
                    />
                  ))}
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
            />
          </footer>
        ) : null}

        <ItemDetailSheet
          item={selectedItem}
          onClose={() => setSelectedItem(null)}
          onAddToCart={(target, customization) => {
            addItem(target, customization);
          }}
        />
      </div>
    </div>
  );
}
