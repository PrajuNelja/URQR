import { useEffect, useRef } from "react";
import {
  ArrowRight,
  Filter,
  Keyboard,
  Search,
  ShoppingBag,
  ShoppingCart,
  UtensilsCrossed,
  X,
} from "lucide-react";

import { formatInr } from "../../Table_Management/Types/Orders";
import { inferDietaryTags } from "../../Table_Management/Components/MenuManagement/menuFilterOptions";
import {
  WAITER_BUTTON_SIZES,
  WAITER_ICON_SIZES,
} from "../Config/WaiterTabletThemeConfig";
import { extractWaiterApiErrorMessage } from "../Services/WaiterTabletApi";
import { formatAddonCountsSummary } from "../Services/WaiterTabletApiHelpers";
import type { VegFilterMode, WaiterMenuItem } from "../Types/waiterTablet.types";
import {
  WaiterMenuAddButton,
  WaiterQuantityStepper,
} from "./WaiterQuantityControls";
import { useWaiterTabletKeyboardField } from "../Hooks/useWaiterTabletKeyboard";

export interface WaiterTabletMenuCatalogProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  vegFilter: VegFilterMode;
  onVegFilterChange: (mode: VegFilterMode) => void;
  showFilterMenu: boolean;
  onToggleFilterMenu: () => void;
  onCloseFilterMenu: () => void;
  totalSelectedCount: number;
  basketTotal?: number;
  onOpenCart: () => void;
  categories: Array<{ id: string; name: string }>;
  activeCategoryId: string;
  onSelectCategory: (id: string) => void;
  filteredItems: WaiterMenuItem[];
  draftQtyByItemId: Record<string, number>;
  addonCountsByItemId?: Record<string, Record<string, number>>;
  notesByItemId?: Record<string, string>;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  isSubmitting: boolean;
  onRetry: () => void;
  onUpdateQty: (item: WaiterMenuItem, delta: number) => void;
}

function renderDietaryIcon(mode: VegFilterMode) {
  if (mode === "all") {
    return (
      <Filter
        size={18}
        className="w-[18px] h-[18px] shrink-0"
        aria-hidden="true"
      />
    );
  }
  const isVeg = mode === "veg";
  return (
    <span
      aria-hidden="true"
      className={`w-[18px] h-[18px] rounded-[4px] border-[1.5px] flex items-center justify-center shrink-0 bg-[#FFFDF9] ${
        isVeg ? "border-[#2A7B46]" : "border-[#C53939]"
      }`}
    >
      <span
        className={`w-2.5 h-2.5 rounded-full ${
          isVeg ? "bg-[#2A7B46]" : "bg-[#C53939]"
        }`}
      />
    </span>
  );
}

function isMenuItemVeg(item: WaiterMenuItem): boolean {
  if (typeof item.veg === "boolean") return item.veg;
  if (typeof item.isVeg === "boolean") return item.isVeg;
  return inferDietaryTags(item.name, item.categoryName ?? undefined).includes("veg");
}

