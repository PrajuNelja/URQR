import { Trash2 } from "lucide-react";
import { type CustomerCartItem } from "../../stores/cartStore";
import { formatINR } from "../../lib/money";
import { StitchDishThumb } from "./StitchDishThumb";
import { StitchQuantityStepper } from "./StitchQuantityStepper";

export interface StitchCartItemCardProps {
  item: CustomerCartItem;
  onIncrement: (lineKey: string) => void;
  onDecrement: (lineKey: string) => void;
  onRemove: (lineKey: string) => void;
}

/**
 * Stitch cart item card matching cart_verdant_home_mobile/code.html lines 82-113.
 */
export function StitchCartItemCard({
  item,
  onIncrement,
  onDecrement,
  onRemove,
}: StitchCartItemCardProps) {
  const formattedAddons = (item.addons ?? []).map((addon) =>
    item.quantity > 1 ? `+ ${item.quantity}× ${addon}` : `+ ${addon}`,
  );
  const metaParts: string[] = [
    item.veg ? "Veg" : "Non-Veg",
    ...(item.quantity > 1 ? [`${formatINR(item.unitPricePaise)} each`] : []),
  ];

  return (
    <li
      data-testid={`cart-item-${item.menuItemId}`}
      className="flex items-center gap-3 rounded-[16px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-3"
    >
      <StitchDishThumb
        name={item.name}
        veg={item.veg}
        size="sm"
        imageUrl={item.imageUrl}
        className="h-12 w-12 shrink-0 rounded-[12px] border border-[var(--urqr-border)]"
      />

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-[var(--urqr-font-display)] text-[13px] font-bold leading-snug text-[var(--urqr-text)]">
              {item.name}
            </h2>
            <p className="mt-0.5 truncate text-[11px] text-[var(--urqr-text-muted)]">
              {metaParts.join(" · ")}
            </p>
            {formattedAddons.length > 0 ? (
              <p className="mt-0.5 break-words text-[11px] font-medium text-[var(--urqr-text-secondary)]">
                Add-ons: {formattedAddons.join(", ")}
              </p>
            ) : null}
            {item.notes ? (
              <p className="mt-0.5 break-words text-[11px] italic text-[var(--urqr-text-muted)]">
                Note: &ldquo;{item.notes}&rdquo;
              </p>
            ) : null}
          </div>

          <button
            type="button"
            aria-label={`Remove ${item.name}`}
            onClick={() => onRemove(item.lineKey)}
            className="urqr-focus -mr-2 -mt-2 inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px]"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] border border-[var(--urqr-error-border)]/70 bg-[var(--urqr-error-bg)]/60 text-[var(--urqr-error)] transition-colors hover:bg-[var(--urqr-error-bg)]">
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </button>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
          <span className="inline-flex max-w-full shrink-0 items-center whitespace-nowrap rounded-[6px] border border-[var(--urqr-success-border)]/70 bg-[var(--urqr-success-bg)]/55 px-2 py-0.5 font-[var(--urqr-font-mono)] text-[13px] font-bold tabular-nums text-[var(--urqr-primary-active)]">
            {formatINR(item.unitPricePaise * item.quantity)}
          </span>

          <StitchQuantityStepper
            variant="cart-box"
            itemName={item.name}
            quantity={item.quantity}
            qtyTestId={`cart-qty-${item.menuItemId}`}
            onDecrement={() => onDecrement(item.lineKey)}
            onIncrement={() => onIncrement(item.lineKey)}
          />
        </div>
      </div>
    </li>
  );
}
