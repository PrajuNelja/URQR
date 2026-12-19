import { Minus, Plus } from "lucide-react";

export interface StitchQuantityStepperProps {
  itemName: string;
  quantity: number;
  onDecrement: () => void;
  decrementDisabled?: boolean;
  onIncrement: () => void;
  qtyTestId?: string;
  variant?: "menu-pill" | "cart-box";
}

/**
 * Separate reusable Stitch quantity stepper sized accurately for both narrow
 * 2-column Menu cards (left price + right stepper) and Cart item rows.
 */
export function StitchQuantityStepper({
  itemName,
  quantity,
  onDecrement,
  decrementDisabled = false,
  onIncrement,
  qtyTestId,
  variant = "cart-box",
}: StitchQuantityStepperProps) {
  if (variant === "menu-pill") {
    return (
      <div
        role="group"
        aria-label={`${itemName} quantity`}
        className="inline-flex h-[30px] max-w-full shrink items-center overflow-hidden rounded-full border border-[var(--urqr-primary)]/40 bg-[var(--urqr-surface-alt)] px-0.5 sm:h-[32px] sm:px-1"
      >
        <button
          type="button"
          aria-label={`Decrease ${itemName}`}
          onClick={onDecrement}
          disabled={decrementDisabled}
          className="urqr-focus inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center text-[var(--urqr-text)] transition-colors hover:text-[var(--urqr-primary)] disabled:opacity-35 sm:h-7 sm:w-7"
        >
          <Minus className="h-3 w-3 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
        </button>
        <span
          data-testid={qtyTestId}
          className="min-w-[16px] px-0.5 text-center font-[var(--urqr-font-mono)] text-[11px] font-bold tabular-nums text-[var(--urqr-text)] sm:min-w-[20px] sm:px-1 sm:text-[12px]"
        >
          {quantity}
        </span>
        <button
          type="button"
          aria-label={`Increase ${itemName}`}
          onClick={onIncrement}
          className="urqr-focus inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center text-[var(--urqr-primary)] transition-colors hover:text-[var(--urqr-primary-active)] sm:h-7 sm:w-7"
        >
          <Plus className="h-3 w-3 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label={`${itemName} cart quantity`}
      className="inline-flex shrink-0 items-center overflow-hidden rounded-[8px] border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)]"
    >
      <button
        type="button"
        aria-label={`Decrease ${itemName}`}
        onClick={onDecrement}
        className="urqr-focus flex h-6 w-7 cursor-pointer items-center justify-center text-[var(--urqr-text)] transition-colors hover:bg-[var(--urqr-border)]/40"
      >
        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <span
        data-testid={qtyTestId}
        className="w-6 text-center font-[var(--urqr-font-mono)] text-[12px] font-bold tabular-nums text-[var(--urqr-text)]"
      >
        {quantity}
      </span>
      <button
        type="button"
        aria-label={`Increase ${itemName}`}
        onClick={onIncrement}
        className="urqr-focus flex h-6 w-7 cursor-pointer items-center justify-center text-[var(--urqr-text)] transition-colors hover:bg-[var(--urqr-border)]/40"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
