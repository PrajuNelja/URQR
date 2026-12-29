import { ChevronDown, ReceiptText } from "lucide-react";
import { formatGstRateLabel, formatINR, getOrderLineBasePaise } from "../lib/money";

export interface BillTaxBreakdownItem {
  id?: string | null;
  menuItemId: string;
  name: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
  kitchenStatus?: string | null;
  preTaxTotalPaise?: number | null;
  discountPaise?: number | null;
  cgstPaise?: number | null;
  sgstPaise?: number | null;
  vatPaise?: number | null;
}

export interface BillTaxOrderGroup {
  orderId: string;
  orderNumber: string;
  items: BillTaxBreakdownItem[];
}

export interface BillTaxBreakdownCardProps {
  subtotalPaise: number;
  discountPaise?: number;
  cgstPaise: number;
  sgstPaise: number;
  taxPaise: number;
  totalPaise: number;
  items?: BillTaxBreakdownItem[];
  orderGroups?: BillTaxOrderGroup[];
  orderNumber?: string;
  expanded: boolean;
  onToggle: () => void;
}

function BreakdownItemsTable({
  orderLabel,
  orderNumber,
  items,
  startIdx,
}: {
  orderLabel?: string;
  orderNumber?: string;
  items: BillTaxBreakdownItem[];
  startIdx: number;
}) {
  return (
    <div className="flex flex-col gap-1.5 pt-2 first:pt-0">
      {orderNumber || orderLabel ? (
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-dashed border-[var(--urqr-border)] pb-1">
          {orderLabel ? (
            <span className="inline-flex items-center rounded bg-[var(--urqr-primary)]/12 px-1.5 py-0.5 text-[10px] font-bold text-[var(--urqr-primary-active)]">
              {orderLabel}
            </span>
          ) : null}
          {orderNumber ? (
            <span className="min-w-0 break-words whitespace-normal font-[var(--urqr-font-mono)] text-[11px] font-medium text-[var(--urqr-text-muted)]">
              Order #{orderNumber}
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="grid grid-cols-[minmax(0,1fr)_3.25rem_minmax(4.5rem,auto)] items-center gap-2 border-b border-[var(--urqr-border)]/60 pb-1 text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--urqr-text-muted)]">
        <span>Item</span>
        <span className="text-center">Qty</span>
        <span className="text-right">Amount</span>
      </div>
      {items.map((item, idx) => (
        <div
          key={item.id ?? `${item.menuItemId}-${startIdx + idx}`}
          data-testid={`bill-breakdown-item-${startIdx + idx}`}
          className="grid grid-cols-[minmax(0,1fr)_3.25rem_minmax(4.5rem,auto)] items-start gap-2 text-[12px]"
        >
          <span className="min-w-0 break-words leading-snug text-[var(--urqr-text)]">
            {item.name}
          </span>
          <span className="text-center font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]">
            {item.quantity}
          </span>
          <span className="whitespace-nowrap text-right font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]">
            {formatINR(getOrderLineBasePaise(item))}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * Reusable collapsible Bill & Tax Breakdown card with per-order headers, itemized prices, and GST rows.
 */
export function BillTaxBreakdownCard({
  subtotalPaise,
  discountPaise = 0,
  cgstPaise,
  sgstPaise,
  taxPaise,
  totalPaise,
  items = [],
  orderGroups = [],
  orderNumber,
  expanded,
  onToggle,
}: BillTaxBreakdownCardProps) {
  // Render Bill & Tax Breakdown groups in chronological round order (Order 1 first).
  const normalizedGroups = orderGroups
    .map((group, idx) => ({
      orderId: group.orderId,
      orderNumber: group.orderNumber,
      orderLabel: orderGroups.length > 1 ? `Order ${idx + 1}` : undefined,
      items: group.items.filter((item) => item.kitchenStatus !== "CANCELLED"),
    }))
    .filter((group) => group.items.length > 0);
  const activeItems = items.filter((item) => item.kitchenStatus !== "CANCELLED");
  const taxablePaise = Math.max(0, subtotalPaise - discountPaise);
  const otherTaxPaise = Math.max(0, taxPaise - cgstPaise - sgstPaise);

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
        <div className="flex min-w-0 items-center gap-1.5">
          <ReceiptText className="h-4 w-4 shrink-0 text-[var(--urqr-primary)]" aria-hidden="true" />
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
        <div className="flex flex-col gap-2 text-[13px] leading-[20px]">
          {normalizedGroups.length > 0 ? (
            <div className="flex flex-col gap-2.5 divide-y divide-dashed divide-[var(--urqr-border)] border-b border-dashed border-[var(--urqr-border)] pb-2.5">
              {normalizedGroups.map((group, gIdx) => {
                const startIdx = normalizedGroups
                  .slice(0, gIdx)
                  .reduce((acc, g) => acc + g.items.length, 0);
                return (
                  <BreakdownItemsTable
                    key={group.orderId || `${group.orderNumber}-${gIdx}`}
                    orderLabel={group.orderLabel}
                    orderNumber={group.orderNumber}
                    items={group.items}
                    startIdx={startIdx}
                  />
                );
              })}
            </div>
          ) : activeItems.length > 0 ? (
            <div className="border-b border-dashed border-[var(--urqr-border)] pb-2.5">
              <BreakdownItemsTable
                orderNumber={orderNumber}
                items={activeItems}
                startIdx={0}
              />
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--urqr-text-muted)]">Item Subtotal</span>
            <span className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]">
              {formatINR(subtotalPaise)}
            </span>
          </div>
          {discountPaise > 0 ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--urqr-text-muted)]">Discount</span>
              <span className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-primary-active)]">
                −{formatINR(discountPaise)}
              </span>
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--urqr-text-muted)]">
              {formatGstRateLabel("CGST", cgstPaise, taxablePaise)}
            </span>
            <span className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]">
              {formatINR(cgstPaise)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--urqr-text-muted)]">
              {formatGstRateLabel("SGST", sgstPaise, taxablePaise)}
            </span>
            <span className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]">
              {formatINR(sgstPaise)}
            </span>
          </div>
          {otherTaxPaise > 0 ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--urqr-text-muted)]">Other Tax / VAT</span>
              <span className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]">
                {formatINR(otherTaxPaise)}
              </span>
            </div>
          ) : null}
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
