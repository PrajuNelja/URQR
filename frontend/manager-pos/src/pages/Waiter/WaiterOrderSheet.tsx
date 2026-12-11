import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ChefHat,
  Leaf,
  Minus,
  Plus,
  Search,
  Send,
  ShoppingBag,
  UtensilsCrossed,
  X,
} from "lucide-react";

import { Button } from "../../components/Buttons/Button";
import { formatInr } from "../Table_Management/Types/Orders";
import { inferDietaryTags } from "../Table_Management/Components/MenuManagement/menuFilterOptions";
import { FLOOR_STATE_META, getOrderSourceMeta } from "./floorStatusConfig";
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
  markOrderServed,
  mergeOrderLineItems,
  type LiveTableStatusDto,
  type WaiterMenuItem,
} from "./waiterApi";

export interface WaiterOrderSheetProps {
  table: LiveTableStatusDto | null;
  onClose: () => void;
  onOrderSuccess?: (message: string) => void;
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

export function WaiterOrderSheet({
  table,
  onClose,
  onOrderSuccess,
}: WaiterOrderSheetProps) {
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategoryId, setActiveCategoryId] = useState<string>("ALL");
  const [vegOnly, setVegOnly] = useState(false);
  const [draftQtyByItemId, setDraftQtyByItemId] = useState<Record<string, number>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [activeTableSessionKey, setActiveTableSessionKey] = useState<string | null>(null);

  const idempotencyRef = useRef<{ signature: string; key: string } | null>(null);

  const currentSessionKey = table
    ? `${table.tableCode}:${table.orderId ?? "FREE"}`
    : null;

  if (currentSessionKey !== activeTableSessionKey) {
    setActiveTableSessionKey(currentSessionKey);
    setDraftQtyByItemId({});
    setSubmitError(null);
    setSearchQuery("");
    setActiveCategoryId("ALL");
  }

  const isOccupied = Boolean(table?.orderId && table.floorState !== "FREE");
  const orderId = isOccupied ? table?.orderId ?? null : null;

  const orderDetailQuery = useQuery({
    queryKey: [...WAITER_ORDER_DETAIL_KEY, orderId],
    enabled: Boolean(orderId),
    queryFn: ({ signal }) => fetchWaiterOrderDetail(orderId!, signal),
  });

  const existingOrder = orderDetailQuery.data;
  const resolvedOrderStatus =
    existingOrder?.status ?? table?.orderStatus ?? (isOccupied ? "OPEN" : null);
  const resolvedPaymentStatus =
    existingOrder?.paymentStatus ?? table?.paymentStatus ?? null;
  const resolvedKitchenStatus =
    existingOrder?.kitchenStatus ?? table?.kitchenStatus ?? null;
  const canEditOrder =
    !isOccupied ||
    (resolvedOrderStatus === "OPEN" &&
      (resolvedPaymentStatus === null || resolvedPaymentStatus === "UNPAID"));

  const menuQuery = useQuery({
    queryKey: WAITER_MENU_ITEMS_KEY,
    enabled: Boolean(table) && canEditOrder,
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
    const list = Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return [{ id: "ALL", name: "All" }, ...list];
  }, [menuItems]);

