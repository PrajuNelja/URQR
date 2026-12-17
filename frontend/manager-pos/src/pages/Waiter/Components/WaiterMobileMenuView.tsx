import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { inferDietaryTags } from "../../Table_Management/Components/MenuManagement/menuFilterOptions";
import { formatWaiterFloorChairLabel } from "../Config/WaiterMobileConfig";
import {
  WAITER_KITCHEN_TICKETS_KEY,
  WAITER_LIVE_TABLES_KEY,
  WAITER_MENU_ITEMS_KEY,
  WAITER_ORDER_DETAIL_KEY,
  WAITER_READY_TICKETS_KEY,
  WAITER_TABLE_ORDERS_KEY,
  createWaiterOrder,
  extractWaiterApiErrorMessage,
  fetchWaiterMenuItems,
} from "../Services/WaiterMobileApi";
import type {
  LiveTableStatusDto,
  VegFilterMode,
  WaiterMenuItem,
} from "../Types/waiterMobile.types";
import { WaiterMobileKotBasket } from "./WaiterMobileKotBasket";
import { WaiterMobileMenuCatalog } from "./WaiterMobileMenuCatalog";

export interface WaiterMobileMenuViewProps {
  chair: LiveTableStatusDto | null;
  chairCode: string;
  viewMode: "items" | "basket";
  returnTo: "floor" | "order";
  onBack: () => void;
  onOpenBasket: () => void;
  onBackToItems: () => void;
  onOrderCreated: (chairCode: string) => void;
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

export function WaiterMobileMenuView({
  chair,
  chairCode,
  viewMode,
  returnTo,
  onBack,
  onOpenBasket,
  onBackToItems,
  onOrderCreated,
  onOrderSuccess,
  onOrderError,
}: WaiterMobileMenuViewProps) {
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategoryId, setActiveCategoryId] = useState("ALL");
  const [vegFilter, setVegFilter] = useState<VegFilterMode>("all");
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const [draftQtyByItemId, setDraftQtyByItemId] = useState<Record<string, number>>({});
  const idempotencyRef = useRef<{ signature: string; key: string } | null>(null);

  const menuQuery = useQuery({
    queryKey: WAITER_MENU_ITEMS_KEY,
    queryFn: ({ signal }) => fetchWaiterMenuItems(signal),
    staleTime: 30_000,
  });

  const resolvedChairCode = chair?.chairCode ?? chair?.tableCode ?? chairCode;
  const menuItems = useMemo(() => menuQuery.data ?? [], [menuQuery.data]);
  const menuById = useMemo(
    () => new Map(menuItems.map((item) => [item.id, item])),
    [menuItems],
  );

  const categories = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of menuItems) {
      map.set(item.categoryId, item.categoryName?.trim() || item.categoryId);
    }
    return [
      { id: "ALL", name: "All" },
      ...Array.from(map.entries())
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    ];
  }, [menuItems]);

  const filteredItems = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (activeCategoryId !== "ALL" && item.categoryId !== activeCategoryId) {
        return false;
      }
      if (vegFilter === "veg" && !isMenuItemVeg(item)) return false;
      if (vegFilter === "nonveg" && isMenuItemVeg(item)) return false;
      if (needle) {
        const hay = `${item.name} ${item.categoryName ?? ""}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [menuItems, activeCategoryId, vegFilter, searchQuery]);

  const selectedEntries = useMemo(
    () => Object.entries(draftQtyByItemId).filter(([, qty]) => qty > 0),
    [draftQtyByItemId],
  );
  const totalSelectedCount = selectedEntries.reduce((sum, [, q]) => sum + q, 0);

  const basketSubtotal = selectedEntries.reduce((sum, [id, qty]) => {
    const item = menuById.get(id);
    if (!item) return sum;
    const discountRate = (item.discountPercent ?? 0) / 100;
    return sum + item.price * qty * (1 - discountRate);
  }, 0);

  const basketTax = selectedEntries.reduce((sum, [id, qty]) => {
    const item = menuById.get(id);
    if (!item) return sum;
    const discountRate = (item.discountPercent ?? 0) / 100;
    const taxable = item.price * qty * (1 - discountRate);
    const taxRate =
      ((item.cgstRate ?? 0) + (item.sgstRate ?? 0) + (item.vatRate ?? 0)) / 100;
    return sum + taxable * taxRate;
  }, 0);

  const basketTotal = basketSubtotal + basketTax;

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!resolvedChairCode) throw new Error("Select a dining chair first.");
      const addedItems = selectedEntries.map(([menuItemId, quantity]) => ({
        menuItemId,
        quantity,
      }));
      if (addedItems.length === 0) throw new Error("Add at least one item to order.");

      const signature = `mobile-menu-create:${resolvedChairCode}:${JSON.stringify(addedItems)}`;
      if (
        !idempotencyRef.current ||
        idempotencyRef.current.signature !== signature
      ) {
        idempotencyRef.current = {
          signature,
          key: buildIdempotencyKey(`waiter-mobile-${resolvedChairCode}`),
        };
      }

      return createWaiterOrder(
        {
          orderType: "DINE_IN",
          chairCode: resolvedChairCode,
          items: addedItems,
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
        `Order #${savedOrder.orderNumber} sent to Kitchen for ${formatWaiterFloorChairLabel(resolvedChairCode)}.`,
      );
      onOrderCreated(resolvedChairCode);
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

  if (viewMode === "basket") {
    return (
      <WaiterMobileKotBasket
        chairCode={resolvedChairCode}
        selectedEntries={selectedEntries}
        totalSelectedCount={totalSelectedCount}
        menuById={menuById}
        basketSubtotal={basketSubtotal}
        basketTax={basketTax}
        basketTotal={basketTotal}
        canSubmit={selectedEntries.length > 0 && Boolean(resolvedChairCode)}
        isSubmitting={submitMutation.isPending}
        onBackToMenu={onBackToItems}
        onClear={() => setDraftQtyByItemId({})}
        onUpdateQty={updateQty}
        onSubmit={() => submitMutation.mutate()}
      />
    );
  }

  return (
    <WaiterMobileMenuCatalog
      chairCode={resolvedChairCode}
      backLabel={returnTo === "order" ? "Order" : "Floor"}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      vegFilter={vegFilter}
      onVegFilterChange={setVegFilter}
      showFilterMenu={showFilterMenu}
      onToggleFilterMenu={() => setShowFilterMenu((prev) => !prev)}
      onCloseFilterMenu={() => setShowFilterMenu(false)}
      totalSelectedCount={totalSelectedCount}
      onBack={onBack}
      onOpenCart={onOpenBasket}
      categories={categories}
      activeCategoryId={activeCategoryId}
      onSelectCategory={setActiveCategoryId}
      filteredItems={filteredItems}
      draftQtyByItemId={draftQtyByItemId}
      isPending={menuQuery.isPending}
      isError={menuQuery.isError}
      error={menuQuery.error}
      isSubmitting={submitMutation.isPending}
      onRetry={() => void menuQuery.refetch()}
      onUpdateQty={updateQty}
      onResetFilters={() => {
        setSearchQuery("");
        setActiveCategoryId("ALL");
        setVegFilter("all");
      }}
    />
  );
}
