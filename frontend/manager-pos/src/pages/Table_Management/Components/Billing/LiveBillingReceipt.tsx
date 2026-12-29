import {
  buildReceiptBarcodePayload,
  formatReceiptOrderNumberToken,
  formatReceiptOrderType,
} from "../../../../components/PopupModal/receiptBarcode";
import { ReceiptBarcode } from "../../../../components/PopupModal/ReceiptBarcodeSvg";
import type { ReceiptData } from "../../Types/billing.types";

export interface LiveBillingReceiptBusinessOverrides {
  name?: string;
  address?: string;
  phone?: string;
  gstin?: string;
  receiptHeader?: string;
  receiptFooter?: string;
}

/** Billing-owned live receipt; keeps the existing receipt visual classes without editing shared components. */
export function LiveBillingReceipt({
  receipt,
  businessOverrides,
  className = "",
}: {
  receipt: ReceiptData;
  businessOverrides?: LiveBillingReceiptBusinessOverrides;
  className?: string;
}) {
  const view = receipt.backendReceipt;
  if (!view) return null;
  const { snapshot, receiptNumber } = view;
  const { items, subtotal, discountTotal, grandTotal: total } = snapshot;
  const orderId = snapshot.orderNumber;
  const { date, time, paymentMethod } = receipt;
  const details = snapshot.receiptDetails;
  const read = (key: string) => typeof details[key] === "string" ? String(details[key]) : "";
  const rawOrderType =
    receipt.orderType ??
    (typeof snapshot.orderType === "string" ? snapshot.orderType : undefined) ??
    (read("orderType") || undefined);
  const isTakeaway =
    rawOrderType?.trim().toUpperCase() === "TAKEAWAY" ||
    rawOrderType?.trim().toUpperCase() === "PARCEL";
  const orderTypeLabel = isTakeaway ? "Takeaway" : "Dine In";
  const resolvedChairCode =
    !isTakeaway
      ? (receipt.chairCode ??
          (typeof snapshot.chairCode === "string" ? snapshot.chairCode : undefined) ??
          (read("chairCode") || undefined))
      : undefined;
  const formattedOrderType = formatReceiptOrderType(orderTypeLabel, resolvedChairCode);
  const formattedOrderNo = formatReceiptOrderNumberToken(orderId);
  const business = {
    name: snapshot.hotelName?.trim() || businessOverrides?.name?.trim() || "",
    address: businessOverrides?.address?.trim() || read("address"),
    phone: businessOverrides?.phone?.trim() || read("phone"),
    gstin: businessOverrides?.gstin?.trim() || read("gstin"),
    receiptHeader: businessOverrides?.receiptHeader?.trim() || read("receiptHeader").trim(),
    receiptFooter: businessOverrides?.receiptFooter?.trim() || read("receiptFooter").trim(),
  };
  const resolvedBillNo =
    snapshot.billNumber?.trim() ||
    read("billNumber").trim() ||
    (orderId ? `BILL-${orderId.replace(/^ORD-/, "")}` : receiptNumber);
  const resolvedSettledBy =
    receipt.backendReceipt?.settledBy?.trim() ||
    snapshot.settledBy?.trim() ||
    receipt.settledBy?.trim() ||
    read("settledBy").trim();
  const taxable = Math.max(0, Number((subtotal - discountTotal).toFixed(2)));
  const formatTaxLabel = (label: string, amount: number) => {
    if (taxable <= 0 || amount <= 0) return `${label} (0%)`;
    const pct = Number(((amount / taxable) * 100).toFixed(2));
    return `${label} (${pct}%)`;
  };
  const txnId =
    receipt.transactionId?.trim() ||
    read("transactionId").trim() ||
    read("paymentReference").trim();
  const sumTax = (key: "cgst" | "sgst" | "vat") => items.reduce((sum, item) => sum + Math.round(item[key] * 100), 0) / 100;
  const cgst = sumTax("cgst"), sgst = sumTax("sgst"), vat = sumTax("vat");
  const isCash = paymentMethod.trim().toUpperCase() === "CASH";
  const hasCashCollected =
    typeof receipt.cashCollected === "number" &&
    Number.isFinite(receipt.cashCollected) &&
    receipt.cashCollected >= 0;
  const computedChange =
    typeof receipt.change === "number" &&
    Number.isFinite(receipt.change) &&
    receipt.change >= 0
      ? receipt.change
      : hasCashCollected
        ? Math.max(0, receipt.cashCollected! - total)
        : null;
  const formatMoney = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: /^[A-Z]{3}$/.test(snapshot.currency) ? snapshot.currency : "INR" }).format(value);
  const barcodePayload = buildReceiptBarcodePayload({
    hotelName: business.name,
    gstin: business.gstin,
    billNumber: read("billNumber").trim() || snapshot.billNumber?.trim() || receiptNumber,
    receiptNumber,
    orderId,
    orderType: formattedOrderType,
    date,
    time,
    paymentMethod,
    paymentStatus: "Paid",
    items: items.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      unitPrice: item.price,
      lineTotal: item.lineTotal,
    })),
    subtotal,
    cgst,
    sgst,
    vat: vat > 0 ? vat : undefined,
    tax: snapshot.taxTotal,
    discount: discountTotal,
    total,
    currency: snapshot.currency,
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
            <span>{business.receiptHeader || "GOOD FOOD. GREAT MEMORIES."}</span>
            <span className="h-px w-[18px] bg-[#9ca3af] shrink-0"></span>
          </div>
          {(business.address || business.phone) && (
            <div className="text-[#4b5563] mb-1.5">
              {business.address && (
                <>
                  {business.address}
                  {business.phone && <br />}
                </>
              )}
              {business.phone ? `Ph: ${business.phone}` : null}
            </div>
          )}
          {business.gstin && (
            <div className="font-bold mb-2.5">
              GSTIN: {business.gstin}
            </div>
          )}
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
            <span className="text-right tabular-nums font-bold whitespace-nowrap">{formattedOrderNo}</span>
          </div>
        </div>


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
            <div key={i} className="py-1.5 border-b border-dashed border-[#d1d5db] last:border-0 tabular-nums">
              <div className="grid grid-cols-[minmax(0,1fr)_32px_68px_72px] gap-1.5 items-start">
                <span className="line-clamp-2 overflow-hidden break-words">
                  {i + 1}. {item.name}
                </span>
                <span className="text-right">{item.quantity}</span>
                <span className="text-right">{formatMoney(item.price)}</span>
                <span className="text-right font-bold">{formatMoney(item.lineTotal)}</span>
              </div>
              {Array.isArray(item.addons) && item.addons.length > 0 && (
                <div className="pl-3 mt-0.5 text-[11px] text-[#4b5563]">
                  + {item.addons.join(", ")}
                </div>
              )}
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
          {discountTotal > 0 && (
            <div className="flex justify-between">
              <span>DISCOUNT</span>
              <span>−{formatMoney(discountTotal)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>{formatTaxLabel("CGST", cgst)}</span>
            <span>{formatMoney(cgst)}</span>
          </div>
          <div className="flex justify-between">
            <span>{formatTaxLabel("SGST", sgst)}</span>
            <span>{formatMoney(sgst)}</span>
          </div>
          {vat > 0 && (
            <div className="flex justify-between">
              <span>OTHER TAX</span>
              <span>{formatMoney(vat)}</span>
            </div>
          )}
        </div>

        {/* --- GRAND TOTAL --- */}
        <div className="flex justify-between items-baseline font-sans text-[15px] font-bold py-1.5 border-t-[1.5px] border-b-[1.5px] border-current my-2 tabular-nums">
          <span>GRAND TOTAL</span>
          <span>{formatMoney(total)}</span>
        </div>

        {/* --- PAYMENT INFO --- */}
        <div className="flex flex-col gap-1 tabular-nums">
          <div className="flex justify-between">
            <span>Payment Status</span>
            <span className="font-bold">Paid</span>
          </div>
          <div className="flex justify-between">
            <span>Payment Mode</span>
            <span className="font-bold uppercase">{paymentMethod}</span>
          </div>
          {isCash && (
            <>
              <div data-print-hide="true" className="urqr-print-hide flex justify-between">
                <span>Cash Tendered</span>
                <span className="font-semibold">{hasCashCollected ? formatMoney(receipt.cashCollected!) : "—"}</span>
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
          {resolvedSettledBy && (
            <div className="flex justify-between gap-2">
              <span>Settled By</span>
              <span className="text-right font-semibold">{resolvedSettledBy}</span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span>Receipt Ref</span>
            <span className="text-right break-all font-semibold">{receiptNumber}</span>
          </div>
        </div>

        <div className="border-t border-dashed border-[#9ca3af] my-2.5"></div>

        {/* --- FOOTER --- */}
        <div className="text-center mt-2.5">
          <div className="font-bold tracking-[0.02em]">
            {business.receiptFooter || "THANK YOU, VISIT AGAIN!"}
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

