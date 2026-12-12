import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Minus, Plus, Search, Send, X } from "lucide-react";

import { formatInr } from "../Table_Management/Types/Orders";
import { inferDietaryTags } from "../Table_Management/Components/MenuManagement/menuFilterOptions";
import {
  WAITER_LIVE_TABLES_KEY,
  WAITER_MENU_ITEMS_KEY,
  WAITER_ORDER_DETAIL_KEY,
  WAITER_READY_TICKETS_KEY,
  appendWaiterOrderItems,
  createWaiterOrder,
  extractWaiterApiErrorMessage,
  fetchWaiterMenuItems,
  fetchWaiterOrderDetail,
  mergeOrderLineItems,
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
  const [activeCategoryId, setActiveCategoryId] = useState<string>("ALL");
  const [draftQtyByItemId, setDraftQtyByItemId] = useState<Record<string, number>>({});
  const idempotencyRef = useRef<{ signature: string; key: string } | null>(null);

  const selectedTable = useMemo(
    () =>
      tables.find((t) => t.tableCode === targetTableCode) ?? tables[0] ?? null,
    [tables, targetTableCode],
  );

  const isOccupied = Boolean(
    selectedTable?.orderId && selectedTable.floorState !== "FREE",
  );
  const orderId = isOccupied ? selectedTable?.orderId ?? null : null;

  const menuQuery = useQuery({
    queryKey: WAITER_MENU_ITEMS_KEY,
    staleTime: 60_000,
    queryFn: ({ signal }) => fetchWaiterMenuItems(signal),
  });

  const orderDetailQuery = useQuery({
    queryKey: [...WAITER_ORDER_DETAIL_KEY, orderId],
    enabled: Boolean(orderId),
    queryFn: ({ signal }) => fetchWaiterOrderDetail(orderId!, signal),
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
    return menuItems.filter((item) => {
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
    });
  }, [menuItems, activeCategoryId, vegFilter, searchQuery]);

  const selectedEntries = useMemo(
    () =>
      Object.entries(draftQtyByItemId).filter(
        ([, qty]) => Number.isInteger(qty) && qty > 0,
      ),
    [draftQtyByItemId],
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

  const existingOrder = orderDetailQuery.data;
  const resolvedOrderStatus =
    existingOrder?.status ??
    selectedTable?.orderStatus ??
    (isOccupied ? "OPEN" : null);
  const resolvedPaymentStatus =
    existingOrder?.paymentStatus ?? selectedTable?.paymentStatus ?? null;
  const canEditTargetOrder =
    Boolean(selectedTable) &&
    (!isOccupied ||
      (resolvedOrderStatus === "OPEN" &&
        (resolvedPaymentStatus === null || resolvedPaymentStatus === "UNPAID")));

  const existingLines = useMemo(() => {
    if (existingOrder?.items && existingOrder.items.length > 0) {
      return existingOrder.items;
    }
    if (selectedTable?.items && selectedTable.items.length > 0) {
      return selectedTable.items.map((line, index) => ({
        id: line.id ?? `${selectedTable.tableCode}-line-${index}`,
        menuItemId: line.menuItemId ?? null,
        name: line.name,
        price: line.price ?? 0,
        quantity: line.quantity,
        discount: 0,
        cgst: 0,
        sgst: 0,
        vat: 0,
        lineTotal: line.lineTotal ?? (line.price ?? 0) * line.quantity,
      }));
    }
    return [];
  }, [existingOrder, selectedTable]);

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!selectedTable) throw new Error("Select a target table first.");
      if (!canEditTargetOrder) {
        throw new Error(
          `Table ${selectedTable.tableCode} order has payment status ${resolvedPaymentStatus} and cannot be edited.`,
        );
      }

      if (!isOccupied || !orderId) {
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
      }

      const mergedItems = mergeOrderLineItems(existingLines, draftQtyByItemId);
      if (mergedItems.length === 0) {
        throw new Error("Unable to merge existing order lines.");
      }
      return appendWaiterOrderItems(orderId, mergedItems);
    },
    onSuccess: async (savedOrder) => {
      idempotencyRef.current = null;
      setDraftQtyByItemId({});
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_READY_TICKETS_KEY }),
        ...(orderId
          ? [
              queryClient.invalidateQueries({
                queryKey: [...WAITER_ORDER_DETAIL_KEY, orderId],
              }),
            ]
          : []),
      ]);
      onOrderSuccess(
        `Order sent to Kitchen for ${selectedTable?.tableCode ?? ""} (#${savedOrder.orderNumber})!`,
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
      {/* Top Bar: Back to Floor + Heading + Target Table Dropdown */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onBackToFloor}
              className="px-3.5 py-2 rounded-xl bg-[#FFFDF9] dark:bg-[#251D17] hover:bg-[#F5ECE4] text-[#2B1F17] dark:text-[#F5EEE0] border border-[#E6DEC8] dark:border-[#43352A] text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <ArrowLeft size={16} className="w-[16px] h-[16px]" aria-hidden="true" />
              <span>Floor</span>
            </button>
            <h2 className="text-lg sm:text-2xl font-bold text-[#2B1F17] dark:text-[#F5EEE0] tracking-tight">
              Menu &amp; KOT Order
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-[#78695B] dark:text-[#BFAEA0] mt-1">
            Select dishes to fire a new KOT or append items to an active table order.
          </p>
        </div>

        <label className="flex items-center justify-between sm:justify-start gap-2 bg-[#FFFDF9] dark:bg-[#251D17] px-3.5 py-2.5 rounded-2xl border border-[#E6DEC8] dark:border-[#43352A] shrink-0">
          <span className="text-xs font-bold text-[#78695B] dark:text-[#BFAEA0]">
            Target Table:
          </span>
          <select
            aria-label="Target dining table"
            value={selectedTable?.tableCode ?? ""}
            onChange={(e) => setTargetTableCode(e.target.value)}
            className="text-xs sm:text-sm font-extrabold text-[#8A5634] dark:text-[#E6D8C8] bg-transparent focus:outline-none cursor-pointer"
          >
            {tables.map((t) => (
              <option key={t.tableId} value={t.tableCode}>
                {t.tableCode} — {t.tableLabel}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Main 3-Column Split: Left 2 Cols Catalog | Right 1 Col KOT Order Basket */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-[16px] sm:gap-5 items-start">
        <div className="md:col-span-2 space-y-3.5 sm:space-y-[16px] min-w-0">
          {/* Search + All/Veg/Non-Veg + Category Rail */}
          <div className="bg-[#FFFDF9] dark:bg-[#251D17] rounded-2xl p-3 sm:p-3.5 border border-[#E6DEC8] dark:border-[#43352A] space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search
                  size={16}
                  className="pointer-events-none w-[16px] h-[16px] text-[#78695B] absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search dishes..."
                  aria-label="Search menu dishes"
                  className="w-full pl-9 pr-[32px] py-2.5 rounded-xl bg-[#FAF3E6] dark:bg-[#1F1813] border border-[#E6DEC8] dark:border-[#43352A] text-xs sm:text-sm text-[#2B1F17] dark:text-[#F5EEE0] placeholder:text-[#78695B] focus:outline-none focus:border-[#8A5634]"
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
                role="group"
                aria-label="Dietary filter"
                className="inline-flex rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] p-1 border border-[#E6DEC8] dark:border-[#43352A] self-start"
              >
                {(
                  [
                    { key: "all", label: "All" },
                    { key: "veg", label: "Veg" },
                    { key: "nonveg", label: "Non-Veg" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={vegFilter === opt.key}
                    onClick={() => setVegFilter(opt.key)}
                    className={`px-3 py-1.5 rounded-lg text-xs transition cursor-pointer ${
                      vegFilter === opt.key
                        ? "font-bold bg-[#8A5634] text-[#FFFDF9]"
                        : "font-semibold text-[#78695B] dark:text-[#E6D8C8] hover:text-[#2B1F17]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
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
                    <div className="min-w-0">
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

        {/* Right Sticky Column: KOT Order Basket */}
        <aside className="bg-[#FFFDF9] dark:bg-[#251D17] rounded-2xl p-[16px] border border-[#E6DEC8] dark:border-[#43352A] space-y-[16px] md:sticky md:top-20">
          <div className="flex items-center justify-between border-b border-[#E6DEC8] dark:border-[#43352A] pb-3">
            <div>
              <h3 className="text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                KOT Order Basket
              </h3>
              <p className="text-[11px] text-[#78695B] dark:text-[#BFAEA0]">
                {isOccupied && selectedTable?.orderNumber
                  ? `Appending to #${selectedTable.orderNumber}`
                  : "Fires directly to Kitchen QUEUED"}
              </p>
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

          <div className="space-y-2.5 max-h-64 md:max-h-80 overflow-y-auto">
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
                    <span className="font-bold text-[#2B1F17] dark:text-[#F5EEE0] truncate">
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

          {!canEditTargetOrder && selectedTable && (
            <p className="rounded-xl bg-[#FEF6E7] border border-[#F3D9A4] p-2.5 text-[11px] font-semibold text-[#B56E18]">
              {selectedTable.tableCode} is settled/partial ({resolvedPaymentStatus}). Pick another table above.
            </p>
          )}

          <button
            type="button"
            data-testid="waiter-submit-order-btn"
            disabled={
              selectedEntries.length === 0 ||
              !canEditTargetOrder ||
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
                  ? "Add Items to Kitchen"
                  : "Send Order to Kitchen"}
            </span>
          </button>
        </aside>
      </div>
    </section>
  );
}

export default WaiterMenuView;
