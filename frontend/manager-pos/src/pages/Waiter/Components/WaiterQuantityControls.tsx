import { Minus, Plus } from "lucide-react";

export interface WaiterMenuAddButtonProps {
  testId: string;
  itemName: string;
  available: boolean;
  disabled?: boolean;
  onClick: () => void;
}

/**
 * Unified Waiter Menu "+ Add" / "Sold Out" button used across Waiter Tablet & Mobile
 * with matched height (`38px`) to prevent card jump when switching to the stepper.
 */
export function WaiterMenuAddButton({
  testId,
  itemName,
  available,
  disabled = false,
  onClick,
}: WaiterMenuAddButtonProps) {
  if (!available) {
    return (
      <button
        type="button"
        data-testid={testId}
        disabled
        aria-label={`${itemName} is sold out`}
        className="h-[38px] px-3.5 rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] text-xs font-bold text-[#9E8E7E] cursor-not-allowed whitespace-nowrap"
      >
        Sold Out
      </button>
    );
  }

  return (
    <button
      type="button"
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      className="h-[38px] md:h-[36px] lg:h-[40px] xl:h-[42px] 2xl:h-[44px] min-w-[78px] lg:min-w-[88px] xl:min-w-[96px] px-3 lg:px-4 rounded-xl bg-[#8A5634] hover:bg-[#734527] text-[#FFFDF9] text-xs lg:text-[13px] xl:text-sm 2xl:text-[15px] font-extrabold inline-flex items-center justify-center gap-1.5 shadow-2xs transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
    >
      <Plus size={16} strokeWidth={2.6} aria-hidden="true" />
      <span>Add</span>
    </button>
  );
}

export interface WaiterQuantityStepperProps {
  itemName: string;
  quantity: number;
  isSubmitting?: boolean;
  disableIncrement?: boolean;
  decTestId?: string;
  valTestId?: string;
  incTestId?: string;
  onDecrement: () => void;
  onIncrement: () => void;
}

/**
 * Unified single-box `- [qty] +` stepper shared identically across Waiter Tablet Menu,
 * Waiter Mobile Menu, Waiter Tablet KOT Basket, and Waiter Mobile KOT Basket.
 */
export function WaiterQuantityStepper({
  itemName,
  quantity,
  isSubmitting = false,
  disableIncrement = false,
  decTestId,
  valTestId,
  incTestId,
  onDecrement,
  onIncrement,
}: WaiterQuantityStepperProps) {
  return (
    <div
      role="group"
      aria-label={`${itemName} quantity`}
      className="inline-flex h-[38px] md:h-[36px] lg:h-[40px] xl:h-[42px] 2xl:h-[44px] shrink-0 items-center overflow-hidden rounded-xl border-[1.5px] border-[#C9A986] dark:border-[#6E533B] bg-[#FFFDF9] dark:bg-[#251D17] shadow-2xs"
    >
      <button
        type="button"
        data-testid={decTestId}
        onClick={onDecrement}
        aria-label={`Decrease ${itemName}`}
        disabled={isSubmitting}
        className="inline-flex h-full w-[38px] items-center justify-center border-r border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] hover:bg-[#EFE2CE] dark:hover:bg-[#382A20] text-[#2B1F17] dark:text-[#F5EEE0] transition cursor-pointer disabled:opacity-40"
      >
        <Minus size={16} strokeWidth={2.6} aria-hidden="true" />
      </button>
      <span
        data-testid={valTestId}
        className="min-w-[32px] px-1.5 text-center font-mono text-[13px] sm:text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums"
      >
        {quantity}
      </span>
      <button
        type="button"
        data-testid={incTestId}
        onClick={onIncrement}
        aria-label={`Increase ${itemName}`}
        disabled={disableIncrement || isSubmitting}
        className="inline-flex h-full w-[38px] items-center justify-center bg-[#8A5634] hover:bg-[#734527] text-[#FFFDF9] transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
      >
        <Plus size={16} strokeWidth={2.6} aria-hidden="true" />
      </button>
    </div>
  );
}
