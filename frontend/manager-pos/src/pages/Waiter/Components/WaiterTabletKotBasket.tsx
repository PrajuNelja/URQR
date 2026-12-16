import { ArrowLeft, Minus, Plus, Send, UtensilsCrossed } from "lucide-react";

import { formatInr } from "../../Table_Management/Types/Orders";
import {
  WAITER_BUTTON_SIZES,
  WAITER_ICON_SIZES,
  WAITER_THEME,
} from "../Config/WaiterTabletThemeConfig";
import type { WaiterMenuItem } from "../Types/waiterTablet.types";

export interface WaiterTabletKotBasketProps {
  selectedEntries: Array<[string, number]>;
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
    <div data-testid="waiter-kot-basket-screen" className="pt-4 sm:pt-5 space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-[#E6DEC8] dark:border-[#43352A] pb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBackToMenu}
            aria-label="Back to Menu"
            className="px-3 py-1.5 rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] hover:bg-[#F5ECE4] text-[#2B1F17] dark:text-[#F5EEE0] border border-[#E6DEC8] dark:border-[#43352A] text-xs font-bold inline-flex items-center gap-1.5 transition shrink-0 cursor-pointer"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Menu</span>
          </button>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] truncate">
              KOT Order Basket
            </h3>
            <p className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0]">
              {totalSelectedCount} item(s)
            </p>
          </div>
        </div>

        {selectedEntries.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="text-xs font-semibold text-[#C53939] hover:underline py-1 px-2 cursor-pointer shrink-0"
          >
            Clear Basket
          </button>
        )}
      </div>

      <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        {selectedEntries.length === 0 ? (
          <div className="rounded-2xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] p-8 text-center space-y-2">
            <p className="text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
              No items selected
            </p>
            <button
              type="button"
              onClick={onBackToMenu}
              className="px-3.5 py-2 rounded-xl bg-[#8A5634] text-[#FFFDF9] text-xs font-bold cursor-pointer"
            >
              Add Items
            </button>
          </div>
        ) : (
          selectedEntries.map(([itemId, qty]) => {
            const item = menuById.get(itemId);
            if (!item) return null;
            return (
              <div
                key={itemId}
                className="p-3 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-3"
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
                    <p className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0]">
                      {formatInr(item.price)} × {qty}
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
                    {formatInr(item.price * qty)}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="pt-3 border-t border-[#E6DEC8] dark:border-[#43352A] space-y-2 text-xs">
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
        <div className="flex justify-between text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] pt-1">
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
    </div>
  );
}
