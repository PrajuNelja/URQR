import { useEffect } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  ShieldAlert,
  WifiOff,
  X,
} from "lucide-react";
import { CashTenderIcon } from "./icons/UrqrCustomerIcons";
import { formatINR } from "../lib/money";
import type { PaymentFailureDetails, SelfPayMethod } from "../lib/selfPayContext";

export interface PaymentAlertDialogProps {
  open: boolean;
  failure: PaymentFailureDetails | null;
  waiterFallbackPending?: boolean;
  isSplitShare?: boolean;
  onClose: () => void;
  onRetry: () => void;
  onBackToSplit?: () => void;
  onSwitchMethod?: (nextMethod: SelfPayMethod) => void;
  onSwitchToWaiterCash?: () => void;
  onOpenFailedScreen?: () => void;
}

export function PaymentAlertDialog({
  open,
  failure,
  waiterFallbackPending = false,
  isSplitShare = false,
  onClose,
  onRetry,
  onBackToSplit,
  onSwitchMethod,
  onSwitchToWaiterCash,
  onOpenFailedScreen,
}: PaymentAlertDialogProps) {
  useEffect(() => {
    if (!open || waiterFallbackPending) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, open, waiterFallbackPending]);

  if (!open || !failure) return null;

  const isNetworkOrTimeout =
    failure.code === "NETWORK_ERROR" || failure.code === "GATEWAY_TIMEOUT";
  const alternateMethod: SelfPayMethod = failure.method === "UPI" ? "CARD" : "UPI";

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

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="payment-alert-title"
      aria-describedby="payment-alert-description"
      data-testid="payment-alert-dialog"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onClick={() => {
        if (!waiterFallbackPending) onClose();
      }}
    >
      <div
        className="max-h-[calc(100dvh-2rem)] w-full max-w-[400px] overflow-y-auto rounded-[18px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4 sm:p-5 text-[var(--urqr-text)] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                isNetworkOrTimeout
                  ? "bg-[#FEF6E7] text-[#B45309] border border-[#F3D9A4]"
                  : "bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]"
              }`}
            >
              <FailureIcon className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <span className="inline-block rounded-full bg-[#FEF2F2] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#B91C1C]">
                {failure.code.replace(/_/g, " ")}
              </span>
              <h2
                id="payment-alert-title"
                className="mt-0.5 font-[var(--urqr-font-display)] text-[15px] font-bold leading-snug text-[var(--urqr-text)]"
              >
                {failure.title}
              </h2>
            </div>
          </div>

          <button
            type="button"
            disabled={waiterFallbackPending}
            onClick={onClose}
            aria-label="Close payment alert"
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] text-[var(--urqr-text-secondary)] hover:text-[var(--urqr-text)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3.5 space-y-2.5 text-xs">
          <p
            id="payment-alert-description"
            className="leading-relaxed text-[var(--urqr-text-secondary)]"
          >
            {failure.description}
          </p>

          <div className="rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--urqr-text-muted)]">Method</span>
              <span className="font-semibold text-[var(--urqr-text)]">
                Self Pay · {failure.method}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--urqr-text-muted)]">Bill Amount</span>
              <span className="font-mono font-bold tabular-nums text-[var(--urqr-text)]">
                {formatINR(failure.amountPaise)}
              </span>
            </div>
            {failure.intentId ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--urqr-text-muted)]">Ref ID</span>
                <span className="min-w-0 truncate font-mono text-[11px] font-medium text-[var(--urqr-text-secondary)]">
                  {failure.intentId}
                </span>
              </div>
            ) : null}
          </div>

          <div className="flex items-start gap-2 rounded-[10px] border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-[11px] font-medium text-[#166534]">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{failure.suggestion}</span>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-2">
          {isSplitShare ? (
            <>
              <button
                type="button"
                disabled={waiterFallbackPending}
                data-testid="alert-back-to-split-btn"
                onClick={onBackToSplit ?? onClose}
                className="inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--urqr-primary)] px-4 py-2 text-xs font-semibold text-[var(--urqr-on-primary)] transition hover:bg-[var(--urqr-primary-active)] disabled:opacity-60"
              >
                <span>Back to Split Bill</span>
              </button>

              {onSwitchToWaiterCash ? (
                <button
                  type="button"
                  disabled={waiterFallbackPending}
                  data-testid="alert-call-waiter-cash-btn"
                  onClick={onSwitchToWaiterCash}
                  className="inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#B45309] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#92400E] disabled:opacity-60"
                >
                  {waiterFallbackPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <CashTenderIcon size={15} strokeWidth={1.8} />
                  )}
                  <span>
                    {waiterFallbackPending
                      ? "Notifying Waiter..."
                      : "Pay This Share in Cash (Notify Waiter)"}
                  </span>
                </button>
              ) : null}
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={waiterFallbackPending}
                data-testid="alert-retry-payment-btn"
                onClick={onRetry}
                className="inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--urqr-primary)] px-4 py-2 text-xs font-semibold text-[var(--urqr-on-primary)] transition hover:bg-[var(--urqr-primary-active)] disabled:opacity-60"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry {failure.method === "UPI" ? "UPI" : "Card"} Payment</span>
              </button>

              {onSwitchToWaiterCash ? (
                <button
                  type="button"
                  disabled={waiterFallbackPending}
                  data-testid="alert-call-waiter-cash-btn"
                  onClick={onSwitchToWaiterCash}
                  className="inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#B45309] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#92400E] disabled:opacity-60"
                >
                  {waiterFallbackPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <CashTenderIcon size={15} strokeWidth={1.8} />
                  )}
                  <span>
                    {waiterFallbackPending
                      ? "Notifying Waiter..."
                      : "Call Waiter & Pay Cash Instead"}
                  </span>
                </button>
              ) : null}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {onSwitchMethod ? (
                  <button
                    type="button"
                    disabled={waiterFallbackPending}
                    data-testid="alert-switch-method-btn"
                    onClick={() => onSwitchMethod(alternateMethod)}
                    className="inline-flex min-h-[38px] w-full cursor-pointer items-center justify-center rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-3 py-1.5 text-[11.5px] font-semibold text-[var(--urqr-text)] hover:bg-[var(--urqr-surface-container)] disabled:opacity-60"
                  >
                    Try {alternateMethod === "UPI" ? "UPI" : "Card"} Instead
                  </button>
                ) : null}
                {onOpenFailedScreen ? (
                  <button
                    type="button"
                    disabled={waiterFallbackPending}
                    data-testid="alert-open-failed-screen-btn"
                    onClick={onOpenFailedScreen}
                    className="inline-flex min-h-[38px] w-full cursor-pointer items-center justify-center rounded-full border border-[#FECACA] bg-[#FEF2F2] px-3 py-1.5 text-[11.5px] font-semibold text-[#B91C1C] hover:bg-[#FEE2E2] disabled:opacity-60"
                  >
                    Full Failure Details
                  </button>
                ) : null}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
