import { useState } from "react";
import { ChevronDown, ReceiptText } from "lucide-react";

import { formatInr, type OrderView } from "../../Table_Management/Types/Orders";

export interface WaiterPaymentBreakdownCardProps {
  testId: string;
  paymentOrders: OrderView[];
  paymentSubtotal: number;
  paymentDiscountTotal?: number;
  paymentTaxTotal: number;
  paymentPaidTotal?: number;
  paymentTotal: number;
  variant?: "tablet" | "mobile";
}

function formatGstBreakdownLabel(
  prefix: "CGST" | "SGST",
  taxAmount: number,
  taxableAmount: number,
): string {
  if (taxableAmount > 0 && taxAmount > 0) {
    const pct = Math.round(((taxAmount / taxableAmount) * 100) * 10) / 10;
    if (pct > 0 && pct <= 28) {
      return `${prefix} (${pct}%)`;
    }
  }
  return prefix;
}

/**
 * Shared collapsible Bill & Tax Breakdown card for Waiter Tablet & Mobile payment screens.
 * Groups items cleanly under each Order ID header (never beside dish names) and displays
 * complete Subtotal, Discount, CGST, SGST, and Total Payable rows.
 */
export function WaiterPaymentBreakdownCard({
  testId,
  paymentOrders,
  paymentSubtotal,
  paymentDiscountTotal = 0,
  paymentTaxTotal,
  paymentPaidTotal = 0,
  paymentTotal,
  variant = "tablet",
}: WaiterPaymentBreakdownCardProps) {
  const [expanded, setExpanded] = useState(false);

  const orderGroups = paymentOrders
    .map((order, groupIdx) => ({
      orderId: order.id,
      orderNumber: order.orderNumber,
      orderLabel: `Order ${groupIdx + 1}`,
      items: order.items.map((item, idx) => {
        const preTaxAmount = Math.max(
          0,
          Number(
            (
              item.lineTotal -
              item.cgst -
              item.sgst -
              item.vat +
              item.discount
            ).toFixed(2),
          ),
        );
        return {
          key: `${order.id}-${item.id ?? item.menuItemId ?? idx}`,
          name: item.name,
          quantity: item.quantity,
          preTaxAmount,
        };
      }),
    }))
    .filter((group) => group.items.length > 0);

  const totalLineCount = orderGroups.reduce(
    (sum, group) => sum + group.items.length,
    0,
  );
  if (totalLineCount === 0) {
    return null;
  }

  let cgstSum = 0;
  let sgstSum = 0;
  let vatSum = 0;
  for (const order of paymentOrders) {
    for (const item of order.items) {
      cgstSum += item.cgst ?? 0;
      sgstSum += item.sgst ?? 0;
      vatSum += item.vat ?? 0;
    }
  }
  cgstSum = Number(cgstSum.toFixed(2));
  sgstSum = Number(sgstSum.toFixed(2));
  vatSum = Number(vatSum.toFixed(2));

  if (cgstSum === 0 && sgstSum === 0 && vatSum === 0 && paymentTaxTotal > 0) {
    cgstSum = Number((paymentTaxTotal / 2).toFixed(2));
    sgstSum = Number((paymentTaxTotal - cgstSum).toFixed(2));
  }
  const otherTax = Math.max(
    0,
    Number((paymentTaxTotal - cgstSum - sgstSum).toFixed(2)),
  );
  const taxableAmount = Math.max(0, paymentSubtotal - paymentDiscountTotal);

  const isMobile = variant === "mobile";

  return (
    <div
      data-testid={testId}
      className={
        isMobile
          ? "rounded-[12px] border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] px-3.5 py-3 shadow-2xs min-w-0 overflow-hidden"
          : "rounded-2xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6]/70 dark:bg-[#2E241C] px-3.5 py-2.5 min-w-0 overflow-hidden"
      }
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
          <ReceiptText size={14} className="text-[#8A5634] shrink-0" aria-hidden="true" />
          <span>
            Bill &amp; Tax Breakdown ({totalLineCount} item line
            {totalLineCount === 1 ? "" : "s"})
          </span>
        </span>
        <ChevronDown
          size={15}
          className={`text-[#78695B] shrink-0 transition-transform ${
            expanded ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <div className="mt-2.5 pt-2.5 border-t border-dashed border-[#DFCBB3] dark:border-[#43352A] space-y-3 text-xs">
          <div className="space-y-2.5">
            {orderGroups.map((group) => (
              <div
                key={group.orderId}
                className="rounded-xl border border-[#E6DEC8]/90 dark:border-[#43352A] bg-[#FFFDF9]/80 dark:bg-[#251D17]/70 p-2.5 space-y-1.5 min-w-0 overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-dashed border-[#E6DEC8] dark:border-[#43352A] pb-1.5">
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#8A5634]/12 text-[#8A5634] dark:text-[#F3D9A4] text-[10px] font-extrabold">
                    {group.orderLabel}
                  </span>
                  <span className="font-mono text-[10.5px] font-bold text-[#78695B] dark:text-[#BFAEA0] break-all">
                    #{group.orderNumber}
                  </span>
                </div>

                <div className="grid grid-cols-[minmax(0,1fr)_2.5rem_minmax(4.25rem,auto)] items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-[#78695B] dark:text-[#BFAEA0]">
                  <span>Item</span>
                  <span className="text-center">Qty</span>
                  <span className="text-right">Amount</span>
                </div>

                <div className="space-y-1">
                  {group.items.map((entry) => (
                    <div
                      key={entry.key}
                      className="grid grid-cols-[minmax(0,1fr)_2.5rem_minmax(4.25rem,auto)] items-start gap-2 text-xs text-[#2B1F17] dark:text-[#F5EEE0]"
                    >
                      <span className="min-w-0 break-words [overflow-wrap:anywhere] font-semibold leading-snug">
                        {entry.name}
                      </span>
                      <span className="text-center font-mono font-bold tabular-nums">
                        {entry.quantity}
                      </span>
                      <span className="text-right font-mono font-bold tabular-nums whitespace-nowrap">
                        {formatInr(entry.preTaxAmount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-[#E6DEC8] dark:border-[#43352A] space-y-1 text-[11.5px] tabular-nums">
            <div className="flex items-center justify-between gap-2 text-[#78695B] dark:text-[#BFAEA0]">
              <span>Item Subtotal</span>
              <span className="font-mono font-semibold text-[#2B1F17] dark:text-[#F5EEE0]">
                {formatInr(paymentSubtotal)}
              </span>
            </div>
            {paymentDiscountTotal > 0 && (
              <div className="flex items-center justify-between gap-2 text-[#78695B] dark:text-[#BFAEA0]">
                <span>Discount</span>
                <span className="font-mono font-semibold text-[#2A7B46]">
                  −{formatInr(paymentDiscountTotal)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 text-[#78695B] dark:text-[#BFAEA0]">
              <span>{formatGstBreakdownLabel("CGST", cgstSum, taxableAmount)}</span>
              <span className="font-mono font-semibold text-[#2B1F17] dark:text-[#F5EEE0]">
                {formatInr(cgstSum)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[#78695B] dark:text-[#BFAEA0]">
              <span>{formatGstBreakdownLabel("SGST", sgstSum, taxableAmount)}</span>
              <span className="font-mono font-semibold text-[#2B1F17] dark:text-[#F5EEE0]">
                {formatInr(sgstSum)}
              </span>
            </div>
            {otherTax > 0 && (
              <div className="flex items-center justify-between gap-2 text-[#78695B] dark:text-[#BFAEA0]">
                <span>Other Tax / VAT</span>
                <span className="font-mono font-semibold text-[#2B1F17] dark:text-[#F5EEE0]">
                  {formatInr(otherTax)}
                </span>
              </div>
            )}
            {paymentPaidTotal > 0 && (
              <div className="flex items-center justify-between gap-2 text-[#78695B] dark:text-[#BFAEA0]">
                <span>Already Paid</span>
                <span className="font-mono font-semibold text-[#2A7B46]">
                  −{formatInr(paymentPaidTotal)}
                </span>
              </div>
            )}
            <div className="pt-1.5 mt-1 border-t border-dashed border-[#DFCBB3] dark:border-[#43352A] flex items-center justify-between gap-2 font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
              <span>Total Payable</span>
              <span className="font-mono text-sm tabular-nums text-[#8A5634] dark:text-[#F3D9A4]">
                {formatInr(paymentTotal)}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
