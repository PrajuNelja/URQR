// src/components/PopupModal/Receipt.tsx
import type { ReceiptProps } from "./PopupModal.types";
import {
  buildReceiptBarcodePayload,
  formatReceiptOrderNumberToken,
  formatReceiptOrderType,
} from "./receiptBarcode";
import { ReceiptBarcode } from "./ReceiptBarcodeSvg";

const formatMoney = (n: number) =>
  `₹${n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export const Receipt = ({
  business,
  orderId,
  billNumber,
  receiptNumber,
  orderNumbers,
  date,
  time,
  items,
  subtotal,
  discount = 0,
  tax,
  cgstAmount,
  sgstAmount,
  vatAmount,
  total,
  paymentMethod,
  paymentStatusLabel,
  settledBy,
  transactionId,
  cashCollected,
  change,
  orderTypeLabel = "Dine In",
  chairCode,
  isReprint = false,
  currency,
  className = "",
  paidAmount,
  balanceDue,
  paidSharesSummary,
}: ReceiptProps) => {
  const normalizedMethod = paymentMethod.trim().toUpperCase();
  const isCash = normalizedMethod === "CASH";
  const taxableAmount = Math.max(0, subtotal - discount);
  const cgst =
    typeof cgstAmount === "number"
      ? cgstAmount
      : +(subtotal * 0.025).toFixed(2);
  const sgst =
    typeof sgstAmount === "number"
      ? sgstAmount
      : +(subtotal * 0.025).toFixed(2);
  const otherTax =
    typeof vatAmount === "number"
      ? vatAmount
      : Math.max(0, +(tax - cgst - sgst).toFixed(2));
  const formatTaxLabel = (label: string, amount: number) => {
    if (taxableAmount <= 0 || amount <= 0) return `${label} (0%)`;
    const pct = Number(((amount / taxableAmount) * 100).toFixed(2));
    return `${label} (${pct}%)`;
  };
  const resolvedBillNo = billNumber?.trim() || orderId;
  const formattedOrderType = formatReceiptOrderType(orderTypeLabel, chairCode);
  const displayOrderTokens =
    orderNumbers && orderNumbers.length > 0
      ? orderNumbers.map(formatReceiptOrderNumberToken).filter(Boolean)
      : [formatReceiptOrderNumberToken(orderId)].filter(Boolean);
  const resolvedOrderNos =
    orderNumbers && orderNumbers.length > 0
      ? orderNumbers.map((num) => (num.startsWith("#") ? num : `#${num}`)).join(", ")
      : orderId;
  const hasCashCollected =
    typeof cashCollected === "number" && Number.isFinite(cashCollected) && cashCollected >= 0;
  const computedChange =
    typeof change === "number" && Number.isFinite(change) && change >= 0
      ? change
      : hasCashCollected
        ? Math.max(0, cashCollected - total)
        : null;

  const txnId = !isCash && transactionId ? transactionId.trim() : "";

  const barcodePayload = buildReceiptBarcodePayload({
    hotelName: business.name,
    gstin: business.gstin,
    billNumber: resolvedBillNo,
    receiptNumber,
    orderId: resolvedOrderNos,
    orderType: formattedOrderType,
    date,
    time,
    paymentMethod,
    paymentStatus: paymentStatusLabel,
    items: items.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      unitPrice: item.price,
      lineTotal: item.price * item.quantity,
    })),
    subtotal,
    cgst,
    sgst,
    vat: otherTax > 0 ? otherTax : undefined,
    tax,
    discount,
    total,
    currency,
  });

  return (
    <div className={`w-full flex justify-center ${className}`.trim()}>
      {/* PAPER CONTAINER: Pure white, explicit light ink & mono font across browsers */}
      <div
        className="urqr-receipt-paper bg-white text-[#111827] w-full max-w-[400px] p-5 sm:p-6 print:p-1 font-mono text-[12px] leading-[1.45]"
        style={{ backgroundColor: "#ffffff", color: "#111827" }}
      >
        
        {/* --- HEADER --- */}
        <div className="text-center">
          <div className="inline-flex items-center justify-center w-[42px] h-[42px] border-[1.5px] border-current rounded-md mb-2">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 3v7a2 2 0 0 0 4 0V3" fill="none"/>
              <line x1="9" y1="3" x2="9" y2="21"/>
              <path d="M16 3c2 2 2 7 0 9v9" fill="none"/>
            </svg>
          </div>
          <div className="font-sans text-[18px] font-bold tracking-[0.06em] mb-1 uppercase">
            {business.name}
          </div>
          <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold tracking-[0.03em] mb-2">
            <span className="h-px w-[18px] bg-[#9ca3af] shrink-0"></span>
            <span>{business.receiptHeader?.trim() || "GOOD FOOD. GREAT MEMORIES."}</span>
            <span className="h-px w-[18px] bg-[#9ca3af] shrink-0"></span>
          </div>
          <div className="text-[#4b5563] mb-1.5">
            {business.address ? (
              <>
                {business.address}
                <br />
              </>
            ) : (
              <>
                Your Restaurant Address<br />
                Bengaluru, Karnataka 560001<br />
              </>
            )}
            {business.phone ? `Ph: ${business.phone}` : "Ph: 080-4567-8910"}
          </div>
          <div className="font-bold mb-2.5">
            {business.gstin ? `GSTIN: ${business.gstin}` : "GSTIN: 29ABCDE1234F1Z5"}
          </div>
        </div>

        <div className="border-t border-dashed border-[#9ca3af] my-2.5"></div>

        {/* --- META --- */}
        <div className="flex flex-col gap-0.5 my-2 text-[11.5px] sm:text-[12px]">
          <div className="grid grid-cols-[78px_8px_minmax(0,1fr)] gap-x-1 items-baseline">
            <span className="font-semibold whitespace-nowrap">Bill No.</span>
            <span className="text-center">:</span>
            <span className="text-right tabular-nums whitespace-nowrap">{resolvedBillNo}</span>
          </div>
          <div className="grid grid-cols-[78px_8px_minmax(0,1fr)] gap-x-1 items-baseline">
            <span className="font-semibold whitespace-nowrap">Date</span>
            <span className="text-center">:</span>
            <span className="text-right tabular-nums whitespace-nowrap">{date}</span>
          </div>
          <div className="grid grid-cols-[78px_8px_minmax(0,1fr)] gap-x-1 items-baseline">
            <span className="font-semibold whitespace-nowrap">Time</span>
            <span className="text-center">:</span>
            <span className="text-right tabular-nums whitespace-nowrap">{time}</span>
          </div>
          <div className="grid grid-cols-[78px_8px_minmax(0,1fr)] gap-x-1 items-baseline">
            <span className="font-semibold whitespace-nowrap">Order Type</span>
            <span className="text-center">:</span>
            <span className="text-right tabular-nums whitespace-nowrap">{formattedOrderType}</span>
          </div>
          <div className="grid grid-cols-[78px_8px_minmax(0,1fr)] gap-x-1 items-baseline">
            <span className="font-semibold whitespace-nowrap">Order No.</span>
            <span className="text-center">:</span>
            <span className="text-right tabular-nums font-bold">
              {displayOrderTokens.length <= 1 ? (
                <span className="whitespace-nowrap">{displayOrderTokens[0] ?? resolvedOrderNos}</span>
              ) : (
                <span className="inline-flex flex-wrap justify-end gap-x-1">
                  {displayOrderTokens.map((token, idx) => (
                    <span key={`${token}-${idx}`} className="whitespace-nowrap">
                      {idx < displayOrderTokens.length - 1 ? `${token}, ` : token}
                    </span>
                  ))}
                </span>
              )}
            </span>
          </div>
        </div>

        {isReprint && (
          <div className="text-center font-bold text-xs tracking-wider uppercase py-1 border-t border-dashed border-[#9ca3af] mt-2">
            Receipt reprint
          </div>
        )}

        <div className="border-t border-dashed border-[#9ca3af] my-2.5"></div>

        {/* --- ITEMS TABLE --- */}
        <div className="grid grid-cols-[minmax(0,1fr)_32px_68px_72px] gap-1.5 font-bold pb-1 border-b-[1.5px] border-current mb-1">
          <span>ITEM</span>
          <span className="text-right">QTY</span>
          <span className="text-right">UNIT</span>
          <span className="text-right">TOTAL</span>
        </div>

        <div className="flex flex-col">
          {items.map((item, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_32px_68px_72px] gap-1.5 py-1.5 border-b border-dashed border-[#d1d5db] items-start last:border-0 tabular-nums">
              <span className="line-clamp-2 overflow-hidden break-words">
                {i + 1}. {item.name}
              </span>
              <span className="text-right">{item.quantity}</span>
              <span className="text-right">{formatMoney(item.price)}</span>
              <span className="text-right font-bold">{formatMoney(item.price * item.quantity)}</span>
            </div>
          ))}
        </div>

        <div className="border-t border-dashed border-[#9ca3af] my-2.5"></div>

        {/* --- TOTALS --- */}
        <div className="flex flex-col gap-1 tabular-nums">
          <div className="flex justify-between">
            <span>SUBTOTAL</span>
            <span className="font-bold">{formatMoney(subtotal)}</span>
          </div>
          {discount > 0 && (
            <div className="flex justify-between">
              <span>DISCOUNT</span>
              <span className="font-medium">−{formatMoney(discount)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>{typeof cgstAmount === "number" ? formatTaxLabel("CGST", cgst) : "CGST (2.5%)"}</span>
            <span>{formatMoney(cgst)}</span>
          </div>
          <div className="flex justify-between">
            <span>{typeof sgstAmount === "number" ? formatTaxLabel("SGST", sgst) : "SGST (2.5%)"}</span>
            <span>{formatMoney(sgst)}</span>
          </div>
          {otherTax > 0 && (
            <div className="flex justify-between">
              <span>OTHER TAX</span>
              <span>{formatMoney(otherTax)}</span>
            </div>
          )}
        </div>

        {/* --- GRAND TOTAL --- */}
        <div className="flex justify-between items-baseline font-sans text-[15px] font-bold py-1.5 border-t-[1.5px] border-b-[1.5px] border-current my-2 tabular-nums">
          <span>GRAND TOTAL</span>
          <span>{formatMoney(total)}</span>
        </div>
        {typeof paidAmount === "number" && paidAmount > 0 && total > 0 && paidAmount < total ? (
          <div className="flex flex-col gap-1 py-1 mb-2 border-b border-dashed border-[#9CA3AF] tabular-nums">
            <div className="flex justify-between font-bold text-[#15803D]">
              <span>AMOUNT PAID SO FAR</span>
              <span>{formatMoney(paidAmount)}</span>
            </div>
            <div className="flex justify-between font-bold text-[#B45309]">
              <span>BALANCE DUE</span>
              <span>{formatMoney(balanceDue ?? Math.max(0, total - paidAmount))}</span>
            </div>
          </div>
        ) : null}
        {paidSharesSummary && paidSharesSummary.length > 0 ? (
          <div className="flex flex-col gap-0.5 py-1 mb-2 border-b border-dashed border-[#9CA3AF] text-[10.5px] tabular-nums">
            <div className="font-bold uppercase tracking-wide opacity-80">Split Payments</div>
            {paidSharesSummary.map((share, idx) => (
              <div key={`${share.label}-${idx}`} className="flex justify-between">
                <span>
                  {share.label} ({share.method})
                </span>
                <span className="font-semibold">{formatMoney(share.amount)}</span>
              </div>
            ))}
          </div>
        ) : null}

        {/* --- PAYMENT INFO --- */}
        <div className="flex flex-col gap-1 tabular-nums">
          {paymentStatusLabel && (
            <div className="flex justify-between">
              <span>Payment Status</span>
              <span className="font-bold">{paymentStatusLabel}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>Payment Mode</span>
            <span className="font-bold uppercase">{paymentMethod}</span>
          </div>
          {isCash && (
            <>
              <div data-print-hide="true" className="urqr-print-hide flex justify-between">
                <span>Cash Tendered</span>
                <span className="font-semibold">{hasCashCollected ? formatMoney(cashCollected) : "—"}</span>
              </div>
              <div data-print-hide="true" className="urqr-print-hide flex justify-between">
                <span>Change Due</span>
                <span className="font-semibold">{computedChange !== null ? formatMoney(computedChange) : "—"}</span>
              </div>
            </>
          )}
          {!isCash && txnId && (
            <div className="flex justify-between gap-2">
              <span>Transaction ID</span>
              <span className="text-right break-all font-semibold">{txnId}</span>
            </div>
          )}
          {settledBy && (
            <div className="flex justify-between gap-2">
              <span>Settled By</span>
              <span className="text-right font-semibold">{settledBy}</span>
            </div>
          )}
          {receiptNumber && (
            <div className="flex justify-between gap-2">
              <span>Receipt Ref</span>
              <span className="text-right break-all font-semibold">{receiptNumber}</span>
            </div>
          )}
        </div>

        <div className="border-t border-dashed border-[#9ca3af] my-2.5"></div>

        {/* --- FOOTER --- */}
        <div className="text-center mt-2.5">
          <div className="font-bold tracking-[0.02em]">
            {business.receiptFooter?.trim() || "THANK YOU, VISIT AGAIN!"}
          </div>

          <div className="mt-2.5 flex flex-col items-center">
            <div className="inline-flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#D1D5DB] bg-white p-3">
              <ReceiptBarcode
                value={orderId}
                orderId={orderId}
                payload={barcodePayload}
              />
              <span className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[#6B7280]">
                Scan for full bill
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Receipt;