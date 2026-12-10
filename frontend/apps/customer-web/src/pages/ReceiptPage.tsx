import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, BadgeCheck, CheckCircle2, Download, Share2 } from "lucide-react";
import {
  ErrorRecoveryState,
  OrderTrackingSkeleton,
} from "../components/CustomerStates";
import { ThermalReceiptSheet } from "../components/ThermalReceiptSheet";
import { fetchPublicOrder, isCustomerApiError } from "../lib/customerApi";
import { formatINR } from "../lib/money";
import { customerQueryKeys } from "../lib/queryClient";
import { useSessionStore } from "../stores/sessionStore";

function buildReceiptText(params: {
  hotelName: string;
  hotelAddress: string | null;
  hotelPhone: string | null;
  hotelGstin: string | null;
  receiptNumber: string;
  billNumber: string;
  orderNumber: string;
  displayTable: string;
  formattedTimestamp: string;
  paymentMode: string;
  items: Array<{
    name: string;
    quantity: number;
    unitPricePaise: number;
    lineTotalPaise: number;
  }>;
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  taxPaise: number;
  totalPaise: number;
}): string {
  const lines = [
    params.hotelName.toUpperCase(),
    ...(params.hotelAddress ? [params.hotelAddress] : []),
    ...(params.hotelPhone ? [`Tel: ${params.hotelPhone}`] : []),
    ...(params.hotelGstin ? [`GSTIN: ${params.hotelGstin}`] : []),
    "----------------------------------------",
    `Status     : PAID`,
    `Receipt Ref: ${params.receiptNumber}`,
    `Bill No.   : ${params.billNumber}`,
    `Order No.  : #${params.orderNumber}`,
    `Order Type : Dine In (${params.displayTable})`,
    `Date/Time  : ${params.formattedTimestamp}`,
    `Pay Mode   : ${params.paymentMode}`,
    "----------------------------------------",
    ...params.items.map(
      (item, idx) =>
        `${idx + 1}. ${item.name} (${item.quantity} x ${formatINR(item.unitPricePaise)}) = ${formatINR(item.lineTotalPaise)}`,
    ),
    "----------------------------------------",
    `Subtotal   : ${formatINR(params.subtotalPaise)}`,
    `CGST (2.5%): ${formatINR(params.cgstPaise)}`,
    `SGST (2.5%): ${formatINR(params.sgstPaise)}`,
    `GST (5%)   : ${formatINR(params.taxPaise)}`,
    `GRAND TOTAL: ${formatINR(params.totalPaise)}`,
    "----------------------------------------",
    "THANK YOU, VISIT AGAIN!",
  ];
  return lines.join("\n");
}

export interface ReceiptPageProps {
  orderId: string;
  searchToken?: string;
}

