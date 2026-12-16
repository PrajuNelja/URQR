import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowRight,
  Check,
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
  createGroupedPublicPaymentIntent,
  type GroupPaymentIntentResponse,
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
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([orderId]);
  const [prevOrderId, setPrevOrderId] = useState(orderId);
  if (prevOrderId !== orderId) {
    setPrevOrderId(orderId);
    setSelectedOrderIds([orderId]);
  }
  const [method, setMethod] = useState<CustomerPaymentMethod>(storedMethod);
  const [paymentIntentState, setPaymentIntentState] = useState<{
    orderId: string;
    intent: PublicPaymentIntentResponse;
  } | null>(null);
  const paymentIntent =
    paymentIntentState?.orderId === orderId ? paymentIntentState.intent : null;
  const [groupPaymentIntent, setGroupPaymentIntent] =
    useState<GroupPaymentIntentResponse | null>(null);
  const groupIdempotencyKeyRef = useRef<string | null>(null);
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

  const paymentCandidates = [
    ...(order && order.kitchenStatus !== "CANCELLED" && !isOrderSettledPaid(order)
      ? [{ order, trackingToken }]
      : []),
    ...otherUnpaidOrders,
  ];
  const selectedPaymentOrders = paymentCandidates.filter((entry) =>
    selectedOrderIds.includes(entry.order.orderId),
  );
  const selectedCurrentOrderCancelled =
    selectedPaymentOrders.length === 1 &&
    selectedPaymentOrders[0].order.orderId === orderId &&
    order?.kitchenStatus === "CANCELLED";
  const selectedTotalPaise = selectedPaymentOrders.reduce(
    (total, entry) => total + entry.order.totalPaise,
    0,
  );
  const toggleOrderSelection = (selectedId: string) => {
    setSelectedOrderIds((current) =>
      current.includes(selectedId)
        ? current.filter((id) => id !== selectedId)
        : [...current, selectedId],
    );
  };
  const allOrdersSelected =
    paymentCandidates.length > 0 &&
    paymentCandidates.every((entry) =>
      selectedOrderIds.includes(entry.order.orderId),
    );
  const toggleAllOrders = () => {
    setSelectedOrderIds(
      allOrdersSelected
        ? []
        : paymentCandidates.map((entry) => entry.order.orderId),
    );
  };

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
      setPaymentIntentState({ orderId, intent });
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

  const groupedIntentMutation = useMutation({
    mutationFn: async (selectedMethod: "CASH" | "UPI" | "CARD") => {
      const key = groupIdempotencyKeyRef.current ?? createIdempotencyKey();
      groupIdempotencyKeyRef.current = key;

      return createGroupedPublicPaymentIntent(
        selectedPaymentOrders.map((entry) => ({
          orderId: entry.order.orderId,
          trackingToken: entry.trackingToken,
        })),
        selectedMethod,
        key,
      );
    },
    onSuccess: (intent) => {
      setGroupPaymentIntent(intent);
      setPaymentSelection(intent.method);
    },
    onError: () => {
      groupIdempotencyKeyRef.current = null;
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

  const isPaymentBusy =
    intentMutation.isPending || groupedIntentMutation.isPending;
  const checkoutLinkHref =
    paymentIntent?.upiUri ??
    paymentIntent?.upiUrl ??
    paymentIntent?.paymentUrl ??
    null;

  const ctaLabel = isPaymentBusy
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

  const paymentSelectionLocked =
    isPaymentBusy || paymentIntent?.status.toUpperCase() === "PENDING";
  const resetIntentMutation = intentMutation.reset;

  useEffect(() => {
    idempotencyKeysRef.current = {};
    resetIntentMutation();
  }, [orderId, resetIntentMutation]);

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
    groupedIntentMutation.reset();
    setGroupPaymentIntent(null);
    groupIdempotencyKeyRef.current = null;
    if (
      nextMethod === "CASH" ||
      (paymentIntent && paymentIntent.method !== nextMethod)
    ) {
      setPaymentIntentState(null);
    }
  };

  const handleConfirm = () => {
    if (isPaymentBusy || selectedPaymentOrders.length === 0) return;

    if (selectedPaymentOrders.length > 1) {
      groupedIntentMutation.mutate(method);
      return;
    }

    const selected = selectedPaymentOrders[0];

    if (selected.order.orderId !== orderId) {
      void navigate({
        to: "/order/$orderId/payment",
        params: { orderId: selected.order.orderId },
        search: selected.trackingToken ? { token: selected.trackingToken } : {},
      });
      return;
    }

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
            disabled={
              isPaymentBusy ||
              selectedPaymentOrders.length === 0 ||
              selectedPaymentOrders.length > 20 ||
              selectedCurrentOrderCancelled
            }
            onClick={handleConfirm}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--urqr-primary)] px-4 py-3 text-[14px] font-semibold leading-[20px] text-[var(--urqr-on-primary)] transition-colors duration-100 hover:bg-[var(--urqr-primary-active)] disabled:cursor-not-allowed disabled:opacity-70"
          >
            {isPaymentBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : selectedCurrentOrderCancelled ? (
              <XCircle className="h-4 w-4" aria-hidden="true" />
            ) : (
              <CtaIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {selectedPaymentOrders.length === 0
                ? "Select an order"
                : selectedCurrentOrderCancelled
                  ? "Order Cancelled"
                  : ctaLabel}
            </span>
            {!intentMutation.isPending && !selectedCurrentOrderCancelled ? (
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
            subtotalPaise={selectedPaymentOrders.reduce(
              (sum, entry) => sum + entry.order.subtotalPaise,
              0,
            )}
            cgstPaise={selectedPaymentOrders.reduce(
              (sum, entry) =>
                sum + (entry.order.cgstPaise ?? Math.round(entry.order.taxPaise / 2)),
              0,
            )}
            sgstPaise={selectedPaymentOrders.reduce(
              (sum, entry) => {
                const cgst = entry.order.cgstPaise ?? Math.round(entry.order.taxPaise / 2);
                return sum + (entry.order.sgstPaise ?? entry.order.taxPaise - cgst);
              },
              0,
            )}
            taxPaise={selectedPaymentOrders.reduce(
              (sum, entry) => sum + entry.order.taxPaise,
              0,
            )}
            totalPaise={selectedTotalPaise}
            items={selectedPaymentOrders.flatMap((entry) => entry.order.items)}
            orderNumber={selectedPaymentOrders
              .map((entry) => entry.order.orderNumber)
              .join(", ")}
            expanded={breakdownOpen}
            onToggle={() => setBreakdownOpen((prev) => !prev)}
          />

          {paymentCandidates.length > 0 ? (
            <section
              aria-label="Select orders for payment"
              className="flex flex-col gap-2 rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] p-3 text-xs"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold text-[var(--urqr-text)]">
                  Orders at {displayTable}
                </span>
                {paymentCandidates.length > 1 ? (
                  <button
                    type="button"
                    data-testid="select-all-payment-orders"
                    aria-pressed={allOrdersSelected}
                    disabled={paymentSelectionLocked}
                    onClick={toggleAllOrders}
                    className="inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-3 py-1 font-semibold text-[var(--urqr-primary-active)] hover:bg-[var(--urqr-surface-container)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded border ${
                        allOrdersSelected
                          ? "border-[var(--urqr-primary)] bg-[var(--urqr-primary)] text-white"
                          : "border-[var(--urqr-border)]"
                      }`}
                    >
                      {allOrdersSelected ? (
                        <Check className="h-3 w-3" aria-hidden="true" />
                      ) : null}
                    </span>
                    Select all
                  </button>
                ) : null}
              </div>
              <div className="flex flex-col gap-1.5">
                {paymentCandidates.map((entry) => {
                  const isSelected = selectedOrderIds.includes(
                    entry.order.orderId,
                  );
                  return (
                    <button
                      key={entry.order.orderId}
                      type="button"
                      data-testid={`select-payment-order-${entry.order.orderId}`}
                      aria-pressed={isSelected}
                      disabled={paymentSelectionLocked}
                      onClick={() => toggleOrderSelection(entry.order.orderId)}
                      className={`flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-[10px] border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                        isSelected
                          ? "border-[var(--urqr-primary)] bg-[var(--urqr-primary-container)]"
                          : "border-[var(--urqr-border)] bg-[var(--urqr-surface)] hover:bg-[var(--urqr-surface-container)]"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            isSelected
                              ? "border-[var(--urqr-primary)] bg-[var(--urqr-primary)] text-white"
                              : "border-[var(--urqr-border)]"
                          }`}
                        >
                          {isSelected ? (
                            <Check className="h-3 w-3" aria-hidden="true" />
                          ) : null}
                        </span>
                        <span className="truncate font-semibold text-[var(--urqr-text)]">
                          Order #{entry.order.orderNumber}
                        </span>
                      </span>
                      <span className="shrink-0 font-[var(--urqr-font-mono)] font-semibold tabular-nums text-[var(--urqr-text)]">
                        {formatINR(entry.order.totalPaise)}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-[var(--urqr-border)] pt-2 font-semibold text-[var(--urqr-text)]">
                <span>
                  Selected amount ({selectedPaymentOrders.length}{" "}
                  {selectedPaymentOrders.length === 1 ? "order" : "orders"})
                </span>
                <span
                  data-testid="selected-payment-total"
                  className="shrink-0 font-[var(--urqr-font-mono)] tabular-nums"
                >
                  {formatINR(selectedTotalPaise)}
                </span>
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
              {groupPaymentIntent ? (
                <div
                  data-testid="group-payment-intent-panel"
                  className="flex flex-col gap-2.5 rounded-[12px] border border-[var(--urqr-success-border)] bg-[var(--urqr-success-bg)]/50 p-3.5 text-xs text-[var(--urqr-text)]"
                >
                  <strong>
                    {groupPaymentIntent.method === "CASH"
                      ? "Cash payment awaiting staff confirmation"
                      : groupPaymentIntent.method === "UPI"
                        ? "Complete grouped UPI payment"
                        : "Complete grouped Card payment"}
                  </strong>
                  <span>
                    {groupPaymentIntent.orderIds.length} orders �{" "}
                    {formatINR(groupPaymentIntent.amountPaise)}
                  </span>
                  {groupPaymentIntent.upiUrl || groupPaymentIntent.paymentUrl ? (
                    <a
                      href={groupPaymentIntent.upiUrl || groupPaymentIntent.paymentUrl || undefined}
                      target={
                        (groupPaymentIntent.upiUrl || groupPaymentIntent.paymentUrl || "").startsWith("http")
                          ? "_blank"
                          : undefined
                      }
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[40px] items-center justify-center rounded-full bg-[var(--urqr-primary)] px-4 py-2 font-semibold text-[var(--urqr-on-primary)]"
                    >
                      {groupPaymentIntent.method === "UPI"
                        ? "Open UPI App"
                        : "Open Payment Checkout"}
                    </a>
                  ) : null}
                  <span>Payment status: {groupPaymentIntent.status}</span>
                </div>
              ) : null}
          </section>
        </>
      ) : null}
    </StitchCheckoutShell>
  );
}
