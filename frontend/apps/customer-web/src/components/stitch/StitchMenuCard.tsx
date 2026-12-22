import { Ban, Plus } from "lucide-react";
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

  return (
    <li
      data-testid={`menu-item-${item.id}`}
      className={`flex min-w-0 flex-col justify-between gap-2 overflow-hidden rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-2.5 ${
        !item.available ? "opacity-70" : ""
      }`}
    >
      <div className="flex w-full flex-col gap-2 text-left">
        <div className="relative h-24 w-full overflow-hidden rounded-[10px] border border-[var(--urqr-border)]/60 bg-[var(--urqr-surface-alt)]">
          <StitchDishThumb
            name={item.name}
            veg={item.veg}
            imageUrl={item.imageUrl}
            className="h-full w-full"
          />
          <span
            className={`absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 text-[9px] font-bold uppercase shadow-xs ${
              item.veg
                ? "border-[var(--urqr-veg)]/40 bg-[var(--urqr-veg-bg)]/95 text-[var(--urqr-veg)]"
                : "border-[var(--urqr-nonveg)]/40 bg-[var(--urqr-nonveg-bg)]/95 text-[var(--urqr-nonveg)]"
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                item.veg ? "bg-[var(--urqr-veg)]" : "bg-[var(--urqr-nonveg)]"
              }`}
            />
            {item.veg ? "Veg" : "Non-Veg"}
          </span>
        </div>

        <div className="flex flex-col gap-1">
          <h2 className="line-clamp-2 font-[var(--urqr-font-display)] text-[13px] font-semibold leading-[17px] text-[var(--urqr-text)]">
            {item.name}
          </h2>
          {item.description ? (
            <p className="line-clamp-2 text-[11px] leading-[15px] text-[var(--urqr-text-muted)]">
              {item.description}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-1 gap-y-1.5 border-t border-[var(--urqr-border)] pt-2">
        <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-[6px] border border-[var(--urqr-success-border)]/70 bg-[var(--urqr-success-bg)]/55 px-1.5 py-0.5 font-[var(--urqr-font-mono)] text-[11px] font-bold leading-[15px] tabular-nums text-[var(--urqr-primary-active)] sm:text-[12px]">
          {formatINR(item.pricePaise)}
        </span>

        {!item.available ? (
          <button
            type="button"
            disabled
            aria-label={`${item.name} is sold out`}
            className="ml-auto inline-flex max-w-full shrink-0 items-center justify-center gap-1 rounded-full bg-[var(--urqr-disabled-bg)] px-2 py-1 text-[10px] font-semibold text-[var(--urqr-disabled-text)]"
          >
            <Ban className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>Sold Out</span>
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
            className="urqr-focus ml-auto inline-flex min-h-[32px] shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full bg-[var(--urqr-primary)] px-3 py-1 text-[11.5px] font-bold leading-[15px] text-[var(--urqr-on-primary)] transition-colors hover:bg-[var(--urqr-primary-active)] sm:min-h-[34px] sm:px-3.5 sm:py-1.5 sm:text-[12px]"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
            <span>Add</span>
          </button>
        )}
      </div>
    </li>
  );
}
