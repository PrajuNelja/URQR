import {
  PosIcon,
  type PosPaymentIconName,
} from "../../../../components/Icons/PosIcon";
import {
  LoaderCircle,
  CheckCircle2,
  AlertCircle,
  Clock,
  WifiOff,
  ReceiptText,
} from "lucide-react";

import { Button } from "../../../../components/Buttons/Button";
import { formatINR } from "../../../../lib/money";

import { useCheckoutProgress } from "../../Hooks/useCheckoutProgress";

import type { PaymentMethod } from "../../Types/billing.types";

import type {
  CheckoutErrorDetails,
} from "./checkoutErrors";

export type CheckoutStatusType =
  | "idle"
  | "processing"
  | "buffered"
  | "success"
  | "error";

export type CheckoutPaymentMethod = "Cash" | "UPI" | "Card";

interface PaymentMethodFeedback {
  iconName: PosPaymentIconName;
  badgeLabel: CheckoutPaymentMethod;
  processingTitle: string;
  processingMessage: string;
  processingAction: string;
  successTitle: string;
  successMessage: string;
}

const PAYMENT_METHOD_FEEDBACK: Record<
  CheckoutPaymentMethod,
  PaymentMethodFeedback
> = {
  Cash: {
    iconName: "cash",
    badgeLabel: "Cash",
    processingTitle: "Recording Cash Payment",
    processingMessage: "Recording cash tender for this order. Please wait.",
    processingAction: "Recording Cash...",
    successTitle: "Cash Recorded",
    successMessage: "Cash tender has been recorded and confirmed for this order.",
  },
  UPI: {
    iconName: "upi",
    badgeLabel: "UPI",
    processingTitle: "Confirming UPI Payment",
    processingMessage: "Waiting for UPI confirmation on this order. Please wait.",
    processingAction: "Confirming UPI...",
    successTitle: "UPI Confirmed",
    successMessage: "UPI transaction confirmation has been verified for this order.",
  },
  Card: {
    iconName: "card",
    badgeLabel: "Card",
    processingTitle: "Authorizing Card Payment",
    processingMessage: "Authorizing card payment for this order. Please wait.",
    processingAction: "Authorizing Card...",
    successTitle: "Card Confirmed",
    successMessage: "Card transaction has been authorized and confirmed for this order.",
  },
};

function resolveMethodFeedback(
  paymentMethod?: CheckoutPaymentMethod | PaymentMethod
): PaymentMethodFeedback | null {
  if (
    paymentMethod === "Cash" ||
    paymentMethod === "UPI" ||
    paymentMethod === "Card"
  ) {
    return PAYMENT_METHOD_FEEDBACK[paymentMethod];
  }

  return null;
}

interface CheckoutStatusProps {
  status: CheckoutStatusType;
  paymentMethod?: CheckoutPaymentMethod | PaymentMethod;
  amountPaise: number;
  error?: CheckoutErrorDetails | null;
  onViewReceipt: () => void;
  onBackToCheckout: () => void;
  onContinueBilling?: () => void;
}

