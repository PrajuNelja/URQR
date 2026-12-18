import { ReceiptText } from "lucide-react";
import { formatGstRateLabel, formatINR } from "../../lib/money";

export interface StitchCartSummaryCardProps {
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  taxPaise: number;
  totalPaise: number;
  previousOrdersTotalPaise?: number;
  previousOrderCount?: number;
}

/**
 * Clear Bill Summary card showing Item Subtotal + CGST + SGST = Total Payable
 * without redundant tax rows or ambiguous combined totals.
 */
export function StitchCartSummaryCard({
  subtotalPaise,
  cgstPaise,
  sgstPaise,
  taxPaise,
  totalPaise,
  previousOrdersTotalPaise = 0,
  previousOrderCount = 0,
}: StitchCartSummaryCardProps) {
  const otherTaxPaise = Math.max(0, taxPaise - cgstPaise - sgstPaise);
  const hasPreviousOrders =
    previousOrderCount > 0 && previousOrdersTotalPaise > 0;
  const combinedTotalPayablePaise =
    totalPaise + (hasPreviousOrders ? previousOrdersTotalPaise : 0);

  return (
    <section
      aria-label="Bill summary"
      className="flex flex-col gap-2 rounded-[16px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <ReceiptText className="h-4 w-4 text-[var(--urqr-primary)]" aria-hidden="true" />
          <h2 className="font-[var(--urqr-font-display)] text-[13px] font-bold text-[var(--urqr-text)]">
            {hasPreviousOrders ? "Complete Chair Bill" : "Bill Summary"}
          </h2>
        </div>
      </div>

      <div className="flex flex-col gap-1.5 pt-1 text-[12px]">
        <div className="flex items-center justify-between text-[var(--urqr-text-muted)]">
          <span>{hasPreviousOrders ? "New Items Subtotal" : "Item Subtotal"}</span>
          <span
            data-testid="cart-subtotal"
            className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]"
          >
            {formatINR(subtotalPaise)}
          </span>
        </div>
        <div className="flex items-center justify-between text-[var(--urqr-text-muted)]">
          <span>{formatGstRateLabel("CGST", cgstPaise, subtotalPaise)}</span>
          <span
            data-testid="cart-cgst"
            className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]"
          >
            {formatINR(cgstPaise)}
          </span>
        </div>
        <div className="flex items-center justify-between text-[var(--urqr-text-muted)]">
          <span>{formatGstRateLabel("SGST", sgstPaise, subtotalPaise)}</span>
          <span
            data-testid="cart-sgst"
            className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]"
          >
            {formatINR(sgstPaise)}
          </span>
        </div>
        {otherTaxPaise > 0 ? (
          <div className="flex items-center justify-between text-[var(--urqr-text-muted)]">
            <span>Other Tax / VAT</span>
            <span className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]">
              {formatINR(otherTaxPaise)}
            </span>
          </div>
        ) : null}

        {hasPreviousOrders ? (
          <>
            <div className="flex items-center justify-between border-t border-dashed border-[var(--urqr-border)] pt-1.5 text-[var(--urqr-text-muted)]">
              <span>New Items Total</span>
              <span className="font-[var(--urqr-font-mono)] font-semibold tabular-nums text-[var(--urqr-text)]">
                {formatINR(totalPaise)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[var(--urqr-text-muted)]">
              <span>
                Already in Kitchen ({previousOrderCount}{" "}
                {previousOrderCount === 1 ? "order" : "orders"})
              </span>
              <span
                data-testid="cart-previous-orders-total"
                className="font-[var(--urqr-font-mono)] font-semibold tabular-nums text-[var(--urqr-text)]"
              >
                {formatINR(previousOrdersTotalPaise)}
              </span>
            </div>
          </>
        ) : null}
      </div>

      <div className="my-0.5 border-t border-dashed border-[var(--urqr-border)]" />

      <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--urqr-success-border)]/80 bg-[var(--urqr-success-bg)]/65 px-3 py-2">
        <span className="font-[var(--urqr-font-display)] text-[14px] font-bold text-[var(--urqr-text)]">
          Total Payable
        </span>
        <span
          data-testid="cart-total"
          className="font-[var(--urqr-font-mono)] text-[16px] font-bold tabular-nums text-[var(--urqr-primary-active)]"
        >
          {formatINR(combinedTotalPayablePaise)}
        </span>
      </div>
    </section>
  );
}
