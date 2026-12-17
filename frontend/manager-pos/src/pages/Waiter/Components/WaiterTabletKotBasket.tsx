import { ArrowLeft, Minus, Plus, Send, ShoppingCart, UtensilsCrossed } from "lucide-react";

import { formatInr } from "../../Table_Management/Types/Orders";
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

export interface WaiterTabletKotBasketProps {
  selectedEntries: Array<[string, number]>;
  selectedAddonIdsByItemId?: Record<string, string[]>;
  addonCountsByItemId?: Record<string, Record<string, number>>;
  notesByItemId?: Record<string, string>;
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
      <header className="shrink-0 px-4 sm:px-5 py-3.5 bg-[#FAF3E6]/70 dark:bg-[#2E241C]/70 border-b border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBackToMenu}
            aria-label="Back to Menu"
            className="px-3 py-1.5 rounded-xl bg-[#FFFDF9] dark:bg-[#251D17] hover:bg-[#F5ECE4] dark:hover:bg-[#382A20] text-[#2B1F17] dark:text-[#F5EEE0] border border-[#E6DEC8] dark:border-[#43352A] text-xs font-bold inline-flex items-center gap-1.5 transition shrink-0 cursor-pointer shadow-2xs"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Menu</span>
          </button>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] leading-tight truncate">
              KOT Order Basket
            </h3>
            <p className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0] leading-tight mt-0.5">
              {totalSelectedCount} item(s)
            </p>
          </div>
        </div>

        {selectedEntries.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="px-2.5 py-1.5 rounded-xl text-xs font-bold text-[#C53939] hover:bg-[#FDF1F0] dark:hover:bg-[#361A1A] transition cursor-pointer shrink-0"
          >
            Clear Basket
          </button>
        )}
      </header>

      {/* Scrollable Middle Items (or Full-Height Empty State) */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-4 flex flex-col [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        {selectedEntries.length === 0 ? (
          <div className="flex-1 min-h-[240px] rounded-2xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6]/65 dark:bg-[#2E241C]/50 p-8 flex flex-col items-center justify-center text-center gap-3.5">
            <div className="w-14 h-14 rounded-full bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-center text-[#8A5634] dark:text-[#D7CBB5] shadow-xs">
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
          <div className="space-y-2.5 pb-1">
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
                <div
                  key={itemId}
                  className="p-3.5 rounded-2xl bg-[#FAF3E6]/80 dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.name}
                        className="w-11 h-11 rounded-xl object-cover shrink-0 border border-[#E6DEC8]"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-center shrink-0 text-[#8A5634]">
                        <UtensilsCrossed size={16} aria-hidden="true" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-[#2B1F17] dark:text-[#F5EEE0] truncate">
                        {item.name}
                      </p>
                      {addonSummary ? (
                        <p className="text-[11px] text-[#8A5634] dark:text-[#E6D8C8] truncate">
                          + {addonSummary}
                        </p>
                      ) : null}
                      {savedNote ? (
                        <p className="text-[11px] italic text-[#78695B] dark:text-[#BFAEA0] truncate">
                          &ldquo;{savedNote}&rdquo;
                        </p>
                      ) : null}
                      <p className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0] mt-0.5">
                        {formatInr(item.price)} × {qty}
                        {addonTotalDelta > 0 ? ` + ${formatInr(addonTotalDelta)}` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item, -1)}
                        aria-label={`Decrease ${item.name}`}
                        disabled={isSubmitting}
                        className="w-7 h-7 rounded-lg bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] font-bold text-[#2B1F17] dark:text-[#F5EEE0] inline-flex items-center justify-center cursor-pointer"
                      >
                        <Minus size={12} aria-hidden="true" />
                      </button>
                      <span className="w-6 text-center text-xs font-extrabold font-mono text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums">
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item, 1)}
                        aria-label={`Increase ${item.name}`}
                        disabled={!item.available || isSubmitting}
                        className="w-7 h-7 rounded-lg bg-[#8A5634] text-[#FFFDF9] font-bold inline-flex items-center justify-center cursor-pointer"
                      >
                        <Plus size={12} aria-hidden="true" />
                      </button>
                    </div>
                    <span className="min-w-[64px] text-right font-mono text-xs font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums">
                      {formatInr(lineAmount)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Pinned Footer */}
      <footer className="shrink-0 border-t border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] px-4 sm:px-5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] space-y-3">
        <div className="space-y-1.5 text-xs">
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
          <div className="flex justify-between text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] pt-2 border-t border-[#E6DEC8]/80 dark:border-[#43352A]">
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
