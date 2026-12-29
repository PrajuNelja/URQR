import { QRCodeSVG } from "qrcode.react";
import { type PublicOrderItemExtended } from "../lib/customerApi";
import { buildReceiptBarcode } from "../lib/barcode";
import { formatGstRateLabel, formatINR, getOrderLineBasePaise } from "../lib/money";

export interface ThermalReceiptSheetProps {
  hotelName: string;
  hotelAddress: string | null;
  hotelPhone: string | null;
  hotelGstin: string | null;
  receiptHeader?: string | null;
  receiptFooter?: string | null;
  billNumber: string;
  formattedTimestamp: string;
  displayTable: string;
  orderNumber: string;
  orderNumbers?: string[];
  items: PublicOrderItemExtended[];
  subtotalPaise: number;
  discountPaise?: number;
  cgstPaise: number;
  sgstPaise: number;
  taxPaise: number;
  totalPaise: number;
  hasOrder: boolean;
  paymentMode: string;
  settledBy?: string | null;
  isPaid: boolean;
  receiptNumber: string;
  paidPaise?: number;
  balanceDuePaise?: number;
  billTotalPaise?: number;
  shareLabel?: string | null;
  shareNote?: string | null;
  paidShares?: Array<{ label: string; method: string; amountPaise: number }>;
}

/**
 * Styled 80mm thermal receipt paper inside the signature recessed roller stand,
 * preserving the top roll animation (omitted on download/print) and original order barcode.
 */
