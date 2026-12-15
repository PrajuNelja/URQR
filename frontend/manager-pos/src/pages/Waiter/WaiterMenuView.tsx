import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  ListFilter,
  Minus,
  Plus,
  Search,
  Send,
  ShoppingCart,
  UtensilsCrossed,
  X,
} from "lucide-react";

import { formatInr } from "../Table_Management/Types/Orders";
import { inferDietaryTags } from "../Table_Management/Components/MenuManagement/menuFilterOptions";
import {
  WAITER_LIVE_TABLES_KEY,
  WAITER_KITCHEN_TICKETS_KEY,
  WAITER_MENU_ITEMS_KEY,
  WAITER_ORDER_DETAIL_KEY,
  WAITER_READY_TICKETS_KEY,
  WAITER_TABLE_ORDERS_KEY,
  createWaiterOrder,
  extractWaiterApiErrorMessage,
  fetchWaiterMenuItems,
  type LiveTableStatusDto,
  type WaiterMenuItem,
} from "./waiterApi";

export type VegFilterMode = "all" | "veg" | "nonveg";

export interface WaiterMenuViewProps {
  tables: LiveTableStatusDto[];
  initialTableCode: string | null;
  onBackToFloor: () => void;
  onOrderSuccess: (message: string) => void;
  onOrderError: (message: string) => void;
}

function isMenuItemVeg(item: WaiterMenuItem): boolean {
  if (typeof item.veg === "boolean") return item.veg;
  if (typeof item.isVeg === "boolean") return item.isVeg;
  return inferDietaryTags(item.name, item.categoryName ?? undefined).includes("veg");
}

