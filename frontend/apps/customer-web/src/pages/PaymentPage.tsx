import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Loader2,
  Lock,
  QrCode,
  RefreshCw,
  RotateCw,
  XCircle,
} from "lucide-react";
import { BillTaxBreakdownCard } from "../components/BillTaxBreakdownCard";
import {
  ErrorRecoveryState,
  OrderTrackingSkeleton,
} from "../components/CustomerStates";
import {
  PaymentMethodSelector,
  type CustomerPaymentMethod,
} from "../components/PaymentMethodSelector";
import { StitchCheckoutShell } from "../components/StitchCheckoutShell";
import {
  createIdempotencyKey,
  createPublicPaymentIntent,
  fetchPublicOrder,
  isCustomerApiError,
  type PublicOrderTrackingExtended,
  type PublicPaymentIntentMethod,
  type PublicPaymentIntentResponse,
} from "../lib/customerApi";
import { formatINR } from "../lib/money";
import { subscribeToPublicOrder } from "../lib/publicRealtimeClient";
import { customerQueryKeys } from "../lib/queryClient";
import { useSessionStore } from "../stores/sessionStore";

export interface PaymentPageProps {
  orderId: string;
  searchToken?: string;
}

export function PaymentPage({ orderId, searchToken }: PaymentPageProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const storedToken = useSessionStore((state) =>
    state.getTrackingTokenForOrder(orderId),
  );
  const hotelCode = useSessionStore((state) => state.hotelCode);
  const tableCode = useSessionStore((state) => state.tableCode);
  const storedMethod = useSessionStore((state) => state.selectedPaymentMethod);
  const setPaymentSelection = useSessionStore(
    (state) => state.setPaymentSelection,
  );
  const markOrderSettled = useSessionStore((state) => state.markOrderSettled);

  const trackingToken = searchToken ?? storedToken ?? "";
  const [breakdownOpen, setBreakdownOpen] = useState(true);
  const [method, setMethod] = useState<CustomerPaymentMethod>(storedMethod);
  const [paymentIntent, setPaymentIntent] =
    useState<PublicPaymentIntentResponse | null>(null);
  const idempotencyKeysRef = useRef<
    Partial<Record<PublicPaymentIntentMethod, string>>
  >({});

  const { data: order, isLoading, isError, error, refetch } = useQuery({
    queryKey: customerQueryKeys.order(orderId, trackingToken),
    queryFn: ({ signal }) => fetchPublicOrder(orderId, trackingToken, signal),
    enabled: Boolean(orderId && trackingToken),
    refetchInterval: paymentIntent?.status === "PENDING" ? 4000 : false,
  });

  useEffect(() => {
    if (!orderId || !trackingToken) return;
    const unsubscribe = subscribeToPublicOrder({
      orderId,
      trackingToken,
      onStatusChange: (event) => {
        queryClient.setQueryData<PublicOrderTrackingExtended>(
          customerQueryKeys.order(orderId, trackingToken),
          (prev) =>
            prev
              ? {
                  ...prev,
                  ...(event.kitchenStatus ? { kitchenStatus: event.kitchenStatus } : {}),
                  ...(event.paymentStatus ? { paymentStatus: event.paymentStatus } : {}),
                  ...(event.paymentMode ? { paymentMode: event.paymentMode } : {}),
                  updatedAt: event.updatedAt ?? prev.updatedAt,
                }
              : prev,
        );
      },
    });
    return () => {
      unsubscribe();
    };
  }, [orderId, queryClient, trackingToken]);

  const intentMutation = useMutation({
    mutationFn: async (selectedMethod: PublicPaymentIntentMethod) => {
      const existingKey = idempotencyKeysRef.current[selectedMethod];
      const idemKey = existingKey ?? createIdempotencyKey();
      idempotencyKeysRef.current[selectedMethod] = idemKey;
      return createPublicPaymentIntent(
        orderId,
        trackingToken,
        { method: selectedMethod },
        idemKey,
      );
    },
    onSuccess: (intent) => {
      setPaymentIntent(intent);
      setPaymentSelection(intent.method);
      if (
        intent.status.toUpperCase() === "CAPTURED" ||
        intent.status.toUpperCase() === "PAID"
      ) {
        markOrderSettled(orderId);
        void navigate({
          to: "/order/$orderId/confirmed",
          params: { orderId },
          ...(trackingToken ? { search: { token: trackingToken } } : {}),
        });
      }
    },
  });

  useEffect(() => {
    if (order?.paymentStatus?.toUpperCase() === "PAID") {
      setPaymentSelection(method);
      markOrderSettled(orderId);
      void navigate({
        to: "/order/$orderId/confirmed",
        params: { orderId },
        ...(trackingToken ? { search: { token: trackingToken } } : {}),
      });
    }
  }, [
    markOrderSettled,
    method,
    navigate,
    order?.paymentStatus,
    orderId,
    setPaymentSelection,
    trackingToken,
  ]);

  const displayTable =
    order?.tableLabel || (tableCode ? `Table ${tableCode}` : "Table");
  const cgstPaise = order
    ? (order.cgstPaise ?? Math.round(order.taxPaise / 2))
    : 0;
  const sgstPaise = order
    ? (order.sgstPaise ?? order.taxPaise - cgstPaise)
    : 0;

  const ctaLabel = intentMutation.isPending
    ? "Starting Payment..."
    : method === "CASH"
      ? "Pay with Cash"
      : method === "UPI"
        ? paymentIntent?.method === "UPI"
          ? "Refresh UPI"
          : "Pay via UPI"
        : paymentIntent?.method === "CARD"
          ? "Retry Card"
          : "Pay via Card";

  const CtaIcon =
    method === "CASH"
      ? Banknote
      : method === "UPI"
        ? paymentIntent?.method === "UPI"
          ? RefreshCw
          : QrCode
        : paymentIntent?.method === "CARD"
          ? RotateCw
          : CreditCard;

  const handleSelectMethod = (nextMethod: CustomerPaymentMethod) => {
    setMethod(nextMethod);
    intentMutation.reset();
    if (
      nextMethod === "CASH" ||
      (paymentIntent && paymentIntent.method !== nextMethod)
    ) {
      setPaymentIntent(null);
    }
  };

  const handleConfirm = () => {
    if (intentMutation.isPending) return;
    if (method === "CASH") {
      setPaymentSelection("CASH");
      markOrderSettled(orderId);
      void navigate({
        to: "/order/$orderId/confirmed",
        params: { orderId },
        ...(trackingToken ? { search: { token: trackingToken } } : {}),
      });
      return;
    }
    intentMutation.mutate(method);
  };

  return (
    <StitchCheckoutShell
      title="Payment"
      subtitle={`${displayTable} · #${order?.orderNumber ?? orderId}`}
      backLabel="Back to Order Tracking"
      onBack={() =>
        void navigate({
          to: "/order/$orderId",
          params: { orderId },
          search: trackingToken ? { token: trackingToken } : {},
        })
      }
      headerRight={
        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-2.5 py-1">
          <Lock
            className="h-3 w-3 text-[var(--urqr-primary)]"
            aria-hidden="true"
          />
          <span className="text-[12px] font-medium leading-[16px] text-[var(--urqr-primary)]">
            Secure
          </span>
        </span>
      }
      footer={
        order ? (
          <button
            type="button"
            data-testid="confirm-payment-btn"
            disabled={intentMutation.isPending || order.kitchenStatus === "CANCELLED"}
            onClick={handleConfirm}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--urqr-primary)] px-4 py-3 text-[14px] font-semibold leading-[20px] text-[var(--urqr-on-primary)] transition-colors duration-100 hover:bg-[var(--urqr-primary-active)] disabled:cursor-not-allowed disabled:opacity-70"
          >
            {intentMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : order.kitchenStatus === "CANCELLED" ? (
              <XCircle className="h-4 w-4" aria-hidden="true" />
            ) : (
              <CtaIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {order.kitchenStatus === "CANCELLED"
                ? "Order Cancelled"
                : ctaLabel}
            </span>
            {!intentMutation.isPending && order.kitchenStatus !== "CANCELLED" ? (
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : null}
          </button>
        ) : undefined
      }
    >
      {!trackingToken ? (
        <ErrorRecoveryState
          title="Payment session expired"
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
      ) : null}

      {trackingToken && isLoading ? <OrderTrackingSkeleton /> : null}

      {trackingToken && isError ? (
        <ErrorRecoveryState
          title="Could not load bill details"
          message={
            isCustomerApiError(error)
              ? error.message
              : "Please check your connection and try again."
          }
          onRetry={() => void refetch()}
        />
      ) : null}

      {order ? (
        <>
          {order.kitchenStatus === "CANCELLED" ? (
            <section
              role="alert"
              data-testid="payment-cancelled-banner"
              className="flex items-start gap-2.5 rounded-[12px] border border-[var(--urqr-error-border)] bg-[var(--urqr-error-bg)] p-3.5 text-[var(--urqr-error)]"
            >
              <XCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold">Order Cancelled</h2>
                <p className="mt-0.5 text-xs">
                  This order was cancelled and cannot be paid. Please speak with your server or place a new order.
                </p>
              </div>
            </section>
          ) : null}

          <BillTaxBreakdownCard
            subtotalPaise={order.subtotalPaise}
            cgstPaise={cgstPaise}
            sgstPaise={sgstPaise}
            taxPaise={order.taxPaise}
            totalPaise={order.totalPaise}
            expanded={breakdownOpen}
            onToggle={() => setBreakdownOpen((prev) => !prev)}
          />

          <section
            aria-label="Payment methods"
            className="flex flex-col gap-3 rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4"
          >
            <h2 className="font-[var(--urqr-font-display)] text-[16px] font-semibold leading-[24px] text-[var(--urqr-text)]">
              Choose Payment Method
            </h2>

            <PaymentMethodSelector
              selectedMethod={method}
              onSelect={handleSelectMethod}
            />

            {intentMutation.isError ? (
              <div
                role="alert"
                data-testid="payment-intent-error"
                className="flex items-start justify-between gap-2 rounded-[12px] border border-[var(--urqr-error-border)] bg-[var(--urqr-error-bg)] px-3 py-2.5 text-xs text-[var(--urqr-error)]"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {isCustomerApiError(intentMutation.error)
                      ? intentMutation.error.message
                      : "Could not start payment. Please retry or pay with Cash."}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleConfirm}
                  className="shrink-0 font-semibold underline"
                >
                  Retry
                </button>
              </div>
            ) : null}

            {paymentIntent ? (
              <div
                data-testid="payment-intent-panel"
                className="flex flex-col gap-2.5 rounded-[12px] border border-[var(--urqr-success-border)] bg-[var(--urqr-success-bg)]/50 p-3.5 text-xs text-[var(--urqr-text)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--urqr-on-success-container)]">
                    {paymentIntent.method === "UPI"
                      ? "Complete UPI Payment"
                      : "Card Payment Initiated"}
                  </span>
                  <span className="rounded-full bg-[var(--urqr-surface)] px-2 py-0.5 font-[var(--urqr-font-mono)] text-[10px] font-semibold text-[var(--urqr-primary-active)]">
                    {paymentIntent.intentId}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--urqr-text-secondary)]">
                  <span>Amount:</span>
                  <strong className="inline-flex items-center rounded-[6px] border border-[var(--urqr-success-border)] bg-[var(--urqr-surface)] px-2 py-0.5 font-[var(--urqr-font-mono)] font-bold text-[var(--urqr-primary-active)]">
                    {formatINR(paymentIntent.amountPaise)}
                  </strong>
                  <span>· Waiting for confirmation.</span>
                </div>
                {paymentIntent.upiUri ? (
                  <a
                    href={paymentIntent.upiUri}
                    data-testid="upi-deeplink-anchor"
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full bg-[var(--urqr-primary)] px-4 py-2 text-xs font-semibold text-[var(--urqr-on-primary)] transition hover:bg-[var(--urqr-primary-active)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Open UPI App</span>
                  </a>
                ) : null}
                <button
                  type="button"
                  data-testid="proceed-confirmed-btn"
                  onClick={() => {
                    setPaymentSelection(paymentIntent.method);
                    markOrderSettled(orderId);
                    void navigate({
                      to: "/order/$orderId/confirmed",
                      params: { orderId },
                      ...(trackingToken
                        ? { search: { token: trackingToken } }
                        : {}),
                    });
                  }}
                  className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--urqr-text)] transition-colors hover:bg-[var(--urqr-surface-container)]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-[var(--urqr-primary)]" aria-hidden="true" />
                  <span>Confirm Payment</span>
                </button>
              </div>
            ) : null}
          </section>
        </>
      ) : null}
    </StitchCheckoutShell>
  );
}