export function ThermalReceiptSheet({
  hotelName,
  hotelAddress,
  hotelPhone,
  hotelGstin,
  receiptHeader,
  receiptFooter,
  billNumber,
  formattedTimestamp,
  displayTable,
  orderNumber,
  orderNumbers,
  items,
  subtotalPaise,
  discountPaise = 0,
  cgstPaise,
  sgstPaise,
  taxPaise,
  totalPaise,
  hasOrder,
  paymentMode,
  isPaid,
  receiptNumber,
  paidPaise,
  balanceDuePaise,
  shareLabel,
  shareNote,
  paidShares,
}: ThermalReceiptSheetProps) {
  const showPartialRows =
    !shareLabel &&
    hasOrder &&
    typeof paidPaise === "number" &&
    paidPaise > 0 &&
    paidPaise < totalPaise;
  const resolvedBalanceDuePaise = showPartialRows
    ? (balanceDuePaise ?? Math.max(0, totalPaise - (paidPaise ?? 0)))
    : 0;
  const taxablePaise = Math.max(0, subtotalPaise - discountPaise);
  const otherTaxPaise = Math.max(0, taxPaise - cgstPaise - sgstPaise);
  const barcode = buildReceiptBarcode({
    hotelName,
    hotelGstin,
    billNumber,
    formattedTimestamp,
    displayTable,
    orderNumber,
    orderNumbers,
    items: items.map((item) => {
      const lineTotalPaise = getOrderLineBasePaise(item);
      return {
        name: item.name,
        quantity: item.quantity,
        unitPricePaise:
          item.quantity > 0 ? Math.round(lineTotalPaise / item.quantity) : item.unitPricePaise,
        lineTotalPaise,
      };
    }),
    subtotalPaise,
    discountPaise,
    cgstPaise,
    sgstPaise,
    taxPaise,
    paymentMode,
    isPaid,
    totalPaise: hasOrder ? totalPaise : 0,
    receiptNumber,
  });
  return (
    <div className="relative mx-auto w-full max-w-[356px]">
      {/* Recessed Printer Roller Stand (visible in View Receipt, hidden on print/download) */}
      <div
        className="urqr-print-hide relative z-10 h-3.5 rounded-full border-2 border-[#5C3D26] bg-[#3B2A1E]/90 shadow-inner"
        aria-hidden="true"
      />

      {/* Emerging Paper Receipt Viewport (clips paper inside roller stand as it rolls out) */}
      <div className="urqr-receipt-roll-viewport relative z-0 mx-2 -mt-1.5 overflow-hidden pb-3">
        <div className="urqr-receipt-roll flex flex-col">
          {/* Inner paper top shadow inside roller stand (hidden on print/download) */}
          <div className="urqr-print-hide h-2 bg-gradient-to-b from-[#3B2A1E]/20 to-white" />

          <article
            aria-label="Order receipt"
            className="flex flex-col gap-2.5 border-x border-[#D1D5DB] bg-white px-4 pb-3.5 pt-4 font-mono text-[12px] leading-[1.45] text-[#111827] shadow-[0_6px_20px_rgba(0,0,0,0.08)]"
          >
            {/* Styled 80mm Store Header */}
            <div className="flex flex-col items-center text-center">
              <div
                className="mb-2 inline-flex h-[42px] w-[42px] items-center justify-center rounded-[6px] border-[1.5px] border-[#111827] text-[#111827]"
                aria-hidden="true"
              >
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M7 3v7a2 2 0 0 0 4 0V3" fill="none" />
                  <line x1="9" y1="3" x2="9" y2="21" />
                  <path d="M16 3c2 2 2 7 0 9v9" fill="none" />
                </svg>
              </div>
              <h1 className="font-sans text-[18px] font-bold uppercase leading-snug tracking-[0.06em] text-[#111827]">
                {hotelName}
              </h1>
              <div className="mt-1 flex items-center justify-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.03em] text-[#111827]">
                <span className="h-px w-[18px] shrink-0 bg-[#9CA3AF]" aria-hidden="true" />
                <span>{receiptHeader?.trim() || "GOOD FOOD. GREAT MEMORIES."}</span>
                <span className="h-px w-[18px] shrink-0 bg-[#9CA3AF]" aria-hidden="true" />
              </div>
              {hotelAddress || hotelPhone ? (
                <p
                  data-testid="receipt-hotel-contact"
                  className="mt-1.5 font-mono text-[11.5px] font-normal leading-snug text-[#4B5563]"
                >
                  {[hotelAddress, hotelPhone ? `Ph: ${hotelPhone}` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              ) : null}
              {hotelGstin ? (
                <span
                  data-testid="receipt-hotel-gstin"
                  className="mt-1.5 font-mono text-[12px] font-bold leading-tight tabular-nums text-[#111827]"
                >
                  GSTIN: {hotelGstin}
                </span>
              ) : null}
            </div>

            <div className="border-t border-dashed border-[#9CA3AF]" />

            {/* Styled 80mm Bill Metadata */}
            <div className="flex flex-col gap-0.5 text-[12px] leading-[1.45] tabular-nums">
              <div className="flex items-baseline justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap font-semibold text-[#111827]">
                  Bill No.
                </span>
                <span className="min-w-0 break-all text-right font-medium text-[#111827]">
                  {billNumber}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap font-semibold text-[#111827]">
                  Date &amp; Time
                </span>
                <span className="min-w-0 break-words text-right text-[#111827]">
                  {formattedTimestamp}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap font-semibold text-[#111827]">
                  Order Type
                </span>
                <span className="min-w-0 break-words text-right text-[#111827]">
                  Dine In · {displayTable}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap font-semibold text-[#111827]">
                  Order No.
                </span>
                {orderNumbers && orderNumbers.length > 1 ? (
                  <span
                    data-testid="receipt-order-numbers"
                    className="flex min-w-0 flex-wrap justify-end gap-x-1.5 gap-y-0.5 text-right font-bold text-[#111827]"
                  >
                    {orderNumbers.map((num, index) => (
                      <span key={num} className="whitespace-nowrap">
                        #{num}
                        {index < orderNumbers.length - 1 ? "," : ""}
                      </span>
                    ))}
                  </span>
                ) : (
                  <span
                    data-testid="receipt-order-numbers"
                    className="min-w-0 break-all text-right font-bold text-[#111827]"
                  >
                    #{orderNumber}
                  </span>
                )}
              </div>
            </div>

            <div className="border-t border-dashed border-[#9CA3AF]" />

            {/* Styled 80mm 4-Column Itemized Table: ITEM | QTY | UNIT | TOTAL */}
            <div className="flex flex-col text-[11.5px] leading-[1.4] tabular-nums">
              <div className="grid grid-cols-[minmax(0,1fr)_28px_58px_64px] items-center gap-1 border-b-[1.5px] border-[#111827] pb-1 font-bold text-[#111827]">
                <span>ITEM</span>
                <span className="text-right">QTY</span>
                <span className="text-right">UNIT</span>
                <span className="text-right">TOTAL</span>
              </div>

              {items.map((item, idx) => {
                const lineGrossPaise = getOrderLineBasePaise(item);
                const effectiveUnitPaise =
                  item.quantity > 0
                    ? Math.round(lineGrossPaise / item.quantity)
                    : item.unitPricePaise;
                return (
                  <div
                    key={item.id ?? `${item.menuItemId}-${idx}`}
                    className="grid grid-cols-[minmax(0,1fr)_28px_58px_64px] items-start gap-1 border-b border-dashed border-[#D1D5DB] py-1.5 last:border-b-0"
                  >
                    <span className="line-clamp-2 min-w-0 break-words pr-1 text-[#111827]">
                      {idx + 1}. {item.name}
                    </span>
                    <span className="whitespace-nowrap text-right text-[#111827]">
                      {item.quantity}
                    </span>
                    <span className="whitespace-nowrap text-right text-[#4B5563]">
                      {formatINR(effectiveUnitPaise)}
                    </span>
                    <span className="whitespace-nowrap text-right font-bold text-[#111827]">
                      {formatINR(lineGrossPaise)}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-dashed border-[#9CA3AF]" />

            {/* Totals & Tax Breakdown */}
            <div className="flex flex-col gap-0.5 text-[12px] leading-[1.45] tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#111827]">SUBTOTAL</span>
                <span className="font-bold text-[#111827]">
                  {hasOrder ? formatINR(subtotalPaise) : "₹0.00"}
                </span>
              </div>
              {discountPaise > 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#111827]">DISCOUNT</span>
                  <span className="font-medium text-[#111827]">
                    −{formatINR(discountPaise)}
                  </span>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#111827]">
                  {formatGstRateLabel("CGST", cgstPaise, taxablePaise)}
                </span>
                <span className="text-[#111827]">{formatINR(cgstPaise)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#111827]">
                  {formatGstRateLabel("SGST", sgstPaise, taxablePaise)}
                </span>
                <span className="text-[#111827]">{formatINR(sgstPaise)}</span>
              </div>
              {otherTaxPaise > 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#111827]">OTHER TAX</span>
                  <span className="text-[#111827]">{formatINR(otherTaxPaise)}</span>
                </div>
              ) : null}

              {shareLabel ? (
                <div
                  data-testid="receipt-share-label"
                  className="mb-1.5 rounded bg-[#FAF3E6] px-2 py-1 text-center font-mono text-[11px] font-bold tracking-wider text-[#5C3D26]"
                >
                  {shareLabel}
                </div>
              ) : null}

              <div className="mt-1.5 flex items-baseline justify-between gap-2 border-y-[1.5px] border-[#111827] py-1.5 font-sans text-[15px] font-bold text-[#111827]">
                <span>{shareLabel ? "AMOUNT PAID" : "GRAND TOTAL"}</span>
                <span className="font-mono tabular-nums">
                  {hasOrder ? formatINR(totalPaise) : "₹0.00"}
                </span>
              </div>
              {shareNote ? (
                <p
                  data-testid="receipt-share-note"
                  className="mt-1 text-center font-mono text-[10.5px] text-[#4B5563]"
                >
                  {shareNote}
                </p>
              ) : null}
              {showPartialRows ? (
                <div
                  data-testid="receipt-partial-breakdown"
                  className="mt-1 flex flex-col gap-0.5 border-b border-dashed border-[#9CA3AF] pb-1.5 font-mono text-[12px] tabular-nums"
                >
                  <div className="flex items-center justify-between gap-2 font-bold text-[#15803D]">
                    <span>AMOUNT PAID SO FAR</span>
                    <span>{formatINR(paidPaise!)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 font-bold text-[#B45309]">
                    <span>BALANCE DUE</span>
                    <span>{formatINR(resolvedBalanceDuePaise)}</span>
                  </div>
                  {paidShares && paidShares.length > 0 ? (
                    <div className="mt-1 flex flex-col gap-0.5 border-t border-dotted border-[#D1D5DB] pt-1 text-[11px] text-[#374151]">
                      {paidShares.map((s, idx) => (
                        <div key={`${s.label}-${idx}`} className="flex items-center justify-between gap-2">
                          <span>{s.label} ({s.method})</span>
                          <span className="font-semibold">{formatINR(s.amountPaise)}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* Payment Mode, Status & Receipt Ref */}
            <div className="flex flex-col gap-0.5 text-[12px] leading-[1.45] tabular-nums">
              <div className="flex items-baseline justify-between gap-3">
                <span className="shrink-0 whitespace-nowrap text-[#111827]">
                  Payment Status
                </span>
                <span className="whitespace-nowrap text-right font-bold text-[#111827]">
                  {isPaid
                    ? "Paid"
                    : showPartialRows
                      ? "Partially Paid"
                      : paymentMode.toUpperCase() === "CASH"
                        ? "Pay at Counter"
                        : "Pending Confirmation"}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <span className="shrink-0 whitespace-nowrap text-[#111827]">
                  Payment Mode
                </span>
                <span
                  data-testid="receipt-payment-mode"
                  className="whitespace-nowrap text-right font-bold text-[#111827]"
                >
                  {paymentMode}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <span className="shrink-0 whitespace-nowrap text-[#111827]">
                  Receipt Ref
                </span>
                <span
                  data-testid="receipt-number"
                  className="min-w-0 break-all text-right font-semibold text-[#111827]"
                >
                  {receiptNumber}
                </span>
              </div>
            </div>

            <div className="border-t border-dashed border-[#9CA3AF]" />

            {/* Closing & Bill Details QR Code */}
            <div className="flex flex-col items-center gap-2.5 pt-0.5 text-center">
              <span className="font-mono text-[12px] font-bold tracking-wider text-[#111827]">
                {receiptFooter?.trim() || "THANK YOU, VISIT AGAIN!"}
              </span>
              <div className="inline-flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#D1D5DB] bg-white p-3">
                <QRCodeSVG
                  data-testid="receipt-barcode"
                  data-barcode-payload={barcode.payload}
                  value={barcode.payload}
                  size={136}
                  level="M"
                  includeMargin={false}
                  bgColor="#FFFFFF"
                  fgColor="#111827"
                  role="img"
                  aria-label="Receipt QR code"
                  className="h-[136px] w-[136px]"
                />
                <span className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[#6B7280]">
                  Scan for full bill
                </span>
              </div>
            </div>
          </article>

          {/* Serrated Zigzag Paper Bottom Edge */}
          <svg
            aria-hidden="true"
            viewBox="0 0 320 12"
            className="block h-2.5 w-full text-white"
            preserveAspectRatio="none"
          >
            <polygon
              fill="currentColor"
              points="0,0 10,12 20,0 30,12 40,0 50,12 60,0 70,12 80,0 90,12 100,0 110,12 120,0 130,12 140,0 150,12 160,0 170,12 180,0 190,12 200,0 210,12 220,0 230,12 240,0 250,12 260,0 270,12 280,0 290,12 300,0 310,12 320,0"
            />
          </svg>
        </div>
      </div>
    </div>
  );
}
