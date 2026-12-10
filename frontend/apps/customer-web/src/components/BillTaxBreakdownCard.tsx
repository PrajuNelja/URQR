import { ChevronDown, ReceiptText } from "lucide-react";
import { formatINR } from "../lib/money";

export interface BillTaxBreakdownCardProps {
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  taxPaise: number;
  totalPaise: number;
  expanded: boolean;
  onToggle: () => void;
}

/**
 * Reusable collapsible Bill & Tax Breakdown card matching Stitch Verdant Home specs.
 */
export function BillTaxBreakdownCard({
  subtotalPaise,
  cgstPaise,
  sgstPaise,
  taxPaise,
  totalPaise,
  expanded,
  onToggle,
}: BillTaxBreakdownCardProps) {
  return (
    <section
      aria-label="Tax breakdown"
      className="flex flex-col gap-3 rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4"
    >
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
        aria-expanded={expanded}
      >
        <div className="flex items-center gap-1.5">
          <ReceiptText className="h-4 w-4 text-[var(--urqr-primary)]" aria-hidden="true" />
          <h2 className="font-[var(--urqr-font-display)] text-[16px] font-semibold leading-[24px] text-[var(--urqr-text)]">
            Bill &amp; Tax Breakdown
          </h2>
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--urqr-text-muted)] transition-transform duration-100 ${
            expanded ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {expanded ? (
        <div className="flex flex-col gap-2 text-[14px] leading-[20px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--urqr-text-muted)]">Item Subtotal</span>
            <span className="font-[var(--urqr-font-mono)] text-[13px] font-medium leading-[20px] tabular-nums text-[var(--urqr-text)]">
              {formatINR(subtotalPaise)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--urqr-text-muted)]">CGST (2.5%)</span>
            <span className="font-[var(--urqr-font-mono)] text-[13px] font-medium leading-[20px] tabular-nums text-[var(--urqr-text)]">
              {formatINR(cgstPaise)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--urqr-text-muted)]">SGST (2.5%)</span>
            <span className="font-[var(--urqr-font-mono)] text-[13px] font-medium leading-[20px] tabular-nums text-[var(--urqr-text)]">
              {formatINR(sgstPaise)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 font-medium">
            <span className="text-[var(--urqr-text)]">GST (5%)</span>
            <span className="font-[var(--urqr-font-mono)] text-[13px] font-medium leading-[20px] tabular-nums text-[var(--urqr-text)]">
              {formatINR(taxPaise)}
            </span>
          </div>
        </div>
      ) : null}

      <div className="flex items-center justify-between rounded-[10px] border border-[var(--urqr-success-border)]/80 bg-[var(--urqr-success-bg)]/65 px-3 py-2.5">
        <span className="text-[14px] font-bold leading-[20px] text-[var(--urqr-text)]">
          Total Payable
        </span>
        <span className="font-[var(--urqr-font-mono)] text-[17px] font-bold leading-[24px] tabular-nums text-[var(--urqr-primary-active)]">
          {formatINR(totalPaise)}
        </span>
      </div>
    </section>
  );
}
