import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { AddonSelectionModal } from "../../../components/MenuManagement/AddonSelectionModal";
import { useAuthStore } from "../../../lib/authStore";
import { inferDietaryTags } from "../../Table_Management/Components/MenuManagement/menuFilterOptions";
import { useNetworkStatus } from "../../Table_Management/Hooks/useNetworkStatus";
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
import {
  readWaiterOfflineCache,
  writeWaiterOfflineCache,
} from "../Services/WaiterOfflineCache";
import {
  calculateAddonTotalDelta,
  expandOrderItemsWithAddonCounts,
  normalizeAddonCounts,
} from "../Services/WaiterTabletApiHelpers";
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
  const normalizedType = item.dietaryType?.trim().toUpperCase();
  if (normalizedType === "VEG") return true;
  if (normalizedType === "NON_VEG" || normalizedType === "NON-VEG") return false;
  if (typeof item.vegetarian === "boolean") return item.vegetarian;
  if (typeof item.veg === "boolean") return item.veg;
  if (typeof item.isVeg === "boolean") return item.isVeg;
  return inferDietaryTags(item.name, item.categoryName ?? undefined).includes("veg");
}

function matchesVegFilter(item: WaiterMenuItem, vegFilter: VegFilterMode): boolean {
  if (vegFilter === "all") return true;
  const normalizedType = item.dietaryType?.trim().toUpperCase();
  if (normalizedType === "ALL") return false;
  if (vegFilter === "veg") {
    if (normalizedType === "VEG") return true;
    if (normalizedType === "NON_VEG" || normalizedType === "NON-VEG") return false;
    return isMenuItemVeg(item);
  }
  if (normalizedType === "NON_VEG" || normalizedType === "NON-VEG") return true;
  if (normalizedType === "VEG") return false;
  return !isMenuItemVeg(item);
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
  const tenantId = useAuthStore((state) => state.tenantId);
  const isOnline = useNetworkStatus();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategoryId, setActiveCategoryId] = useState("ALL");
  const [vegFilter, setVegFilter] = useState<VegFilterMode>("all");
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const [draftQtyByItemId, setDraftQtyByItemId] = useState<Record<string, number>>({});
  const [addonCountsByItemId, setAddonCountsByItemId] = useState<
    Record<string, Record<string, number>>
  >({});
  const [notesByItemId, setNotesByItemId] = useState<Record<string, string>>({});
  const [comboSelectionsByItemId, setComboSelectionsByItemId] = useState<
    Record<string, Record<string, string>>
  >({});
  const [addonModalItem, setAddonModalItem] = useState<WaiterMenuItem | null>(null);
  const idempotencyRef = useRef<{ signature: string; key: string } | null>(null);

  const selectedAddonIdsByItemId = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const [itemId, counts] of Object.entries(addonCountsByItemId)) {
      const ids = Object.entries(counts)
        .filter(([, count]) => count > 0)
        .map(([id]) => id);
      if (ids.length > 0) {
        map[itemId] = ids;
      }
    }
    return map;
  }, [addonCountsByItemId]);

  const menuQuery = useQuery({
    queryKey: WAITER_MENU_ITEMS_KEY,
    enabled: isOnline,
    networkMode: "offlineFirst",
    queryFn: async ({ signal }) => {
      const items = await fetchWaiterMenuItems(signal);
      writeWaiterOfflineCache(tenantId, { menuItems: items });
      return items;
    },
    placeholderData: (prev) => prev ?? readWaiterOfflineCache(tenantId).menuItems,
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
      if (!matchesVegFilter(item, vegFilter)) return false;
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

  const { basketSubtotal, basketTax, basketTotal } = useMemo(() => {
    let sub = 0;
    let tax = 0;
    for (const [id, qty] of selectedEntries) {
      const item = menuById.get(id);
      if (!item) continue;
      const promo = item.promo;
      const addonTotalDelta = calculateAddonTotalDelta(
        item.addons ?? [],
        qty,
        addonCountsByItemId[id],
      );
      const comboUpgradePerUnit = promo?.isCombo
        ? (promo.comboChoiceGroups ?? []).reduce((sum, grp) => {
            const picked = comboSelectionsByItemId[id]?.[grp.id];
            const opt =
              grp.options.find((o) => o.menuItemId === picked) ??
              grp.options.find((o) => o.available) ??
              grp.options[0];
            return sum + Math.max(0, (opt?.priceDeltaPaise ?? 0) / 100);
          }, 0)
        : 0;
      let taxable = item.price * qty + addonTotalDelta + comboUpgradePerUnit * qty;
      if (promo?.promoApplied) {
        const promoUnits =
          promo.maxPromoQtyPerOrder != null
            ? Math.min(qty, Math.max(1, promo.maxPromoQtyPerOrder))
            : qty;
        const baseRupees = promo.basePricePaise / 100;
        const promoSavingsRupees = Math.max(0, promo.promoSavingsPaise / 100);
        taxable =
          Math.max(0, baseRupees * qty - promoSavingsRupees * promoUnits) +
          addonTotalDelta +
          comboUpgradePerUnit * qty;
      } else if (!promo) {
        const discountRate = Math.min(100, Math.max(0, item.discountPercent ?? 0)) / 100;
        taxable = taxable * (1 - discountRate);
      }
      const taxRate =
        ((item.cgstRate ?? 0) + (item.sgstRate ?? 0) + (item.vatRate ?? 0)) / 100;
      sub += taxable;
      tax += taxable * taxRate;
    }
    return {
      basketSubtotal: Number(sub.toFixed(2)),
      basketTax: Number(tax.toFixed(2)),
      basketTotal: Number((sub + tax).toFixed(2)),
    };
  }, [menuById, selectedEntries, addonCountsByItemId, comboSelectionsByItemId]);

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        throw new Error("Offline — orders cannot be placed until back online.");
      }
      if (!resolvedChairCode) throw new Error("Select a dining chair first.");
      const addedItems = selectedEntries.flatMap(([menuItemId, quantity]) => {
        const menuItem = menuById.get(menuItemId);
        const comboSelections = comboSelectionsByItemId[menuItemId];
        const expectedUnitPricePaise = menuItem?.promo?.effectiveUnitPricePaise;
        return expandOrderItemsWithAddonCounts(
          menuItemId,
          quantity,
          addonCountsByItemId[menuItemId],
          notesByItemId[menuItemId],
        ).map((line) => ({
          ...line,
          ...(comboSelections && Object.keys(comboSelections).length > 0
            ? { comboSelections }
            : {}),
          ...(expectedUnitPricePaise !== undefined ? { expectedUnitPricePaise } : {}),
        }));
      });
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
      setAddonCountsByItemId({});
      setComboSelectionsByItemId({});
      setNotesByItemId({});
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

  const applyQtyDelta = (item: WaiterMenuItem, delta: number) => {
    const current = draftQtyByItemId[item.id] ?? 0;
    const next = Math.max(0, Math.min(999, current + delta));
    setDraftQtyByItemId((prev) => {
      if (next === 0) {
        const rest = { ...prev };
        delete rest[item.id];
        return rest;
      }
      return { ...prev, [item.id]: next };
    });
    setAddonCountsByItemId((prev) => {
      if (!(item.id in prev)) return prev;
      if (next === 0) {
        const rest = { ...prev };
        delete rest[item.id];
        return rest;
      }
      const clamped = normalizeAddonCounts(prev[item.id], next);
      if (Object.keys(clamped).length === 0) {
        const rest = { ...prev };
        delete rest[item.id];
        return rest;
      }
      return { ...prev, [item.id]: clamped };
    });
    if (next === 0) {
      setNotesByItemId((prev) => {
        if (!(item.id in prev)) return prev;
        const rest = { ...prev };
        delete rest[item.id];
        return rest;
      });
    }
  };

  const updateQty = (item: WaiterMenuItem, delta: number) => {
    if ((!item.available || item.promo?.orderable === false) && delta > 0) return;
    const hasAvailableAddons = (item.addons ?? []).some(
      (addon) => addon.available !== false,
    );
    const isCombo = Boolean(item.promo?.isCombo);
    if (delta > 0 && (hasAvailableAddons || isCombo)) {
      setAddonModalItem(item);
      return;
    }
    applyQtyDelta(item, delta);
  };

  const modalInitialQty = addonModalItem
    ? Math.max(1, draftQtyByItemId[addonModalItem.id] ?? 1)
    : 1;
  const modalInitialAddonCounts = addonModalItem
    ? addonCountsByItemId[addonModalItem.id] ?? {}
    : {};
  const modalInitialNote = addonModalItem
    ? notesByItemId[addonModalItem.id] ?? ""
    : "";
  const modalConfirmLabel =
    addonModalItem && (draftQtyByItemId[addonModalItem.id] ?? 0) > 0
      ? "Update"
      : "Add";

  const handleModalConfirmSelection = ({
    quantity,
    addonCounts,
    comboSelections,
    note,
  }: {
    quantity: number;
    addonCounts: Record<string, number>;
    comboSelections?: Record<string, string>;
    note?: string;
  }) => {
    if (!addonModalItem) return;
    setDraftQtyByItemId((prev) => ({
      ...prev,
      [addonModalItem.id]: quantity,
    }));
    setAddonCountsByItemId((prev) => {
      const next = { ...prev };
      const clean = normalizeAddonCounts(addonCounts, quantity);
      if (Object.keys(clean).length > 0) {
        next[addonModalItem.id] = clean;
      } else {
        delete next[addonModalItem.id];
      }
      return next;
    });
    setComboSelectionsByItemId((prev) => {
      const next = { ...prev };
      if (comboSelections && Object.keys(comboSelections).length > 0) {
        next[addonModalItem.id] = comboSelections;
      } else {
        delete next[addonModalItem.id];
      }
      return next;
    });
    setNotesByItemId((prev) => {
      const next = { ...prev };
      if (note) {
        next[addonModalItem.id] = note;
      } else {
        delete next[addonModalItem.id];
      }
      return next;
    });
    setAddonModalItem(null);
  };

  if (viewMode === "basket") {
    return (
      <>
        <WaiterMobileKotBasket
          chairCode={resolvedChairCode}
          selectedEntries={selectedEntries}
          selectedAddonIdsByItemId={selectedAddonIdsByItemId}
          addonCountsByItemId={addonCountsByItemId}
          notesByItemId={notesByItemId}
          totalSelectedCount={totalSelectedCount}
          menuById={menuById}
          basketSubtotal={basketSubtotal}
          basketTax={basketTax}
          basketTotal={basketTotal}
          canSubmit={
            isOnline && selectedEntries.length > 0 && Boolean(resolvedChairCode)
          }
          isSubmitting={submitMutation.isPending}
          onBackToMenu={onBackToItems}
          onClear={() => {
            setDraftQtyByItemId({});
            setAddonCountsByItemId({});
            setNotesByItemId({});
          }}
          onUpdateQty={updateQty}
          onSubmit={() => submitMutation.mutate()}
        />
        <AddonSelectionModal
          isOpen={addonModalItem !== null}
          itemName={addonModalItem?.name ?? ""}
          basePrice={addonModalItem?.price ?? 0}
          imageUrl={addonModalItem?.imageUrl}
          isVeg={addonModalItem ? isMenuItemVeg(addonModalItem) : undefined}
          categoryName={addonModalItem?.categoryName}
          addons={addonModalItem?.addons ?? []}
          initialQuantity={modalInitialQty}
          initialAddonCounts={modalInitialAddonCounts}
          initialNote={modalInitialNote}
          confirmLabel={modalConfirmLabel}
          onClose={() => setAddonModalItem(null)}
          onConfirm={(selectedIds) => {
            if (!addonModalItem) return;
            const nextQty = Math.max(1, draftQtyByItemId[addonModalItem.id] ?? 1);
            setDraftQtyByItemId((prev) => ({
              ...prev,
              [addonModalItem.id]: nextQty,
            }));
            setAddonCountsByItemId((prev) => ({
              ...prev,
              [addonModalItem.id]: Object.fromEntries(
                selectedIds.map((id) => [id, nextQty]),
              ),
            }));
            setAddonModalItem(null);
          }}
          onConfirmSelection={handleModalConfirmSelection}
        />
      </>
    );
  }

  return (
    <>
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
        basketTotal={basketTotal}
        onBack={onBack}
        onOpenCart={onOpenBasket}
        categories={categories}
        activeCategoryId={activeCategoryId}
        onSelectCategory={setActiveCategoryId}
        filteredItems={filteredItems}
        draftQtyByItemId={draftQtyByItemId}
        addonCountsByItemId={addonCountsByItemId}
        notesByItemId={notesByItemId}
        isPending={isOnline && menuQuery.isPending}
        isError={isOnline && menuQuery.isError}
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
      <AddonSelectionModal
        isOpen={addonModalItem !== null}
        itemName={addonModalItem?.name ?? ""}
        basePrice={addonModalItem?.price ?? 0}
        promo={addonModalItem?.promo}
        imageUrl={addonModalItem?.imageUrl}
        isVeg={addonModalItem ? isMenuItemVeg(addonModalItem) : undefined}
        categoryName={addonModalItem?.categoryName}
        addons={addonModalItem?.addons ?? []}
        initialQuantity={modalInitialQty}
        initialAddonCounts={modalInitialAddonCounts}
        initialComboSelections={
          addonModalItem ? comboSelectionsByItemId[addonModalItem.id] : undefined
        }
        initialNote={modalInitialNote}
        confirmLabel={modalConfirmLabel}
        onClose={() => setAddonModalItem(null)}
        onConfirm={(selectedIds) => {
          if (!addonModalItem) return;
          const nextQty = Math.max(1, draftQtyByItemId[addonModalItem.id] ?? 1);
          setDraftQtyByItemId((prev) => ({
            ...prev,
            [addonModalItem.id]: nextQty,
          }));
          setAddonCountsByItemId((prev) => ({
            ...prev,
            [addonModalItem.id]: Object.fromEntries(
              selectedIds.map((id) => [id, nextQty]),
            ),
          }));
          setAddonModalItem(null);
        }}
        onConfirmSelection={handleModalConfirmSelection}
      />
    </>
  );
}
