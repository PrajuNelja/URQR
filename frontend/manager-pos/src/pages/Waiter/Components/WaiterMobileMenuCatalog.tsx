import { useEffect, useRef } from "react";
import {
  Armchair,
  ArrowLeft,
  ArrowRight,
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
  WAITER_ICON_SIZES,
  formatWaiterFloorChairLabel,
} from "../Config/WaiterMobileConfig";
import { extractWaiterApiErrorMessage } from "../Services/WaiterMobileApi";
import { formatAddonCountsSummary } from "../Services/WaiterTabletApiHelpers";
import type { VegFilterMode, WaiterMenuItem } from "../Types/waiterMobile.types";
import {
  WaiterMenuAddButton,
  WaiterQuantityStepper,
} from "./WaiterQuantityControls";

export interface WaiterMobileMenuCatalogProps {
  chairCode: string;
  backLabel: string;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  vegFilter: VegFilterMode;
  onVegFilterChange: (mode: VegFilterMode) => void;
  showFilterMenu: boolean;
  onToggleFilterMenu: () => void;
  onCloseFilterMenu: () => void;
  totalSelectedCount: number;
  basketTotal?: number;
  onBack: () => void;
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
  onResetFilters: () => void;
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

function MenuDishVisual({
  name,
  imageUrl,
  isVeg,
}: {
  name: string;
  imageUrl?: string | null;
  isVeg: boolean;
}) {
  return (
    <div className="relative w-[92px] h-[92px] rounded-[12px] overflow-hidden shrink-0 border border-[#E6DEC8] dark:border-[#43352A]">
      <MenuItemImage
        name={name}
        imageUrl={imageUrl}
        className="w-full h-full object-contain object-center"
      />
      <span
        aria-label={isVeg ? "Veg" : "Non-Veg"}
        className={`absolute top-[6px] left-[6px] w-[16px] h-[16px] rounded-[4px] border-[1.5px] flex items-center justify-center bg-[#FFFDF9]/95 shadow-2xs ${
          isVeg ? "border-[#2A7B46]" : "border-[#C53939]"
        }`}
      >
        <span
          className={`w-[7px] h-[7px] rounded-full ${
            isVeg ? "bg-[#2A7B46]" : "bg-[#C53939]"
          }`}
        />
      </span>
    </div>
  );
}

export function WaiterMobileMenuCatalog({
  chairCode,
  backLabel,
  searchQuery,
  onSearchChange,
  vegFilter,
  onVegFilterChange,
  showFilterMenu,
  onToggleFilterMenu,
  onCloseFilterMenu,
  totalSelectedCount,
  basketTotal = 0,
  onBack,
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
  onResetFilters,
}: WaiterMobileMenuCatalogProps) {
  const displayChair = formatWaiterFloorChairLabel(chairCode);
  const filterMenuRef = useRef<HTMLDivElement | null>(null);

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
    <div className="h-[calc(100dvh-var(--pos-network-banner-height,0px))] w-full max-w-full overflow-hidden flex flex-col bg-[#FAF3E6] dark:bg-[#1A1410]">
      {/* Fixed Top Controls: Context Strip + [Back Icon | Search | Filter | Cart] + Category Pills */}
      <header className="shrink-0 z-30 bg-[#FFFDF9]/98 dark:bg-[#251D17]/98 backdrop-blur-md border-b border-[#E6DEC8] dark:border-[#43352A] pt-[env(safe-area-inset-top)] shadow-2xs">
        <div className="max-w-2xl mx-auto px-[14px] pt-[10px] pb-[12px] space-y-[10px]">
          {/* Micro Chair Context Strip */}
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
              <Armchair size={15} className="text-[#8A5634]" aria-hidden="true" />
              <span>Chair {displayChair}</span>
            </div>
            <span className="text-[11px] font-semibold text-[#78695B] dark:text-[#BFAEA0]">
              Menu
            </span>
          </div>

          {/* Row 1: Icon-only Back button + Search bar + Veg/Non-Veg Filter + Cart icon */}
          <div className="flex items-center gap-[8px] min-w-0">
            <button
              type="button"
              data-testid="waiter-mobile-items-back-btn"
              onClick={onBack}
              aria-label={`Back to ${backLabel}`}
              className="w-10 h-10 rounded-[10px] bg-[#FAF3E6] dark:bg-[#2E241C] hover:bg-[#F5ECE4] text-[#2B1F17] dark:text-[#F5EEE0] border border-[#E6DEC8] dark:border-[#43352A] inline-flex items-center justify-center transition shrink-0 cursor-pointer"
            >
              <ArrowLeft size={20} strokeWidth={2.2} aria-hidden="true" />
            </button>

            <div className="relative flex-1 min-w-0">
              <Search
                size={19}
                strokeWidth={2.2}
                className="pointer-events-none w-[19px] h-[19px] text-[#8A5634]/85 dark:text-[#D7CBB5] absolute left-3 top-1/2 -translate-y-1/2 z-10"
                aria-hidden="true"
              />
              <input
                type="text"
                inputMode="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search dishes..."
                aria-label="Search menu dishes"
                className="w-full h-10 pl-10 pr-7 rounded-[10px] bg-[#FAF3E6] dark:bg-[#1F1813] border border-[#E6DEC8] dark:border-[#43352A] text-xs sm:text-sm text-[#2B1F17] dark:text-[#F5EEE0] placeholder:text-[#78695B] focus:outline-none focus:border-[#8A5634]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange("")}
                  aria-label="Clear dish search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-[#78695B] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div ref={filterMenuRef} className="relative shrink-0">
              <button
                type="button"
                data-testid="waiter-mobile-diet-filter-btn"
                onClick={onToggleFilterMenu}
                aria-label="Filter dietary options"
                aria-expanded={showFilterMenu}
                className={`w-10 h-10 rounded-[10px] border inline-flex items-center justify-center transition cursor-pointer ${
                  vegFilter === "veg"
                    ? "bg-[#EEF7F0] border-[#2A7B46] text-[#2A7B46]"
                    : vegFilter === "nonveg"
                      ? "bg-[#FDF1F0] border-[#C53939] text-[#C53939]"
                      : "bg-[#FAF3E6] dark:bg-[#2E241C] border-[#E6DEC8] dark:border-[#43352A] text-[#2B1F17] dark:text-[#F5EEE0]"
                }`}
              >
                {renderDietaryButtonIcon(vegFilter)}
              </button>

              {showFilterMenu && (
                <div
                  role="group"
                  aria-label="Dietary filter"
                  className="absolute right-0 mt-1.5 z-40 w-[144px] rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] shadow-xl p-0.5 space-y-0.5"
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
              data-testid="waiter-mobile-menu-cart-btn"
              onClick={onOpenCart}
              aria-label={`Open KOT order basket (${totalSelectedCount})`}
              className={`relative w-10 h-10 rounded-[10px] border inline-flex items-center justify-center transition cursor-pointer shrink-0 ${
                totalSelectedCount > 0
                  ? "bg-[#8A5634] border-[#8A5634] text-[#FFFDF9]"
                  : "bg-[#FAF3E6] dark:bg-[#2E241C] border-[#E6DEC8] dark:border-[#43352A] text-[#2B1F17] dark:text-[#F5EEE0]"
              }`}
            >
              <ShoppingCart size={WAITER_ICON_SIZES.md} aria-hidden="true" />
              {totalSelectedCount > 0 && (
                <span
                  data-testid="waiter-mobile-menu-cart-count"
                  className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#2A7B46] text-[#FFFDF9] text-[10px] font-extrabold font-mono flex items-center justify-center leading-none shadow-2xs"
                >
                  {totalSelectedCount}
                </span>
              )}
            </button>
          </div>

          {/* Row 2: Scrollable Category Pills (single horizontal scrollable line) */}
          <div
            role="tablist"
            aria-label="Menu categories"
            className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
          >
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={activeCategoryId === cat.id}
                onClick={() => onSelectCategory(cat.id)}
                className={`px-3.5 py-1.5 rounded-full border text-xs font-bold whitespace-nowrap transition cursor-pointer shrink-0 ${
                  activeCategoryId === cat.id
                    ? "bg-[#8A5634] border-[#8A5634] text-[#FFFDF9] shadow-2xs"
                    : "bg-[#FAF3E6] dark:bg-[#2E241C] border-[#E6DEC8] dark:border-[#43352A] text-[#78695B] dark:text-[#E6D8C8]"
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Scrollable Dishes List: Strictly 1 Item Per Row with 92x92 Dish Image */}
      <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden w-full max-w-2xl mx-auto px-[14px] py-[14px] pb-[24px] flex flex-col [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        {isPending ? (
          <div className="space-y-[12px] animate-pulse">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="h-[116px] rounded-[12px] border border-[#E6DEC8] bg-[#FFFDF9]"
              />
            ))}
          </div>
        ) : isError ? (
          <div className="flex-1 min-h-[260px] rounded-[12px] border border-[#F2C9C6] bg-[#FFFDF9] p-[24px] flex flex-col items-center justify-center text-center gap-[12px]">
            <p className="text-xs font-bold text-[#C53939]">
              {extractWaiterApiErrorMessage(error, "Unable to load live menu catalog.")}
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="px-[16px] py-[8px] rounded-[10px] bg-[#8A5634] text-[#FFFDF9] text-xs font-bold cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="flex-1 min-h-[280px] rounded-[12px] border border-[#E6DEC8] bg-[#FFFDF9] dark:border-[#43352A] dark:bg-[#251D17] p-[28px] flex flex-col items-center justify-center text-center gap-[12px]">
            <div className="w-[52px] h-[52px] rounded-full bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] flex items-center justify-center text-[#8A5634]">
              <UtensilsCrossed size={22} aria-hidden="true" />
            </div>
            <div className="space-y-1 max-w-xs">
              <p className="text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                No dishes found
              </p>
              <p className="text-xs text-[#78695B] dark:text-[#BFAEA0]">
                Try a different search keyword, dietary filter, or category pill.
              </p>
            </div>
            <button
              type="button"
              onClick={onResetFilters}
              className="mt-1 px-[16px] py-[8px] rounded-[10px] bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#8A5634] border border-[#E6DEC8] text-xs font-bold cursor-pointer"
            >
              Show All Dishes
            </button>
          </div>
        ) : (
          <div
            data-testid="waiter-mobile-menu-list"
            className="grid grid-cols-1 gap-[12px] min-w-0"
          >
            {filteredItems.map((item) => {
              const qty = draftQtyByItemId[item.id] ?? 0;
              const isVeg = isMenuItemVeg(item);
              const promo = item.promo;
              const isOrderable = item.available && promo?.orderable !== false;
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
                  data-testid={`waiter-mobile-menu-card-${item.id}`}
                  className={`rounded-[12px] border p-[12px] flex items-stretch gap-[12px] min-w-0 overflow-hidden shadow-2xs transition ${
                    qty > 0
                      ? "bg-[#FFFDF9] dark:bg-[#2E241C] border-[#8A5634] ring-1 ring-[#8A5634]/20"
                      : "bg-[#FFFDF9] dark:bg-[#251D17] border-[#E6DEC8] dark:border-[#43352A]"
                  } ${!isOrderable ? "opacity-55" : ""}`}
                >
                  <MenuDishVisual
                    name={item.name}
                    imageUrl={item.imageUrl}
                    isVeg={isVeg}
                  />

                  <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] line-clamp-2 leading-snug break-words [overflow-wrap:anywhere]">
                        {item.name}
                      </h3>
                      <p className="text-[11px] font-semibold text-[#78695B] dark:text-[#BFAEA0] truncate mt-0.5">
                        {item.categoryName ?? "Dish"}
                        {!isOrderable
                          ? ` • ${promo?.scheduleLabel ?? promo?.unavailableReason ?? "Sold Out"}`
                          : ""}
                      </p>
                      {promo?.promoApplied && promo.promoBadge ? (
                        <span className="mt-1 inline-flex max-w-full truncate rounded-full bg-[#FDF1E4] border border-[#E7C9A5] px-2 py-0.5 text-[10px] font-bold text-[#87451F]">
                          {promo.promoBadge}
                        </span>
                      ) : promo?.scheduleLabel && item.available ? (
                        <span className="mt-1 inline-flex max-w-full truncate rounded-full bg-[#FAF3E6] border border-[#E4D8C3] px-2 py-0.5 text-[10px] font-semibold text-[#7A5B40]">
                          {promo.scheduleLabel}
                        </span>
                      ) : null}
                      {addonSummary ? (
                        <p className="text-[11px] font-semibold text-[#8A5634] dark:text-[#E6D8C8] mt-0.5 break-words [overflow-wrap:anywhere]">
                          + {addonSummary}
                        </p>
                      ) : null}
                      {savedNote ? (
                        <p className="text-[11px] italic text-[#78695B] dark:text-[#BFAEA0] break-words [overflow-wrap:anywhere]">
                          &ldquo;{savedNote}&rdquo;
                        </p>
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between gap-[8px] mt-[10px] pt-[8px] border-t border-[#E6DEC8]/60 dark:border-[#43352A]/60">
                      <div className="flex items-baseline gap-1.5 min-w-0">
                        <span className="text-sm font-mono font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums">
                          {formatInr(effectiveRupees)}
                        </span>
                        {promo?.promoApplied && promo.promoSavingsPaise > 0 && (
                          <span className="text-[11px] font-mono text-[#9A8C80] line-through tabular-nums">
                            {formatInr(regularRupees)}
                          </span>
                        )}
                      </div>

                      <div className="shrink-0">
                        {isOrderable && qty > 0 ? (
                          <WaiterQuantityStepper
                            itemName={item.name}
                            quantity={qty}
                            isSubmitting={isSubmitting}
                            decTestId={`waiter-mobile-qty-dec-${item.id}`}
                            valTestId={`waiter-mobile-qty-val-${item.id}`}
                            incTestId={`waiter-mobile-qty-inc-${item.id}`}
                            onDecrement={() => onUpdateQty(item, -1)}
                            onIncrement={() => onUpdateQty(item, 1)}
                          />
                        ) : (
                          <WaiterMenuAddButton
                            testId={`waiter-mobile-menu-item-${item.id}`}
                            itemName={item.name}
                            available={isOrderable}
                            disabled={isSubmitting}
                            onClick={() => onUpdateQty(item, 1)}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {totalSelectedCount > 0 && (
        <footer
          data-testid="waiter-mobile-view-cart-bar"
          className="shrink-0 z-20 border-t border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9]/95 dark:bg-[#251D17]/95 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm"
        >
          <div className="max-w-2xl mx-auto flex items-center justify-between gap-3 rounded-2xl bg-[#8A5634] px-4 py-3 text-[#FFFDF9] shadow-md">
            <div className="flex min-w-0 items-center gap-3">
              <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/18 border border-white/15">
                <ShoppingBag
                  size={22}
                  strokeWidth={2.2}
                  className="h-[22px] w-[22px]"
                  aria-hidden="true"
                />
              </span>
              <div className="min-w-0 leading-tight space-y-0.5">
                <p className="text-[11px] sm:text-xs font-semibold text-[#FAF3E6]/90 truncate">
                  {totalSelectedCount === 1
                    ? "1 item selected"
                    : `${totalSelectedCount} items selected`}
                </p>
                <p className="font-mono text-sm sm:text-base font-extrabold tabular-nums text-[#FFFDF9] truncate">
                  {formatInr(basketTotal)}
                </p>
              </div>
            </div>

            <button
              type="button"
              data-testid="waiter-mobile-view-cart-btn"
              onClick={onOpenCart}
              className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#FFFDF9] px-5 py-2.5 text-xs sm:text-sm font-extrabold text-[#8A5634] transition hover:bg-[#FAF3E6] cursor-pointer shadow-xs whitespace-nowrap"
            >
              <span>View Cart</span>
              <ArrowRight
                size={22}
                strokeWidth={2.5}
                className="h-[22px] w-[22px] shrink-0"
                aria-hidden="true"
              />
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}