  const filteredItems = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (activeCategoryId !== "ALL" && item.categoryId !== activeCategoryId) {
        return false;
      }
      if (vegOnly && !isMenuItemVeg(item)) {
        return false;
      }
      if (needle) {
        const hay = `${item.name} ${item.categoryName ?? ""}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [menuItems, activeCategoryId, vegOnly, searchQuery]);

  const selectedEntries = useMemo(
    () =>
      Object.entries(draftQtyByItemId).filter(
        ([, qty]) => Number.isInteger(qty) && qty > 0,
      ),
    [draftQtyByItemId],
  );

  const selectedCount = useMemo(
    () => selectedEntries.reduce((sum, [, qty]) => sum + qty, 0),
    [selectedEntries],
  );

  const selectedSubtotal = useMemo(() => {
    const priceById = new Map(menuItems.map((item) => [item.id, item.price]));
    return selectedEntries.reduce(
      (sum, [itemId, qty]) => sum + (priceById.get(itemId) ?? 0) * qty,
      0,
    );
  }, [menuItems, selectedEntries]);

  const existingLines = useMemo(() => {
    if (existingOrder?.items && existingOrder.items.length > 0) {
      return existingOrder.items;
    }
    if (table?.items && table.items.length > 0) {
      return table.items.map((line, index) => ({
        id: line.id ?? `${table.tableCode}-line-${index}`,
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
  }, [existingOrder, table]);

  const invalidateFloorQueries = async () => {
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
  };

  const submitOrderMutation = useMutation({
    mutationFn: async () => {
      if (!table) throw new Error("Select a table first.");

      if (!isOccupied || !orderId) {
        const items = selectedEntries.map(([menuItemId, quantity]) => ({
          menuItemId,
          quantity,
        }));
        const signature = `create:${table.tableCode}:${JSON.stringify(items)}`;
        if (
          !idempotencyRef.current ||
          idempotencyRef.current.signature !== signature
        ) {
          idempotencyRef.current = {
            signature,
            key: buildIdempotencyKey(`waiter-${table.tableCode}`),
          };
        }
        return createWaiterOrder(
          {
            orderType: "DINE_IN",
            tableCode: table.tableCode,
            items,
            payments: [],
          },
          idempotencyRef.current.key,
        );
      }

      const mergedItems = mergeOrderLineItems(existingLines, draftQtyByItemId);
      if (mergedItems.length === 0) {
        throw new Error(
          "Unable to merge existing order items without menu item IDs.",
        );
      }
      return appendWaiterOrderItems(orderId, mergedItems);
    },
    onSuccess: async (savedOrder) => {
      idempotencyRef.current = null;
      setSubmitError(null);
      setDraftQtyByItemId({});
      await invalidateFloorQueries();
      const actionLabel = isOccupied ? "updated" : "sent to kitchen";
      onOrderSuccess?.(
        `Table ${table?.tableCode ?? ""} · #${savedOrder.orderNumber} ${actionLabel}.`,
      );
      onClose();
    },
    onError: (err) => {
      setSubmitError(
        extractWaiterApiErrorMessage(err, "Failed to submit order to kitchen."),
      );
    },
  });

  const markServedMutation = useMutation({
    mutationFn: async (targetOrderId: string) => markOrderServed(targetOrderId),
    onSuccess: async (ticket) => {
      setSubmitError(null);
      await invalidateFloorQueries();
      onOrderSuccess?.(
        `Table ${table?.tableCode ?? ""} · #${ticket.orderNumber} marked Served.`,
      );
      onClose();
    },
    onError: (err) => {
      setSubmitError(
        extractWaiterApiErrorMessage(err, "Failed to mark order as served."),
      );
    },
  });

  const adjustItemQty = (item: WaiterMenuItem, delta: number) => {
    if (!item.available && delta > 0) return;
    setSubmitError(null);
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

  if (!table) {
    return (
      <aside
        aria-label="Table order details"
        className="hidden md:flex md:w-[340px] lg:w-[400px] shrink-0 flex-col items-center justify-center rounded-2xl border border-dashed border-[#D9CDB8] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] p-6 text-center min-h-[420px]"
      >
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E4D8C3] dark:border-[#43352A] text-[#8B5E3C] mb-3">
          <UtensilsCrossed className="h-6 w-6" aria-hidden="true" />
        </div>
        <h3
          className="text-lg font-bold text-[#3B2A1E] dark:text-[#F5EEE0]"
          style={{ fontFamily: "Newsreader, Georgia, serif" }}
        >
          Select a Table
        </h3>
        <p className="mt-1.5 text-xs leading-relaxed text-[#7A6A5A] dark:text-[#BFAEA0] max-w-[240px]">
          Tap any Free table to start a new dine-in order, or tap an active table to inspect lines and add items.
        </p>
      </aside>
    );
  }

  const stateMeta = FLOOR_STATE_META[table.floorState];
  const sourceMeta = getOrderSourceMeta(
    existingOrder?.orderSource ?? table.orderSource,
  );
  const displayOrderNumber = existingOrder?.orderNumber ?? table.orderNumber;
  const displayGrandTotal = existingOrder?.grandTotal ?? table.grandTotal;
  const isBusy = submitOrderMutation.isPending || markServedMutation.isPending;

  return (
    <aside
      data-testid="waiter-order-sheet"
      role="dialog"
      aria-modal="true"
      aria-label={`Order sheet for ${table.tableCode}`}
      className="fixed inset-0 z-50 flex flex-col w-full max-w-full overflow-hidden bg-[#FFFDF8] dark:bg-[#251D17] text-[#3B2A1E] dark:text-[#F5EEE0] md:static md:z-auto md:inset-auto md:w-[350px] lg:w-[410px] md:shrink-0 md:rounded-2xl md:border md:border-[#E4D8C3] md:dark:border-[#43352A] md:shadow-md md:max-h-[calc(100dvh-132px)]"
    >
      {/* Sheet Header */}
      <header className="shrink-0 px-4 py-3.5 border-b border-[#E4D8C3] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className="text-lg font-bold text-[#3B2A1E] dark:text-[#F5EEE0]"
              style={{ fontFamily: "Newsreader, Georgia, serif" }}
            >
              {table.tableCode}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${stateMeta.badgeClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${stateMeta.dotClass}`} />
              {stateMeta.label}
            </span>
            {sourceMeta && (
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${sourceMeta.badgeClass}`}
              >
                {sourceMeta.label}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#7A6A5A] dark:text-[#BFAEA0] truncate">
            {table.tableLabel}
            {displayOrderNumber ? ` · #${displayOrderNumber}` : " · New Dine-In Order"}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close table order sheet"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] text-[#5C3D26] dark:text-[#F5EEE0] hover:bg-[#F5EEE0] dark:hover:bg-[#382A20] cursor-pointer"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 py-3.5 flex flex-col gap-4">
        {/* Existing Order Lines (when table is occupied) */}
        {isOccupied && (
          <section
            aria-label="Current table order"
            className="rounded-xl border border-[#E4D8C3] dark:border-[#43352A] bg-[#FAF3E6]/70 dark:bg-[#2E241C]/65 p-3 flex flex-col gap-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <ShoppingBag className="h-4 w-4 text-[#8B5E3C]" aria-hidden="true" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#5C3D26] dark:text-[#F5EEE0]">
                  Current Order ({existingLines.reduce((s, l) => s + l.quantity, 0)} items)
                </h3>
              </div>
              <span className="font-mono text-sm font-bold text-[#3B2A1E] dark:text-[#F5EEE0] tabular-nums">
                {formatInr(displayGrandTotal)}
              </span>
            </div>

            {orderDetailQuery.isPending && existingLines.length === 0 ? (
              <div className="flex flex-col gap-2 animate-pulse" role="status">
                <div className="h-8 rounded-lg bg-[#E4D8C3]/50" />
                <div className="h-8 rounded-lg bg-[#E4D8C3]/50" />
              </div>
            ) : orderDetailQuery.isError && existingLines.length === 0 ? (
              <p className="text-xs font-semibold text-[#B91C1C]">
                {extractWaiterApiErrorMessage(
                  orderDetailQuery.error,
                  "Unable to load existing order items.",
                )}
              </p>
            ) : existingLines.length === 0 ? (
              <p className="text-xs text-[#7A6A5A] dark:text-[#BFAEA0]">
                No order lines found yet.
              </p>
            ) : (
              <ul className="divide-y divide-[#E4D8C3]/80 dark:divide-[#43352A] rounded-lg border border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] px-3 py-1">
                {existingLines.map((line) => (
                  <li
                    key={line.id}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1 flex items-center gap-2">
                      <span className="inline-flex items-center justify-center rounded bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E4D8C3] dark:border-[#43352A] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#8B5E3C] shrink-0">
                        {line.quantity}×
                      </span>
                      <span className="font-semibold text-[#3B2A1E] dark:text-[#F5EEE0] truncate">
                        {line.name}
                      </span>
                    </div>
                    <span className="font-mono font-semibold text-[#3B2A1E] dark:text-[#F5EEE0] shrink-0 tabular-nums">
                      {formatInr(line.lineTotal)}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {resolvedKitchenStatus === "READY" && orderId && (
              <Button
                type="button"
                variant="primary"
                fullWidth
                data-testid="waiter-sheet-mark-served-btn"
                disabled={isBusy}
                isLoading={markServedMutation.isPending}
                onClick={() => markServedMutation.mutate(orderId)}
                leftIcon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                className="!min-h-[44px] !bg-[#3F6B3A] hover:!bg-[#284724] !border-[#3F6B3A]"
              >
                Mark Served
              </Button>
            )}
          </section>
        )}

        {/* Menu Picker (for Free table OR adding items to unpaid OPEN order) */}
        {canEditOrder ? (
          <section aria-label="Menu picker" className="flex flex-col gap-3 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#5C3D26] dark:text-[#F5EEE0] flex items-center gap-1.5">
                <ChefHat className="h-4 w-4 text-[#8B5E3C]" aria-hidden="true" />
                <span>{isOccupied ? "Add Items to Order" : "Select Menu Items"}</span>
              </h3>

              <button
                type="button"
                aria-pressed={vegOnly}
                onClick={() => setVegOnly((prev) => !prev)}
                className={`min-h-[38px] px-3 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  vegOnly
                    ? "bg-[#EEF3E8] border-[#3F6B3A] text-[#284724]"
                    : "bg-[#FAF3E6] dark:bg-[#2E241C] border-[#E4D8C3] dark:border-[#43352A] text-[#5C3D26] dark:text-[#F5EEE0]"
                }`}
              >
                <Leaf
                  className={`h-3.5 w-3.5 ${
                    vegOnly ? "text-[#3F6B3A]" : "text-[#7A6A5A]"
                  }`}
                  aria-hidden="true"
                />
                <span>Veg Only</span>
              </button>
            </div>

            {/* Search Menu */}
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7A6A5A]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search dishes..."
                aria-label="Search menu items"
                className="w-full min-h-[44px] rounded-xl border border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFFFF] dark:bg-[#1F1813] pl-9 pr-9 text-sm text-[#3B2A1E] dark:text-[#F5EEE0] placeholder:text-[#7A6A5A] focus:border-[#8B5E3C] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear dish search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg flex items-center justify-center text-[#7A6A5A] hover:text-[#3B2A1E] cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Category Tabs (horizontal scroll contained inside picker) */}
            <div
              role="tablist"
              aria-label="Menu categories"
              className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full"
            >
              {categories.map((cat) => {
                const isActive = activeCategoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveCategoryId(cat.id)}
                    className={`min-h-[40px] shrink-0 px-3 rounded-full border text-xs font-semibold cursor-pointer transition-colors ${
                      isActive
                        ? "bg-[#5C3D26] border-[#5C3D26] text-white"
                        : "bg-[#FAF3E6] dark:bg-[#2E241C] border-[#E4D8C3] dark:border-[#43352A] text-[#5C3D26] dark:text-[#F5EEE0] hover:border-[#8B5E3C]"
                    }`}
                  >
                    {cat.name}
                  </button>
                );
              })}
            </div>

            {/* Menu Items List */}
            {menuQuery.isPending ? (
              <div className="flex flex-col gap-2.5 animate-pulse" role="status">
                {[0, 1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="h-16 rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C]"
                  />
                ))}
              </div>
            ) : menuQuery.isError ? (
              <div className="rounded-xl border border-[#FCA5A5] bg-[#FEE2E2]/60 p-4 text-center flex flex-col items-center gap-2">
                <p className="text-xs font-semibold text-[#B91C1C]">
                  {extractWaiterApiErrorMessage(
                    menuQuery.error,
                    "Unable to load live menu items.",
                  )}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void menuQuery.refetch()}
                >
                  Retry Menu
                </Button>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#E4D8C3] dark:border-[#43352A] bg-[#FAF3E6]/60 dark:bg-[#2E241C]/60 p-5 text-center text-xs text-[#7A6A5A] dark:text-[#BFAEA0]">
                No dishes match your current filter.
              </div>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {filteredItems.map((item) => {
                  const qty = draftQtyByItemId[item.id] ?? 0;
                  const veg = isMenuItemVeg(item);
                  const soldOut = !item.available;

                  return (
                    <li
                      key={item.id}
                      className={`rounded-xl border p-2.5 flex items-center justify-between gap-2.5 transition-colors ${
                        qty > 0
                          ? "border-[#8B5E3C] bg-[#FAF3E6] dark:bg-[#2E241C]"
                          : soldOut
                            ? "border-[#E4D8C3] bg-[#FAF3E6]/40 opacity-65"
                            : "border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17]"
                      }`}
                    >
                      <button
                        type="button"
                        data-testid={`waiter-menu-item-${item.id}`}
                        disabled={soldOut || isBusy}
                        onClick={() => adjustItemQty(item, 1)}
                        className="min-w-0 flex-1 text-left flex items-start gap-2.5 min-h-[44px] py-1 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <span
                          aria-label={veg ? "Vegetarian" : "Non-vegetarian"}
                          className={`mt-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border ${
                            veg ? "border-[#3F6B3A]" : "border-[#B91C1C]"
                          }`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${
                              veg ? "bg-[#3F6B3A]" : "bg-[#B91C1C]"
                            }`}
                          />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-[#3B2A1E] dark:text-[#F5EEE0] leading-snug break-words">
                            {item.name}
                          </p>
                          <div className="mt-0.5 flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-bold text-[#5C3D26] dark:text-[#E6D8C8] tabular-nums">
                              {formatInr(item.price)}
                            </span>
                            {soldOut && (
                              <span className="px-1.5 py-0.5 rounded bg-[#FEE2E2] text-[#B91C1C] text-[10px] font-bold uppercase">
                                Sold Out
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      {/* +/- Quantity Controls */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        {qty > 0 && (
                          <>
                            <button
                              type="button"
                              data-testid={`waiter-qty-dec-${item.id}`}
                              aria-label={`Decrease ${item.name}`}
                              disabled={isBusy}
                              onClick={() => adjustItemQty(item, -1)}
                              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#D9CDB8] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] text-[#3B2A1E] dark:text-[#F5EEE0] hover:bg-[#F2E5D2] cursor-pointer"
                            >
                              <Minus className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <span
                              data-testid={`waiter-qty-val-${item.id}`}
                              className="min-w-[24px] text-center font-mono text-sm font-bold tabular-nums"
                            >
                              {qty}
                            </span>
                          </>
                        )}
                        <button
                          type="button"
                          data-testid={`waiter-qty-inc-${item.id}`}
                          aria-label={`Add ${item.name}`}
                          disabled={soldOut || isBusy}
                          onClick={() => adjustItemQty(item, 1)}
                          className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border font-bold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors ${
                            qty > 0
                              ? "bg-[#8B5E3C] border-[#8B5E3C] text-white"
                              : "bg-[#FAF3E6] dark:bg-[#2E241C] border-[#E4D8C3] dark:border-[#43352A] text-[#5C3D26] dark:text-[#F5EEE0] hover:bg-[#8B5E3C] hover:text-white"
                          }`}
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ) : (
          <div className="rounded-xl border border-[#F3C68F] bg-[#FDF1E1] p-3.5 text-xs font-medium text-[#92400E]">
            This order already has recorded payments ({resolvedPaymentStatus}). Additional items should be placed as a new order or settled by the cashier.
          </div>
        )}
      </div>

      {/* Sticky Footer CTA */}
      {canEditOrder && (
        <footer className="shrink-0 border-t border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] px-4 py-3 flex flex-col gap-2">
          {submitError && (
            <p
              role="alert"
              data-testid="waiter-order-error"
              className="rounded-lg bg-[#FEE2E2] px-3 py-2 text-xs font-semibold text-[#B91C1C]"
            >
              {submitError}
            </p>
          )}

          <div className="flex items-center justify-between text-xs text-[#7A6A5A] dark:text-[#BFAEA0]">
            <span>
              {selectedCount > 0
                ? `${selectedCount} item${selectedCount === 1 ? "" : "s"} selected`
                : "Tap dishes above to add"}
            </span>
            {selectedCount > 0 && (
              <span className="font-mono font-bold text-sm text-[#3B2A1E] dark:text-[#F5EEE0] tabular-nums">
                + {formatInr(selectedSubtotal)}
              </span>
            )}
          </div>

          <Button
            type="button"
            variant="primary"
            fullWidth
            data-testid="waiter-submit-order-btn"
            disabled={selectedCount === 0 || isBusy}
            isLoading={submitOrderMutation.isPending}
            onClick={() => submitOrderMutation.mutate()}
            leftIcon={<Send className="h-4 w-4" aria-hidden="true" />}
            className="!min-h-[48px] !rounded-xl !bg-[#5C3D26] hover:!bg-[#4A301E] !text-white"
          >
            {isOccupied ? "Add Items to Kitchen" : "Send to Kitchen"}
          </Button>
        </footer>
      )}
    </aside>
  );
}

export default WaiterOrderSheet;