export function ReceiptPage({ orderId, searchToken }: ReceiptPageProps) {
  const navigate = useNavigate();
  const storedToken = useSessionStore((state) =>
    state.getTrackingTokenForOrder(orderId),
  );
  const hotelCode = useSessionStore((state) => state.hotelCode);
  const storedHotelName = useSessionStore((state) => state.hotelName);
  const tableCode = useSessionStore((state) => state.tableCode);
  const paymentMethod = useSessionStore((state) => state.selectedPaymentMethod);
  const trackingToken = searchToken ?? storedToken ?? "";

  const [toast, setToast] = useState<string | null>(null);

  const { data: order, isLoading, isError, error, refetch } = useQuery({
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
  const hotelAddress = order?.hotelAddress?.trim() || null;
  const hotelPhone = order?.hotelPhone?.trim() || null;
  const hotelGstin = order?.hotelGstin?.trim() || null;
  const displayTable =
    order?.tableLabel || (tableCode ? `Table ${tableCode}` : "Table");
  const orderNumber = order?.orderNumber ?? orderId;
  const billNumber =
    order?.billNumber?.trim() || order?.receiptNumber?.trim() || orderNumber;
  const receiptNumber = order?.receiptNumber?.trim() || orderNumber;
  const rawMode = order?.paymentMode?.trim() || paymentMethod;
  const resolvedMode =
    rawMode.toUpperCase() === "CASH"
      ? "Cash"
      : rawMode.toUpperCase() === "CARD"
        ? "Card"
        : rawMode;
  const isPaidBadgeVisible =
    !order?.paymentStatus ||
    order.paymentStatus.toUpperCase() === "PAID" ||
    resolvedMode.length > 0;
  const formattedTimestamp = (() => {
    const raw = order?.paidAt ?? order?.createdAt;
    if (!raw) return new Date().toLocaleDateString("en-IN");
    const dt = new Date(raw);
    if (Number.isNaN(dt.getTime())) return raw;
    return dt.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  })();
  const cgstPaise = order
    ? (order.cgstPaise ?? Math.round(order.taxPaise / 2))
    : 0;
  const sgstPaise = order
    ? (order.sgstPaise ?? order.taxPaise - cgstPaise)
    : 0;

  const handleDownloadReceipt = () => {
    const content = buildReceiptText({
      hotelName,
      hotelAddress,
      hotelPhone,
      hotelGstin,
      receiptNumber,
      billNumber,
      orderNumber,
      displayTable,
      formattedTimestamp,
      paymentMode: resolvedMode,
      items: order?.items ?? [],
      subtotalPaise: order?.subtotalPaise ?? 0,
      cgstPaise,
      sgstPaise,
      taxPaise: order?.taxPaise ?? 0,
      totalPaise: order?.totalPaise ?? 0,
    });

    if (
      typeof Blob !== "undefined" &&
      typeof URL !== "undefined" &&
      typeof URL.createObjectURL === "function"
    ) {
      const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const safeRef = receiptNumber.replace(/[^A-Za-z0-9_-]+/g, "-");
      anchor.href = objectUrl;
      anchor.download = `URQR-Receipt-${safeRef}.txt`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      if (typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(objectUrl);
      }
    }

    if (typeof window !== "undefined" && typeof window.print === "function") {
      try {
        window.print();
      } catch {
        // Ignore browsers/WebViews where print dialog is unavailable; Blob download already succeeded.
      }
    }

    setToast("Receipt saved to device");
  };

  const handleShareReceipt = async () => {
    const shareUrl = typeof window !== "undefined" ? window.location.href : "";
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `${hotelName} Receipt #${receiptNumber}`,
          text: `Receipt #${receiptNumber} · ${formatINR(order?.totalPaise ?? 0)} (PAID)`,
          url: shareUrl,
        });
        setToast("Receipt shared");
        return;
      } catch (shareErr) {
        if (shareErr instanceof Error && shareErr.name === "AbortError") {
          return;
        }
      }
    }

    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(shareUrl).catch(() => {});
    }
    setToast("Share link copied");
  };

  return (
    <div className="urqr-print-root min-h-dvh w-full bg-[var(--urqr-bg)] text-[var(--urqr-text)] antialiased">
      <div className="relative mx-auto flex min-h-dvh w-full max-w-[var(--urqr-shell-max-width)] flex-col overflow-x-hidden bg-[var(--urqr-bg)]">
        {/* Brown Gradient Header + Printer Slot Backdrop */}
        <div className="urqr-print-backdrop bg-gradient-to-b from-[#8B5E3C] via-[#5C3D26] to-[#F5EEE0] px-3.5 pb-0 pt-3">
          <header className="urqr-print-hide flex items-center justify-between gap-2 pb-2.5 text-white">
            <Link
              to="/order/$orderId/confirmed"
              params={{ orderId }}
              search={trackingToken ? { token: trackingToken } : {}}
              aria-label="Back to Payment Confirmed"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Link>
            <div className="flex min-w-0 flex-1 flex-col items-center text-center">
              <span className="max-w-full truncate font-display text-[16px] font-semibold leading-tight text-white">
                {hotelName}
              </span>
              <span className="max-w-full truncate font-sans text-[12px] font-medium leading-tight text-[#FAF3E6]">
                {displayTable} · #{orderNumber}
              </span>
            </div>
            {isPaidBadgeVisible ? (
              <span
                data-testid="receipt-paid-badge"
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2 py-1 text-[10px] font-semibold text-[#FAF3E6]"
              >
                <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>PAID</span>
              </span>
            ) : (
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-[#FAF3E6]">
                <BadgeCheck className="h-4 w-4" aria-hidden="true" />
              </span>
            )}
          </header>

          {!trackingToken ? (
            <div className="py-4">
              <ErrorRecoveryState
                title="Receipt session expired"
                message="Your order tracking link is missing or expired. Please scan the table QR again."
                onRetry={
                  hotelCode && tableCode
                    ? () =>
                        void navigate({
                          to: "/h/$hotelCode/t/$tableCode",
                          params: { hotelCode, tableCode },
                        })
                    : undefined
                }
              />
            </div>
          ) : isLoading ? (
            <div className="py-4">
              <OrderTrackingSkeleton />
            </div>
          ) : isError ? (
            <div className="py-4">
              <ErrorRecoveryState
                title="Could not load receipt"
                message={
                  isCustomerApiError(error)
                    ? error.message
                    : "Please check your connection and try again."
                }
                onRetry={() => void refetch()}
              />
            </div>
          ) : (
            <ThermalReceiptSheet
              hotelName={hotelName}
              hotelAddress={hotelAddress}
              hotelPhone={hotelPhone}
              hotelGstin={hotelGstin}
              billNumber={billNumber}
              formattedTimestamp={formattedTimestamp}
              displayTable={displayTable}
              orderNumber={orderNumber}
              items={order?.items ?? []}
              subtotalPaise={order?.subtotalPaise ?? 0}
              cgstPaise={cgstPaise}
              sgstPaise={sgstPaise}
              taxPaise={order?.taxPaise ?? 0}
              totalPaise={order?.totalPaise ?? 0}
              hasOrder={Boolean(order)}
              paymentMode={resolvedMode}
              receiptNumber={receiptNumber}
            />
          )}
        </div>

        {/* Main Spacer + Action Toast */}
        <main className="urqr-print-hide flex flex-1 flex-col items-center justify-center bg-[var(--urqr-bg)] px-4 py-1.5">
          {toast ? (
            <div
              role="status"
              aria-live="polite"
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--urqr-success-bg)] px-3 py-1.5 text-[12px] font-medium leading-[16px] text-[var(--urqr-on-success-container)]"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{toast}</span>
            </div>
          ) : null}
        </main>

        {/* Bottom Download & Share Action Bar */}
        <footer className="urqr-print-hide sticky bottom-0 z-20 flex shrink-0 items-center gap-2 border-t border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-3.5 py-2.5">
          <button
            type="button"
            onClick={handleDownloadReceipt}
            className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-4 py-2.5 text-[13px] font-semibold leading-[20px] text-[var(--urqr-text)] transition-colors hover:bg-[var(--urqr-surface-container)]"
          >
            <Download className="h-4 w-4 text-[var(--urqr-primary)]" aria-hidden="true" />
            <span>Download</span>
          </button>
          <button
            type="button"
            onClick={() => {
              void handleShareReceipt();
            }}
            className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--urqr-primary)] px-4 py-2.5 text-[13px] font-semibold leading-[20px] text-[var(--urqr-on-primary)] transition-colors hover:bg-[var(--urqr-primary-active)]"
          >
            <Share2 className="h-4 w-4" aria-hidden="true" />
            <span>Share</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
