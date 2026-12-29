import { useEffect, useRef } from "react";
import {
  ArrowRight,
  Keyboard,
  Search,
  ShoppingBag,
  ShoppingCart,
  UtensilsCrossed,
  X,
} from "lucide-react";

import { formatInr } from "../../Table_Management/Types/Orders";
import { MenuItemImage } from "../../../components/MenuItemImage";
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

function renderDietaryButtonIcon(mode: VegFilterMode) {
  if (mode === "all") {
    return (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M4 6H20 M7 12H17 M10 18H14" />
      </svg>
    );
  }
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect
        x="3"
        y="3"
        width="18"
        height="18"
        rx="4"
        stroke="currentColor"
        strokeWidth="2"
      />
      <circle cx="12" cy="12" r="4.5" fill="currentColor" />
    </svg>
  );
}

function renderDietaryOptionIndicator(mode: VegFilterMode) {
  const borderClass =
    mode === "veg"
      ? "border-[#2A7B46]"
      : mode === "nonveg"
        ? "border-[#C53939]"
        : "border-[#8A5634]";
  const dotClass =
    mode === "veg"
      ? "bg-[#2A7B46]"
      : mode === "nonveg"
        ? "bg-[#C53939]"
        : "bg-[#8A5634]";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border ${borderClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
    </span>
  );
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
          <div className="flex items-center gap-2 flex-1 min-w-0 px-3 py-2 lg:py-2.5 xl:py-3 rounded-xl bg-[#FAF3E6] dark:bg-[#1F1813] border border-[#E6DEC8] dark:border-[#43352A] focus-within:border-[#8A5634]">
            <Search
              size={16}
              className="shrink-0 w-[16px] h-[16px] text-[#78695B]"
              aria-hidden="true"
            />
            <input
              type="text"
              inputMode="none"
              value={searchQuery}
              onPointerDown={keyboard.open}
              onFocus={keyboard.open}
              onClick={keyboard.open}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search dishes..."
              aria-label="Search menu dishes"
              className="flex-1 min-w-0 bg-transparent border-0 p-0 text-xs lg:text-sm xl:text-[15px] text-[#2B1F17] dark:text-[#F5EEE0] placeholder:text-[#78695B] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                aria-label="Clear dish search"
                className="shrink-0 p-1 text-[#78695B] hover:text-[#2B1F17] cursor-pointer"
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
              className={`shrink-0 p-1 rounded transition-colors cursor-pointer ${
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
              {renderDietaryButtonIcon(vegFilter)}
            </button>

            {showFilterMenu && (
              <div
                role="group"
                aria-label="Dietary filter"
                className="absolute right-0 mt-1.5 z-20 w-[144px] rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] shadow-xl p-0.5 space-y-0.5"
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
                      className={`w-full text-left min-h-8 px-2 py-1 rounded-md text-xs inline-flex items-center gap-1.5 transition cursor-pointer ${
                        active
                          ? "font-semibold bg-[#FAF3E6] dark:bg-[#2E241C] text-[#2B1F17] dark:text-[#F5EEE0]"
                          : "text-[#78695B] dark:text-[#E6D8C8] hover:bg-[#FAF3E6] dark:hover:bg-[#2E241C]"
                      }`}
                    >
                      {renderDietaryOptionIndicator(opt.key)}
                      <span className="flex-1">{opt.label}</span>
                      {active ? (
                        <svg
                          width="15"
                          height="15"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M20 6L9 17l-5-5" />
                        </svg>
                      ) : null}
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

      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-3.5 lg:px-5 pt-3.5 pb-4 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden flex flex-col">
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
            const promo = item.promo;
            const soldOut = !item.available || promo?.orderable === false;
            const unavailableBadge =
              promo && !promo.orderable
                ? promo.scheduleLabel ?? promo.unavailableReason ?? "Unavailable"
                : !item.available
                  ? "Sold Out"
                  : !promo?.promoApplied && promo?.scheduleLabel
                    ? promo.scheduleLabel
                    : null;
            const effectiveRupees = promo?.promoApplied
              ? promo.effectiveUnitPricePaise / 100
              : item.price;
            const regularRupees = promo ? promo.basePricePaise / 100 : item.price;
            const itemAddonCounts = addonCountsByItemId[item.id];
            const addonSummary =
              qty > 0
                ? formatAddonCountsSummary(item.addons ?? [], qty, itemAddonCounts)
                : "";
            const savedNote = qty > 0 ? notesByItemId[item.id] : undefined;

            return (
              <div
                key={item.id}
                className={`bg-[#FFFDF9] dark:bg-[#251D17] rounded-2xl p-3.5 border flex flex-col justify-between gap-2.5 min-w-0 overflow-hidden transition ${
                  qty > 0
                    ? "border-[#8A5634] shadow-xs ring-1 ring-[#8A5634]/15"
                    : soldOut
                      ? "border-[#E6DEC8] opacity-60"
                      : "border-[#E6DEC8] dark:border-[#43352A]"
                }`}
              >
                {/* Row 1: Image + Full Dish Name (+ Category / Add-ons / Note) */}
                <div className="flex items-start gap-3 min-w-0">
                  <MenuItemImage
                    name={item.name}
                    imageUrl={item.imageUrl}
                    className="w-14 h-14 rounded-xl object-contain shrink-0 border border-[#E6DEC8] dark:border-[#43352A]"
                  />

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
                      <h4 className="min-w-0 flex-1 text-xs lg:text-sm xl:text-[15px] 2xl:text-base font-bold text-[#2B1F17] dark:text-[#F5EEE0] leading-snug break-words [overflow-wrap:anywhere]">
                        {item.name}
                      </h4>
                    </div>
                    <p className="text-[11px] lg:text-xs xl:text-[13px] text-[#78695B] dark:text-[#BFAEA0] mt-0.5 truncate">
                      {item.categoryName ?? "Menu"}
                      {soldOut ? ` • ${unavailableBadge ?? "Sold Out"}` : ""}
                    </p>
                    {promo?.promoApplied && promo.promoBadge ? (
                      <span className="mt-1 inline-flex max-w-full truncate rounded-full bg-[#FDF1E4] border border-[#E7C9A5] px-2 py-0.5 text-[10px] font-bold text-[#87451F]">
                        {promo.promoBadge}
                      </span>
                    ) : unavailableBadge && item.available ? (
                      <span className="mt-1 inline-flex max-w-full truncate rounded-full bg-[#FAF3E6] border border-[#E4D8C3] px-2 py-0.5 text-[10px] font-semibold text-[#7A5B40]">
                        {unavailableBadge}
                      </span>
                    ) : null}
                    {addonSummary ? (
                      <p className="text-[11px] font-semibold text-[#68482E] dark:text-[#E6D8C8] mt-0.5 break-words [overflow-wrap:anywhere]">
                        + {addonSummary}
                      </p>
                    ) : null}
                    {savedNote ? (
                      <p className="text-[11px] italic text-[#78695B] dark:text-[#BFAEA0] break-words [overflow-wrap:anywhere]">
                        &ldquo;{savedNote}&rdquo;
                      </p>
                    ) : null}
                  </div>
                </div>

                {/* Row 2: Price on left + Add button / Boxed Stepper on right */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E6DEC8]/65 dark:border-[#43352A]/65 min-w-0">
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <span className="text-xs lg:text-sm xl:text-[15px] 2xl:text-base font-extrabold text-[#8A5634] dark:text-[#E6D8C8] font-mono tabular-nums whitespace-nowrap">
                      {formatInr(effectiveRupees)}
                    </span>
                    {promo?.promoApplied && promo.promoSavingsPaise > 0 && (
                      <span className="text-[11px] font-mono text-[#9A8C80] line-through tabular-nums whitespace-nowrap">
                        {formatInr(regularRupees)}
                      </span>
                    )}
                  </div>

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
