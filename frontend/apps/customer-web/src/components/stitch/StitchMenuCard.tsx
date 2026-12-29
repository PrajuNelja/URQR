import { Ban, Clock, Plus, Sparkles } from "lucide-react";
import { type PublicMenuItem } from "@urqr/types";
import { formatINR } from "../../lib/money";
import { StitchDishThumb } from "./StitchDishThumb";
import { StitchQuantityStepper } from "./StitchQuantityStepper";

export interface StitchMenuCardProps {
  item: PublicMenuItem;
  qtyInCart: number;
  previousOrderQuantity?: number;
  onOpenDetail: (item: PublicMenuItem) => void;
  onDecrement: (menuItemId: string) => void;
}

/**
 * 2-column Stitch menu card matching menu_verdant_home_mobile/code.html:
 * fixed h-24 image area, clean Veg/Non-Veg indicator, left INR price, right + Add or stepper.
 */
export function StitchMenuCard({
  item,
  qtyInCart,
  previousOrderQuantity = 0,
  onOpenDetail,
  onDecrement,
}: StitchMenuCardProps) {
  const displayedQuantity = previousOrderQuantity + qtyInCart;
  const promo = item.promo;
  const isOrderable = item.available && (promo?.orderable ?? true);
  const effectivePricePaise = promo?.promoApplied
    ? promo.effectiveUnitPricePaise
    : item.pricePaise;
  const showStrikePrice = Boolean(
    promo?.promoApplied && promo.promoSavingsPaise > 0,
  );
  const scheduleBlocked =
    promo?.scheduleStatus === "ENDED" || promo?.scheduleStatus === "UPCOMING";
  const disabledLabel = !item.available
    ? "Sold Out"
    : scheduleBlocked
      ? promo?.scheduleStatus === "UPCOMING"
        ? "Upcoming"
        : "Ended"
      : "Unavailable";

  return (
    <li
      data-testid={`menu-item-${item.id}`}
      className={`flex min-w-0 flex-col justify-between gap-2 overflow-hidden rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-2 min-[400px]:p-2.5 ${
        !isOrderable ? "opacity-75" : ""
      }`}
    >
      <div className="flex w-full flex-col gap-2 text-left">
        <div className="relative h-24 w-full overflow-hidden rounded-[10px] border border-[var(--urqr-border)]/60">
          <StitchDishThumb
            name={item.name}
            imageUrl={item.imageUrl}
            className="h-full w-full"
          />
          {promo?.promoApplied && promo.promoBadge ? (
            <span
              data-testid={`menu-promo-${item.id}`}
              className="absolute left-1.5 top-1.5 inline-flex max-w-[calc(100%-12px)] items-center gap-1 truncate rounded-full bg-[#87451F]/92 px-2 py-0.5 text-[9.5px] font-bold leading-tight text-white shadow-xs"
            >
              <Sparkles className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{promo.promoBadge}</span>
            </span>
          ) : null}
        </div>

        <div className="flex flex-col gap-1 min-w-0">
          <h2 className="line-clamp-2 font-[var(--urqr-font-display)] text-[13px] font-semibold leading-[17px] text-[var(--urqr-text)]">
            {item.name}
          </h2>
          {item.description ? (
            <p className="line-clamp-2 text-[11px] leading-[15px] text-[var(--urqr-text-muted)]">
              {item.description}
            </p>
          ) : null}
          {promo?.scheduleStatus && promo.scheduleStatus !== "ACTIVE" ? (
            <span
              data-testid={`menu-schedule-${item.id}`}
              className="mt-0.5 inline-flex w-fit max-w-full items-center truncate rounded-full border border-[#E7D4BA] bg-[#FDF5E8] px-1.5 py-0.5 text-[10px] font-semibold text-[#87451F]"
            >
              <span className="truncate">
                {promo.scheduleLabel ?? promo.unavailableReason ?? disabledLabel}
              </span>
            </span>
          ) : !promo?.promoApplied && promo?.scheduleLabel ? (
            <span
              data-testid={`menu-upcoming-hh-${item.id}`}
              className="mt-0.5 inline-flex w-fit max-w-full items-center truncate rounded-full border border-[#E7D4BA] bg-[#FDF5E8] px-1.5 py-0.5 text-[10px] font-medium text-[#87451F]"
            >
              <span className="truncate">{promo.scheduleLabel}</span>
            </span>
          ) : promo?.unavailableReason && !promo.orderable ? (
            <span
              data-testid={`menu-unavailable-reason-${item.id}`}
              className="mt-0.5 inline-flex w-fit max-w-full items-center truncate rounded-full border border-[var(--urqr-error-border)] bg-[var(--urqr-error-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--urqr-error)]"
            >
              <span className="truncate">{promo.unavailableReason}</span>
            </span>
          ) : null}
          {item.etaMinMinutes != null && item.etaMaxMinutes != null ? (
            <span
              data-testid={`menu-eta-${item.id}`}
              className="mt-0.5 inline-flex w-fit max-w-full items-center gap-1 whitespace-nowrap rounded-full bg-[var(--urqr-surface-alt)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--urqr-text-muted)]"
            >
              <Clock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
              <span>~{item.etaMinMinutes}–{item.etaMaxMinutes}m</span>
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex min-w-0 flex-nowrap items-center justify-between gap-1 border-t border-[var(--urqr-border)] pt-2">
        <span className="inline-flex min-w-0 shrink items-center gap-1 whitespace-nowrap rounded-[6px] border border-[var(--urqr-success-border)]/70 bg-[var(--urqr-success-bg)]/55 px-1 py-0.5 font-[var(--urqr-font-mono)] text-[10.5px] font-bold leading-[14px] tabular-nums text-[var(--urqr-primary-active)] min-[400px]:px-1.5 min-[400px]:text-[11.5px] sm:text-[12px]">
          <span>{formatINR(effectivePricePaise)}</span>
          {showStrikePrice ? (
            <span className="text-[9.5px] font-normal line-through opacity-65">
              {formatINR(promo!.basePricePaise)}
            </span>
          ) : null}
        </span>

        {!isOrderable ? (
          <button
            type="button"
            disabled
            aria-label={`${item.name} is ${disabledLabel.toLowerCase()}`}
            className="ml-auto inline-flex max-w-full shrink-0 items-center justify-center gap-1 rounded-full bg-[var(--urqr-disabled-bg)] px-2 py-1 text-[10px] font-semibold text-[var(--urqr-disabled-text)]"
          >
            <Ban className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{disabledLabel}</span>
          </button>
        ) : displayedQuantity > 0 ? (
          <div className="ml-auto flex max-w-full shrink-0 justify-end">
            <StitchQuantityStepper
              variant="menu-pill"
              itemName={item.name}
              quantity={displayedQuantity}
              qtyTestId={`menu-qty-${item.id}`}
              decrementDisabled={qtyInCart <= 0}
              onDecrement={() => {
                if (qtyInCart > 0) onDecrement(item.id);
              }}
              onIncrement={() => onOpenDetail(item)}
            />
          </div>
        ) : (
          <button
            type="button"
            aria-label={`Add ${item.name}`}
            onClick={() => onOpenDetail(item)}
            className="urqr-focus ml-auto inline-flex min-h-[28px] shrink-0 cursor-pointer items-center justify-center gap-0.5 rounded-full bg-[var(--urqr-primary)] px-2.5 py-0.5 text-[11px] font-bold leading-[14px] text-[var(--urqr-on-primary)] transition-colors hover:bg-[var(--urqr-primary-active)] min-[400px]:min-h-[32px] min-[400px]:gap-1 min-[400px]:px-3 min-[400px]:py-1 min-[400px]:text-[11.5px] sm:min-h-[34px] sm:px-3.5 sm:py-1.5 sm:text-[12px]"
          >
            <Plus className="h-3 w-3 shrink-0 min-[400px]:h-3.5 min-[400px]:w-3.5" strokeWidth={2.5} aria-hidden="true" />
            <span>Add</span>
          </button>
        )}
      </div>
    </li>
  );
}