function buildIdempotencyKey(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function WaiterMenuView({
  tables,
  initialTableCode,
  onBackToFloor,
  onOrderSuccess,
  onOrderError,
}: WaiterMenuViewProps) {
  const queryClient = useQueryClient();

  const defaultTableCode =
    initialTableCode ??
    tables.find((t) => t.floorState === "FREE")?.tableCode ??
    tables[0]?.tableCode ??
    "";

  const [targetTableCode, setTargetTableCode] = useState<string>(defaultTableCode);
  const [searchQuery, setSearchQuery] = useState("");
  const [vegFilter, setVegFilter] = useState<VegFilterMode>("all");
  const [dietaryMenuOpen, setDietaryMenuOpen] = useState(false);
  const [showBasketView, setShowBasketView] = useState(false);
  const [activeCategoryId, setActiveCategoryId] = useState<string>("ALL");
  const [draftQtyByItemId, setDraftQtyByItemId] = useState<Record<string, number>>({});
  const idempotencyRef = useRef<{ signature: string; key: string } | null>(null);
  const dietaryFilterButtonRef = useRef<HTMLButtonElement | null>(null);

  const selectedTable = useMemo(
    () =>
      tables.find((t) => t.tableCode === targetTableCode) ?? tables[0] ?? null,
    [tables, targetTableCode],
  );

  const isOccupied = Boolean(
    selectedTable?.orderId && selectedTable.floorState !== "FREE",
  );

  const menuQuery = useQuery({
    queryKey: WAITER_MENU_ITEMS_KEY,
    staleTime: 60_000,
    queryFn: ({ signal }) => fetchWaiterMenuItems(signal),
  });

  const menuItems = useMemo(() => menuQuery.data ?? [], [menuQuery.data]);

  const categories = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of menuItems) {
      const catName = item.categoryName?.trim() || "Menu";
      if (!map.has(item.categoryId)) {
        map.set(item.categoryId, catName);
      }
    }
    const sorted = Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return [{ id: "ALL", name: "All" }, ...sorted];
  }, [menuItems]);

  const filteredItems = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return menuItems
      .filter((item) => {
        if (activeCategoryId !== "ALL" && item.categoryId !== activeCategoryId) {
          return false;
        }
        const veg = isMenuItemVeg(item);
        if (vegFilter === "veg" && !veg) return false;
        if (vegFilter === "nonveg" && veg) return false;
        if (needle) {
          const hay = `${item.name} ${item.categoryName ?? ""}`.toLowerCase();
          if (!hay.includes(needle)) return false;
        }
        return true;
      })
      .sort((a, b) => Number(b.available) - Number(a.available));
  }, [menuItems, activeCategoryId, vegFilter, searchQuery]);

  const selectedEntries = useMemo(
    () =>
      Object.entries(draftQtyByItemId).filter(
        ([, qty]) => Number.isInteger(qty) && qty > 0,
      ),
    [draftQtyByItemId],
  );
  const selectedItemCount = selectedEntries.reduce(
    (total, [, qty]) => total + qty,
    0,
  );

  const menuById = useMemo(
    () => new Map(menuItems.map((item) => [item.id, item])),
    [menuItems],
  );

  const { basketSubtotal, basketTax, basketTotal } = useMemo(() => {
    let sub = 0;
    let tax = 0;
    for (const [itemId, qty] of selectedEntries) {
      const item = menuById.get(itemId);
      if (!item) continue;
      const net =
        item.price *
        qty *
        (1 - Math.min(100, Math.max(0, item.discountPercent ?? 0)) / 100);
      const rate =
        (item.cgstRate ?? 0) + (item.sgstRate ?? 0) + (item.vatRate ?? 0);
      sub += net;
      tax += (net * rate) / 100;
    }
    return {
      basketSubtotal: Number(sub.toFixed(2)),
      basketTax: Number(tax.toFixed(2)),
      basketTotal: Number((sub + tax).toFixed(2)),
    };
  }, [menuById, selectedEntries]);

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!selectedTable) throw new Error("Select a target table first.");
      const items = selectedEntries.map(([menuItemId, quantity]) => ({
        menuItemId,
        quantity,
      }));
      const signature = `menu-create:${selectedTable.tableCode}:${JSON.stringify(items)}`;
      if (
        !idempotencyRef.current ||
        idempotencyRef.current.signature !== signature
      ) {
        idempotencyRef.current = {
          signature,
          key: buildIdempotencyKey(`waiter-${selectedTable.tableCode}`),
        };
      }
      return createWaiterOrder(
        {
          orderType: "DINE_IN",
          tableCode: selectedTable.tableCode,
          items,
          payments: [],
        },
        idempotencyRef.current.key,
      );
    },
    onSuccess: async (savedOrder) => {
      idempotencyRef.current = null;
      setDraftQtyByItemId({});
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_KITCHEN_TICKETS_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_READY_TICKETS_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_ORDER_DETAIL_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_TABLE_ORDERS_KEY }),
      ]);
      onOrderSuccess(
        `${isOccupied ? "New order round" : "Order"} sent to Kitchen for ${selectedTable?.tableCode ?? ""} (#${savedOrder.orderNumber})!`,
      );
      onBackToFloor();
    },
    onError: (err) => {
      onOrderError(
        extractWaiterApiErrorMessage(err, "Failed to send order to Kitchen."),
      );
    },
  });

  const updateQty = (item: WaiterMenuItem, delta: number) => {
    if (!item.available && delta > 0) return;
    setDraftQtyByItemId((prev) => {
      const current = prev[item.id] ?? 0;
      const next = Math.max(0, Math.min(999, current + delta));
      if (next === 0) {
        const rest = { ...prev };
        delete rest[item.id];
        return rest;
      }
      return { ...prev, [item.id]: next };
    });
  };

  return (
    <section
      data-testid="waiter-menu-view"
      aria-label="Menu and KOT Order"
      className="flex flex-col gap-[16px] sm:gap-5"
    >
      {/* Back to floor and compact target table selector */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={onBackToFloor}
          className="self-start px-3.5 py-2 rounded-xl bg-[#FFFDF9] dark:bg-[#251D17] hover:bg-[#F5ECE4] text-[#2B1F17] dark:text-[#F5EEE0] border border-[#E6DEC8] dark:border-[#43352A] text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
        >
          <ArrowLeft size={16} className="w-[16px] h-[16px]" aria-hidden="true" />
          <span>Floor</span>
        </button>

        <label className="flex w-full sm:w-auto items-center justify-between sm:justify-start gap-2 bg-[#FFFDF9] dark:bg-[#251D17] px-3.5 py-2.5 rounded-2xl border border-[#E6DEC8] dark:border-[#43352A] shrink-0">
          <span className="text-xs font-bold text-[#78695B] dark:text-[#BFAEA0]">
            Table
          </span>
          <select
            aria-label="Target dining table"
            value={selectedTable?.tableCode ?? ""}
            onChange={(e) => setTargetTableCode(e.target.value)}
            className="text-xs sm:text-sm font-extrabold text-[#8A5634] dark:text-[#E6D8C8] bg-transparent focus:outline-none cursor-pointer"
          >
            {tables.map((t) => (
              <option key={t.tableId} value={t.tableCode}>
                {t.tableCode}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Main 3-Column Split: Left 2 Cols Catalog | Right 1 Col KOT Order Basket */}
      <div
        className={`grid grid-cols-1 gap-[16px] sm:gap-5 items-start ${
          showBasketView ? "" : "md:grid-cols-3"
        }`}
      >
        {!showBasketView && (
          <div className="space-y-3.5 sm:space-y-[16px] min-w-0 md:col-span-2">
          {/* Sticky search, dietary filter and basket shortcut */}
          <div className="sticky top-[56px] z-20 -mx-3 flex items-center gap-2 bg-[#FAF3E6]/95 px-3 py-2 backdrop-blur-sm dark:bg-[#1B1511]/95 sm:top-[64px] sm:mx-0 sm:px-0">
            <div className="relative min-w-0 flex-1">
              <Search
                size={20}
                strokeWidth={2}
                className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[#78695B]"
                style={{ width: 20, height: 20 }}
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search dishes..."
                aria-label="Search menu dishes"
                className="h-10 w-full rounded-xl border border-[#E6DEC8] bg-[#FFFDF9] pl-9 pr-8 text-xs text-[#2B1F17] placeholder:text-[#78695B] focus:border-[#8A5634] focus:outline-none dark:border-[#43352A] dark:bg-[#251D17] dark:text-[#F5EEE0] sm:text-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear dish search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#78695B] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div
              className="relative shrink-0"
              onBlur={(event) => {
                const nextTarget = event.relatedTarget as Node | null;
                if (!nextTarget || !event.currentTarget.contains(nextTarget)) {
                  setDietaryMenuOpen(false);
                }
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setDietaryMenuOpen(false);
                  dietaryFilterButtonRef.current?.focus();
                }
              }}
            >
              <button
                ref={dietaryFilterButtonRef}
                type="button"
                aria-label={`Dietary filter: ${vegFilter === "all" ? "All" : vegFilter === "veg" ? "Vegetarian" : "Non-vegetarian"}`}
                aria-expanded={dietaryMenuOpen}
                aria-controls="waiter-dietary-filter-menu"
                title="Dietary filter"
                onClick={() => setDietaryMenuOpen((open) => !open)}
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#E6DEC8] bg-[#FFFDF9] text-[#78695B] transition hover:border-[#8A5634] hover:text-[#8A5634] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8A5634] dark:border-[#43352A] dark:bg-[#251D17] dark:text-[#E6D8C8]"
              >
                {vegFilter === "all" ? (
                  <ListFilter size={18} aria-hidden="true" />
                ) : (
                  <span
                    aria-hidden="true"
                    style={{
                      width: 24,
                      height: 24,
                      boxSizing: "border-box",
                      border: `2px solid ${vegFilter === "veg" ? "#2A7B46" : "#C53939"}`,
                      borderRadius: 5,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: "50%",
                        backgroundColor:
                          vegFilter === "veg" ? "#2A7B46" : "#C53939",
                      }}
                    />
                  </span>
                )}
              </button>
              {dietaryMenuOpen && (
                <div
                  id="waiter-dietary-filter-menu"
                  role="group"
                  aria-label="Dietary options"
                  className="absolute right-0 top-full z-40 mt-2 min-w-[156px] rounded-xl border border-[#E6DEC8] bg-[#FFFDF9] p-1.5 shadow-lg dark:border-[#43352A] dark:bg-[#251D17]"
                >
                  {(
                    [
                      { value: "all", label: "All dishes" },
                      { value: "veg", label: "Veg" },
                      { value: "nonveg", label: "Non-Veg" },
                    ] as const
                  ).map((option) => {
                    const selected = vegFilter === option.value;
                    const markerColor =
                      option.value === "veg"
                        ? "#2A7B46"
                        : option.value === "nonveg"
                          ? "#C53939"
                          : "#8A5634";
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setVegFilter(option.value);
                          setDietaryMenuOpen(false);
                          dietaryFilterButtonRef.current?.focus();
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition ${
                          selected
                            ? "bg-[#FAF3E6] text-[#2B1F17] dark:bg-[#2E241C] dark:text-[#F5EEE0]"
                            : "text-[#78695B] hover:bg-[#FAF3E6] dark:text-[#E6D8C8] dark:hover:bg-[#2E241C]"
                        }`}
                      >
                        <span
                          className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border"
                          style={{ borderColor: markerColor }}
                          aria-hidden="true"
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: markerColor }}
                          />
                        </span>
                        <span className="flex-1">{option.label}</span>
                        {selected && <Check size={14} aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setDietaryMenuOpen(false);
                setShowBasketView(true);
              }}
              aria-label={`Review order, ${selectedItemCount} items`}
              title="Review order"
              disabled={selectedItemCount === 0}
              className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E6DEC8] bg-[#8A5634] text-[#FFFDF9] transition hover:bg-[#734527] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8A5634] dark:border-[#43352A]"
            >
              <ShoppingCart size={18} aria-hidden="true" />
              {selectedItemCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#C53939] px-1 text-[10px] font-extrabold text-white">
                  {selectedItemCount > 99 ? "99+" : selectedItemCount}
                </span>
              )}
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Menu categories"
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
          >
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={activeCategoryId === cat.id}
                onClick={() => setActiveCategoryId(cat.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  activeCategoryId === cat.id
                    ? "bg-[#8A5634] text-[#FFFDF9]"
                    : "bg-[#FAF3E6] dark:bg-[#2E241C] text-[#78695B] dark:text-[#E6D8C8] hover:text-[#2B1F17] border border-[#E6DEC8] dark:border-[#43352A]"
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {/* 2-Col Dish Cards Grid */}
          {menuQuery.isPending ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 animate-pulse">
              {[0, 1, 2, 3, 4, 5].map((idx) => (
                <div
                  key={idx}
                  className="h-[96px] rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9]"
                />
              ))}
            </div>
          ) : menuQuery.isError ? (
            <div className="rounded-2xl border border-[#F2C9C6] bg-[#FFFDF9] p-6 text-center space-y-2">
              <p className="text-xs font-bold text-[#C53939]">
                {extractWaiterApiErrorMessage(
                  menuQuery.error,
                  "Unable to load live menu catalog.",
                )}
              </p>
              <button
                type="button"
                onClick={() => void menuQuery.refetch()}
                className="px-[16px] py-2 rounded-xl bg-[#8A5634] text-[#FFFDF9] text-xs font-bold cursor-pointer"
              >
                Retry Menu
              </button>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] p-[32px] text-center text-xs font-medium text-[#78695B]">
              No dishes match your search or filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredItems.map((item) => {
                const qty = draftQtyByItemId[item.id] ?? 0;
                const veg = isMenuItemVeg(item);
                const soldOut = !item.available;

                return (
                  <div
                    key={item.id}
                    className={`bg-[#FFFDF9] dark:bg-[#251D17] rounded-2xl p-3.5 border flex items-center justify-between gap-3 transition ${
                      qty > 0
                        ? "border-[#8A5634] shadow-xs"
                        : soldOut
                          ? "border-[#E6DEC8] opacity-60"
                          : "border-[#E6DEC8] dark:border-[#43352A]"
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-[#E6DEC8] bg-[#FAF3E6] dark:border-[#43352A] dark:bg-[#2E241C] sm:h-16 sm:w-16">
                        <UtensilsCrossed
                          size={22}
                          className="absolute left-1/2 top-1/2 h-[22px] w-[22px] -translate-x-1/2 -translate-y-1/2 text-[#8A5634]"
                          aria-hidden="true"
                        />
                        {item.imageUrl && (
                          <img
                            src={item.imageUrl}
                            alt=""
                            loading="lazy"
                            onError={(event) => {
                              event.currentTarget.style.display = "none";
                            }}
                            className="absolute inset-0 h-full w-full object-cover"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            aria-label={veg ? "Vegetarian" : "Non-vegetarian"}
                            className={`w-3.5 h-3.5 rounded-[3px] border flex items-center justify-center shrink-0 ${
                              veg ? "border-[#2A7B46]" : "border-[#C53939]"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                veg ? "bg-[#2A7B46]" : "bg-[#C53939]"
                              }`}
                            />
                          </span>
                          <h4 className="text-xs sm:text-sm font-bold text-[#2B1F17] dark:text-[#F5EEE0] truncate">
                            {item.name}
                          </h4>
                        </div>
                        <p className="text-[11px] text-[#78695B] dark:text-[#BFAEA0] mt-0.5 truncate">
                          {item.categoryName ?? "Menu"}
                          {soldOut ? " • Sold Out" : ""}
                        </p>
                        <p className="text-sm font-extrabold text-[#8A5634] dark:text-[#E6D8C8] mt-1 font-mono tabular-nums">
                          {formatInr(item.price)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {qty > 0 ? (
                        <>
                          <button
                            type="button"
                            data-testid={`waiter-qty-dec-${item.id}`}
                            onClick={() => updateQty(item, -1)}
                            aria-label={`Decrease ${item.name}`}
                            disabled={submitMutation.isPending}
                            className="w-[32px] h-[32px] rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] font-bold text-[#2B1F17] dark:text-[#F5EEE0] inline-flex items-center justify-center cursor-pointer"
                          >
                            <Minus size={14} className="w-[14px] h-[14px]" aria-hidden="true" />
                          </button>
                          <span
                            data-testid={`waiter-qty-val-${item.id}`}
                            className="w-6 text-center text-xs font-extrabold font-mono text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums"
                          >
                            {qty}
                          </span>
                          <button
                            type="button"
                            data-testid={`waiter-qty-inc-${item.id}`}
                            onClick={() => updateQty(item, 1)}
                            aria-label={`Increase ${item.name}`}
                            disabled={soldOut || submitMutation.isPending}
                            className="w-[32px] h-[32px] rounded-xl bg-[#8A5634] text-[#FFFDF9] font-bold inline-flex items-center justify-center cursor-pointer"
                          >
                            <Plus size={14} className="w-[14px] h-[14px]" aria-hidden="true" />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          data-testid={`waiter-menu-item-${item.id}`}
                          disabled={soldOut || submitMutation.isPending}
                          onClick={() => updateQty(item, 1)}
                          className="px-3.5 py-2 rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] hover:bg-[#8A5634] text-[#2B1F17] dark:text-[#F5EEE0] hover:text-[#FFFDF9] border border-[#E6DEC8] dark:border-[#43352A] text-xs font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          + Add
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          </div>
        )}

        {/* Order review becomes a separate full-width view from the cart. */}
        <aside
          className={`space-y-[16px] rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] p-[16px] dark:border-[#43352A] dark:bg-[#251D17] ${
            showBasketView ? "" : "md:sticky md:top-20"
          }`}
        >
          <div className="flex items-center justify-between border-b border-[#E6DEC8] pb-3 dark:border-[#43352A]">
            <div className="flex min-w-0 items-center gap-2.5">
              {showBasketView && (
                <button
                  type="button"
                  onClick={() => setShowBasketView(false)}
                  aria-label="Back to menu"
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-[#E6DEC8] bg-[#FAF3E6] px-2.5 text-xs font-bold text-[#8A5634] dark:border-[#43352A] dark:bg-[#2E241C]"
                >
                  <ArrowLeft size={15} aria-hidden="true" />
                  Menu
                </button>
              )}
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                  {showBasketView ? "Review order" : "KOT Order Basket"}
                </h3>
                <p className="text-[11px] text-[#78695B] dark:text-[#BFAEA0]">
                  {showBasketView
                    ? `Table ${selectedTable?.tableCode ?? targetTableCode} | ${selectedItemCount} items`
                    : isOccupied && selectedTable?.orderNumber
                      ? `Appending to #${selectedTable.orderNumber}`
                      : "Fires directly to Kitchen QUEUED"}
                </p>
              </div>
            </div>
            {selectedEntries.length > 0 && (
              <button
                type="button"
                onClick={() => setDraftQtyByItemId({})}
                className="text-xs font-semibold text-[#C53939] hover:underline py-1 px-2 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          <div
            className={`space-y-2.5 ${
              showBasketView ? "" : "max-h-64 overflow-y-auto md:max-h-80"
            }`}
          >
            {selectedEntries.length === 0 ? (
              <p className="text-xs text-[#78695B] text-center py-6">
                No items selected yet.
              </p>
            ) : (
              selectedEntries.map(([itemId, qty]) => {
                const item = menuById.get(itemId);
                if (!item) return null;
                return (
                  <div
                    key={itemId}
                    className="p-2.5 rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-2 text-xs"
                  >
                    <span
                      className={`min-w-0 flex-1 font-bold text-[#2B1F17] dark:text-[#F5EEE0] ${
                        showBasketView ? "whitespace-normal break-words" : "truncate"
                      }`}
                    >
                      {qty}× {item.name}
                    </span>
                    <span className="font-mono font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] shrink-0 tabular-nums">
                      {formatInr(item.price * qty)}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          <div className="pt-3 border-t border-[#E6DEC8] dark:border-[#43352A] space-y-2 text-xs">
            <div className="flex justify-between text-[#78695B] dark:text-[#BFAEA0]">
              <span>Subtotal</span>
              <span className="font-mono font-semibold text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums">
                {formatInr(basketSubtotal)}
              </span>
            </div>
            <div className="flex justify-between text-[#78695B] dark:text-[#BFAEA0]">
              <span>Taxes (CGST/SGST)</span>
              <span className="font-mono font-semibold text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums">
                {formatInr(basketTax)}
              </span>
            </div>
            <div className="flex justify-between text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] pt-1">
              <span>Total Payable</span>
              <span className="font-mono tabular-nums">
                {formatInr(basketTotal)}
              </span>
            </div>
          </div>

          {isOccupied && selectedTable && (
            <p className="rounded-xl bg-[#FAF3E6] border border-[#E6DEC8] p-2.5 text-[11px] font-semibold text-[#78695B]">
              This submission creates a separate order round for {selectedTable.tableCode}.
            </p>
          )}

          <button
            type="button"
            data-testid="waiter-submit-order-btn"
            disabled={
              selectedEntries.length === 0 ||
              !selectedTable ||
              submitMutation.isPending
            }
            onClick={() => submitMutation.mutate()}
            className="w-full py-3.5 px-[16px] rounded-xl bg-[#8A5634] hover:bg-[#734527] active:scale-[0.99] text-[#FFFDF9] font-extrabold text-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Send size={16} className="w-[16px] h-[16px]" aria-hidden="true" />
            <span>
              {submitMutation.isPending
                ? "Sending..."
                : isOccupied
                  ? "Send New Round to Kitchen"
                  : "Send Order to Kitchen"}
            </span>
          </button>
        </aside>
      </div>
    </section>
  );
}

export default WaiterMenuView;