export function CheckoutStatus({
  status,
  paymentMethod,
  amountPaise,
  error,
  onViewReceipt,
  onBackToCheckout,
  onContinueBilling,
}: CheckoutStatusProps) {
  const isProcessing =
    status === "processing";

  const progress =
    useCheckoutProgress(isProcessing);

  if (status === "idle") {
    return null;
  }

  const iconClass =
    "shrink-0";

  const methodFeedback =
    resolveMethodFeedback(paymentMethod);

  const showMethodProcessingCopy =
    progress.isOnline &&
    !progress.isDelayed &&
    methodFeedback !== null;

  const processingTitle = showMethodProcessingCopy
    ? methodFeedback.processingTitle
    : progress.title;

  const processingMessage = showMethodProcessingCopy
    ? methodFeedback.processingMessage
    : progress.message;

  const processingButtonLabel =
    methodFeedback?.processingAction ??
    "Processing Payment...";

  const renderMethodBadge = () => {
    if (!methodFeedback) {
      return null;
    }

    return (
      <span
        data-testid="checkout-status-method-badge"
        className="
          inline-flex items-center gap-1.5
          rounded-full border border-border-subtle
          bg-surface-alt px-3 py-1
          text-xs font-semibold text-primary
          dark:border-[#3E3025]
          dark:bg-[#241C16]
          dark:text-[#F5EEE0]
        "
      >
        <PosIcon
          name={methodFeedback.iconName}
          size={15}
          aria-hidden="true"
        />
        <span>{methodFeedback.badgeLabel}</span>
      </span>
    );
  };

  return (
    <div
      className="
        flex w-full min-w-0
        flex-col items-center
        justify-center gap-4
        px-3 py-5 text-center
      "
    >
      {/* PROCESSING STATE */}

      {status === "processing" && (
        <div className="flex w-full flex-col items-center gap-4 animate-checkout-confirm">
          <div
            data-testid="checkout-processing-badge"
            className={`
              flex h-20 w-20
              items-center
              justify-center
              rounded-full
              bg-surface-alt
              ring-1 ring-border-subtle
              dark:bg-[#241C16]
              dark:ring-[#3E3025]
              ${
                progress.isOnline && !progress.isDelayed
                  ? "animate-pulse"
                  : ""
              }
            `}
          >
            {!progress.isOnline ? (
              <WifiOff
                size={44}
                className={`
                  ${iconClass}
                  text-warning-text
                `}
                aria-hidden="true"
              />
            ) : progress.isDelayed ? (
              <Clock
                size={44}
                className={`
                  ${iconClass}
                  text-warning-text
                `}
                aria-hidden="true"
              />
            ) : (
              <LoaderCircle
                size={44}
                className={`
                  ${iconClass}
                  animate-spin
                  text-primary
                  dark:text-[#D4A373]
                `}
                aria-hidden="true"
              />
            )}
          </div>

          <div
            role="status"
            aria-live="polite"
            className="space-y-3"
          >
            {renderMethodBadge()}

            <h2
              className={`
                text-xl font-bold
                ${
                  progress.isDelayed
                    ? "text-warning-text"
                    : "text-primary dark:text-[#F5EEE0]"
                }
              `}
            >
              {processingTitle}
            </h2>

            <p
              className="
                text-3xl font-bold
                text-primary dark:text-[#F5EEE0]
              "
            >
              {formatINR(amountPaise)}
            </p>

            <p
              className="
                text-sm leading-relaxed
                text-text-muted
              "
            >
              {processingMessage}
            </p>
          </div>

          <p
            className="
              text-xs text-text-muted
            "
          >
            Processing time:{" "}
            {progress.elapsedSeconds} seconds
          </p>

          <p
            className="
              text-xs font-semibold
              text-warning-text
            "
          >
            Do not submit another payment.
          </p>

          <Button
            type="button"
            variant="primary"
            fullWidth
            disabled
            isLoading
          >
            {processingButtonLabel}
          </Button>
        </div>
      )}

      {/* SUCCESS STATE */}

      {status === "success" && (
        <div className="flex w-full flex-col items-center gap-4 animate-checkout-confirm">
          <div
            data-testid="checkout-success-badge"
            className="
              flex h-20 w-20
              items-center justify-center
              rounded-full
              bg-emerald-50 ring-2 ring-emerald-200
              dark:bg-emerald-950/50 dark:ring-emerald-700/60
              animate-checkout-badge
            "
          >
            <CheckCircle2
              size={44}
              className="text-green-700 dark:text-emerald-400"
              aria-hidden="true"
            />
          </div>

          <div
            role="status"
            aria-live="polite"
            className="space-y-3"
          >
            {renderMethodBadge()}

            <h2
              className="
                text-xl font-bold
                text-green-700 dark:text-emerald-400
              "
            >
              {methodFeedback?.successTitle ?? "Payment Confirmed"}
            </h2>

            <p
              className="
                text-3xl font-bold
                text-primary dark:text-[#F5EEE0]
              "
            >
              {formatINR(amountPaise)}
            </p>

            <p
              className="
                text-sm
                text-text-muted
              "
            >
              {methodFeedback?.successMessage ??
                "Your order payment has been confirmed successfully."}
            </p>
          </div>

          <Button
            type="button"
            variant="primary"
            fullWidth
            leftIcon={
              <ReceiptText size={18} />
            }
            onClick={onViewReceipt}
          >
            View Receipt
          </Button>
        </div>
      )}

      {status === "buffered" && (
        <div className="flex w-full flex-col items-center gap-4 animate-checkout-confirm">
          <PosIcon name="offline-buffered" size={60} className="text-warning-text" />
          <div role="status" aria-live="polite" className="space-y-3">
            <h2 className="text-xl font-bold text-primary dark:text-[#F5EEE0]">Order Saved Offline</h2>
            <p className="text-2xl font-bold text-primary dark:text-[#F5EEE0]">{formatINR(amountPaise)}</p>
            <p className="font-semibold text-warning-text">Pending Sync</p>
            <p className="text-sm text-text-muted">Cash order saved on this device. Server confirmation is pending.</p>
          </div>
          <Button type="button" variant="primary" fullWidth onClick={onContinueBilling}>
            Continue Billing
          </Button>
        </div>
      )}

      {/* ERROR STATE */}

      {status === "error" && (
        <>
          {error?.title ===
          "No Internet Connection" ||
          error?.title ===
          "Internet Connection Lost" ||
          error?.title ===
          "Connection Interrupted" ? (
            <WifiOff
              size={60}
              className="text-red-700"
              aria-hidden="true"
            />
          ) : (
            <AlertCircle
              size={60}
              className="text-red-700"
              aria-hidden="true"
            />
          )}

          <div
            role="alert"
            className="space-y-3"
          >
            <h2
              className="
                text-xl font-bold
                text-red-700
              "
            >
              {error?.title ??
                "Checkout Unsuccessful"}
            </h2>

            <p
              className="
                break-words
                text-sm leading-relaxed
                text-text-muted
              "
            >
              {error?.message ??
                "Unable to confirm the order."}
            </p>

            {error?.requiresVerification && (
              <p
                className="
                  text-xs leading-relaxed
                  text-warning-text
                "
              >
                Verify the previous transaction
                before submitting another
                payment.
              </p>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            fullWidth
            onClick={onBackToCheckout}
          >
            Back to Checkout
          </Button>
        </>
      )}
    </div>
  );
}