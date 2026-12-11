import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowRight,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  XCircle,
} from "lucide-react";
import {
  CardPaymentIcon,
  CashPayIcon,
  CashTenderIcon,
  UpiQrIcon,
} from "../components/icons/UrqrCustomerIcons";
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
import { formatINR, isOrderSettledPaid } from "../lib/money";
import { subscribeToPublicOrder } from "../lib/publicRealtimeClient";
import { customerQueryKeys } from "../lib/queryClient";
import { useActiveTableOrders } from "../lib/useActiveTableOrders";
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

  const { activeOrders: activeTableOrders } = useActiveTableOrders(
    hotelCode ?? "",
    tableCode ?? "",
  );
  const otherUnpaidOrders = activeTableOrders.filter(
    (entry) =>
      entry.order.orderId !== orderId &&
      entry.order.kitchenStatus !== "CANCELLED" &&
      !isOrderSettledPaid(entry.order),
  );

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
                  ...(event.paymentMode ? { paymentMode: event.paymentMode, paymentMethod: event.paymentMode } : {}),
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
      const normalizedStatus = intent.status.toUpperCase();
      if (
        normalizedStatus === "FAILED" ||
        normalizedStatus === "EXPIRED" ||
        normalizedStatus === "CANCELLED"
      ) {
        delete idempotencyKeysRef.current[intent.method];
      }
      setPaymentIntent(intent);
      setPaymentSelection(intent.method);
      if (normalizedStatus === "CAPTURED" || normalizedStatus === "PAID") {
        markOrderSettled(orderId);
        void navigate({
          to: "/order/$orderId/confirmed",
          params: { orderId },
          ...(trackingToken ? { search: { token: trackingToken } } : {}),
        });
      }
    },
    onError: (_err, selectedMethod) => {
      delete idempotencyKeysRef.current[selectedMethod];
    },
  });

  useEffect(() => {
    if (isOrderSettledPaid(order)) {
      const serverMode = order?.paymentMethod ?? order?.paymentMode;
      setPaymentSelection(
        (serverMode?.toUpperCase() as CustomerPaymentMethod) || method,
      );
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
    order,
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

  const intentStatus = paymentIntent?.status?.toUpperCase() ?? "";
  const isIntentTerminalFailure =
    intentStatus === "FAILED" ||
    intentStatus === "EXPIRED" ||
    intentStatus === "CANCELLED";

  const isIntentOpenForMethod =
    Boolean(paymentIntent) &&
    method !== "CASH" &&
    paymentIntent?.method === method &&
    !isIntentTerminalFailure;

  const isPaymentBusy = intentMutation.isPending;
  const checkoutLinkHref =
    paymentIntent?.upiUri ??
    paymentIntent?.upiUrl ??
    paymentIntent?.paymentUrl ??
    null;

  const ctaLabel = intentMutation.isPending
    ? "Starting Payment..."
    : method === "CASH"
      ? "Pay at Counter (Cash)"
      : isIntentOpenForMethod
        ? "Check Payment Status"
        : method === "UPI"
          ? "Pay via UPI"
          : "Pay via Card";

  const CtaIcon =
    method === "CASH"
      ? CashPayIcon
      : isIntentOpenForMethod
        ? RefreshCw
        : method === "UPI"
          ? UpiQrIcon
          : CardPaymentIcon;

  const handleSelectMethod = (nextMethod: CustomerPaymentMethod) => {
    if (
      paymentIntent &&
      intentStatus === "PENDING" &&
      paymentIntent.method !== nextMethod
    ) {
      return;
    }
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
    if (isPaymentBusy) return;
    if (method === "CASH") {
      setPaymentSelection("CASH");
      void navigate({
        to: "/order/$orderId/confirmed",
        params: { orderId },
        ...(trackingToken ? { search: { token: trackingToken } } : {}),
      });
      return;
    }
    if (isIntentOpenForMethod) {
      void refetch();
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
            disabled={isPaymentBusy || order.kitchenStatus === "CANCELLED"}
            onClick={handleConfirm}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--urqr-primary)] px-4 py-3 text-[14px] font-semibold leading-[20px] text-[var(--urqr-on-primary)] transition-colors duration-100 hover:bg-[var(--urqr-primary-active)] disabled:cursor-not-allowed disabled:opacity-70"
          >
            {isPaymentBusy ? (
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
            items={order.items}
            orderNumber={order.orderNumber}
            expanded={breakdownOpen}
            onToggle={() => setBreakdownOpen((prev) => !prev)}
          />

          {otherUnpaidOrders.length > 0 ? (
            <section
              aria-label="Other open orders on table"
              className="flex flex-col gap-2 rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] p-3 text-xs"
            >
              <span className="font-semibold text-[var(--urqr-text)]">
                Other unpaid orders at {displayTable}
              </span>
              <div className="flex flex-wrap gap-2">
                {otherUnpaidOrders.map((entry) => (
                  <button
                    key={entry.order.orderId}
                    type="button"
                    onClick={() =>
                      void navigate({
                        to: "/order/$orderId/payment",
                        params: { orderId: entry.order.orderId },
                        search: entry.trackingToken
                          ? { token: entry.trackingToken }
                          : {},
                      })
                    }
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-3 py-1 font-[var(--urqr-font-mono)] text-[11px] font-semibold text-[var(--urqr-primary-active)] hover:bg-[var(--urqr-surface-container)]"
                  >
                    <span>
                      #{entry.order.orderNumber} · {formatINR(entry.order.totalPaise)}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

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
                className="flex flex-col gap-2 rounded-[12px] border border-[var(--urqr-error-border)] bg-[var(--urqr-error-bg)] px-3 py-2.5 text-xs text-[var(--urqr-error)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      {isCustomerApiError(intentMutation.error)
                        ? intentMutation.error.status === 401 ||
                          intentMutation.error.status === 404 ||
                          intentMutation.error.status === 501
                          ? "Online UPI/Card checkout is not enabled on this server yet. You can pay directly at the counter."
                          : intentMutation.error.message
                        : "Could not start payment. Please retry or pay with Cash."}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (method !== "CASH") {
                        intentMutation.mutate(method);
                      }
                    }}
                    className="shrink-0 cursor-pointer font-semibold underline"
                  >
                    Retry
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectMethod("CASH")}
                  className="inline-flex cursor-pointer items-center justify-center gap-1.5 self-start rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-3 py-1 text-[11px] font-semibold text-[var(--urqr-text)]"
                >
                  <CashTenderIcon size={14} strokeWidth={1.6} className="text-[var(--urqr-primary)]" />
                  <span>Switch to Cash</span>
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
                      : "Complete Card Payment"}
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
                  <span>· Complete payment via gateway; this screen updates once confirmed.</span>
                </div>
                {checkoutLinkHref ? (
                  <a
                    href={checkoutLinkHref}
                    target={checkoutLinkHref.startsWith("http") ? "_blank" : undefined}
                    rel={checkoutLinkHref.startsWith("http") ? "noopener noreferrer" : undefined}
                    data-testid="upi-deeplink-anchor"
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full bg-[var(--urqr-primary)] px-4 py-2 text-xs font-semibold text-[var(--urqr-on-primary)] transition hover:bg-[var(--urqr-primary-active)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {paymentIntent.method === "UPI"
                        ? "Open UPI App"
                        : "Open Payment Checkout"}
                    </span>
                  </a>
                ) : null}
                <button
                  type="button"
                  data-testid="check-payment-status-btn"
                  onClick={() => void refetch()}
                  className="inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--urqr-text)] transition-colors hover:bg-[var(--urqr-surface-container)]"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-[var(--urqr-primary)]" aria-hidden="true" />
                  <span>Check Payment Status</span>
                </button>
              </div>
            ) : null}
          </section>
        </>
      ) : null}
    </StitchCheckoutShell>
  );
}
