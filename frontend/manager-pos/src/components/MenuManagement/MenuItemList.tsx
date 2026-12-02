import { useMemo, useRef, useState } from "react";
import { Pencil, Trash2, UtensilsCrossed, X } from "lucide-react";

import { IconButton } from "../Buttons/IconButton";
import { EmptyState } from "../DataCard/EmptyState";
import { SearchInput } from "../InputField/SearchInput";
import { Alert } from "../Notification/Alert";
import { formatINR } from "../../lib/money";
import type { Dish } from "../../pages/Table_Management/Types/billing.types";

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
    nextAvailable: boolean
  ) => void | Promise<void>;
  /** IDs of items currently undergoing an availability update. */
  togglingItemIds?: ReadonlySet<string | number>;
  /** IDs of items currently undergoing deletion. */
  deletingItemIds?: ReadonlySet<string | number>;
  /** Optional controlled search query. */
  searchQuery?: string;
  /** Optional controlled search change handler. */
  onSearchChange?: (query: string) => void;
  /** Disables row actions while parent is busy. */
  disabled?: boolean;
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
  selectedCategoryId?: string | null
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
  disabled = false,
  className = "",
}: MenuItemListProps) {
  const [internalSearch, setInternalSearch] = useState("");
  const isControlled = controlledSearchQuery !== undefined;
  const searchQuery = isControlled ? controlledSearchQuery : internalSearch;

  const [optimisticMap, setOptimisticMap] = useState<
    Record<string, { value: boolean; base: boolean }>
  >({});
  const [pendingToggleKeys, setPendingToggleKeys] = useState<Set<string>>(
    () => new Set()
  );
  const [toggleError, setToggleError] = useState<string | null>(null);

  const pendingKeysRef = useRef<Set<string>>(new Set());
  const requestSeqRef = useRef<Map<string, number>>(new Map());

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

  const handleToggle = async (item: MenuItemListItem) => {
    const key = String(item.id);
    if (
      disabled ||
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
    [items, selectedCategoryId]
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

  return (
    <section
      aria-label="Menu items"
      className={`w-full min-w-0 flex flex-col gap-4 rounded-[var(--radius-xl)] border border-border bg-surface p-4 sm:p-5 ${className}`.trim()}
    >
      {/* Header & Local Search */}
      <div className="flex flex-col gap-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <h2
              className="text-lg font-semibold text-text truncate"
              style={{ fontFamily: "'Alata', var(--font-sans)" }}
            >
              {selectedCategoryLabel ? `${selectedCategoryLabel} Items` : "Menu Items"}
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

        {toggleError ? (
          <Alert
            type="error"
            className="flex items-start justify-between gap-3"
          >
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
        ) : null}
      </div>

      {/* Item List / Empty State */}
      {visibleItems.length === 0 ? (
        <EmptyState
          icon={<UtensilsCrossed size={24} className="text-text-secondary" />}
          message={
            hasSearchQuery
              ? "No items match your search"
              : "No menu items in this category"
          }
          description={
            hasSearchQuery
              ? "Try a different item name or clear the search filter."
              : "Add a new menu item to get started."
          }
          className="rounded-[var(--radius-lg)] border border-dashed border-border bg-surface-alt/50 py-10"
        />
      ) : (
        <ul
          className="flex flex-col gap-2.5 min-w-0 m-0 p-0 list-none"
          aria-label="Menu item list"
        >
          {visibleItems.map((item) => {
            const key = String(item.id);
            const isToggling =
              Boolean(togglingItemIds?.has(item.id)) ||
              pendingToggleKeys.has(key);
            const isDeleting = Boolean(deletingItemIds?.has(item.id));
            const rowDisabled = disabled || isDeleting;
            const effectiveAvailable = resolveEffectiveAvailable(item);
            const priceLabel = formatINR(resolvePricePaise(item));
            const gstLabel = formatGstPercent(item);

            return (
              <li
                key={item.id}
                data-testid={`menu-item-row-${item.id}`}
                className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-border bg-surface px-3.5 py-3 transition-colors hover:bg-surface-alt/60 min-w-0"
              >
                {/* Left: Item Name + Description */}
                <div className="min-w-0 flex-1 basis-48">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="text-sm font-semibold text-text truncate">
                      {item.name}
                    </span>
                    <span
                      className="inline-flex items-center rounded-[var(--radius-sm)] border border-border bg-surface-alt px-2 py-0.5 text-[11px] font-medium font-mono text-text-secondary whitespace-nowrap"
                      data-testid={`menu-item-gst-${item.id}`}
                    >
                      {gstLabel}
                    </span>
                  </div>
                  {item.description ? (
                    <p className="mt-0.5 text-xs text-text-secondary truncate">
                      {item.description}
                    </p>
                  ) : null}
                </div>

                {/* Middle: Price + Stock Status */}
                <div className="flex items-center gap-3 shrink-0">
                  <span
                    className="text-sm font-semibold font-mono text-text tabular-nums whitespace-nowrap"
                    data-testid={`menu-item-price-${item.id}`}
                  >
                    {priceLabel}
                  </span>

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
                </div>

                {/* Right: Availability Switch + Edit / Delete */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={effectiveAvailable}
                    aria-label={`Toggle availability for ${item.name}`}
                    disabled={rowDisabled || isToggling}
                    onClick={() => void handleToggle(item)}
                    className="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                    style={{
                      backgroundColor: effectiveAvailable
                        ? "var(--color-pos-menu-toggle-track-on)"
                        : "var(--color-pos-menu-toggle-track-off)",
                      outlineColor: "var(--color-pos-menu-toggle-focus)",
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none inline-block h-4 w-4 rounded-full shadow-sm transition-transform ${
                        effectiveAvailable ? "translate-x-5.5" : "translate-x-1"
                      }`}
                      style={{
                        backgroundColor: "var(--color-pos-menu-toggle-thumb)",
                      }}
                    />
                  </button>

                  <IconButton
                    variant="outline"
                    size="sm"
                    label={`Edit ${item.name}`}
                    icon={<Pencil size={15} aria-hidden="true" />}
                    disabled={rowDisabled}
                    onClick={() => onEdit(item)}
                  />

                  <IconButton
                    variant="danger"
                    size="sm"
                    label={`Delete ${item.name}`}
                    icon={<Trash2 size={15} aria-hidden="true" />}
                    isLoading={isDeleting}
                    disabled={rowDisabled}
                    onClick={() => onDelete(item.id)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default MenuItemList;
