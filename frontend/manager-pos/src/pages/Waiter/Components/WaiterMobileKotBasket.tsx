import { useState } from "react";
import {
  ArrowLeft,
  Minus,
  Plus,
  Send,
  ShoppingCart,
  Trash2,
} from "lucide-react";

import { formatInr } from "../../Table_Management/Types/Orders";
import {
  calculateAddonTotalDelta,
  formatAddonCountsSummary,
} from "../Services/WaiterTabletApiHelpers";
import {
  WAITER_BUTTON_SIZES,
  WAITER_ICON_SIZES,
  WAITER_THEME,
  formatWaiterFloorChairLabel,
  resolveMobileDishMotif,
} from "../Config/WaiterMobileConfig";
import type { WaiterMenuItem } from "../Types/waiterMobile.types";

export interface WaiterMobileKotBasketProps {
  chairCode: string;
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

function BasketItemThumb({
  name,
  imageUrl,
}: {
  name: string;
  imageUrl?: string | null;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const { Icon, accent, bg } = resolveMobileDishMotif(name);
  const showPhoto = Boolean(imageUrl?.trim()) && !imgFailed;

  if (showPhoto) {
    return (
      <img
        src={imageUrl!}
        alt={name}
        onError={() => setImgFailed(true)}
        className="w-[56px] h-[56px] rounded-[10px] object-cover object-center shrink-0 border border-[#E6DEC8]"
      />
    );
  }

  return (
    <div
      className="w-[56px] h-[56px] rounded-[10px] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-center shrink-0"
      style={{ backgroundColor: bg }}
    >
      <Icon size={22} strokeWidth={1.85} style={{ color: accent }} aria-hidden="true" />
    </div>
  );
}

export function WaiterMobileKotBasket({
  chairCode,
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
}: WaiterMobileKotBasketProps) {
  const displayChair = formatWaiterFloorChairLabel(chairCode);

  return (
    <div
      data-testid="waiter-mobile-kot-basket-screen"
      className="h-dvh w-full max-w-full overflow-x-hidden flex flex-col bg-[#FAF3E6] dark:bg-[#1A1410]"
    >
      {/* Pinned Header */}
      <header className="shrink-0 w-full bg-[#FFFDF9]/98 dark:bg-[#251D17]/98 border-b border-[#E6DEC8] dark:border-[#43352A] pt-[env(safe-area-inset-top)] shadow-2xs">
        <div className="w-full max-w-2xl mx-auto px-[16px] py-[12px] flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-[10px] min-w-0 flex-1">
            <button
              type="button"
              data-testid="waiter-mobile-basket-back-btn"
              onClick={onBackToMenu}
              aria-label="Back to Menu"
              className="w-10 h-10 rounded-[10px] bg-[#FAF3E6] dark:bg-[#2E241C] hover:bg-[#F5ECE4] dark:hover:bg-[#382A20] text-[#2B1F17] dark:text-[#F5EEE0] border border-[#E6DEC8] dark:border-[#43352A] inline-flex items-center justify-center transition shrink-0 cursor-pointer"
            >
              <ArrowLeft size={20} strokeWidth={2.2} aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] leading-tight truncate">
                  KOT Order Basket
                </h2>
                <span className="px-2 py-0.5 rounded-[6px] bg-[#FAF3E6] border border-[#E6DEC8] text-[10px] font-extrabold text-[#8A5634] shrink-0">
                  {displayChair}
                </span>
              </div>
              <p className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0] leading-tight mt-0.5 truncate">
                {totalSelectedCount} item(s) selected
              </p>
            </div>
          </div>

          {selectedEntries.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="px-[10px] py-[6px] rounded-[8px] bg-[#FDF1F0] hover:bg-[#FCE2E0] border border-[#F2C9C6] text-[11px] font-bold text-[#C53939] inline-flex items-center gap-1 transition cursor-pointer shrink-0"
            >
              <Trash2 size={13} aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </header>

      {/* Scrollable Middle Items + Add Items CTA */}
      <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden w-full max-w-2xl mx-auto px-[16px] py-[16px] flex flex-col [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        {selectedEntries.length === 0 ? (
          <div className="flex-1 min-h-[240px] w-full rounded-[12px] border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] p-[28px] flex flex-col items-center justify-center text-center gap-[14px] shadow-2xs">
            <div className="w-[56px] h-[56px] rounded-full bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-center text-[#8A5634] dark:text-[#D7CBB5] shadow-xs">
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
              className="mt-1 px-[20px] py-[10px] rounded-[10px] bg-[#8A5634] hover:bg-[#734527] text-[#FFFDF9] text-xs sm:text-sm font-bold shadow-xs transition cursor-pointer inline-flex items-center gap-1.5"
            >
              <Plus size={15} aria-hidden="true" />
              <span>Add Items</span>
            </button>
          </div>
        ) : (
          <div className="w-full space-y-[12px] pb-[6px] min-w-0">
            <div className="w-full space-y-[10px] min-w-0">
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
                    className="w-full min-w-0 p-[12px] rounded-[12px] bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] shadow-2xs space-y-[10px]"
                  >
                    {/* Top Row: Thumbnail + Name + Line Total */}
                    <div className="flex items-start justify-between gap-[10px] min-w-0">
                      <div className="flex items-center gap-[10px] min-w-0 flex-1">
                        <BasketItemThumb name={item.name} imageUrl={item.imageUrl} />
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] truncate leading-snug">
                            {item.name}
                          </h3>
                          {addonSummary ? (
                            <p className="text-[11px] text-[#8A5634] dark:text-[#E6D8C8] truncate mt-0.5">
                              + {addonSummary}
                            </p>
                          ) : null}
                          {savedNote ? (
                            <p className="text-[11px] italic text-[#78695B] dark:text-[#BFAEA0] truncate">
                              &ldquo;{savedNote}&rdquo;
                            </p>
                          ) : null}
                          <p className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0] mt-0.5 truncate">
                            {formatInr(item.price)} each
                            {addonTotalDelta > 0 ? ` • +${formatInr(addonTotalDelta)} add-ons` : ""}
                          </p>
                        </div>
                      </div>

                      <span className="shrink-0 font-mono text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums pt-0.5">
                        {formatInr(lineAmount)}
                      </span>
                    </div>

                    {/* Bottom Row: Category + Crisp Mobile Stepper */}
                    <div className="flex items-center justify-between gap-2 pt-[8px] border-t border-[#E6DEC8]/60 dark:border-[#43352A]/60 min-w-0">
                      <span className="text-[11px] font-semibold text-[#78695B] dark:text-[#BFAEA0] truncate">
                        {item.categoryName ?? "Menu Item"}
                      </span>

                      <div className="flex items-center gap-[6px] shrink-0">
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item, -1)}
                          aria-label={`Decrease ${item.name}`}
                          disabled={isSubmitting}
                          className="w-[30px] h-[30px] rounded-[8px] bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#D8CBB8] dark:border-[#43352A] font-bold text-[#2B1F17] dark:text-[#F5EEE0] inline-flex items-center justify-center cursor-pointer"
                        >
                          <Minus size={13} aria-hidden="true" />
                        </button>
                        <span className="w-[24px] text-center text-xs font-extrabold font-mono text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums">
                          {qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item, 1)}
                          aria-label={`Increase ${item.name}`}
                          disabled={!item.available || isSubmitting}
                          className="w-[30px] h-[30px] rounded-[8px] bg-[#8A5634] text-[#FFFDF9] font-bold inline-flex items-center justify-center cursor-pointer"
                        >
                          <Plus size={13} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            <button
              type="button"
              data-testid="waiter-mobile-basket-add-items-btn"
              onClick={onBackToMenu}
              className="w-full py-[12px] px-[16px] rounded-[12px] border-2 border-dashed border-[#8A5634]/45 bg-[#FFFDF9] hover:bg-[#FAF3E6] text-[#8A5634] text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <Plus size={16} aria-hidden="true" />
              <span>Add Items</span>
            </button>
          </div>
        )}
      </main>

      {/* Pinned Footer */}
      <footer className="shrink-0 w-full border-t border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] px-[16px] pt-[12px] pb-[max(0.875rem,env(safe-area-inset-bottom))] shadow-xs">
        <div className="w-full max-w-2xl mx-auto space-y-[10px] min-w-0">
          <div className="rounded-[10px] bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8]/80 dark:border-[#43352A] px-[14px] py-[10px] space-y-1 text-xs">
            <div className="flex items-center justify-between text-[#78695B] dark:text-[#BFAEA0]">
              <span>Subtotal</span>
              <span className="font-mono font-semibold text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums">
                {formatInr(basketSubtotal)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[#78695B] dark:text-[#BFAEA0]">
              <span>Taxes (CGST/SGST)</span>
              <span className="font-mono font-semibold text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums">
                {formatInr(basketTax)}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] pt-[6px] border-t border-[#E6DEC8] dark:border-[#43352A]">
              <span>Total Payable</span>
              <span className="font-mono tabular-nums">{formatInr(basketTotal)}</span>
            </div>
          </div>

          <button
            type="button"
            data-testid="waiter-mobile-submit-order-btn"
            disabled={!canSubmit || isSubmitting}
            onClick={onSubmit}
            className={`${WAITER_BUTTON_SIZES.primaryFull} !rounded-[12px] ${WAITER_THEME.primaryBtn} active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed`}
          >
            <Send size={WAITER_ICON_SIZES.md} className="w-[18px] h-[18px]" aria-hidden="true" />
            <span>{isSubmitting ? "Sending to Kitchen..." : "Send to Kitchen"}</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