export function WaiterTabletMenuCatalog({
  searchQuery,
  onSearchChange,
  vegFilter,
  onVegFilterChange,
  showFilterMenu,
  onToggleFilterMenu,
  onCloseFilterMenu,
  totalSelectedCount,
  basketTotal = 0,
  onOpenCart,
  categories,
  activeCategoryId,
  onSelectCategory,
  filteredItems,
  draftQtyByItemId,
  addonCountsByItemId = {},
  notesByItemId = {},
  isPending,
  isError,
  error,
  isSubmitting,
  onRetry,
  onUpdateQty,
}: WaiterTabletMenuCatalogProps) {
  const filterMenuRef = useRef<HTMLDivElement | null>(null);
  const keyboard = useWaiterTabletKeyboardField({
    id: "waiter-tablet-menu-search",
    label: "Menu dish search",
    onKeyPress: (key) => onSearchChange(searchQuery + key),
    onBackspace: () => onSearchChange(searchQuery.slice(0, -1)),
    onClear: () => onSearchChange(""),
  });

  useEffect(() => {
    if (!showFilterMenu) return;
    const handleOutsidePress = (event: Event) => {
      if (
        filterMenuRef.current &&
        !filterMenuRef.current.contains(event.target as Node)
      ) {
        onCloseFilterMenu();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCloseFilterMenu();
      }
    };
    document.addEventListener("pointerdown", handleOutsidePress);
    document.addEventListener("mousedown", handleOutsidePress);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePress);
      document.removeEventListener("mousedown", handleOutsidePress);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [showFilterMenu, onCloseFilterMenu]);

  return (
    <div className="flex-1 min-h-0 flex flex-col min-w-0">
      {/* Pinned Search + Dietary Filter Icon + Cart Icon + Category Rail */}
      <div className="shrink-0 bg-[#FFFDF9] dark:bg-[#251D17] px-4 sm:px-5 pt-4 sm:pt-5 pb-3.5 border-b border-[#E6DEC8]/70 dark:border-[#43352A]/70 space-y-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search
              size={16}
              className="pointer-events-none w-[16px] h-[16px] text-[#78695B] absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              inputMode="search"
              value={searchQuery}
              onFocus={keyboard.open}
              onClick={keyboard.open}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search dishes..."
              aria-label="Search menu dishes"
              className="w-full pl-9 pr-14 py-2 lg:py-2.5 xl:py-3 rounded-xl bg-[#FAF3E6] dark:bg-[#1F1813] border border-[#E6DEC8] dark:border-[#43352A] text-xs lg:text-sm xl:text-[15px] text-[#2B1F17] dark:text-[#F5EEE0] placeholder:text-[#78695B] focus:outline-none focus:border-[#8A5634]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                aria-label="Clear dish search"
                className="absolute right-8 top-1/2 -translate-y-1/2 p-1 text-[#78695B] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={keyboard.toggle}
              aria-label="Toggle touch keyboard for dish search"
              aria-pressed={keyboard.isActive}
              className={`absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded transition-colors cursor-pointer ${
                keyboard.isActive
                  ? "text-[#8A5634]"
                  : "text-[#78695B] hover:text-[#2B1F17]"
              }`}
            >
              <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div ref={filterMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={onToggleFilterMenu}
              aria-label="Filter dietary options"
              aria-expanded={showFilterMenu}
              title={
                vegFilter === "veg"
                  ? "Dietary filter: Veg"
                  : vegFilter === "nonveg"
                    ? "Dietary filter: Non-Veg"
                    : "Filter Veg / Non-Veg"
              }
              className={`${WAITER_BUTTON_SIZES.iconSquare} ${
                vegFilter === "veg"
                  ? "bg-[#EEF7F0] border-[#2A7B46] text-[#2A7B46]"
                  : vegFilter === "nonveg"
                    ? "bg-[#FDF1F0] border-[#C53939] text-[#C53939]"
                    : "bg-[#FAF3E6] dark:bg-[#2E241C] border-[#E6DEC8] dark:border-[#43352A] text-[#2B1F17] dark:text-[#F5EEE0] hover:bg-[#F5ECE4]"
              }`}
            >
              {renderDietaryIcon(vegFilter)}
            </button>

            {showFilterMenu && (
              <div
                role="group"
                aria-label="Dietary filter"
                className="absolute right-0 mt-1.5 z-20 w-36 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] shadow-lg p-1 space-y-0.5"
              >
                {(
                  [
                    { key: "all", label: "All" },
                    { key: "veg", label: "Veg" },
                    { key: "nonveg", label: "Non-Veg" },
                  ] as const
                ).map((opt) => {
                  const active = vegFilter === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        onVegFilterChange(opt.key);
                        onCloseFilterMenu();
                      }}
                      className={`w-full text-left px-3 py-2 rounded-lg text-xs inline-flex items-center gap-2 transition cursor-pointer ${
                        active
                          ? "font-bold bg-[#8A5634] text-[#FFFDF9]"
                          : "font-semibold text-[#78695B] dark:text-[#E6D8C8] hover:bg-[#FAF3E6] hover:text-[#2B1F17]"
                      }`}
                    >
                      {renderDietaryIcon(opt.key)}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="waiter-menu-cart-btn"
            onClick={onOpenCart}
            aria-label={`Open KOT order basket (${totalSelectedCount})`}
            title="Open KOT Order Basket"
            className={`relative ${WAITER_BUTTON_SIZES.iconSquare} ${
              totalSelectedCount > 0
                ? "bg-[#8A5634] border-[#8A5634] text-[#FFFDF9]"
                : "bg-[#FAF3E6] dark:bg-[#2E241C] border-[#E6DEC8] dark:border-[#43352A] text-[#2B1F17] dark:text-[#F5EEE0] hover:bg-[#F5ECE4]"
            }`}
          >
            <ShoppingCart
              size={WAITER_ICON_SIZES.md}
              className="w-[18px] h-[18px] shrink-0"
              aria-hidden="true"
            />
            {totalSelectedCount > 0 && (
              <span
                data-testid="waiter-menu-cart-count"
                className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#2A7B46] text-[#FFFDF9] text-[10px] font-extrabold font-mono flex items-center justify-center leading-none"
              >
                {totalSelectedCount}
              </span>
            )}
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Menu categories"
          className="flex flex-nowrap items-center gap-1.5 min-w-0 overflow-x-auto pb-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
        >
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={activeCategoryId === cat.id}
              onClick={() => onSelectCategory(cat.id)}
              className={`px-2.5 lg:px-3.5 py-1 lg:py-1.5 rounded-full border text-[11px] lg:text-xs xl:text-[13px] 2xl:text-sm font-bold whitespace-nowrap transition cursor-pointer shrink-0 ${
                activeCategoryId === cat.id
                  ? "bg-[#8A5634] border-[#8A5634] text-[#FFFDF9] shadow-xs"
                  : "bg-[#FAF3E6] dark:bg-[#2E241C] border-[#E6DEC8] dark:border-[#43352A] text-[#78695B] dark:text-[#E6D8C8] hover:text-[#2B1F17] hover:border-[#D7CBB5]"
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 lg:px-5 pt-3.5 pb-4 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden flex flex-col">
        {isPending ? (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5 lg:gap-3 animate-pulse">
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <div
                key={idx}
                className="h-[96px] rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9]"
              />
            ))}
          </div>
        ) : isError ? (
          <div className="flex-1 min-h-[220px] rounded-2xl border border-[#F2C9C6] bg-[#FDF1F0]/50 p-6 flex flex-col items-center justify-center text-center gap-3">
            <p className="text-xs font-bold text-[#C53939]">
              {extractWaiterApiErrorMessage(error, "Unable to load live menu catalog.")}
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="px-[16px] py-2 rounded-xl bg-[#8A5634] text-[#FFFDF9] text-xs font-bold cursor-pointer"
            >
              Retry Menu
            </button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="flex-1 min-h-[240px] rounded-2xl border border-[#E6DEC8] bg-[#FAF3E6]/60 dark:border-[#43352A] dark:bg-[#2E241C]/50 p-8 flex flex-col items-center justify-center text-center gap-3">
            <div className="w-12 h-12 rounded-full bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-center text-[#8A5634] dark:text-[#D7CBB5]">
              <UtensilsCrossed size={22} aria-hidden="true" />
            </div>
            <div className="space-y-1 max-w-xs">
              <p className="text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                No dishes match your search
              </p>
              <p className="text-xs text-[#78695B] dark:text-[#BFAEA0]">
                Try a different keyword or reset your dietary and category filters.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5 lg:gap-3 pb-1">
          {filteredItems.map((item) => {
            const qty = draftQtyByItemId[item.id] ?? 0;
            const veg = isMenuItemVeg(item);
            const soldOut = !item.available;
            const itemAddonCounts = addonCountsByItemId[item.id];
            const addonSummary =
              qty > 0
                ? formatAddonCountsSummary(item.addons ?? [], qty, itemAddonCounts)
                : "";
            const savedNote = qty > 0 ? notesByItemId[item.id] : undefined;

            return (
              <div
                key={item.id}
                className={`bg-[#FFFDF9] dark:bg-[#251D17] rounded-2xl p-3.5 border flex flex-col justify-between gap-2.5 min-w-0 transition ${
                  qty > 0
                    ? "border-[#8A5634] shadow-xs ring-1 ring-[#8A5634]/15"
                    : soldOut
                      ? "border-[#E6DEC8] opacity-60"
                      : "border-[#E6DEC8] dark:border-[#43352A]"
                }`}
              >
                {/* Row 1: Image + Full Dish Name (+ Category / Add-ons / Note) */}
                <div className="flex items-start gap-3 min-w-0">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      className="w-14 h-14 rounded-xl object-cover shrink-0 border border-[#E6DEC8] dark:border-[#43352A]"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-center shrink-0 text-[#8A5634]">
                      <UtensilsCrossed size={20} aria-hidden="true" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-1.5 min-w-0">
                      <span
                        aria-label={veg ? "Vegetarian" : "Non-vegetarian"}
                        className={`mt-0.5 w-3.5 h-3.5 rounded-[3px] border flex items-center justify-center shrink-0 ${
                          veg ? "border-[#2A7B46]" : "border-[#C53939]"
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            veg ? "bg-[#2A7B46]" : "bg-[#C53939]"
                          }`}
                        />
                      </span>
                      <h4 className="min-w-0 flex-1 text-xs lg:text-sm xl:text-[15px] 2xl:text-base font-bold text-[#2B1F17] dark:text-[#F5EEE0] leading-snug break-words">
                        {item.name}
                      </h4>
                    </div>
                    <p className="text-[11px] lg:text-xs xl:text-[13px] text-[#78695B] dark:text-[#BFAEA0] mt-0.5 truncate">
                      {item.categoryName ?? "Menu"}
                      {soldOut ? " • Sold Out" : ""}
                    </p>
                    {addonSummary ? (
                      <p className="text-[11px] font-semibold text-[#68482E] dark:text-[#E6D8C8] truncate mt-0.5">
                        + {addonSummary}
                      </p>
                    ) : null}
                    {savedNote ? (
                      <p className="text-[11px] italic text-[#78695B] dark:text-[#BFAEA0] truncate">
                        &ldquo;{savedNote}&rdquo;
                      </p>
                    ) : null}
                  </div>
                </div>

                {/* Row 2: Price on left + Add button / Boxed Stepper on right */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E6DEC8]/65 dark:border-[#43352A]/65 min-w-0">
                  <span className="text-xs lg:text-sm xl:text-[15px] 2xl:text-base font-extrabold text-[#8A5634] dark:text-[#E6D8C8] font-mono tabular-nums whitespace-nowrap">
                    {formatInr(item.price)}
                  </span>

                  <div className="shrink-0">
                    {qty > 0 ? (
                      <WaiterQuantityStepper
                        itemName={item.name}
                        quantity={qty}
                        isSubmitting={isSubmitting}
                        disableIncrement={soldOut}
                        decTestId={`waiter-qty-dec-${item.id}`}
                        valTestId={`waiter-qty-val-${item.id}`}
                        incTestId={`waiter-qty-inc-${item.id}`}
                        onDecrement={() => onUpdateQty(item, -1)}
                        onIncrement={() => onUpdateQty(item, 1)}
                      />
                    ) : (
                      <WaiterMenuAddButton
                        testId={`waiter-menu-item-${item.id}`}
                        itemName={item.name}
                        available={!soldOut}
                        disabled={isSubmitting}
                        onClick={() => onUpdateQty(item, 1)}
                      />
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          </div>
        )}
      </div>

      {totalSelectedCount > 0 && (
        <div
          data-testid="waiter-menu-view-cart-bar"
          className="shrink-0 border-t border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9]/95 dark:bg-[#251D17]/95 px-3.5 sm:px-4 py-2.5 backdrop-blur-sm"
        >
          <div className="flex items-center justify-between gap-2.5 rounded-2xl bg-[#8A5634] px-3.5 py-2.5 text-[#FFFDF9] shadow-md min-w-0">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/18 border border-white/15">
                <ShoppingBag
                  size={18}
                  strokeWidth={2.2}
                  className="h-[18px] w-[18px]"
                  aria-hidden="true"
                />
              </span>
              <div className="min-w-0 leading-tight">
                <p className="text-[11px] font-semibold text-[#FAF3E6]/90 truncate">
                  {totalSelectedCount === 1
                    ? "1 item selected"
                    : `${totalSelectedCount} items selected`}
                </p>
                <p className="font-mono text-xs sm:text-sm font-extrabold tabular-nums text-[#FFFDF9] truncate">
                  {formatInr(basketTotal)}
                </p>
              </div>
            </div>

            <button
              type="button"
              data-testid="waiter-menu-view-cart-btn"
              onClick={onOpenCart}
              className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#FFFDF9] px-3.5 py-2 text-xs font-extrabold text-[#8A5634] transition hover:bg-[#FAF3E6] cursor-pointer shadow-xs whitespace-nowrap"
            >
              <span>View Cart</span>
              <ArrowRight
                size={20}
                strokeWidth={2.4}
                className="h-[22px] w-[22px] shrink-0"
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
