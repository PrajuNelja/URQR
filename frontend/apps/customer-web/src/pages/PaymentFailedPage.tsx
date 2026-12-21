import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  ShieldAlert,
  WifiOff,
} from "lucide-react";
import { StitchCheckoutShell } from "../components/StitchCheckoutShell";
import {
  CardPaymentIcon,
  CashTenderIcon,
  UpiQrIcon,
} from "../components/icons/UrqrCustomerIcons";
import { formatINR } from "../lib/money";
import {
  buildFailureDetails,
  classifyApiFailure,
  clearPaymentFailure,
  clearSelfPayDraft,
  getPaymentFailure,
  savePaymentFailure,
  type PaymentFailureCode,
  type SelfPayMethod,
} from "../lib/selfPayContext";
import { useSelfPayOrderState } from "../lib/useSelfPayOrderState";
import { requestWaiterCashFallback } from "../lib/waiterCashFallback";
import { useSessionStore } from "../stores/sessionStore";

export interface PaymentFailedPageProps {
  orderId: string;
  searchToken?: string;
  searchMethod?: string;
  searchCode?: string;
}

export function PaymentFailedPage({
  orderId,
  searchToken,
  searchMethod,
  searchCode,
}: PaymentFailedPageProps) {
  const navigate = useNavigate();
  const setPaymentSelection = useSessionStore((s) => s.setPaymentSelection);

  const {
    order,
    trackingToken,
    hotelCode,
    tableCode,
    qrToken,
    selectedOrderIds,
    selectedTotalPaise,
    selectedOrderNumbersText,
    displayTable,
  } = useSelfPayOrderState(orderId, searchToken);

  const storedFailure = getPaymentFailure(orderId);
  const resolvedMethod: SelfPayMethod =
    storedFailure?.method ??
    (searchMethod?.toUpperCase() === "CARD" ? "CARD" : "UPI");
  const resolvedCode: PaymentFailureCode =
    storedFailure?.code ??
    ((searchCode?.toUpperCase() as PaymentFailureCode) || "GATEWAY_ERROR");
  const failure =
    storedFailure ??
    buildFailureDetails({
      code: resolvedCode,
      method: resolvedMethod,
      amountPaise: selectedTotalPaise || (order?.totalPaise ?? 0),
    });

  const alternateMethod: SelfPayMethod = resolvedMethod === "UPI" ? "CARD" : "UPI";
  const [waiterFallbackPending, setWaiterFallbackPending] = useState(false);
  const [fallbackError, setFallbackError] = useState<string | null>(null);

  const FailureIcon =
    failure.code === "NETWORK_ERROR"
      ? WifiOff
      : failure.code === "GATEWAY_TIMEOUT"
        ? Clock
        : failure.code === "BANK_DECLINED" ||
            failure.code === "INSUFFICIENT_FUNDS" ||
            failure.code === "AUTH_FAILED"
          ? ShieldAlert
          : AlertTriangle;

  const handleRetrySameMethod = () => {
    clearSelfPayDraft(orderId);
    clearPaymentFailure(orderId);
    setPaymentSelection(resolvedMethod, "SELF_PAY");
    void navigate({
      to: "/order/$orderId/payment",
      params: { orderId },
      ...(trackingToken ? { search: { token: trackingToken } } : {}),
    });
  };

  const handleSwitchMethod = () => {
    clearSelfPayDraft(orderId);
    clearPaymentFailure(orderId);
    setPaymentSelection(alternateMethod, "SELF_PAY");
    void navigate({
      to: "/order/$orderId/payment",
      params: { orderId },
      ...(trackingToken ? { search: { token: trackingToken } } : {}),
    });
  };

  const handleCallWaiterCash = async () => {
    if (waiterFallbackPending) return;
    setWaiterFallbackPending(true);
    setFallbackError(null);
    try {
      await requestWaiterCashFallback({
        orderId,
        trackingToken,
        intentId: failure.intentId,
        hotelCode,
        tableCode,
        chairCode: order?.chairCode,
        qrToken,
        orderNumbersText: selectedOrderNumbersText,
        totalPaise: failure.amountPaise || selectedTotalPaise,
        failureReasonText: failure.title,
        orderIds: selectedOrderIds.length > 0 ? selectedOrderIds : [orderId],
      });
      void navigate({
        to: "/order/$orderId/payment",
        params: { orderId },
        ...(trackingToken ? { search: { token: trackingToken } } : {}),
      });
    } catch (err) {
      const classified = classifyApiFailure(
        err,
        resolvedMethod,
        failure.amountPaise || selectedTotalPaise,
        failure.intentId,
      );
      savePaymentFailure(orderId, classified);
      setFallbackError(classified.description);
    } finally {
      setWaiterFallbackPending(false);
    }
  };

  return (
    <StitchCheckoutShell
      title="Payment Not Completed"
      subtitle={`${displayTable} · ${selectedOrderNumbersText}`}
      backLabel="Back to Payment Options"
      onBack={handleRetrySameMethod}
    >
      <div
        role="alert"
        data-testid="payment-failed-page"
        className="flex flex-col gap-3.5"
      >
        <section className="flex flex-col gap-3 rounded-[16px] border border-[#FECACA] bg-[#FEF2F2] p-4 text-[#991B1B]">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#DC2626] text-white">
              <FailureIcon className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <span className="inline-block rounded-full bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#B91C1C]">
                {failure.code.replace(/_/g, " ")}
              </span>
              <h2 className="mt-1 font-[var(--urqr-font-display)] text-base font-bold leading-snug text-[#7F1D1D]">
                {failure.title}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#991B1B]">
                {failure.description}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-[10px] border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-[11.5px] font-medium text-[#166534]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{failure.suggestion}</span>
          </div>
        </section>

        <section className="flex flex-col gap-2 rounded-[14px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--urqr-text-muted)]">Attempted Mode</span>
            <span className="font-semibold text-[var(--urqr-text)]">
              Self Pay · {resolvedMethod}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--urqr-text-muted)]">Bill Total</span>
            <span className="font-mono font-bold tabular-nums text-[var(--urqr-text)]">
              {formatINR(failure.amountPaise || selectedTotalPaise)}
            </span>
          </div>
          {failure.intentId ? (
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 text-[var(--urqr-text-muted)]">Reference ID</span>
              <span className="min-w-0 max-w-[190px] truncate font-mono text-[11px] font-medium text-[var(--urqr-text-secondary)]">
                {failure.intentId}
              </span>
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--urqr-text-muted)]">Seat &amp; Orders</span>
            <span className="min-w-0 truncate font-mono text-[11px] font-medium text-[var(--urqr-text)]">
              {displayTable} · {selectedOrderNumbersText}
            </span>
          </div>
        </section>

        {fallbackError ? (
          <p
            role="alert"
            className="rounded-[12px] border border-[#F3D9A4] bg-[#FEF6E7] px-3.5 py-2.5 text-xs font-medium text-[#92400E]"
          >
            {fallbackError}
          </p>
        ) : null}

        <div className="flex flex-col gap-2.5 pt-1">
          <button
            type="button"
            data-testid="failed-page-retry-btn"
            onClick={handleRetrySameMethod}
            className="inline-flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--urqr-primary)] px-4 py-2.5 text-xs font-semibold text-[var(--urqr-on-primary)] transition hover:bg-[var(--urqr-primary-active)]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Retry {resolvedMethod === "UPI" ? "UPI" : "Card"} Payment</span>
          </button>

          <button
            type="button"
            data-testid="failed-page-waiter-cash-btn"
            disabled={waiterFallbackPending}
            onClick={() => void handleCallWaiterCash()}
            className="inline-flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#B45309] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#92400E] disabled:opacity-60"
          >
            {waiterFallbackPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <CashTenderIcon size={16} strokeWidth={1.8} />
            )}
            <span>
              {waiterFallbackPending
                ? "Notifying Your Waiter..."
                : "Call Waiter & Pay Cash Instead"}
            </span>
          </button>

          <button
            type="button"
            data-testid="failed-page-switch-method-btn"
            onClick={handleSwitchMethod}
            className="inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-4 py-2 text-xs font-semibold text-[var(--urqr-text)] hover:bg-[var(--urqr-surface-container)]"
          >
            {alternateMethod === "UPI" ? (
              <UpiQrIcon size={15} strokeWidth={1.7} />
            ) : (
              <CardPaymentIcon size={15} strokeWidth={1.7} />
            )}
            <span>Switch to {alternateMethod === "UPI" ? "UPI" : "Card"} Self Pay</span>
          </button>
        </div>
      </div>
    </StitchCheckoutShell>
  );
}
