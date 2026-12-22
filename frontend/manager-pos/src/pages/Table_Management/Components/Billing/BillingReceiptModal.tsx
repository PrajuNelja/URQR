import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PaymentMethodSchema, type PaymentMethod } from "@urqr/types";
import { PosIcon } from "../../../../components/Icons/PosIcon";
import { IconButton } from "../../../../components/Buttons/IconButton";

import {
  formatReceiptOrderNumberToken,
  formatReceiptOrderType,
} from "../../../../components/PopupModal/receiptBarcode";
import { Receipt } from "../../../../components/PopupModal/Receipt";
import { Button } from "../../../../components/Buttons/Button";
import { useReceiptReprint } from "../../Hooks/useReceiptReprint";
import { RECEIPT_BUSINESS } from "../../../../lib/bridge/printPayload";
import { useAuthStore } from "../../../../lib/authStore";

import { LiveBillingReceipt } from "./LiveBillingReceipt";
import type { ReceiptData } from "../../Types/billing.types";

interface PreviewItem {
  name: string;
  price: number;
  quantity: number;
}

export interface PreviewOrderData {
  orderId: string;
  orderTypeLabel?: string;
  chairCode?: string;
  date: string;
  time: string;
  items: PreviewItem[];
  subtotal: number;
  tax: number;
  taxRate: number;
  total: number;
  restaurantName: string;
  addressLine?: string;
  contactLine?: string;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  receipt: ReceiptData | null;
  previewOrder?: PreviewOrderData;
}

