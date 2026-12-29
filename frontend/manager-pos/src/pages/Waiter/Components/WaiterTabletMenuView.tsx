import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";

import { AddonSelectionModal } from "../../../components/MenuManagement/AddonSelectionModal";
import { useAuthStore } from "../../../lib/authStore";
import { LIVE_CHAIRS_KEY } from "../../../lib/chairsApi";

import { inferDietaryTags } from "../../Table_Management/Components/MenuManagement/menuFilterOptions";
import { useNetworkStatus } from "../../Table_Management/Hooks/useNetworkStatus";
import { formatWaiterFloorChairLabel } from "../Config/WaiterTabletFloorStatusConfig";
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
} from "../Services/WaiterTabletApi";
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
  VegFilterMode,
  WaiterMenuItem,
  WaiterMenuViewProps,
} from "../Types/waiterTablet.types";
import { WaiterTabletKotBasket } from "./WaiterTabletKotBasket";
import { WaiterTabletMenuCatalog } from "./WaiterTabletMenuCatalog";

export type { VegFilterMode, WaiterMenuViewProps };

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

export function WaiterMenuView({
  tables,
  initialTableCode,
  embedded = false,
  onBackToFloor,
  onOrderSuccess,
  onOrderError,
}: WaiterMenuViewProps) {
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((state) => state.tenantId);
  const isOnline = useNetworkStatus();

  const defaultTableCode =
    initialTableCode ??
    tables.find((t) => t.floorState === "FREE")?.tableCode ??
    tables[0]?.tableCode ??
    "";

  const [targetTableCode, setTargetTableCode] = useState<string>(defaultTableCode);
  const resolvedTableCode =
    embedded && initialTableCode ? initialTableCode : targetTableCode;
  const [searchQuery, setSearchQuery] = useState("");
  const [vegFilter, setVegFilter] = useState<VegFilterMode>("all");
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const [viewMode, setViewMode] = useState<"menu" | "cart">("menu");
  const [activeCategoryId, setActiveCategoryId] = useState<string>("ALL");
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

  const selectedTable = useMemo(
    () =>
      tables.find((t) => t.tableCode === resolvedTableCode) ?? tables[0] ?? null,
    [tables, resolvedTableCode],
  );

  const menuQuery = useQuery({
    queryKey: WAITER_MENU_ITEMS_KEY,
    enabled: isOnline,
    networkMode: "offlineFirst",
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const items = await fetchWaiterMenuItems(signal);
      writeWaiterOfflineCache(tenantId, { menuItems: items });
      return items;
    },
    placeholderData: (prev) => prev ?? readWaiterOfflineCache(tenantId).menuItems,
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
      if (!matchesVegFilter(item, vegFilter)) return false;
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

  const totalSelectedCount = useMemo(
    () => selectedEntries.reduce((sum, [, qty]) => sum + qty, 0),
    [selectedEntries],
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
      const promo = item.promo;
      const addonTotalDelta = calculateAddonTotalDelta(
        item.addons ?? [],
        qty,
        addonCountsByItemId[itemId],
      );
      const comboUpgradePerUnit = promo?.isCombo
        ? (promo.comboChoiceGroups ?? []).reduce((sum, grp) => {
            const picked = comboSelectionsByItemId[itemId]?.[grp.id];
            const opt =
              grp.options.find((o) => o.menuItemId === picked) ??
              grp.options.find((o) => o.available) ??
              grp.options[0];
            return sum + Math.max(0, (opt?.priceDeltaPaise ?? 0) / 100);
          }, 0)
        : 0;
      let net = item.price * qty + addonTotalDelta + comboUpgradePerUnit * qty;
      if (promo?.promoApplied) {
        const promoUnits =
          promo.maxPromoQtyPerOrder != null
            ? Math.min(qty, Math.max(1, promo.maxPromoQtyPerOrder))
            : qty;
        const baseRupees = promo.basePricePaise / 100;
        const promoSavingsRupees = Math.max(0, promo.promoSavingsPaise / 100);
        net =
          Math.max(0, baseRupees * qty - promoSavingsRupees * promoUnits) +
          addonTotalDelta +
          comboUpgradePerUnit * qty;
      } else if (!promo) {
        const discountRate =
          1 - Math.min(100, Math.max(0, item.discountPercent ?? 0)) / 100;
        net = net * discountRate;
      }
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
  }, [menuById, selectedEntries, addonCountsByItemId, comboSelectionsByItemId]);

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        throw new Error("Offline — orders cannot be placed until back online.");
      }
      if (!selectedTable) throw new Error("Select a chair first.");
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

      const signature = `menu-create:${selectedTable.tableCode}:${JSON.stringify(addedItems)}`;
      if (
        !idempotencyRef.current ||
        idempotencyRef.current.signature !== signature
      ) {
        idempotencyRef.current = {
          signature,
          key: buildIdempotencyKey(`waiter-${selectedTable.tableCode}`),
        };
      }
      const chairCode = selectedTable.chairCode ?? selectedTable.tableCode;
      return createWaiterOrder(
        {
          orderType: "DINE_IN",
          chairCode,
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
      setViewMode("menu");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_KITCHEN_TICKETS_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_READY_TICKETS_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_ORDER_DETAIL_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_TABLE_ORDERS_KEY }),
      ]);
      onOrderSuccess(
        `Order #${savedOrder.orderNumber} sent to Kitchen for ${
          selectedTable ? formatWaiterFloorChairLabel(selectedTable.tableCode) : "the chair"
        }.`,
      );
      if (!embedded) {
        onBackToFloor();
      }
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

  return (
    <section
      data-testid="waiter-menu-view"
      aria-label="Menu and KOT Order"
      className={`flex flex-col ${embedded ? "flex-1 min-h-0" : "gap-3.5 sm:gap-4"}`}
    >
      {!embedded && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onBackToFloor}
              aria-label="Back to Floor"
              className="w-10 h-10 rounded-xl bg-[#FFFDF9] dark:bg-[#251D17] hover:bg-[#F5ECE4] text-[#2B1F17] dark:text-[#F5EEE0] border border-[#E6DEC8] dark:border-[#43352A] inline-flex items-center justify-center transition shrink-0 cursor-pointer"
            >
              <ArrowLeft size={19} strokeWidth={2.2} aria-hidden="true" />
            </button>
            <h2 className="text-lg sm:text-2xl font-bold text-[#2B1F17] dark:text-[#F5EEE0] tracking-tight">
              Menu &amp; KOT Order
            </h2>
          </div>

          <label className="flex items-center justify-between sm:justify-start gap-2 bg-[#FFFDF9] dark:bg-[#251D17] px-3.5 py-2.5 rounded-2xl border border-[#E6DEC8] dark:border-[#43352A] shrink-0">
            <span className="text-xs font-bold text-[#78695B] dark:text-[#BFAEA0]">
              Chair:
            </span>
            <select
              aria-label="Target chair"
              value={selectedTable?.tableCode ?? ""}
              onChange={(e) => setTargetTableCode(e.target.value)}
              className="text-xs sm:text-sm font-extrabold text-[#8A5634] dark:text-[#E6D8C8] bg-transparent focus:outline-none cursor-pointer"
            >
              {tables.map((t) => (
                <option key={t.tableId} value={t.tableCode}>
                  {formatWaiterFloorChairLabel(t.tableCode)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {viewMode === "cart" ? (
        <div className={embedded ? "flex-1 min-h-0 flex flex-col" : "rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] dark:border-[#43352A] dark:bg-[#251D17] overflow-hidden flex flex-col"}>
          <WaiterTabletKotBasket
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
              isOnline && selectedEntries.length > 0 && Boolean(selectedTable)
            }
            isSubmitting={submitMutation.isPending}
            onBackToMenu={() => setViewMode("menu")}
            onClear={() => {
              setDraftQtyByItemId({});
              setAddonCountsByItemId({});
              setNotesByItemId({});
            }}
            onUpdateQty={updateQty}
            onSubmit={() => submitMutation.mutate()}
          />
        </div>
      ) : (
        <WaiterTabletMenuCatalog
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          vegFilter={vegFilter}
          onVegFilterChange={setVegFilter}
          showFilterMenu={showFilterMenu}
          onToggleFilterMenu={() => setShowFilterMenu((prev) => !prev)}
          onCloseFilterMenu={() => setShowFilterMenu(false)}
          totalSelectedCount={totalSelectedCount}
          basketTotal={basketTotal}
          onOpenCart={() => setViewMode("cart")}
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
        />
      )}

      <AddonSelectionModal
        isOpen={addonModalItem !== null}
        itemName={addonModalItem?.name ?? ""}
        basePrice={addonModalItem?.price ?? 0}
        promo={addonModalItem?.promo}
        imageUrl={addonModalItem?.imageUrl}
        isVeg={addonModalItem ? isMenuItemVeg(addonModalItem) : undefined}
        categoryName={addonModalItem?.categoryName}
        addons={addonModalItem?.addons ?? []}
        initialQuantity={
          addonModalItem ? Math.max(1, draftQtyByItemId[addonModalItem.id] ?? 1) : 1
        }
        initialAddonCounts={
          addonModalItem ? addonCountsByItemId[addonModalItem.id] ?? {} : {}
        }
        initialComboSelections={
          addonModalItem ? comboSelectionsByItemId[addonModalItem.id] : undefined
        }
        initialNote={addonModalItem ? notesByItemId[addonModalItem.id] ?? "" : ""}
        confirmLabel={
          addonModalItem && (draftQtyByItemId[addonModalItem.id] ?? 0) > 0
            ? "Update"
            : "Add"
        }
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
        onConfirmSelection={({ quantity, addonCounts, comboSelections, note }) => {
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
        }}
      />
    </section>
  );
}

export default WaiterMenuView;
