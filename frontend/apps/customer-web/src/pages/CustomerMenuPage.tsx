import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, Navigate } from "@tanstack/react-router";
import type { PublicMenuItem } from "@urqr/types";
import { Clock, Minus, Plus, Search, X } from "lucide-react";
import {
  EmptyState,
  ErrorRecoveryState,
  MenuSkeleton,
} from "../components/CustomerStates";
import { ItemDetailSheet } from "../components/ItemDetailSheet";
import { MobileShell } from "../components/MobileShell";
import { StickyCartBar } from "../components/StickyCartBar";
import { fetchPublicMenu, isCustomerApiError } from "../lib/customerApi";
import { formatINR } from "../lib/money";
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
  const incrementItem = useCartStore((state) => state.incrementItem);
  const decrementItem = useCartStore((state) => state.decrementItem);

  const setTableMetadata = useSessionStore((state) => state.setTableMetadata);
  const activeOrder = useSessionStore((state) => state.activeOrder);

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

  if (isError && isCustomerApiError(error) && error.code === "NOT_FOUND") {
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
        className="urqr-focus inline-flex min-h-[36px] items-center gap-1 rounded-[var(--urqr-radius-pill)] border border-[var(--urqr-success-border)] bg-[var(--urqr-success-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--urqr-success)]"
      >
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Track</span>
      </Link>
    ) : null;

  return (
    <MobileShell
      testId="customer-menu-page"
      hotelName={menu?.hotelName ?? hotelCode}
      tableLabel={menu?.tableLabel ?? tableCode}
      title="Table Menu"
      headerRight={trackActiveOrderLink}
      stickyFooter={
        <StickyCartBar
          itemCount={totals.itemCount}
          totalPaise={totals.totalPaise}
        />
      }
    >
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-[var(--urqr-font-display)] text-xl font-bold text-[var(--urqr-text)]">
            Browse Menu
          </h1>
          <Link
            to="/h/$hotelCode/t/$tableCode/welcome"
            params={{ hotelCode, tableCode }}
            className="urqr-focus inline-flex min-h-[36px] items-center rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-3 text-xs font-semibold text-[var(--urqr-text-secondary)] hover:text-[var(--urqr-text)]"
          >
            Welcome
          </Link>
        </div>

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
            <div role="search">
              <form
                onSubmit={(event) => event.preventDefault()}
                className="flex items-center gap-2"
              >
                <div className="relative min-w-0 flex-1">
                  <label htmlFor="customer-menu-search" className="urqr-visually-hidden">
                    Search dishes
                  </label>
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--urqr-text-muted)]"
                    aria-hidden="true"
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
                    className="urqr-input pl-9 pr-9 text-sm"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setSearchQuery("")}
                      className="urqr-focus absolute right-1 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-[var(--urqr-text-secondary)]"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                <button
                  type="button"
                  aria-pressed={vegOnly}
                  onClick={() => setVegOnly((prev) => !prev)}
                  className={`urqr-focus inline-flex min-h-[48px] shrink-0 items-center gap-1.5 rounded-[var(--urqr-radius-md)] border px-3 text-xs font-semibold ${
                    vegOnly
                      ? "border-[var(--urqr-veg)] bg-[var(--urqr-veg-bg)] text-[var(--urqr-veg)]"
                      : "border-[var(--urqr-border-strong)] bg-[var(--urqr-surface)] text-[var(--urqr-text)]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--urqr-veg)]"
                  />
                  <span>Veg</span>
                </button>
              </form>
            </div>

            <div
              role="tablist"
              aria-label="Menu categories"
              className="flex gap-2 overflow-x-auto pb-1"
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
                    className={`urqr-focus inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap rounded-[var(--urqr-radius-pill)] border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      selected
                        ? "border-[var(--urqr-primary)] bg-[var(--urqr-primary)] text-[var(--urqr-on-primary)]"
                        : "border-[var(--urqr-border)] bg-[var(--urqr-surface-container)] text-[var(--urqr-text-secondary)]"
                    }`}
                  >
                    {category.name}
                  </button>
                );
              })}
            </div>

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
              <ul className="flex flex-col gap-2.5" aria-label="Menu items">
                {filteredItems.map((item) => {
                  const qtyInCart = getCartQuantityForMenuItem(item.id);
                  return (
                    <li
                      key={item.id}
                      data-testid={`menu-item-${item.id}`}
                      className={`flex items-start justify-between gap-3 rounded-[var(--urqr-radius-xl)] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-3.5 shadow-[var(--urqr-shadow-sm)] ${
                        !item.available ? "opacity-70" : ""
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedItem(item)}
                        className="urqr-focus flex min-w-0 flex-1 flex-col items-start gap-1 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-[var(--urqr-radius-sm)] border px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              item.veg
                                ? "border-[var(--urqr-veg)]/30 bg-[var(--urqr-veg-bg)] text-[var(--urqr-veg)]"
                                : "border-[var(--urqr-nonveg)]/30 bg-[var(--urqr-nonveg-bg)] text-[var(--urqr-nonveg)]"
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 rounded-full ${
                                item.veg ? "bg-[var(--urqr-veg)]" : "bg-[var(--urqr-nonveg)]"
                              }`}
                            />
                            {item.veg ? "Veg" : "Non-Veg"}
                          </span>
                          {!item.available ? (
                            <span className="inline-flex items-center rounded-[var(--urqr-radius-sm)] border border-[var(--urqr-error-border)] bg-[var(--urqr-error-bg)] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--urqr-error)]">
                              Sold Out
                            </span>
                          ) : null}
                        </div>

                        <h2 className="text-sm font-bold leading-snug text-[var(--urqr-text)]">
                          {item.name}
                        </h2>

                        {item.description ? (
                          <p className="line-clamp-2 text-xs leading-relaxed text-[var(--urqr-text-secondary)]">
                            {item.description}
                          </p>
                        ) : null}

                        <p className="pt-0.5 font-[var(--urqr-font-mono)] text-sm font-bold text-[var(--urqr-primary-active)]">
                          {formatINR(item.pricePaise)}
                        </p>
                      </button>

                      <div className="flex shrink-0 flex-col items-end justify-center self-center">
                        {!item.available ? (
                          <button
                            type="button"
                            disabled
                            aria-label={`${item.name} is sold out`}
                            className="min-h-[44px] rounded-[var(--urqr-radius-md)] bg-[var(--urqr-disabled-bg)] px-3 py-2 text-xs font-semibold text-[var(--urqr-disabled-text)]"
                          >
                            Sold Out
                          </button>
                        ) : qtyInCart > 0 ? (
                          <div
                            role="group"
                            aria-label={`${item.name} quantity`}
                            className="flex items-center rounded-[var(--urqr-radius-md)] border border-[var(--urqr-primary)] bg-[var(--urqr-accent-soft)]"
                          >
                            <button
                              type="button"
                              aria-label={`Decrease ${item.name}`}
                              onClick={() => decrementItem(item.id)}
                              className="urqr-focus inline-flex h-11 w-11 items-center justify-center text-[var(--urqr-primary-active)]"
                            >
                              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <span
                              data-testid={`menu-qty-${item.id}`}
                              className="min-w-[1.5rem] text-center font-[var(--urqr-font-mono)] text-xs font-bold tabular-nums text-[var(--urqr-text)]"
                            >
                              {qtyInCart}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase ${item.name}`}
                              onClick={() => incrementItem(item.id)}
                              className="urqr-focus inline-flex h-11 w-11 items-center justify-center text-[var(--urqr-primary-active)]"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Add ${item.name}`}
                            onClick={() => addItem(item)}
                            className="urqr-focus inline-flex min-h-[44px] min-w-[76px] items-center justify-center gap-1 rounded-[var(--urqr-radius-md)] border border-[var(--urqr-primary)] bg-[var(--urqr-surface-elevated)] px-3 py-2 text-xs font-bold text-[var(--urqr-primary-active)]"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Add</span>
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ) : null}
      </div>

      <ItemDetailSheet
        item={selectedItem}
        onClose={() => setSelectedItem(null)}
        onAddToCart={(item, options) => addItem(item, options)}
      />
    </MobileShell>
  );
}
