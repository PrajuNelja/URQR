import { useMemo, useRef, useState } from "react";
import { Pencil, Plus, Trash2, UtensilsCrossed, X } from "lucide-react";

import { Button } from "../Buttons/Button";
import { IconButton } from "../Buttons/IconButton";
import { AvailabilityToggle } from "./AvailabilityToggle";
import { DataTable } from "../DataTable/DataTable";
import type { Column } from "../DataTable/DataTable.types";
import { SearchInput } from "../InputField/SearchInput";
import { Alert } from "../Notification/Alert";
import { formatINR } from "../../lib/money";
import type { Dish } from "../../pages/Table_Management/Types/billing.types";
import { MenuItemsTableSkeleton } from "./MenuSkeleton";

/**
 * Menu item shape adapted from existing `Dish` interface.
 * Prices are expected in integer paise (`pricePaise` or `price`).
 */
export interface MenuItemListItem extends Dish {
  id: string | number;
  categoryId?: string;
  available: boolean;
  pricePaise?: number;
}

export interface MenuItemListProps {
  /** Menu items to display (filtered by `selectedCategoryId` when provided). */
  items: MenuItemListItem[];
  /** Currently selected category ID or key (`"all"` or omitted shows all items). */
  selectedCategoryId?: string | null;
  /** Optional display label for the selected category header. */
  selectedCategoryLabel?: string;
  /** Called when the user clicks Edit on an item row. */
  onEdit: (item: MenuItemListItem) => void;
  /** Called when the user clicks Delete on an item row. */
  onDelete: (itemId: string | number) => void;
  /** Called when the user toggles the availability switch. */
  onToggleAvailability: (
    itemId: string | number,
    nextAvailable: boolean,
  ) => void | Promise<void>;
  /** IDs of items currently undergoing an availability update. */
  togglingItemIds?: ReadonlySet<string | number>;
  /** IDs of items currently undergoing deletion. */
  deletingItemIds?: ReadonlySet<string | number>;
  /** Optional controlled search query. */
  searchQuery?: string;
  /** Optional controlled search change handler. */
  onSearchChange?: (query: string) => void;
  /** Optional callback to open Add Item modal from empty category state. */
  onAddItem?: () => void;
  /** Show header + local search bar above the table (default: true). */
  showToolbar?: boolean;
  /** Show GST and stock status badges inside cells (default: true). */
  showMetaBadges?: boolean;
  /** Show table loading skeleton rows. */
  isLoading?: boolean;
  /** Disables row actions while parent is busy. */
  disabled?: boolean;
  /** Disables item mutations (create/edit/delete/toggle) without locking search. */
  mutationsDisabled?: boolean;
  /** Tooltip shown on mutation buttons when `mutationsDisabled` is true. */
  mutationTooltip?: string;
  /** Optional className for outer container. */
  className?: string;
}

function resolvePricePaise(item: MenuItemListItem): number {
  const raw = item.pricePaise ?? item.price;
  return Number.isFinite(raw) ? raw : 0;
}

function formatGstPercent(item: MenuItemListItem): string {
  const cgst = item.cgstRate ?? 0;
  const sgst = item.sgstRate ?? 0;
  const totalGst = cgst + sgst;
  const rate = totalGst > 0 ? totalGst : (item.vatRate ?? 0);
  const rounded = Math.round(rate * 100) / 100;
  const formatted = Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(2).replace(/\.?0+$/, "");
  return `GST ${formatted}%`;
}

function matchesCategory(
  item: MenuItemListItem,
  selectedCategoryId?: string | null,
): boolean {
  if (!selectedCategoryId || selectedCategoryId === "all") {
    return true;
  }
  return (
    item.categoryId === selectedCategoryId ||
    item.category === selectedCategoryId
  );
}

