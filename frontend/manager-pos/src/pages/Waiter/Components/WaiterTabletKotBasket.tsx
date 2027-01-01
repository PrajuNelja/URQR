import { ArrowLeft, Plus, Send, ShoppingCart, Trash2 } from "lucide-react";

import { formatInr } from "../../Table_Management/Types/Orders";
import { MenuItemImage } from "../../../components/MenuItemImage";
import {
  calculateAddonTotalDelta,
  formatAddonCountsSummary,
} from "../Services/WaiterTabletApiHelpers";
import {
  WAITER_BUTTON_SIZES,
  WAITER_ICON_SIZES,
  WAITER_THEME,
} from "../Config/WaiterTabletThemeConfig";
import type { WaiterMenuItem } from "../Types/waiterTablet.types";
import { WaiterQuantityStepper } from "./WaiterQuantityControls";
import { OrderCourseSelector, OrderCourseStagingToggle } from "../../../components/Operations/OrderCourseAssignment";

export interface WaiterTabletKotBasketProps {
  selectedEntries: Array<[string, number]>;
  selectedAddonIdsByItemId?: Record<string, string[]>;
  addonCountsByItemId?: Record<string, Record<string, number>>;
  notesByItemId?: Record<string, string>;
  stageCourses?: boolean;
  courseNumbersByItemId?: Record<string, number>;
  onStageCoursesChange?: (checked: boolean) => void;
  onCourseNumberChange?: (itemId: string, courseNumber: number) => void;
  totalSelectedCount: number;
  menuById: Map<string, WaiterMenuItem>;
  basketSubtotal: number;
  basketTax: number;
  basketTotal: number;
  canSubmit: boolean;
  isSubmitting: boolean;
  onBackToMenu: () => void;
  onClear: () => void;
  onUpdateQty: (item: WaiterMenuItem, delta: number) => void;
  onSubmit: () => void;
}