const money = (value: number) =>
  `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function resolvePaymentMethod(raw?: string | null): PaymentMethod | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().toUpperCase();
  const parsed = PaymentMethodSchema.safeParse(normalized);
  return parsed.success ? parsed.data : null;
}

export function BillingReceiptModal({
  isOpen,
  onClose,
  receipt,
  previewOrder,
}: Props) {
  const bottomCloseRef = useRef<HTMLButtonElement>(null);
  const receiptDialogRef = useRef<HTMLDivElement>(null);
  const printableContentRef = useRef<HTMLDivElement>(null);
  const currentStaffName = useAuthStore((state) => state.user?.name?.trim());

  const isPreview = Boolean(previewOrder);

  const { isPrinting, reprintReceipt, reprintFeedback, clearReprintFeedback } = useReceiptReprint();
  const [reprintState, setReprintState] = useState<{ orderId: string; printedAt: string } | null>(null);

  useEffect(() => {
    if (!isOpen) {
      clearReprintFeedback();
    }
  }, [clearReprintFeedback, isOpen]);

  const currentReprint =
    reprintState?.orderId === receipt?.orderId ? reprintState : null;

  const openBrowserReceiptPrint = (): boolean => {
    const contentEl = printableContentRef.current;
    if (!contentEl || typeof window === "undefined") return false;
    const win = window.open("", "_blank", "width=460,height=720");
    if (!win) {
      window.print();
      return true;
    }
    const safeOrderId = (receipt?.orderNumber || receipt?.orderId || "Receipt")
      .replace(/[<>&"']/g, "");
    const printClone = contentEl.cloneNode(true) as HTMLElement;
    printClone.querySelectorAll('[data-print-hide="true"]').forEach((node) => node.remove());
    const clonedHeadStyles = Array.from(
      document.querySelectorAll<HTMLStyleElement | HTMLLinkElement>(
        'style, link[rel="stylesheet"]',
      ),
    )
      .map((node) => {
        if (node.tagName.toLowerCase() === "link") {
          const link = node as HTMLLinkElement;
          const hrefAttr = link.getAttribute("href");
          if (!hrefAttr) return "";
          const resolvedHref = new URL(hrefAttr, window.location.href).href.replace(
            /"/g,
            "&quot;",
          );
          const media = link.media ? ` media="${link.media.replace(/"/g, "&quot;")}"` : "";
          return `<link rel="stylesheet" href="${resolvedHref}"${media}>`;
        }
        return `<style>${node.textContent ?? ""}</style>`;
      })
      .join("\n  ");

    win.document.write(`<!doctype html>
<html>
<head>
  <title>URQR Receipt ${safeOrderId}</title>
  ${clonedHeadStyles}
  <style>
    @page { size: 80mm auto; margin: 4mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #111827 !important;
      height: auto !important;
      min-height: 0 !important;
      overflow: visible !important;
      visibility: visible !important;
    }
    .receipt-wrap {
      width: 100%;
      max-width: 400px;
      margin: 0 auto;
      padding: 12px;
      background: #ffffff !important;
      color: #111827 !important;
      visibility: visible !important;
    }
    .receipt-wrap .urqr-receipt-paper {
      width: 100% !important;
      max-width: 100% !important;
      padding: 4px 2px !important;
    }
    .urqr-print-hide, [data-print-hide="true"] { display: none !important; }
    @media print {
      html, body, body *, .receipt-wrap, .receipt-wrap * {
        visibility: visible !important;
      }
      body { padding: 0 !important; background: #ffffff !important; color: #111827 !important; }
      .receipt-wrap {
        position: static !important;
        width: 100% !important;
        max-width: 80mm !important;
        padding: 0 !important;
        margin: 0 auto !important;
        background: #ffffff !important;
        color: #111827 !important;
      }
      .receipt-wrap .urqr-receipt-paper {
        width: 100% !important;
        max-width: 100% !important;
        padding: 2px 1px !important;
      }
      .urqr-print-hide, [data-print-hide="true"] { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="receipt-wrap print-receipt">${printClone.innerHTML}</div>
</body>
</html>`);
    win.document.close();
    let printed = false;
    const triggerPrint = () => {
      if (printed || win.closed) return;
      printed = true;
      win.focus();
      win.print();
    };
    win.addEventListener("load", () => {
      window.setTimeout(triggerPrint, 80);
    });
    window.setTimeout(triggerPrint, 250);
    return true;
  };

  const handlePrintAction = async () => {
    if (!receipt || isPrinting) return;

    // Preserve the existing manual demo-receipt path. F9 is live-only.
    const result = await reprintReceipt(receipt, false, {
      onBrowserPrintFallback: openBrowserReceiptPrint,
    });
    if (result === "accepted") {
      const printedAt = new Date().toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
      });
      setReprintState({ orderId: receipt.orderId, printedAt });
    }
  };

  // Keyboard focus and background scroll lock
  useEffect(() => {
    if (!isOpen || !isPreview) return;

    const previousOverflow = document.body.style.overflow;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    document.body.style.overflow = "hidden";
    bottomCloseRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [isOpen, isPreview]);

  useEffect(() => {
    if (!isOpen || isPreview) return;

    const previousOverflow = document.body.style.overflow;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    document.body.style.overflow = "hidden";
    receiptDialogRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [isOpen, isPreview]);

  if (!isOpen) return null;

  // =================================================
  // PREVIEW — SAME VISUAL LAYOUT AS HTML REFERENCE
  // =================================================
  if (previewOrder) {
    const handleKeys = (
      event: React.KeyboardEvent<HTMLDivElement>
    ) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }

      if (event.key === "Tab") {
        const btn = bottomCloseRef.current;
        if (!btn) return;
        event.preventDefault();
        btn.focus();
      }
    };

    return createPortal(
      <div
        role="presentation"
        onKeyDown={handleKeys}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            onClose();
          }
        }}
        className="fixed inset-0 z-[1000] flex items-center justify-center p-4 sm:p-6 bg-[#120D09]/60 backdrop-blur-xs"
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Order bill preview"
          className="relative w-full max-w-[420px] mx-auto my-auto flex flex-col items-center animate-in fade-in zoom-in-95 duration-150 max-h-[calc(100dvh-24px)] sm:max-h-[calc(100dvh-32px)]"
        >
          {/* AUTHENTIC THERMAL BILL PAPER */}
          <article className="relative w-full max-h-[calc(100dvh-24px)] sm:max-h-[calc(100dvh-32px)] flex flex-col rounded-2xl border border-[#E3D9CB] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] text-[#3B2A1E] dark:text-[#F5EEE0] shadow-2xl font-sans overflow-hidden">
            {/* CLOSE BUTTON AT TOP-RIGHT OF PREVIEW */}
            <IconButton
              label="Close preview"
              variant="outline"
              size="sm"
              onClick={onClose}
              icon={<PosIcon name="close" size={20} strokeWidth={2} className="!h-5 !w-5 shrink-0" />}
              className="!absolute top-3 right-3 z-20 !h-9 !w-9 !rounded-full !border-[#D8C7B0] !bg-[#FAF6F0] !text-[#4A382A] hover:!bg-[#EFE5D5] dark:!bg-[#251D17] dark:!border-[#4A3728] dark:!text-[#E8DEC8] dark:hover:!bg-[#32271F] focus-visible:!outline-2 focus-visible:!outline-[#8B5E3C] focus-visible:outline-offset-2"
            />
            
            {/* SCROLLABLE PREVIEW CONTENT */}
            <div className="overflow-y-auto flex-1 p-5 sm:p-6 scrollbar-none [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              {/* RESTAURANT HEADER */}
              <header className="text-center pb-4 border-b border-dashed border-[#E3D9CB] dark:border-[#43352A]">
                <span className="inline-block text-[10px] font-bold tracking-widest uppercase text-[#8B5E3C] dark:text-[#B07C54] mb-1">
                  Order Bill Preview
                </span>
                <h2 className="text-xl font-bold tracking-tight text-[#3B2A1E] dark:text-[#F5EEE0]">
                  {previewOrder.restaurantName}
                </h2>
                {previewOrder.addressLine && (
                  <p className="mt-1 text-xs text-[#7A6A5A] dark:text-[#BFAEA0]">
                    {previewOrder.addressLine}
                  </p>
                )}
                {previewOrder.contactLine && (
                  <p className="text-xs text-[#7A6A5A] dark:text-[#BFAEA0]">
                    {previewOrder.contactLine}
                  </p>
                )}
              </header>

              {/* ORDER META INFO */}
              <div className="flex flex-col gap-1 py-3 border-b border-[#EFE8DE] dark:border-[#3A2F27] text-xs font-mono">
                {previewOrder.orderId.trim() && (
                  <div className="grid grid-cols-[84px_8px_minmax(0,1fr)] gap-x-1 items-baseline">
                    <span className="font-semibold text-[#82766D] dark:text-[#BFAEA0] whitespace-nowrap">
                      Order No.
                    </span>
                    <span className="text-center text-[#82766D] dark:text-[#BFAEA0]">:</span>
                    <span className="text-right font-bold text-[#3B2A1E] dark:text-[#F5EEE0] tabular-nums whitespace-nowrap">
                      {formatReceiptOrderNumberToken(previewOrder.orderId)}
                    </span>
                  </div>
                )}
                <div className="grid grid-cols-[84px_8px_minmax(0,1fr)] gap-x-1 items-baseline">
                  <span className="font-semibold text-[#82766D] dark:text-[#BFAEA0] whitespace-nowrap">
                    Date
                  </span>
                  <span className="text-center text-[#82766D] dark:text-[#BFAEA0]">:</span>
                  <span className="text-right font-medium text-[#3B2A1E] dark:text-[#F5EEE0] tabular-nums whitespace-nowrap">
                    {previewOrder.date}
                  </span>
                </div>
                <div className="grid grid-cols-[84px_8px_minmax(0,1fr)] gap-x-1 items-baseline">
                  <span className="font-semibold text-[#82766D] dark:text-[#BFAEA0] whitespace-nowrap">
                    Time
                  </span>
                  <span className="text-center text-[#82766D] dark:text-[#BFAEA0]">:</span>
                  <span className="text-right font-medium text-[#3B2A1E] dark:text-[#F5EEE0] tabular-nums whitespace-nowrap">
                    {previewOrder.time}
                  </span>
                </div>
                {previewOrder.orderTypeLabel && (
                  <div className="grid grid-cols-[84px_8px_minmax(0,1fr)] gap-x-1 items-baseline">
                    <span className="font-semibold text-[#82766D] dark:text-[#BFAEA0] whitespace-nowrap">
                      Order Type
                    </span>
                    <span className="text-center text-[#82766D] dark:text-[#BFAEA0]">:</span>
                    <span className="text-right font-semibold text-[#3B2A1E] dark:text-[#F5EEE0] tabular-nums whitespace-nowrap">
                      {formatReceiptOrderType(
                        previewOrder.orderTypeLabel,
                        previewOrder.chairCode,
                      )}
                    </span>
                  </div>
                )}
              </div>

              {/* ITEMS LIST */}
              <div className="py-2">
                <div className="flex items-center justify-between py-2 text-[11px] font-bold uppercase tracking-wider text-[#82766D] dark:text-[#BFAEA0] border-b border-[#EFE8DE] dark:border-[#3A2F27]">
                  <span>Item & Qty</span>
                  <span>Amount</span>
                </div>

                <div className="divide-y divide-[#F5EFE6] dark:divide-[#2E241C]">
                  {previewOrder.items.map((item, index) => (
                    <div
                      key={`${item.name}-${index}`}
                      className="flex items-center justify-between py-2.5 text-xs"
                    >
                      <div className="min-w-0 pr-3">
                        <span className="font-medium text-[#3B2A1E] dark:text-[#F5EEE0] line-clamp-1">
                          {item.name}
                        </span>
                        <span className="text-[11px] text-[#7A6A5A] dark:text-[#BFAEA0]">
                          {money(item.price)} × {item.quantity}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-xs text-[#3B2A1E] dark:text-[#F5EEE0] shrink-0">
                        {money(item.price * item.quantity)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* TOTALS SUMMARY */}
              <div className="mt-2 pt-3 border-t border-dashed border-[#E3D9CB] dark:border-[#43352A] space-y-1.5 text-xs">
                <div className="flex justify-between text-[#7A6A5A] dark:text-[#BFAEA0]">
                  <span>Subtotal</span>
                  <span className="font-mono">{money(previewOrder.subtotal)}</span>
                </div>

                <div className="flex justify-between text-[#7A6A5A] dark:text-[#BFAEA0]">
                  <span>Tax ({previewOrder.taxRate}%)</span>
                  <span className="font-mono">{money(previewOrder.tax)}</span>
                </div>

                <div className="flex items-center justify-between pt-2.5 border-t border-[#EFE8DE] dark:border-[#3A2F27] text-base font-bold text-[#3B2A1E] dark:text-[#F5EEE0]">
                  <span>Total Payable</span>
                  <span className="font-mono text-lg text-[#8B5E3C] dark:text-[#B07C54]">
                    {money(previewOrder.total)}
                  </span>
                </div>
              </div>

              {/* FOOTER NOTE */}
              <p className="mt-4 text-center text-xs italic text-[#82766D] dark:text-[#BFAEA0]">
                ✦ Thank you for dining with us ✦
              </p>
            </div>

            {/* CLEAN EMBEDDED DISMISS BUTTON */}
            <div className="shrink-0 p-4 sm:px-6 sm:py-3.5 border-t border-[#EFE8DE] dark:border-[#3A2F27] bg-[#FFFDF8] dark:bg-[#251D17]">
              <Button
                ref={bottomCloseRef}
                type="button"
                variant="primary"
                size="md"
                fullWidth
                onClick={onClose}
                className="h-10 rounded-xl bg-[#8B5E3C] dark:bg-[#B07C54] hover:bg-[#5C3D26] dark:hover:bg-[#8B5E3C] text-white font-semibold text-sm transition-all cursor-pointer shadow-sm active:scale-98"
              >
                Close Preview
              </Button>
            </div>
          </article>
        </div>
      </div>,
      document.body
    );
  }

  // =================================================
  // COMPLETED RECEIPT — SINGLE AUTHENTIC BILL SHOWCASE
  // =================================================
  const normalizedPaymentMethod = resolvePaymentMethod(receipt?.paymentMethod);
  const paymentDisplayLabel = normalizedPaymentMethod ?? "Unavailable";

  return createPortal(
    <div
      role="presentation"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
          return;
        }
        if (
          (event.key === "p" || event.key === "P") &&
          !event.ctrlKey &&
          !event.altKey &&
          !event.metaKey &&
          receipt &&
          !isPrinting
        ) {
          event.preventDefault();
          void handlePrintAction();
        }
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-[1000] flex items-center justify-center p-3 sm:p-4 md:p-6 bg-[#120D09]/60 backdrop-blur-xs overflow-y-auto"
    >
      <div
        ref={receiptDialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Order receipt"
        className="w-full max-w-[420px] mx-auto my-auto flex flex-col items-center animate-in fade-in zoom-in-95 duration-150 max-h-[calc(100dvh-24px)] sm:max-h-[calc(100dvh-32px)] focus:outline-none"
      >
        {/* AUTHENTIC THERMAL BILL PAPER — NO NESTED OUTER CARD */}
        <article className="relative w-full max-h-[calc(100dvh-24px)] sm:max-h-[calc(100dvh-32px)] flex flex-col rounded-2xl border border-[#E3D9CB] dark:border-[#43352A] bg-white dark:bg-[#1E1712] text-[#111827] dark:text-[#F5EEE0] shadow-2xl overflow-hidden font-mono">
          {/* CLOSE BUTTON AT TOP-RIGHT INSIDE BILL HEADER */}
          <IconButton
              label="Close receipt"
              variant="outline"
              size="sm"
              onClick={onClose}
              icon={<PosIcon name="close" size={20} strokeWidth={2} className="!h-5 !w-5 shrink-0" />}
              className="!absolute top-3 right-3 z-20 !h-9 !w-9 !rounded-full !border-[#D8C7B0] !bg-[#FAF6F0] !text-[#4A382A] hover:!bg-[#EFE5D5] dark:!bg-[#251D17] dark:!border-[#4A3728] dark:!text-[#E8DEC8] dark:hover:!bg-[#32271F] focus-visible:!outline-2 focus-visible:!outline-[#8B5E3C] focus-visible:outline-offset-2"
            />

          {/* SCROLLABLE BILL CONTENT — FITS LAPTOP AND DESKTOP SCREENS WITHOUT CUTTING OFF */}
          <div
            ref={printableContentRef}
            className="overflow-y-auto flex-1 p-5 sm:p-6 scrollbar-none [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
          >
            {receipt?.backendReceipt ? (
              <LiveBillingReceipt receipt={receipt} className="!p-0 !max-w-none [&>div]:!p-0 [&>div]:!max-w-none [&>div]:!bg-transparent dark:[&>div]:!text-[#F5EEE0]" />
            ) : receipt && (
              <Receipt
                business={RECEIPT_BUSINESS}
                orderId={receipt.orderId}
                billNumber={`BILL-${receipt.orderId.replace(/^#/, "").replace(/^ORD-/, "")}`}
                receiptNumber={`RCP-${receipt.orderId.replace(/^#/, "").replace(/^ORD-/, "")}`}
                date={receipt.date}
                time={receipt.time}
                items={receipt.items}
                subtotal={receipt.subtotal}
                taxRate={receipt.taxRate}
                tax={receipt.tax}
                total={receipt.total}
                paymentMethod={paymentDisplayLabel}
                paymentStatusLabel="Paid"
                settledBy={receipt.settledBy || currentStaffName || undefined}
                orderTypeLabel={receipt.orderType === "TAKEAWAY" ? "Takeaway" : "Dine In"}
                chairCode={receipt.orderType === "TAKEAWAY" ? undefined : receipt.chairCode}
                transactionId={receipt.transactionId}
                cashCollected={receipt.cashCollected}
                change={receipt.change}
                isReprint={Boolean(currentReprint)}
                reprintedAt={currentReprint?.printedAt}
                className="!p-0 !max-w-none [&>div]:!p-0 [&>div]:!max-w-none [&>div]:!bg-transparent dark:[&>div]:!text-[#F5EEE0]"
              />
            )}
          </div>

          {/* ACTION BUTTONS DIRECTLY AT BOTTOM OF BILL */}
          <div className="shrink-0 p-4 sm:px-6 sm:py-3.5 border-t border-dashed border-[#9ca3af] dark:border-[#43352A] flex flex-col gap-2.5 bg-white dark:bg-[#1E1712]">
            {reprintFeedback && (
              <p
                role={reprintFeedback.kind === "error" ? "alert" : "status"}
                data-testid="receipt-reprint-feedback"
                className={`rounded-lg border px-3 py-2 text-xs font-sans font-semibold ${
                  reprintFeedback.kind === "success"
                    ? "border-[#CBE3D1] bg-[#EEF7F0] text-[#2A7B46]"
                    : reprintFeedback.kind === "error"
                      ? "border-[#F2C9C6] bg-[#FDF1F0] text-[#B91C1C]"
                      : "border-[#E4D8C3] bg-[#FAF3E6] text-[#5C3D26]"
                }`}
              >
                {reprintFeedback.message}
              </p>
            )}
            <div className="flex items-center gap-2.5">
              <Button
                type="button"
                variant="outline"
                size="md"
                className="flex-1"
                onClick={onClose}
              >
                Close
              </Button>

              <Button
                type="button"
                variant="primary"
                size="md"
                className="flex-1"
                onClick={() => void handlePrintAction()}
                disabled={!receipt || isPrinting}
                aria-label="Reprint receipt"
              >
                {isPrinting ? "Printing..." : "Print receipt"}
              </Button>
            </div>
          </div>
        </article>
      </div>
    </div>,
    document.body
  );
}

export default BillingReceiptModal;