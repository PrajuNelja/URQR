import { useId } from "react";
import { Button } from "../Buttons/Button";
import { PosIcon } from "../Icons/PosIcon";
import { formatINR } from "../../lib/money";

export interface CardPaymentPanelProps {
  /** Payable total in integer paise (e.g., 128100 -> ₹1,281.00). */
  totalPaise: number;
  /** Shows loading state and prevents duplicate submissions while in flight. */
  isSubmitting: boolean;
  /** Explicit callback triggered when the user clicks the confirmation CTA. */
  onConfirm: () => void;
  /** Optional error message displayed when card payment confirmation fails. */
  error?: string | null;
  /** Optional accessible label override for the confirmation button. */
  confirmAriaLabel?: string;
  /** Whether to render the confirmation button inside the panel instead of modal footer. */
  showConfirmButton?: boolean;
}

/**
 * Isolated, reusable EDC card terminal payment panel for POS checkout flows.
 * Displays the synced payable amount and delegates payment confirmation
 * to an explicit callback without simulating terminal processing.
 */
export function CardPaymentPanel({
  totalPaise,
  isSubmitting,
  onConfirm,
  error = null,
  confirmAriaLabel = "Confirm Payment",
  showConfirmButton = true,
}: CardPaymentPanelProps) {
  const headingId = useId();
  const safePaise =
    Number.isFinite(totalPaise) && totalPaise > 0
      ? Math.round(totalPaise)
      : 0;

  const handleConfirmClick = () => {
    if (isSubmitting) {
      return;
    }
    onConfirm();
  };

  return (
    <section
      aria-labelledby={headingId}
      className="
        mb-3 flex w-full min-w-0 flex-1 flex-col
        items-center justify-center gap-4
        rounded-xl border border-border-subtle
        bg-surface-alt px-5 py-6 text-center shadow-xs
        dark:bg-[#1A140F] dark:border-[#382B20]
      "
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
          Terminal Ready
        </div>

        {error && (
          <div
            role="alert"
            className="
              w-full max-w-xs rounded-lg border border-error/30
              bg-error-bg px-3 py-2 text-xs font-medium text-error-text
            "
          >
            {error}
          </div>
        )}
      </div>

      {showConfirmButton && (
        <Button
          type="button"
          variant="primary"
          size="md"
          fullWidth
          disabled={isSubmitting}
          isLoading={isSubmitting}
          className="!min-h-10"
          aria-label={confirmAriaLabel}
          onClick={handleConfirmClick}
        >
          Confirm Payment
        </Button>
      )}
    </section>
  );
}

export default CardPaymentPanel;
