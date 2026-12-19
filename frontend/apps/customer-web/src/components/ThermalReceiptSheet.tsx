import { StoreEmblemIcon } from "./icons/UrqrCustomerIcons";
import { type PublicOrderItemExtended } from "../lib/customerApi";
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
}

/**
 * Reusable Stitch recessed-printer thermal receipt sheet matching
 * receipt_verdant_home_mobile/code.html lines 124-257.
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
  settledBy,
  isPaid,
  receiptNumber,
}: ThermalReceiptSheetProps) {
  const taxablePaise = Math.max(0, subtotalPaise - discountPaise);
  const otherTaxPaise = Math.max(0, taxPaise - cgstPaise - sgstPaise);
  return (
    <div className="relative mx-auto w-full">
      {/* Recessed Printer Slot */}
      <div
        className="relative z-10 h-3.5 rounded-full border-2 border-[#5C3D26] bg-[#3B2A1E]/90 shadow-inner"
        aria-hidden="true"
      />

      {/* Emerging Paper Receipt Viewport (clips paper inside printer slot as it rolls out) */}
      <div className="urqr-receipt-roll-viewport relative z-0 mx-2 -mt-1.5 overflow-hidden pb-3">
        <div className="urqr-receipt-roll flex flex-col">
          {/* Inner paper top shadow inside printer slot */}
          <div className="h-2 bg-gradient-to-b from-[#3B2A1E]/20 to-[#FFFDF8]" />

        <article
          aria-label="Order receipt"
          className="flex flex-col gap-2 border-x border-[var(--urqr-border)]/50 bg-[var(--urqr-surface)] px-3.5 pb-3 pt-2.5"
        >
          {/* Restaurant Brand Header */}
          <div className="flex flex-col items-center gap-0.5 border-b border-dashed border-[var(--urqr-border)] pb-2 text-center">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-[12px] bg-[var(--urqr-success-bg)]">
              <StoreEmblemIcon size={20} tone="primaryDark" />
            </span>
            <h1 className="font-display text-[16px] font-semibold uppercase leading-[24px] tracking-tight text-[var(--urqr-text)]">
              {hotelName}
            </h1>
            <p className="font-mono text-[12px] font-normal uppercase leading-[16px] text-[var(--urqr-text-muted)]">
              {receiptHeader?.trim() || "Good Food. Great Memories."}
            </p>
            {hotelAddress || hotelPhone ? (
              <p
                data-testid="receipt-hotel-contact"
                className="font-sans text-[12px] font-normal leading-[16px] text-[var(--urqr-text-muted)]"
              >
                {[hotelAddress, hotelPhone].filter(Boolean).join(" · ")}
              </p>
            ) : null}
            {hotelGstin ? (
              <span
                data-testid="receipt-hotel-gstin"
                className="font-mono text-[12px] font-normal leading-[16px] tabular-nums text-[var(--urqr-text)]"
              >
                GSTIN: {hotelGstin}
              </span>
            ) : null}
          </div>

          {/* Bill Metadata */}
          <div className="flex flex-col gap-1 border-b border-dashed border-[var(--urqr-border)] pb-2 font-mono text-[12px] font-normal leading-[16px] tabular-nums">
            <div className="flex items-baseline justify-between gap-3">
              <span className="shrink-0 whitespace-nowrap text-[var(--urqr-text-muted)]">
                Bill No.
              </span>
              <span className="min-w-0 break-all text-right font-medium text-[var(--urqr-text)]">
                {billNumber}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="shrink-0 whitespace-nowrap text-[var(--urqr-text-muted)]">
                Date &amp; Time
              </span>
              <span className="min-w-0 break-words text-right text-[var(--urqr-text)]">
                {formattedTimestamp}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="shrink-0 whitespace-nowrap text-[var(--urqr-text-muted)]">
                Order Type
              </span>
              <span className="min-w-0 break-words text-right text-[var(--urqr-text)]">
                Dine In · {displayTable}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="shrink-0 whitespace-nowrap text-[var(--urqr-text-muted)]">
                Order No.
              </span>
              {orderNumbers && orderNumbers.length > 1 ? (
                <span
                  data-testid="receipt-order-numbers"
                  className="flex min-w-0 flex-wrap justify-end gap-x-1.5 gap-y-0.5 text-right text-[var(--urqr-text)]"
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
                  className="min-w-0 break-all text-right text-[var(--urqr-text)]"
                >
                  #{orderNumber}
                </span>
              )}
            </div>
          </div>

          {/* Itemized Table */}
          <div className="flex flex-col gap-1.5 border-b border-dashed border-[var(--urqr-border)] pb-2 font-mono text-[12px] font-normal leading-[16px] tabular-nums">
            <div className="grid grid-cols-12 gap-1 border-b border-[var(--urqr-border)]/60 pb-1 text-[var(--urqr-text-muted)]">
              <span className="col-span-6">ITEM</span>
              <span className="col-span-2 text-center">QTY</span>
              <span className="col-span-4 text-right">TOTAL</span>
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
                  className="grid grid-cols-12 items-start gap-1"
                >
                  <div className="col-span-6 min-w-0 pr-1">
                    <div className="break-words text-[var(--urqr-text)]">
                      {idx + 1}. {item.name}
                    </div>
                    <div className="break-words text-[var(--urqr-text-muted)]">
                      ({item.quantity} × {formatINR(effectiveUnitPaise)})
                    </div>
                  </div>
                  <span className="col-span-2 text-center text-[var(--urqr-text)]">
                    {item.quantity}
                  </span>
                  <span className="col-span-4 whitespace-nowrap text-right text-[var(--urqr-text)]">
                    {formatINR(lineGrossPaise)}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Totals & GST Breakdown */}
          <div className="flex flex-col gap-1 border-b border-dashed border-[var(--urqr-border)] pb-2 font-mono text-[12px] font-normal leading-[16px] tabular-nums">
            <div className="flex items-center justify-between">
              <span className="text-[var(--urqr-text-muted)]">SUBTOTAL</span>
              <span className="text-[var(--urqr-text)]">
                {hasOrder ? formatINR(subtotalPaise) : "₹0.00"}
              </span>
            </div>
            {discountPaise > 0 ? (
              <div className="flex items-center justify-between">
                <span className="text-[var(--urqr-text-muted)]">DISCOUNT</span>
                <span className="text-[var(--urqr-primary-active)]">
                  −{formatINR(discountPaise)}
                </span>
              </div>
            ) : null}
            <div className="flex items-center justify-between">
              <span className="text-[var(--urqr-text-muted)]">
                {formatGstRateLabel("CGST", cgstPaise, taxablePaise)}
              </span>
              <span className="text-[var(--urqr-text)]">{formatINR(cgstPaise)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--urqr-text-muted)]">
                {formatGstRateLabel("SGST", sgstPaise, taxablePaise)}
              </span>
              <span className="text-[var(--urqr-text)]">{formatINR(sgstPaise)}</span>
            </div>
            {otherTaxPaise > 0 ? (
              <div className="flex items-center justify-between">
                <span className="text-[var(--urqr-text-muted)]">OTHER TAX</span>
                <span className="text-[var(--urqr-text)]">{formatINR(otherTaxPaise)}</span>
              </div>
            ) : null}
            <div className="flex items-center justify-between border-t border-[var(--urqr-border)] pt-1">
              <span className="font-display text-[16px] font-semibold leading-[24px] text-[var(--urqr-text)]">
                GRAND TOTAL
              </span>
              <span className="font-mono text-[16px] font-semibold leading-[24px] text-[var(--urqr-primary)]">
                {hasOrder ? formatINR(totalPaise) : "₹0.00"}
              </span>
            </div>
          </div>

          {/* Payment Mode, Status & Receipt Ref */}
          <div className="flex flex-col gap-1 font-mono text-[12px] font-normal leading-[16px] tabular-nums">
            <div className="flex items-baseline justify-between gap-3">
              <span className="shrink-0 whitespace-nowrap text-[var(--urqr-text-muted)]">
                Payment Status
              </span>
              <span className="whitespace-nowrap text-right font-semibold text-[var(--urqr-text)]">
                {isPaid
                  ? "Paid"
                  : paymentMode.toUpperCase() === "CASH"
                    ? "Pay at Counter"
                    : "Pending Confirmation"}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="shrink-0 whitespace-nowrap text-[var(--urqr-text-muted)]">
                Payment Mode
              </span>
              <span
                data-testid="receipt-payment-mode"
                className="whitespace-nowrap text-right text-[var(--urqr-text)]"
              >
                {paymentMode}
              </span>
            </div>
            {settledBy ? (
              <div className="flex items-baseline justify-between gap-3">
                <span className="shrink-0 whitespace-nowrap text-[var(--urqr-text-muted)]">
                  Settled By
                </span>
                <span
                  data-testid="receipt-settled-by"
                  className="min-w-0 truncate text-right font-medium text-[var(--urqr-text)]"
                >
                  {settledBy}
                </span>
              </div>
            ) : null}
            <div className="flex items-baseline justify-between gap-3">
              <span className="shrink-0 whitespace-nowrap text-[var(--urqr-text-muted)]">
                Receipt Ref
              </span>
              <span
                data-testid="receipt-number"
                className="min-w-0 break-all text-right text-[var(--urqr-text)]"
              >
                {receiptNumber}
              </span>
            </div>
          </div>

          {/* Thank You & Barcode */}
          <div className="flex flex-col items-center gap-1.5 pt-0.5 text-center">
            <span className="font-mono text-[12px] font-normal leading-[16px] tracking-wider text-[var(--urqr-text)]">
              {receiptFooter?.trim() || "THANK YOU, VISIT AGAIN!"}
            </span>
            <svg
              className="h-7 w-40 text-[var(--urqr-text)]"
              viewBox="0 0 192 40"
              fill="currentColor"
              aria-hidden="true"
            >
              <rect x="4" y="2" width="3" height="36" />
              <rect x="10" y="2" width="1.5" height="36" />
              <rect x="14" y="2" width="4" height="36" />
              <rect x="21" y="2" width="2" height="36" />
              <rect x="26" y="2" width="1.5" height="36" />
              <rect x="30" y="2" width="3.5" height="36" />
              <rect x="37" y="2" width="2" height="36" />
              <rect x="42" y="2" width="4" height="36" />
              <rect x="49" y="2" width="1.5" height="36" />
              <rect x="53" y="2" width="2.5" height="36" />
              <rect x="59" y="2" width="3" height="36" />
              <rect x="65" y="2" width="1.5" height="36" />
              <rect x="70" y="2" width="4" height="36" />
              <rect x="77" y="2" width="2" height="36" />
              <rect x="82" y="2" width="3" height="36" />
              <rect x="88" y="2" width="1.5" height="36" />
              <rect x="93" y="2" width="2.5" height="36" />
              <rect x="98" y="2" width="4" height="36" />
              <rect x="105" y="2" width="2" height="36" />
              <rect x="110" y="2" width="1.5" height="36" />
              <rect x="115" y="2" width="3.5" height="36" />
              <rect x="122" y="2" width="2" height="36" />
              <rect x="127" y="2" width="4" height="36" />
              <rect x="134" y="2" width="1.5" height="36" />
              <rect x="139" y="2" width="3" height="36" />
              <rect x="145" y="2" width="2" height="36" />
              <rect x="150" y="2" width="1.5" height="36" />
              <rect x="155" y="2" width="4" height="36" />
              <rect x="162" y="2" width="2" height="36" />
              <rect x="167" y="2" width="3" height="36" />
              <rect x="173" y="2" width="1.5" height="36" />
              <rect x="178" y="2" width="3.5" height="36" />
              <rect x="184" y="2" width="2" height="36" />
            </svg>
          </div>
        </article>

        {/* Serrated Zigzag Paper Bottom Edge */}
        <svg
          aria-hidden="true"
          viewBox="0 0 320 12"
          className="block h-2.5 w-full text-[var(--urqr-surface)]"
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