export function MenuItemList({
  items,
  selectedCategoryId,
  selectedCategoryLabel,
  onEdit,
  onDelete,
  onToggleAvailability,
  togglingItemIds,
  deletingItemIds,
  searchQuery: controlledSearchQuery,
  onSearchChange,
  onAddItem,
  showToolbar = true,
  showMetaBadges = true,
  isLoading = false,
  disabled = false,
  mutationsDisabled = false,
  mutationTooltip,
  className = "",
}: MenuItemListProps) {
  const [internalSearch, setInternalSearch] = useState("");
  const isControlled = controlledSearchQuery !== undefined;
  const searchQuery = isControlled ? controlledSearchQuery : internalSearch;

  const [optimisticMap, setOptimisticMap] = useState<
    Record<string, { value: boolean; base: boolean }>
  >({});
  const [pendingToggleKeys, setPendingToggleKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [toggleError, setToggleError] = useState<string | null>(null);

  const pendingKeysRef = useRef<Set<string>>(new Set());
  const requestSeqRef = useRef<Map<string, number>>(new Map());
  const [prevItems, setPrevItems] = useState(items);
  const [prevPendingToggleKeys, setPrevPendingToggleKeys] = useState(pendingToggleKeys);

  // Reconcile settled optimistic overrides as soon as parent items match `entry.value`,
  // so subsequent Edit modal updates flip row switches immediately without page refresh.
  if (items !== prevItems || pendingToggleKeys !== prevPendingToggleKeys) {
    setPrevItems(items);
    setPrevPendingToggleKeys(pendingToggleKeys);
    const keys = Object.keys(optimisticMap);
    if (keys.length > 0) {
      const availableById = new Map(items.map((item) => [String(item.id), item.available]));
      let changed = false;
      const next: Record<string, { value: boolean; base: boolean }> = {};
      for (const key of keys) {
        const entry = optimisticMap[key];
        const serverAvailable = availableById.get(key);
        if (
          !pendingToggleKeys.has(key) &&
          serverAvailable !== undefined &&
          serverAvailable === entry.value
        ) {
          changed = true;
          continue;
        }
        next[key] = entry;
      }
      if (changed) {
        setOptimisticMap(next);
      }
    }
  }

  const handleSearchChange = (value: string) => {
    if (!isControlled) {
      setInternalSearch(value);
    }
    onSearchChange?.(value);
  };

  const resolveEffectiveAvailable = (item: MenuItemListItem): boolean => {
    const key = String(item.id);
    const entry = optimisticMap[key];
    if (!entry) return item.available;
    if (pendingToggleKeys.has(key)) {
      return entry.value;
    }
    return item.available !== entry.base ? item.available : entry.value;
  };

  const mutationTitle = mutationsDisabled ? mutationTooltip : undefined;
  const actionsLocked = disabled || mutationsDisabled;

  const handleToggle = async (item: MenuItemListItem) => {
    const key = String(item.id);
    if (
      actionsLocked ||
      deletingItemIds?.has(item.id) ||
      togglingItemIds?.has(item.id) ||
      pendingKeysRef.current.has(key)
    ) {
      return;
    }

    const previousAvailable = resolveEffectiveAvailable(item);
    const nextAvailable = !previousAvailable;
    const seq = (requestSeqRef.current.get(key) ?? 0) + 1;
    requestSeqRef.current.set(key, seq);

    pendingKeysRef.current.add(key);
    setPendingToggleKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    setOptimisticMap((prev) => ({
      ...prev,
      [key]: { value: nextAvailable, base: item.available },
    }));
    setToggleError(null);

    try {
      await Promise.resolve(onToggleAvailability(item.id, nextAvailable));
    } catch (err) {
      if (requestSeqRef.current.get(key) !== seq) return;
      setOptimisticMap((prev) => ({
        ...prev,
        [key]: { value: previousAvailable, base: item.available },
      }));
      const message =
        err instanceof Error && err.message
          ? err.message
          : `Failed to update availability for ${item.name}.`;
      setToggleError(message);
    } finally {
      if (requestSeqRef.current.get(key) === seq) {
        pendingKeysRef.current.delete(key);
        setPendingToggleKeys((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    }
  };

  const categoryFilteredItems = useMemo(
    () => items.filter((item) => matchesCategory(item, selectedCategoryId)),
    [items, selectedCategoryId],
  );

  const visibleItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return categoryFilteredItems;
    return categoryFilteredItems.filter((item) => {
      const nameMatch = item.name.toLowerCase().includes(query);
      const descMatch = item.description?.toLowerCase().includes(query);
      return nameMatch || Boolean(descMatch);
    });
  }, [categoryFilteredItems, searchQuery]);

  const hasSearchQuery = searchQuery.trim().length > 0;

  const columns: Column<MenuItemListItem>[] = [
    {
      key: "name",
      header: "Item",
      width: showMetaBadges ? "32%" : "36%",
      headerClassName: "!pl-[24px] !pr-[16px] !py-[12px]",
      cellClassName: "!pl-[24px] !pr-[16px] !py-[14px]",
      render: (item) => {
        const effectiveAvailable = resolveEffectiveAvailable(item);
        return (
          <div className="flex items-center gap-[14px] min-w-0">
            <div
              className={`w-14 h-14 rounded-lg bg-[#FAF3E6] border flex items-center justify-center shrink-0 overflow-hidden ${item.imageUrl
                ? "border-[#E4D8C3]"
                : "border-dashed border-[#E4D8C3]"
                }`}
            >
              {item.imageUrl ? (
                <img
                  src={item.imageUrl}
                  alt={item.name}
                  className="block h-full w-full object-cover object-center"
                />
              ) : (
                <span className="text-xs font-semibold text-[#7A6A5A]">
                  IMG
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1 overflow-hidden flex flex-wrap items-center gap-2 whitespace-normal">
              <span
                title={item.name}
                className={`block max-w-full line-clamp-2 break-words [overflow-wrap:anywhere] text-sm font-semibold ${effectiveAvailable
                  ? "text-[#3B2A1E]"
                  : "text-[#7A6A5A] line-through"
                  }`}
              >
                {item.name}
              </span>
              {showMetaBadges ? (
                <span
                  className="inline-flex items-center rounded-[var(--radius-sm)] border border-border bg-surface-alt px-2 py-0.5 text-[11px] font-medium font-mono text-text-secondary whitespace-nowrap"
                  data-testid={`menu-item-gst-${item.id}`}
                >
                  {formatGstPercent(item)}
                </span>
              ) : null}
            </div>
          </div>
        );
      },
    },
    {
      key: "category",
      header: "Category",
      align: "center",
      width: "19%",
      headerClassName: "!px-[12px] !py-[12px]",
      cellClassName: "!px-[12px] !py-[14px]",
      render: (item) => (
        <span
          title={item.category}
          className="mx-auto inline-flex h-[28px] w-[116px] items-center justify-center rounded-full bg-[#FAF3E6] border border-[#E4D8C3] px-3 text-xs font-semibold text-[#7A6A5A] whitespace-nowrap"
        >
          <span className="truncate">{item.category}</span>
        </span>
      ),
    },
    {
      key: "price",
      header: "Price",
      width: showMetaBadges ? "14%" : "15%",
      headerClassName: "!px-[16px] !py-[12px]",
      cellClassName: "!px-[16px] !py-[14px]",
      render: (item) => {
        const effectiveAvailable = resolveEffectiveAvailable(item);
        return (
          <span
            className={`font-mono text-[13px] font-medium tabular-nums whitespace-nowrap ${effectiveAvailable ? "text-[#3B2A1E]" : "text-[#7A6A5A]"
              }`}
            data-testid={`menu-item-price-${item.id}`}
          >
            {formatINR(resolvePricePaise(item)).replace("₹", "₹ ")}
          </span>
        );
      },
    },
    {
      key: "availability",
      header: "Availability",
      width: showMetaBadges ? "20%" : "15%",
      headerClassName: "!px-[16px] !py-[12px]",
      cellClassName: "!px-[16px] !py-[14px]",
      render: (item) => {
        const key = String(item.id);
        const isToggling =
          Boolean(togglingItemIds?.has(item.id)) ||
          pendingToggleKeys.has(key);
        const isDeleting = Boolean(deletingItemIds?.has(item.id));
        const rowDisabled = actionsLocked || isDeleting;
        const effectiveAvailable = resolveEffectiveAvailable(item);

        return (
          <div className="inline-flex items-center gap-2.5">
            <AvailabilityToggle
              checked={effectiveAvailable}
              disabled={rowDisabled || isToggling}
              title={mutationTitle}
              label={`Toggle availability for ${item.name}`}
              onToggle={() => void handleToggle(item)}
            />
            {showMetaBadges ? (
              <span
                data-testid={`menu-item-status-${item.id}`}
                className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide whitespace-nowrap"
                style={
                  effectiveAvailable
                    ? {
                      backgroundColor: "var(--color-pos-stock-in-bg)",
                      borderColor: "var(--color-pos-stock-in-border)",
                      color: "var(--color-pos-stock-in-text)",
                    }
                    : {
                      backgroundColor: "var(--color-pos-stock-out-bg)",
                      borderColor: "var(--color-pos-stock-out-border)",
                      color: "var(--color-pos-stock-out-text)",
                    }
                }
              >
                {effectiveAvailable ? "IN STOCK" : "OUT OF STOCK"}
              </span>
            ) : (
              <span
                data-testid={`menu-item-status-${item.id}`}
                className="sr-only"
              >
                {effectiveAvailable ? "IN STOCK" : "OUT OF STOCK"}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      width: "15%",
      headerClassName: "!pl-[16px] !pr-[24px] !py-[12px]",
      cellClassName: "!pl-[16px] !pr-[24px] !py-[14px] whitespace-nowrap",
      render: (item) => {
        const isDeleting = Boolean(deletingItemIds?.has(item.id));
        const rowDisabled = actionsLocked || isDeleting;
        return (
          <div className="inline-flex items-center justify-end gap-[6px]">
            <IconButton
              variant="ghost"
              size="sm"
              label={`Edit ${item.name}`}
              icon={<Pencil size={16} strokeWidth={1.85} aria-hidden="true" />}
              disabled={rowDisabled}
              {...(mutationTitle ? { title: mutationTitle } : {})}
              onClick={() => onEdit(item)}
              className="!w-[32px] !h-[32px] !p-0 !rounded-[6px] !border !border-[#E4D8C3] !bg-[#FFFDF8] !text-[#3B2A1E] hover:!bg-[#FAF3E6] shrink-0 cursor-pointer"
            />
            <IconButton
              variant="ghost"
              size="sm"
              label={`Delete ${item.name}`}
              icon={<Trash2 size={16} strokeWidth={1.85} aria-hidden="true" />}
              isLoading={isDeleting}
              disabled={rowDisabled}
              {...(mutationTitle ? { title: mutationTitle } : {})}
              onClick={() => onDelete(item.id)}
              className="!w-[32px] !h-[32px] !p-0 !rounded-[6px] !border !border-[#E4D8C3] !bg-[#FFFDF8] !text-[#7A6A5A] hover:!text-[#B91C1C] hover:!bg-[#FEE2E2] shrink-0 cursor-pointer"
            />
          </div>
        );
      },
    },
  ];

  const errorBanner = toggleError ? (
    <Alert type="error" className="flex items-start justify-between gap-3">
      <div className="flex items-center justify-between gap-3 w-full">
        <span>{toggleError}</span>
        <button
          type="button"
          aria-label="Dismiss error"
          onClick={() => setToggleError(null)}
          className="shrink-0 rounded p-0.5 text-error hover:bg-error-bg/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-error"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>
    </Alert>
  ) : null;

  const tableElement = isLoading ? (
    <MenuItemsTableSkeleton showMetaBadges={showMetaBadges} rows={8} />
  ) : (
    <DataTable
      data={visibleItems}
      columns={columns}
      rowKey={(row) => row.id}
      isLoading={false}
      loadingRows={6}
      minWidth="640px"
      emptyMessage={
        hasSearchQuery
          ? "No items match your search"
          : "No menu items in this category"
      }
      emptyIcon={<UtensilsCrossed size={24} className="text-text-secondary" />}
      emptyAction={
        !hasSearchQuery && onAddItem ? (
          <Button
            type="button"
            variant="primary"
            size="sm"
            leftIcon={<Plus size={15} aria-hidden="true" />}
            onClick={onAddItem}
            disabled={actionsLocked}
            title={mutationTitle}
          >
            Add First Item
          </Button>
        ) : undefined
      }
      emptyStateClassName="min-h-[340px] sm:min-h-[calc(100dvh-350px)] w-full"
      rowClassName={(row) =>
        resolveEffectiveAvailable(row) ? "" : "pos-menu-row--out-of-stock"
      }
      className="flex-1 overflow-x-auto rounded-lg border border-[#E4D8C3] bg-[#FFFDF8] shadow-none [&>table]:table-fixed [&>table]:!whitespace-normal"
    />
  );

  if (!showToolbar) {
    return (
      <section
        aria-label="Menu items"
        className={`w-full min-w-0 flex-1 flex flex-col gap-3 ${className}`.trim()}
      >
        {errorBanner}
        {tableElement}
      </section>
    );
  }

  return (
    <section
      aria-label="Menu items"
      className={`w-full min-w-0 flex flex-col gap-4 rounded-[var(--radius-xl)] border border-border bg-surface p-4 sm:p-5 ${className}`.trim()}
    >
      <div className="flex flex-col gap-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <h2
              className="text-lg font-semibold text-text truncate"
              style={{ fontFamily: "'Alata', var(--font-sans)" }}
            >
              {selectedCategoryLabel
                ? `${selectedCategoryLabel} Items`
                : "Menu Items"}
            </h2>
            <span className="inline-flex items-center rounded-full border border-border bg-surface-alt px-2.5 py-0.5 text-xs font-medium font-mono text-text-secondary">
              {visibleItems.length}
            </span>
          </div>
        </div>

        <SearchInput
          value={searchQuery}
          onChange={(e) => handleSearchChange(e.target.value)}
          onClear={() => handleSearchChange("")}
          placeholder="Search menu items..."
          aria-label="Search menu items"
          fullWidth
          disabled={disabled}
        />

        {errorBanner}
      </div>

      {tableElement}
    </section>
  );
}

export default MenuItemList;
