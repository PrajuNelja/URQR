import type { ReceiptData } from "../../Types/billing.types";

/** Billing-owned live receipt; keeps the existing receipt visual classes without editing shared components. */
export function LiveBillingReceipt({ receipt, className = "" }: { receipt: ReceiptData; className?: string }) {
  const view = receipt.backendReceipt;
  if (!view) return null;
  const { snapshot, receiptNumber } = view;
  const { items, subtotal, discountTotal, grandTotal: total } = snapshot;
  const orderId = snapshot.orderNumber;
  const { date, time, paymentMethod } = receipt;
  const details = snapshot.receiptDetails;
  const read = (key: string) => typeof details[key] === "string" ? String(details[key]) : "";
  const business = { name: snapshot.hotelName, address: read("address"), phone: read("phone"), gstin: read("gstin") };
  const sumTax = (key: "cgst" | "sgst" | "vat") => items.reduce((sum, item) => sum + Math.round(item[key] * 100), 0) / 100;
  const cgst = sumTax("cgst"), sgst = sumTax("sgst"), vat = sumTax("vat");
  const formatMoney = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: /^[A-Z]{3}$/.test(snapshot.currency) ? snapshot.currency : "INR" }).format(value);
  return (
    <div className={`w-full flex justify-center ${className}`.trim()}>
      {/* PAPER CONTAINER: Pure white, no extra shadows or borders to match the reference perfectly */}
      <div className="bg-white text-[#111827] w-full max-w-[400px] p-6 font-mono text-[12.5px] leading-[1.45]">
        
        {/* --- HEADER --- */}
        <div className="text-center">
          <div className="inline-flex items-center justify-center w-[42px] h-[42px] border-[1.5px] border-[#111827] rounded-md mb-3">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 3v7a2 2 0 0 0 4 0V3" fill="none"/>
              <line x1="9" y1="3" x2="9" y2="21"/>
              <path d="M16 3c2 2 2 7 0 9v9" fill="none"/>
            </svg>
          </div>
          <div className="font-sans text-[18px] font-bold tracking-[0.06em] mb-1 uppercase">
            {business.name}
          </div>
          <div className="flex items-center justify-center gap-2 text-[11px] font-semibold tracking-[0.03em] mb-2">
            <span className="h-px w-5 bg-[#9ca3af]"></span>
            <span>GOOD FOOD. GREAT MEMORIES.</span>
            <span className="h-px w-5 bg-[#9ca3af]"></span>
          </div>
          <div className="text-[#4b5563] mb-1">
            {business.address || ""}<br />
            {business.phone ? `Ph: ${business.phone}` : ""}
          </div>
          <div className="font-bold mb-4">
            {business.gstin ? `GSTIN: ${business.gstin}` : ""}
          </div>
        </div>

        <div className="border-t border-dashed border-[#9ca3af] mb-3"></div>

        {/* --- META --- */}
        <div className="flex flex-col gap-0.5 mb-3">
          <div className="grid grid-cols-[96px_12px_1fr] items-baseline">
            <span className="font-semibold">Bill No.</span><span>:</span><span className="text-right tabular-nums">{receiptNumber}</span>
          </div>
          <div className="grid grid-cols-[96px_12px_1fr] items-baseline">
            <span className="font-semibold">Date</span><span>:</span><span className="text-right tabular-nums">{date}</span>
          </div>
          <div className="grid grid-cols-[96px_12px_1fr] items-baseline">
            <span className="font-semibold">Time</span><span>:</span><span className="text-right tabular-nums">{time}</span>
          </div>
          <div className="grid grid-cols-[96px_12px_1fr] items-baseline">
            <span className="font-semibold">Order Type</span><span>:</span><span className="text-right tabular-nums">—</span>
          </div>
          <div className="grid grid-cols-[96px_12px_1fr] items-baseline">
            <span className="font-semibold">Order No.</span><span>:</span><span className="text-right tabular-nums font-bold">{orderId}</span>
          </div>
        </div>


        <div className="border-t border-dashed border-[#9ca3af] mb-3"></div>

        {/* --- ITEMS TABLE --- */}
        <div className="grid grid-cols-[1fr_28px_64px_66px] gap-1 font-bold pb-1.5 border-b-[1.5px] border-[#111827] mb-1">
          <span>ITEM</span>
          <span className="text-right">QTY</span>
          <span className="text-right">UNIT</span>
          <span className="text-right">TOTAL</span>
        </div>

        <div className="flex flex-col mb-3">
          {items.map((item, i) => (
            <div key={i} className="grid grid-cols-[1fr_28px_64px_66px] gap-1 py-1.5 border-b border-dashed border-[#d1d5db] items-start last:border-0 tabular-nums">
              <span className="line-clamp-2 overflow-hidden break-words">
                {i + 1}. {item.name}
              </span>
              <span className="text-right">{item.quantity}</span>
              <span className="text-right">{formatMoney(item.price)}</span>
              <span className="text-right font-bold">{formatMoney(item.lineTotal)}</span>
            </div>
          ))}
        </div>

        <div className="border-t border-dashed border-[#9ca3af] mb-2"></div>

        {/* --- TOTALS --- */}
        <div className="flex flex-col gap-1 mb-2 tabular-nums">
          <div className="flex justify-between">
            <span>SUBTOTAL</span>
            <span className="font-bold">{formatMoney(subtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span>CGST</span>
            <span>{formatMoney(cgst)}</span>
          </div>
          <div className="flex justify-between">
            <span>SGST</span>
            <span>{formatMoney(sgst)}</span>
          </div>
          {discountTotal > 0 && <div className="flex justify-between"><span>DISCOUNT</span><span>{formatMoney(discountTotal)}</span></div>}
          {vat > 0 && <div className="flex justify-between"><span>VAT</span><span>{formatMoney(vat)}</span></div>}
        </div>

        {/* --- GRAND TOTAL --- */}
        <div className="flex justify-between items-baseline font-sans text-[15px] font-bold py-2 border-t-[1.5px] border-b-[1.5px] border-[#111827] mb-2.5 tabular-nums">
          <span>GRAND TOTAL</span>
          <span>{formatMoney(total)}</span>
        </div>

        {/* --- PAYMENT INFO --- */}
        <div className="flex flex-col gap-1 mb-3 tabular-nums">
          <div className="flex justify-between">
            <span>Payment Mode</span>
            <span className="font-bold uppercase">{paymentMethod}</span>
          </div>

        </div>

        <div className="border-t border-dashed border-[#9ca3af] mb-4"></div>

        {/* --- FOOTER --- */}
        <div className="text-center">
          <div className="font-bold mb-3">THANK YOU, VISIT AGAIN!</div>
          

        </div>
        {/* Reprint Meta */}
      </div>
    </div>
  );
};