export function WaiterTabletKotBasket({
  selectedEntries,
  selectedAddonIdsByItemId = {},
  addonCountsByItemId = {},
  notesByItemId = {},
  stageCourses = false,
  courseNumbersByItemId = {},
  onStageCoursesChange = () => undefined,
  onCourseNumberChange = () => undefined,
  totalSelectedCount,
  menuById,
  basketSubtotal,
  basketTax,
  basketTotal,
  canSubmit,
  isSubmitting,
  onBackToMenu,
  onClear,
  onUpdateQty,
  onSubmit,
}: WaiterTabletKotBasketProps) {
  return (
    <div
      data-testid="waiter-kot-basket-screen"
      className="flex-1 min-h-0 flex flex-col bg-[#FFFDF9] dark:bg-[#251D17]"
    >
      {/* Pinned Header */}
      <header className="shrink-0 px-4 py-3 bg-[#FFFDF9] dark:bg-[#251D17] border-b border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-2.5 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBackToMenu}
            aria-label="Back to Menu"
            className="w-10 h-10 rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] hover:bg-[#F5ECE4] dark:hover:bg-[#382A20] text-[#2B1F17] dark:text-[#F5EEE0] border border-[#E6DEC8] dark:border-[#43352A] inline-flex items-center justify-center transition shrink-0 cursor-pointer shadow-2xs"
          >
            <ArrowLeft size={19} strokeWidth={2.2} aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm sm:text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] leading-tight truncate">
              KOT Order Basket
            </h3>
            <p className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0] leading-tight mt-0.5 truncate">
              {totalSelectedCount} {totalSelectedCount === 1 ? "item" : "items"} selected
            </p>
          </div>
        </div>

        {selectedEntries.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="px-3 py-1.5 rounded-xl bg-[#FDF1F0] hover:bg-[#FCE2E0] border border-[#F2C9C6] text-xs font-bold text-[#C53939] inline-flex items-center gap-1.5 transition cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Trash2 size={14} aria-hidden="true" />
            <span>Clear Basket</span>
          </button>
        )}
      </header>

      {/* Scrollable Middle Items (or Full-Height Empty State) */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden bg-[#FAF3E6]/65 dark:bg-[#1E1712] px-4 py-4 flex flex-col [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        {selectedEntries.length === 0 ? (
          <div className="flex-1 min-h-[240px] rounded-2xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] p-8 flex flex-col items-center justify-center text-center gap-3.5 shadow-2xs">
            <div className="w-14 h-14 rounded-full bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-center text-[#8A5634] dark:text-[#D7CBB5] shadow-xs">
              <ShoppingCart size={24} aria-hidden="true" />
            </div>
            <div className="space-y-1 max-w-xs">
              <p className="text-sm sm:text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                No items selected
              </p>
              <p className="text-xs text-[#78695B] dark:text-[#BFAEA0]">
                Add dishes from the menu to send a KOT to the kitchen.
              </p>
            </div>
            <button
              type="button"
              onClick={onBackToMenu}
              className="mt-1 px-5 py-2.5 rounded-xl bg-[#8A5634] hover:bg-[#734527] text-[#FFFDF9] text-xs sm:text-sm font-bold shadow-xs transition cursor-pointer"
            >
              Add Items
            </button>
          </div>
        ) : (
          <div className="space-y-3 pb-1 min-w-0">
            <OrderCourseStagingToggle checked={stageCourses} onChange={onStageCoursesChange} />
            {selectedEntries.map(([itemId, qty]) => {
              const item = menuById.get(itemId);
              if (!item) return null;
              const counts = addonCountsByItemId[itemId] ??
                Object.fromEntries(
                  (selectedAddonIdsByItemId[itemId] ?? []).map((id) => [id, qty]),
                );
              const addons = item.addons ?? [];
              const addonSummary = formatAddonCountsSummary(addons, qty, counts);
              const savedNote = notesByItemId[itemId];
              const addonTotalDelta = calculateAddonTotalDelta(addons, qty, counts);
              const lineAmount = item.price * qty + addonTotalDelta;
              return (
                <article
                  key={itemId}
                  className="p-3.5 rounded-2xl bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] space-y-2.5 min-w-0 overflow-hidden shadow-2xs"
                >
                  {/* Row 1: 56px Dish Image + Full Dish Name / Add-ons / Notes + Line Total */}
                  <div className="flex items-start justify-between gap-3 min-w-0">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <MenuItemImage
                        name={item.name}
                        imageUrl={item.imageUrl}
                        className="w-[56px] h-[56px] rounded-xl object-contain shrink-0 border border-[#E6DEC8] dark:border-[#43352A]"
                      />
                      <div className="min-w-0 flex-1">
                        <h4 className="text-[13px] sm:text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] leading-snug line-clamp-2 break-words [overflow-wrap:anywhere]">
                          {item.name}
                        </h4>
                        {addonSummary ? (
                          <p className="text-[11px] font-semibold text-[#8A5634] dark:text-[#E6D8C8] mt-0.5 break-words [overflow-wrap:anywhere]">
                            + {addonSummary}
                          </p>
                        ) : null}
                        {savedNote ? (
                          <p className="text-[11px] italic text-[#78695B] dark:text-[#BFAEA0] mt-0.5 break-words [overflow-wrap:anywhere]">
                            &ldquo;{savedNote}&rdquo;
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <span className="shrink-0 font-mono text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums whitespace-nowrap pt-0.5">
                      {formatInr(lineAmount)}
                    </span>
                  </div>

                  {stageCourses && (
                    <div className="border-t border-dashed border-[#DFCBB3] pt-2.5 dark:border-[#43352A]">
                      <OrderCourseSelector
                        itemName={item.name}
                        value={courseNumbersByItemId[itemId] ?? 1}
                        onChange={(courseNumber) => onCourseNumberChange(itemId, courseNumber)}
                      />
                    </div>
                  )}
                  {/* Row 2: Unit Breakdown + Unified Boxed Stepper */}
                  <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-dashed border-[#DFCBB3] dark:border-[#43352A] min-w-0">
                    <p className="text-[11.5px] font-mono text-[#78695B] dark:text-[#BFAEA0] truncate min-w-0">
                      {formatInr(item.price)} × {qty}
                      {addonTotalDelta > 0 ? ` + ${formatInr(addonTotalDelta)}` : ""}
                    </p>

                    <WaiterQuantityStepper
                      itemName={item.name}
                      quantity={qty}
                      isSubmitting={isSubmitting}
                      disableIncrement={!item.available}
                      onDecrement={() => onUpdateQty(item, -1)}
                      onIncrement={() => onUpdateQty(item, 1)}
                    />
                  </div>
                </article>
              );
            })}

            <button
              type="button"
              onClick={onBackToMenu}
              className="w-full py-3 px-4 rounded-2xl border-2 border-dashed border-[#8A5634]/45 bg-[#FFFDF9] hover:bg-[#FAF3E6] text-[#8A5634] text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <Plus size={16} strokeWidth={2.5} aria-hidden="true" />
              <span>Add Items</span>
            </button>
          </div>
        )}
      </div>

      {/* Pinned Footer */}
      <footer className="shrink-0 border-t border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] px-4 sm:px-5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] space-y-3 shadow-xs">
        <div className="rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8]/80 dark:border-[#43352A] px-3.5 py-2.5 space-y-1.5 text-xs">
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
          <div className="flex justify-between text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] pt-1.5 border-t border-[#E6DEC8]/80 dark:border-[#43352A]">
            <span>Total Payable</span>
            <span className="font-mono tabular-nums">{formatInr(basketTotal)}</span>
          </div>
        </div>

        <button
          type="button"
          data-testid="waiter-submit-order-btn"
          disabled={!canSubmit || isSubmitting}
          onClick={onSubmit}
          className={`${WAITER_BUTTON_SIZES.primaryFull} ${WAITER_THEME.primaryBtn} active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed`}
        >
          <Send size={WAITER_ICON_SIZES.md} className="w-[18px] h-[18px]" aria-hidden="true" />
          <span>{isSubmitting ? "Sending to Kitchen..." : "Send to Kitchen"}</span>
        </button>
      </footer>
    </div>
  );
}
