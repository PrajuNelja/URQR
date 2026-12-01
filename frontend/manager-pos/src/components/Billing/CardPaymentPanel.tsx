import { useId } from "react";
import { Button } from "../Buttons/Button";
import { PosIcon } from "../Icons/PosIcon";
import { formatINR } from "../../lib/money";

export interface CardPaymentPanelProps {
  /** Payable total in integer paise (e.g., 128100 -> ₹1,281.00). */
  payablePaise: number;
  /** Explicit callback triggered when the user confirms card payment. */
  onConfirmPayment: () => void;
  /** Disables the Confirm Payment CTA when checkout cannot proceed. */
  disabled?: boolean;
  /** Shows loading state on the CTA while submission is in flight. */
  isSubmitting?: boolean;
  /** Optional label override for the primary CTA button. */
  confirmLabel?: string;
  /** Optional accessible label override for the primary CTA button. */
  confirmAriaLabel?: string;
  /** Optional status indicator text (defaults to "Terminal Ready"). */
  terminalStatusLabel?: string;
  /** Optional additional class names for the outer container. */
  className?: string;
}

/**
 * Reusable EDC card terminal payment panel for POS checkout flows.
 * Displays the synced payable amount and delegates payment confirmation
 * to an explicit callback without simulating terminal processing.
 */
export function CardPaymentPanel({
  payablePaise,
  onConfirmPayment,
  disabled = false,
  isSubmitting = false,
  confirmLabel = "Confirm Payment",
  confirmAriaLabel,
  terminalStatusLabel = "Terminal Ready",
  className = "",
}: CardPaymentPanelProps) {
  const headingId = useId();
  const safePaise =
    Number.isFinite(payablePaise) && payablePaise > 0
      ? Math.round(payablePaise)
      : 0;

  return (
    <section
      aria-labelledby={headingId}
      className={`
        flex w-full min-w-0 flex-1 flex-col
        items-center justify-between gap-4
        rounded-xl border border-border-subtle
        bg-surface-alt p-4 sm:p-6 text-center shadow-xs
        dark:bg-[#1A140F] dark:border-[#382B20]
        ${className}
      `}
    >
      <div className="flex w-full flex-col items-center gap-3">
        <div
          className="
            flex h-14 w-14 shrink-0 items-center justify-center
            rounded-2xl bg-primary/10 text-primary shadow-xs
            dark:bg-[#2E2015] dark:text-[#E5A86E] dark:border dark:border-[#523924]
          "
        >
          <PosIcon name="card" size={28} aria-hidden="true" />
        </div>

        <div className="space-y-1.5">
          <h4
            id={headingId}
            className="text-base font-bold text-primary dark:text-[#FFF9F0]"
          >
            Card Payment (EDC Terminal)
          </h4>

          <p className="max-w-xs text-xs leading-relaxed text-text-muted dark:text-[#A89888]">
            Swipe, tap, or insert customer card on the terminal.
          </p>

          <p className="text-xs font-medium text-text-secondary dark:text-[#C8B8A8]">
            Amount is pre-set and synced.
          </p>
        </div>

        <div
          className="
            flex w-full max-w-xs items-center justify-between
            rounded-lg border border-border-subtle bg-surface
            px-3.5 py-2 text-sm
            dark:border-[#382B20] dark:bg-[#241C15]
          "
        >
          <span className="text-xs font-semibold uppercase tracking-wider text-text-muted dark:text-[#A89888]">
            Synced Amount
          </span>
          <span className="font-bold text-primary dark:text-[#F3B77B]">
            {formatINR(safePaise)}
          </span>
        </div>

        <div
          role="status"
          className="
            inline-flex items-center gap-2 rounded-full
            bg-success-bg px-3 py-1 text-xs font-semibold text-success
            dark:bg-emerald-950/40 dark:text-emerald-400 dark:border dark:border-emerald-800/40
          "
        >
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full bg-success dark:bg-emerald-400 animate-pulse"
          />
          {terminalStatusLabel}
        </div>
      </div>

      <Button
        type="button"
        variant="primary"
        size="md"
        fullWidth
        disabled={disabled}
        isLoading={isSubmitting}
        className="!min-h-10"
        aria-label={confirmAriaLabel ?? confirmLabel}
        onClick={onConfirmPayment}
      >
        {confirmLabel}
      </Button>
    </section>
  );
}

export default CardPaymentPanel;
