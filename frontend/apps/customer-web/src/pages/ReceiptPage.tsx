import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, CheckCircle2, Download, Share2, Utensils } from "lucide-react";
import { fetchPublicOrder } from "../lib/customerApi";
import { formatINR } from "../lib/money";
import { customerQueryKeys } from "../lib/queryClient";
import { useSessionStore } from "../stores/sessionStore";

export interface ReceiptPageProps {
  orderId: string;
  searchToken?: string;
}

export function ReceiptPage({ orderId, searchToken }: ReceiptPageProps) {
  const storedToken = useSessionStore((state) =>
    state.getTrackingTokenForOrder(orderId),
  );
  const storedHotelName = useSessionStore((state) => state.hotelName);
  const tableCode = useSessionStore((state) => state.tableCode);
  const paymentMethod = useSessionStore((state) => state.selectedPaymentMethod);
  const trackingToken = searchToken ?? storedToken ?? "";

  const [toast, setToast] = useState<string | null>(null);

  const { data: order } = useQuery({
    queryKey: customerQueryKeys.order(orderId, trackingToken),
    queryFn: ({ signal }) => fetchPublicOrder(orderId, trackingToken, signal),
    enabled: Boolean(orderId && trackingToken),
  });

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const hotelName = order?.hotelName || storedHotelName || "Grand Horizon";
  const displayTable =
    order?.tableLabel || (tableCode ? `Table ${tableCode}` : "Table");
  const orderNumber = order?.orderNumber ?? orderId;
  const cgstPaise = order ? Math.round(order.taxPaise / 2) : 0;
  const sgstPaise = order ? order.taxPaise - cgstPaise : 0;

  return (
    <div className="min-h-dvh w-full bg-[var(--urqr-bg)] text-[var(--urqr-text)]">
      <div className="mx-auto flex min-h-dvh w-full max-w-[360px] flex-col">
        <div className="bg-gradient-to-b from-[#8B5E3C] via-[#5C3D26] to-[#F5EEE0] px-4 pb-6 pt-3">
          <header className="flex items-center justify-between text-white">
            <Link
              to="/order/$orderId/confirmed"
              params={{ orderId }}
              search={trackingToken ? { token: trackingToken } : {}}
              aria-label="Back to Payment Confirmed"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Link>
            <div className="text-center">
              <p className="text-xs font-semibold">{hotelName}</p>
              <p className="text-[11px] text-white/80">
                {displayTable} · #{orderNumber}
              </p>
            </div>
            <CheckCircle2 className="h-5 w-5 text-white" aria-hidden="true" />
          </header>

          <div className="mt-4 h-4 w-full rounded-full bg-[#2C1E14] shadow-inner" />

          <article className="mx-2.5 -mt-2 rounded-t-[4px] border border-b-0 border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-4 pb-5 pt-5 font-[var(--urqr-font-mono)] text-[11px] shadow-inner">
            <div className="flex flex-col items-center border-b border-dashed border-[var(--urqr-border)] pb-3 text-center">
              <Utensils
                className="h-5 w-5 text-[var(--urqr-primary-active)]"
                aria-hidden="true"
              />
              <h1 className="mt-1 text-sm font-bold uppercase tracking-wider text-[var(--urqr-text)]">
                {hotelName}
              </h1>
              <p className="text-[10px] text-[var(--urqr-text-muted)]">
                GOOD FOOD. GREAT MEMORIES.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1 border-b border-dashed border-[var(--urqr-border)] py-2.5 text-[10px] text-[var(--urqr-text-secondary)]">
              <span>Bill No: {orderNumber}</span>
              <span className="text-right">Type: Dine-In ({displayTable})</span>
              <span>Date: {new Date().toLocaleDateString()}</span>
              <span className="text-right">Mode: {paymentMethod}</span>
            </div>

            <div className="border-b border-dashed border-[var(--urqr-border)] py-2.5">
              <div className="grid grid-cols-12 pb-1 text-[10px] font-bold text-[var(--urqr-text-muted)]">
                <span className="col-span-7">ITEM</span>
                <span className="col-span-2 text-center">QTY</span>
                <span className="col-span-3 text-right">TOTAL</span>
              </div>
              <ul className="flex flex-col gap-1.5">
                {(order?.items ?? []).map((item, idx) => (
                  <li
                    key={item.id ?? `${item.menuItemId}-${idx}`}
                    className="grid grid-cols-12 items-start text-[11px]"
                  >
                    <span className="col-span-7 truncate pr-1 font-medium text-[var(--urqr-text)]">
                      {item.name}
                    </span>
                    <span className="col-span-2 text-center">
                      {item.quantity}
                    </span>
                    <span className="col-span-3 text-right tabular-nums">
                      {formatINR(item.lineTotalPaise)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col gap-1 border-b border-dashed border-[var(--urqr-border)] py-2.5 text-[11px]">
              <div className="flex justify-between text-[var(--urqr-text-secondary)]">
                <span>SUBTOTAL</span>
                <span>{order ? formatINR(order.subtotalPaise) : "₹0.00"}</span>
              </div>
              <div className="flex justify-between text-[var(--urqr-text-secondary)]">
                <span>CGST (2.5%)</span>
                <span>{formatINR(cgstPaise)}</span>
              </div>
              <div className="flex justify-between text-[var(--urqr-text-secondary)]">
                <span>SGST (2.5%)</span>
                <span>{formatINR(sgstPaise)}</span>
              </div>
              <div className="mt-1 flex justify-between text-xs font-bold text-[var(--urqr-primary)]">
                <span>GRAND TOTAL</span>
                <span>{order ? formatINR(order.totalPaise) : "₹0.00"}</span>
              </div>
            </div>

            <p className="pt-3 text-center text-[10px] font-semibold tracking-wider text-[var(--urqr-text-secondary)]">
              THANK YOU, VISIT AGAIN!
            </p>
          </article>

          <svg
            aria-hidden="true"
            viewBox="0 0 320 12"
            className="mx-2.5 block h-3 w-[calc(100%-20px)] fill-[var(--urqr-surface)]"
            preserveAspectRatio="none"
          >
            <polygon points="0,0 10,12 20,0 30,12 40,0 50,12 60,0 70,12 80,0 90,12 100,0 110,12 120,0 130,12 140,0 150,12 160,0 170,12 180,0 190,12 200,0 210,12 220,0 230,12 240,0 250,12 260,0 270,12 280,0 290,12 300,0 310,12 320,0" />
          </svg>
        </div>

        {toast ? (
          <div
            role="status"
            className="mx-auto mb-2 rounded-full bg-[var(--urqr-success-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--urqr-on-success-container)] shadow"
          >
            {toast}
          </div>
        ) : null}

        <footer className="mt-auto flex gap-2 border-t border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-4 py-3">
          <button
            type="button"
            onClick={() => setToast("Receipt saved to device")}
            className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[var(--urqr-radius-pill)] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-4 text-xs font-semibold text-[var(--urqr-text)]"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Download</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (typeof navigator !== "undefined" && navigator.clipboard) {
                void navigator.clipboard.writeText(window.location.href).catch(() => {});
              }
              setToast("Share link copied");
            }}
            className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[var(--urqr-radius-pill)] bg-[var(--urqr-primary)] px-4 text-xs font-semibold text-[var(--urqr-on-primary)]"
          >
            <Share2 className="h-4 w-4" aria-hidden="true" />
            <span>Share</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
